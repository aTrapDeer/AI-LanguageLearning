import { z } from "zod";
import { isFunctionWord, lemmaKey, validateSentenceTags, type SentenceTag, type VocabularyRef } from "@/lib/knowledge/lemma";
import { sentenceTagSchema } from "@/lib/lesson/content";
import { collapseSpaces, containsPhrase, isInTargetScript, isLatinText, normalizeForCompare, tokenizeSentence } from "@/lib/lesson/text";
import { getLanguageConfig } from "@/lib/language-config";
import { clampLevel } from "@/lib/levels";
import { MAX_STORY_LINES, MAX_STORY_QUESTIONS, MIN_STORY_LINES, MIN_STORY_QUESTIONS, storyShape, type QuestionLanguage } from "./policy";

/**
 * A listening story: a short dialogue between two named speakers plus comprehension questions that each
 * point at the line(s) that answer them. Written once per (language, unit) by the text model (or by hand
 * for the first unit) and shared by every learner. Pure and client-safe.
 *
 * Validation is strict about anything a learner is graded on: a line in the wrong script, a speaker
 * that isn't one of the two, a question whose options repeat each other, whose answer is in the
 * question itself or isn't in the lines it points at, is dropped (questions) or fails the story (lines),
 * so the model gets a second try with the reasons.
 */

export const STORY_CONTENT_VERSION = 1;

export const STORY_GENDERS = ["female", "male"] as const;
export type SpeakerGender = (typeof STORY_GENDERS)[number];
export const STORY_QUESTION_KINDS = ["gist", "detail", "inference"] as const;
export type StoryQuestionKind = (typeof STORY_QUESTION_KINDS)[number];

const optionSchema = z.object({ text: z.string(), translation: z.string().nullable() });

/** Strict-structured-output compatible: every property required, nullables instead of optionals. */
export const generatedStorySchema = z.object({
  /** Short English title. */
  title: z.string(),
  /** One English sentence that sets the scene: who is talking, where. */
  setting: z.string(),
  speakers: z.array(z.object({ name: z.string(), romanization: z.string().nullable(), gender: z.enum(STORY_GENDERS) })),
  lines: z.array(
    z.object({
      /** One of the speakers' names, exactly. */
      speaker: z.string(),
      text: z.string(),
      romanization: z.string().nullable(),
      translation: z.string(),
      words: z.array(z.string()),
      tags: z.array(sentenceTagSchema),
    })
  ),
  questions: z.array(
    z.object({
      kind: z.enum(STORY_QUESTION_KINDS),
      question: z.string(),
      /** English translation when the question is in the target language, else null. */
      questionTranslation: z.string().nullable(),
      answer: optionSchema,
      wrongAnswers: z.array(optionSchema),
      /** 1-based numbers of the lines that answer the question. */
      lines: z.array(z.number().int()),
    })
  ),
});

export type GeneratedStory = z.infer<typeof generatedStorySchema>;

export interface StorySpeaker {
  name: string;
  romanization: string | null;
  gender: SpeakerGender;
}

export interface StoryLine {
  /** Index into `speakers`. */
  speaker: 0 | 1;
  text: string;
  romanization: string | null;
  translation: string;
  /** Word segmentation (Chinese); empty for languages written with spaces. */
  words: string[];
  /** One validated tag per word, or null when the tags did not line up. */
  tags: SentenceTag[] | null;
}

export interface StoryOption {
  text: string;
  translation: string | null;
}

export interface StoryQuestion {
  /** "q1", "q2", … in story order. */
  id: string;
  kind: StoryQuestionKind;
  /** The language the question and its options are written in. */
  language: QuestionLanguage;
  prompt: string;
  promptTranslation: string | null;
  answer: StoryOption;
  distractors: StoryOption[];
  /** 0-based indices of the lines that answer it. */
  evidence: number[];
}

/** Validated, cleaned story as stored in `unit_stories.content`. */
export interface StoryContent {
  title: string;
  setting: string;
  /** The level it was written for (the unit's level). */
  level: number;
  speakers: [StorySpeaker, StorySpeaker];
  lines: StoryLine[];
  questions: StoryQuestion[];
}

export type StoryValidation = { ok: true; content: StoryContent; warnings: string[] } | { ok: false; errors: string[] };

const MAX_LINE_CHARS = 240;
const MAX_OPTION_CHARS = 120;
const MAX_QUESTION_CHARS = 220;
const MAX_EVIDENCE_LINES = 3;
const MAX_DISTRACTORS = 3;
const MIN_DISTRACTORS = 2;
/** With at least this many lesson words available, a story using fewer than two of them is rejected. */
const VOCABULARY_FOR_COVERAGE = 4;

const EN_STOPWORDS = new Set(
  "the and for are was were with that this these those they their them she her his him you your what which who whom does did has have had not but from about into its there then than when where why how one some any very just also too will would can could should shall may might must say says said tell tells told talk talks about all both each been being here only own same other such more most do is be am an a to of in on at by or as he we i me my our us it if so no yes".split(" ")
);

function clean(value: string | null | undefined, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const collapsed = collapseSpaces(value);
  return collapsed && Array.from(collapsed).length <= maxLength ? collapsed : null;
}

function isNumeric(text: string): boolean {
  return /^[\p{N}][\p{N}\s.,:/%-]*$/u.test(text.trim());
}

/** Text in the expected language for a question in `questionLanguage` (English or the target language). */
function inQuestionScript(text: string, questionLanguage: QuestionLanguage, language: string): boolean {
  if (isNumeric(text)) return true;
  return questionLanguage === "en" ? isLatinText(text) : isInTargetScript(text, language);
}

function cleanRomanization(value: string | null | undefined, needsRomanization: boolean, maxLength = 400): string | null {
  if (!needsRomanization) return null;
  const cleaned = clean(value, maxLength);
  return cleaned && isLatinText(cleaned) ? cleaned : null;
}

/**
 * Comparison stems of the words that carry meaning: no glue words, short prefixes so inflected forms meet
 * ("ordered" / "orders", "Kaffee" / "Kaffees"). Chinese compares characters, Korean the first two
 * syllables of a word (so particles don't matter), Arabic without the attached article and "and".
 */
export function meaningStems(text: string, language: string): string[] {
  const normal = normalizeForCompare(text, language);
  if (!normal) return [];
  if (language === "zh") {
    return Array.from(normal).filter((char) => /\p{Script=Han}/u.test(char) && !"的了吗呢吧啊是不在有和也很就都我你他她们".includes(char));
  }
  const words = normal.split(" ").filter(Boolean);
  if (language === "en") {
    return words.filter((word) => (word.length >= 3 || /\p{N}/u.test(word)) && !EN_STOPWORDS.has(word)).map((word) => word.slice(0, 5));
  }
  if (language === "ko") {
    return words.map((word) => Array.from(word).slice(0, 2).join("")).filter(Boolean);
  }
  if (language === "ar") {
    return words
      .filter((word) => !isFunctionWord(word, language))
      .map((word) => word.replace(/^و(?=..)/u, "").replace(/^ال(?=..)/u, ""))
      .filter((word) => Array.from(word).length >= 2)
      .map((word) => Array.from(word).slice(0, 3).join(""));
  }
  return words.filter((word) => (Array.from(word).length >= 3 || /\p{N}/u.test(word)) && !isFunctionWord(word, language)).map((word) => Array.from(word).slice(0, 5).join(""));
}

function overlaps(left: string[], right: string[]): boolean {
  if (left.length === 0) return true;
  const set = new Set(right);
  return left.some((stem) => set.has(stem));
}

/**
 * Whether the lines a detail question points at actually contain its answer: some meaning-carrying word
 * of the answer (or of its English) appears in those lines (or in their English). An answer with no such
 * word ("Yes") cannot be checked and passes.
 */
export function answerSupported(params: {
  answer: StoryOption;
  questionLanguage: QuestionLanguage;
  lines: Array<Pick<StoryLine, "text" | "translation">>;
  language: string;
}): boolean {
  const { answer, questionLanguage, lines, language } = params;
  const lineTarget = lines.flatMap((line) => meaningStems(line.text, language));
  const lineEnglish = lines.flatMap((line) => meaningStems(line.translation, "en"));
  if (questionLanguage === "en") {
    const stems = meaningStems(answer.text, "en");
    // Names and numbers in an English answer appear in the lines as written.
    return overlaps(stems, [...lineEnglish, ...meaningStems(lines.map((line) => line.text).join(" "), "en")]);
  }
  const stems = meaningStems(answer.text, language);
  if (overlaps(stems, lineTarget) && stems.length > 0) return true;
  if (answer.translation) {
    const english = meaningStems(answer.translation, "en");
    if (english.length > 0) return overlaps(english, lineEnglish);
  }
  return stems.length === 0;
}

function cleanOption(raw: { text: string; translation: string | null }, questionLanguage: QuestionLanguage, language: string): StoryOption | null {
  const text = clean(raw.text, MAX_OPTION_CHARS);
  if (!text || !inQuestionScript(text, questionLanguage, language)) return null;
  const translation = questionLanguage === "target" ? clean(raw.translation, MAX_OPTION_CHARS) : null;
  return { text, translation: translation && isLatinText(translation) ? translation : null };
}

function vocabularyUsed(lines: StoryLine[], vocabulary: VocabularyRef[], language: string): number {
  const lemmas = new Set(lines.flatMap((line) => (line.tags ?? []).filter((tag) => tag.kind === "content").map((tag) => lemmaKey(tag.lemma, language))));
  return vocabulary.filter((item) => lemmas.has(lemmaKey(item.word, language)) || lines.some((line) => containsPhrase(line.text, item.word, language))).length;
}

/**
 * Checks and cleans a generated story for a language and level. `vocabulary` is the unit's lesson
 * vocabulary: tags that are forms of those words take the lesson's headword, and a story that uses
 * almost none of them fails.
 */
export function validateStoryContent(raw: unknown, params: { language: string; level: number; vocabulary?: VocabularyRef[] }): StoryValidation {
  const parsed = generatedStorySchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.slice(0, 6).map((issue) => `${issue.path.join(".")}: ${issue.message}`) };
  }
  const { language } = params;
  const config = getLanguageConfig(language);
  if (!config) return { ok: false, errors: [`unsupported language ${language}`] };

  const level = clampLevel(params.level);
  const shape = storyShape(level);
  const vocabulary = params.vocabulary ?? [];
  const needsRomanization = config.needsRomanization;
  const data = parsed.data;
  const errors: string[] = [];
  const warnings: string[] = [];

  // Speakers: exactly two different people, one female and one male (they get a voice each).
  const speakers: StorySpeaker[] = [];
  for (const speaker of data.speakers.slice(0, 3)) {
    const name = clean(speaker.name, 40);
    if (!name || !isInTargetScript(name, language)) {
      errors.push(`speaker name "${speaker.name}" must be written in ${config.name} script`);
      continue;
    }
    speakers.push({ name, romanization: cleanRomanization(speaker.romanization, needsRomanization, 60), gender: speaker.gender });
  }
  if (speakers.length !== 2) {
    errors.push(`need exactly two speakers (got ${data.speakers.length})`);
  } else {
    if (normalizeForCompare(speakers[0].name, language) === normalizeForCompare(speakers[1].name, language)) errors.push("the two speakers need different names");
    if (speakers[0].gender === speakers[1].gender) errors.push("one speaker must be female and the other male");
  }

  const speakerIndex = (value: string): 0 | 1 | null => {
    const key = normalizeForCompare(value, language);
    const romanKey = normalizeForCompare(value, "en");
    for (const index of [0, 1] as const) {
      const speaker = speakers[index];
      if (!speaker) continue;
      if (normalizeForCompare(speaker.name, language) === key) return index;
      if (speaker.romanization && normalizeForCompare(speaker.romanization, "en") === romanKey) return index;
    }
    return null;
  };

  // Lines: every line must be usable — dropping one from the middle would break the conversation.
  const lineLimit = Math.min(MAX_LINE_CHARS, Math.round(shape.lineChars * 1.6));
  const lines: StoryLine[] = [];
  if (data.lines.length > MAX_STORY_LINES) errors.push(`too many lines (${data.lines.length}; at most ${shape.maxLines})`);
  if (data.lines.length < Math.max(MIN_STORY_LINES, shape.minLines - 1)) errors.push(`too few lines (${data.lines.length}; at least ${shape.minLines})`);
  data.lines.slice(0, MAX_STORY_LINES).forEach((line, index) => {
    const label = `line ${index + 1}`;
    const speaker = speakerIndex(line.speaker);
    const text = clean(line.text, lineLimit);
    const translation = clean(line.translation, 300);
    if (speaker === null) {
      errors.push(`${label}: speaker "${line.speaker}" is not one of the two speakers`);
      return;
    }
    if (!text) {
      errors.push(`${label}: missing or longer than ${lineLimit} characters`);
      return;
    }
    if (!isInTargetScript(text, language)) {
      errors.push(`${label}: "${text.slice(0, 40)}" is not written in ${config.name}`);
      return;
    }
    if (!translation || !isLatinText(translation)) {
      errors.push(`${label}: missing English translation`);
      return;
    }
    const words = (line.words ?? []).map((word) => collapseSpaces(word)).filter(Boolean);
    if (tokenizeSentence(text, language, words).length === 0) {
      errors.push(`${label}: no words`);
      return;
    }
    const romanization = cleanRomanization(line.romanization, needsRomanization);
    if (needsRomanization && !romanization) {
      // Beginners read along with the reading aid; later it is only a convenience.
      if (level <= 4) errors.push(`${label}: missing ${config.romanizationName ?? "romanization"}`);
      else warnings.push(`${label}: missing romanization`);
    }
    const tagged = validateSentenceTags({ text, words, tags: line.tags, language, vocabulary });
    warnings.push(...tagged.issues.slice(0, 2));
    lines.push({ speaker, text, romanization, translation, words: language === "zh" ? words : [], tags: tagged.tags });
  });
  if (lines.length > 0 && !(lines.some((line) => line.speaker === 0) && lines.some((line) => line.speaker === 1))) {
    errors.push("both speakers must speak");
  }
  if (vocabulary.length >= VOCABULARY_FOR_COVERAGE && lines.length > 0) {
    const used = vocabularyUsed(lines, vocabulary, language);
    if (used < 2) errors.push(`the dialogue uses only ${used} of the unit's words (${vocabulary.map((item) => item.word).slice(0, 8).join(", ")}); use several`);
  }
  if (errors.length > 0) return { ok: false, errors: errors.slice(0, 8) };

  // Questions: a bad one is dropped; the story needs at least three good ones.
  const questions: StoryQuestion[] = [];
  const seenPrompts = new Set<string>();
  data.questions.forEach((question, index) => {
    const label = `question ${index + 1}`;
    const questionLanguage = shape.questionLanguage;
    const prompt = clean(question.question, MAX_QUESTION_CHARS);
    if (!prompt || !inQuestionScript(prompt, questionLanguage, language)) {
      warnings.push(`${label}: must be written in ${questionLanguage === "en" ? "English" : config.name}`);
      return;
    }
    const promptKey = normalizeForCompare(prompt, language);
    if (seenPrompts.has(promptKey)) {
      warnings.push(`${label}: repeats another question`);
      return;
    }
    if (question.kind === "inference" && !shape.inference) {
      warnings.push(`${label}: inference questions are for higher levels`);
      return;
    }

    const evidence = Array.from(new Set(question.lines.filter((line) => Number.isInteger(line) && line >= 1 && line <= lines.length).map((line) => line - 1))).sort((a, b) => a - b);
    if (evidence.length === 0 || evidence.length > MAX_EVIDENCE_LINES) {
      warnings.push(`${label}: must point at 1–${MAX_EVIDENCE_LINES} lines of the dialogue`);
      return;
    }

    const answer = cleanOption(question.answer, questionLanguage, language);
    if (!answer) {
      warnings.push(`${label}: answer missing or in the wrong language`);
      return;
    }
    const compareLanguage = questionLanguage === "en" ? "en" : language;
    const keys = new Set([normalizeForCompare(answer.text, compareLanguage)]);
    const meanings = new Set(answer.translation ? [normalizeForCompare(answer.translation, "en")] : []);
    const distractors: StoryOption[] = [];
    for (const raw of question.wrongAnswers) {
      const option = cleanOption(raw, questionLanguage, language);
      if (!option) continue;
      const key = normalizeForCompare(option.text, compareLanguage);
      const meaning = option.translation ? normalizeForCompare(option.translation, "en") : null;
      // Same words, or a different wording of the same meaning: two right answers.
      if (!key || keys.has(key) || (meaning && meanings.has(meaning))) continue;
      keys.add(key);
      if (meaning) meanings.add(meaning);
      distractors.push(option);
    }
    if (distractors.length < MIN_DISTRACTORS) {
      warnings.push(`${label}: needs ${MIN_DISTRACTORS}–${MAX_DISTRACTORS} different wrong answers`);
      return;
    }

    // Answerable without listening: the answer is spelled out in the question, or it is the one long,
    // detailed option among short ones.
    if (Array.from(answer.text).length >= 2 && containsPhrase(prompt, answer.text, compareLanguage)) {
      warnings.push(`${label}: the question gives its answer away`);
      return;
    }
    const answerLength = Array.from(answer.text).length;
    const longestWrong = Math.max(...distractors.map((option) => Array.from(option.text).length));
    if (answerLength >= 24 && answerLength > longestWrong * 2) {
      warnings.push(`${label}: the right answer stands out by its length`);
      return;
    }

    const evidenceLines = evidence.map((line) => lines[line]);
    if (question.kind === "detail" && !answerSupported({ answer, questionLanguage, lines: evidenceLines, language })) {
      warnings.push(`${label}: the lines it points at do not contain the answer "${answer.text}"`);
      return;
    }

    const promptTranslation = questionLanguage === "target" ? clean(question.questionTranslation, MAX_QUESTION_CHARS) : null;
    seenPrompts.add(promptKey);
    questions.push({
      id: "",
      kind: question.kind,
      language: questionLanguage,
      prompt,
      promptTranslation: promptTranslation && isLatinText(promptTranslation) ? promptTranslation : null,
      answer,
      distractors: distractors.slice(0, MAX_DISTRACTORS),
      evidence,
    });
  });

  const kept = questions.slice(0, Math.min(MAX_STORY_QUESTIONS, shape.questions)).map((question, index) => ({ ...question, id: `q${index + 1}` }));
  if (kept.length < MIN_STORY_QUESTIONS) {
    return { ok: false, errors: [`only ${kept.length} usable questions (need ${MIN_STORY_QUESTIONS})`, ...warnings.slice(0, 6)] };
  }

  const setting = clean(data.setting, 200);
  return {
    ok: true,
    warnings,
    content: {
      title: clean(data.title, 80) ?? "",
      setting: setting && isLatinText(setting) ? setting : `${speakers[0].romanization ?? speakers[0].name} and ${speakers[1].romanization ?? speakers[1].name} are talking.`,
      level,
      speakers: [speakers[0], speakers[1]],
      lines,
      questions: kept,
    },
  };
}

function isString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function readOption(value: unknown): StoryOption | null {
  const option = value as Partial<StoryOption> | null;
  if (!option || !isString(option.text)) return null;
  return { text: option.text, translation: typeof option.translation === "string" ? option.translation : null };
}

/**
 * Reads a stored story back. It was validated when it was stored, so this only checks the shape (and
 * that every question still points inside the dialogue); null when it is unusable.
 */
export function readStoredStory(value: unknown): StoryContent | null {
  const story = value as Partial<StoryContent> | null;
  if (!story || typeof story !== "object" || !Array.isArray(story.speakers) || story.speakers.length !== 2 || !Array.isArray(story.lines) || !Array.isArray(story.questions)) {
    return null;
  }
  const speakers = story.speakers.map((speaker) =>
    speaker && isString(speaker.name) && (STORY_GENDERS as readonly string[]).includes(speaker.gender)
      ? { name: speaker.name, romanization: typeof speaker.romanization === "string" ? speaker.romanization : null, gender: speaker.gender }
      : null
  );
  if (!speakers[0] || !speakers[1]) return null;

  const lines: StoryLine[] = [];
  for (const line of story.lines) {
    if (!line || (line.speaker !== 0 && line.speaker !== 1) || !isString(line.text) || !isString(line.translation)) return null;
    lines.push({
      speaker: line.speaker,
      text: line.text,
      romanization: typeof line.romanization === "string" ? line.romanization : null,
      translation: line.translation,
      words: Array.isArray(line.words) ? line.words.filter(isString) : [],
      tags: Array.isArray(line.tags) ? line.tags : null,
    });
  }
  if (lines.length === 0) return null;

  const questions: StoryQuestion[] = [];
  for (const question of story.questions) {
    const answer = readOption(question?.answer);
    const distractors = Array.isArray(question?.distractors) ? question.distractors.map(readOption).filter((option): option is StoryOption => Boolean(option)) : [];
    const evidence = Array.isArray(question?.evidence) ? question.evidence.filter((line) => Number.isInteger(line) && line >= 0 && line < lines.length) : [];
    if (!question || !isString(question.id) || !isString(question.prompt) || !answer || distractors.length === 0 || evidence.length === 0) return null;
    questions.push({
      id: question.id,
      kind: (STORY_QUESTION_KINDS as readonly string[]).includes(question.kind) ? question.kind : "detail",
      language: question.language === "target" ? "target" : "en",
      prompt: question.prompt,
      promptTranslation: typeof question.promptTranslation === "string" ? question.promptTranslation : null,
      answer,
      distractors,
      evidence,
    });
  }
  if (questions.length === 0) return null;

  return {
    title: typeof story.title === "string" ? story.title : "",
    setting: typeof story.setting === "string" ? story.setting : "",
    level: clampLevel(story.level),
    speakers: [speakers[0], speakers[1]],
    lines,
    questions,
  };
}
