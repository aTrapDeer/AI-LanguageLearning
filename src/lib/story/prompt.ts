import { describeUnitForPrompt, type CurriculumUnit } from "@/lib/curriculum";
import { getLanguageConfig } from "@/lib/language-config";
import { LEMMA_NOTES } from "@/lib/lesson/prompt";
import { describeLevelForPrompt } from "@/lib/levels";
import type { StoryShape } from "./policy";

/** Prompt for one unit's listening story. The app voices it, shows it and grades the questions. */

const SCRIPT_NOTES: Record<string, string> = {
  de: "Standard German as spoken in Germany. Use du between friends and Sie with strangers, consistently.",
  "pt-BR": "Brazilian Portuguese (not European): Brazilian vocabulary, spelling and você.",
  zh: "Mandarin in Simplified characters. `romanization` is Hanyu Pinyin with tone marks. `words` splits each line into words in order, without punctuation.",
  no: "Norwegian Bokmål as spoken around Oslo.",
  ko: "Standard Seoul Korean; polite 해요체 unless the two are close friends. `romanization` is Revised Romanization.",
  ar: "Modern Standard Arabic, not a dialect, without full vowel marks. `romanization` is a simple readable transliteration.",
};

export interface StoryPromptInput {
  language: string;
  unit: CurriculumUnit;
  shape: StoryShape;
  /** The unit's lesson words: the dialogue is built mostly from these. */
  unitWords: Array<{ word: string; translation: string }>;
  /** Words from earlier units the learner has met. */
  earlierWords: string[];
  retryFeedback?: string[];
}

export function buildStoryPrompt(input: StoryPromptInput): { system: string; user: string } {
  const config = getLanguageConfig(input.language);
  const name = config?.name ?? input.language;
  const needsRomanization = Boolean(config?.needsRomanization);
  const { shape } = input;
  const englishQuestions = shape.questionLanguage === "en";

  const system = [
    `You are an expert ${name} teacher writing a short listening exercise for an adult English speaker: a dialogue between two people, voiced by a woman and a man, followed by multiple-choice comprehension questions. The learner hears the dialogue and answers; everything must be correct, natural and right for the level, because the learner is graded against it.`,
    "",
    "Rules:",
    `- speakers: exactly two — one woman (gender "female") and one man (gender "male") — with common ${name} first names written in ${name} script. \`romanization\`: ${needsRomanization ? "the name's reading aid." : "null."}`,
    "- title: 2–5 English words. setting: one English sentence the learner reads before listening, saying who the two people are and where they are, without giving away any answer.",
    `- lines: ${shape.minLines}–${shape.maxLines} lines of natural spoken ${name}, each one or two short sentences of at most ${shape.lineChars} characters. The two speakers take turns naturally and both speak at least twice. Something small and concrete happens — someone wants, asks, decides or arranges something (what, who, where, when, how many) — so there are details to listen for. Keep to the unit's topic.`,
    "- Build the lines mostly from the unit's words and the earlier words listed below; any other word must be among the most common words of the language. Use several of the unit's words.",
    "- `speaker`: exactly one speaker's `name`. `translation`: natural English for the line.",
    `- \`romanization\` of a line: ${needsRomanization ? "always provide it." : "always null."}`,
    "- `words`: the line split into words in order, without punctuation.",
    "- `tags`: one entry per word of the line, in order, punctuation left out. `surface` is the word exactly as written; `lemma` its dictionary form; `gloss` a short English meaning of the lemma (1–3 words); `partOfSpeech`; `kind` is \"content\" for words worth learning (nouns, verbs, adjectives, adverbs, pronouns, question words, greetings), \"function\" for glue words (articles, prepositions, conjunctions, particles), \"name\" for names of people and places, \"number\" for numbers written in digits. When a word is a form of one of the unit's words, its lemma is exactly that word as listed.",
    config && LEMMA_NOTES[config.code] ? `- ${LEMMA_NOTES[config.code]}` : "",
    `- questions: ${shape.questions} questions, in the order the dialogue answers them. ${
      englishQuestions
        ? `Write questions and options in English with no ${name} text in them (write names in Latin letters${needsRomanization ? ", as in the names' romanization" : ""}); \`questionTranslation\` and every option's \`translation\` are null.`
        : `Write questions and options in simple ${name}; \`questionTranslation\` is the question in English and every option's \`translation\` its English.`
    }`,
    `- kind: "gist" (what the conversation is mainly about, or what the situation is), "detail" (a fact a line states: who, what, where, when, how many)${shape.inference ? ', "inference" (what a line implies but does not say: why, how someone feels, what will happen next)' : ""}. Include at least one gist and at least two detail questions.`,
    "- answer: the one correct option, short (1–8 words). wrongAnswers: three plausible wrong options of the same kind and about the same length — things mentioned in the dialogue or natural in the situation, but wrong for this question. Never a second correct answer, never a rewording of the answer, never two options that mean the same.",
    "- lines (of a question): the 1-based numbers of the line or lines that contain the answer. For a detail question the answer must be stated in those lines.",
    "- Every question must need the dialogue: not answerable from general knowledge, from the setting sentence or from the question itself. Never put the answer in the question.",
    config && SCRIPT_NOTES[config.code] ? `- ${SCRIPT_NOTES[config.code]}` : "",
  ]
    .filter((line) => line !== "")
    .join("\n");

  const lines = [`Language: ${name}`, describeUnitForPrompt(input.unit), `Learner level: ${describeLevelForPrompt(input.unit.level)}`];
  if (input.unitWords.length > 0) {
    lines.push(`The unit's words (use several): ${input.unitWords.map((item) => `${item.word} (${item.translation})`).join("; ")}`);
  }
  if (input.earlierWords.length > 0) {
    lines.push(`Earlier words the learner has met (reuse freely): ${input.earlierWords.join(", ")}`);
  }
  if (input.retryFeedback && input.retryFeedback.length > 0) {
    lines.push(`Your previous attempt was rejected: ${input.retryFeedback.join("; ")}. Fix these problems.`);
  }
  return { system, user: lines.join("\n") };
}
