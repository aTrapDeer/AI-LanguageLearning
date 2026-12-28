import type { CurriculumUnit } from "@/lib/curriculum";
import { sentenceWords } from "@/lib/knowledge/lemma";
import { choiceToEnglish, choiceToTarget, meaningsOverlap, sentenceExercise, supportsTypedRecall, toPlanWord, typeStep, type Meaning } from "@/lib/lesson/builder";
import type { LessonContent, LessonSentence } from "@/lib/lesson/content";
import { createRng, shuffle, type Rng } from "@/lib/lesson/rng";
import { containsPhrase, normalizeForCompare, tokenizeSentence } from "@/lib/lesson/text";
import type { BuildStep, ChoiceStep, PlanWord, TypeStep } from "@/lib/lesson/types";
import { buildStoryQuestionItems } from "@/lib/story/questions";
import type { StoryContent } from "@/lib/story/content";
import { voiceForSpeaker } from "@/lib/story/voices";
import { buildGuessChance, chanceOfAtLeast, requiredCorrect } from "./rules";
import type { StagePlan, StageStory, TestItem, TestItemFormat } from "./types";

/**
 * Builds one stage of the level test from the level's pooled lessons and one of its stories. Pure and
 * deterministic for a seed (each sitting draws its own seed, so two sittings differ).
 *
 * Every stage has twelve word and sentence items, spread evenly over the level's units, followed by
 * every question of one of the level's listening stories (three to five):
 *
 *   German, Portuguese, Norwegian   4 typed words · 3 sentence builds · 2 "how do you say" · 1 "what does it mean" · 2 listening
 *   Chinese, Korean, Arabic         5 sentence builds · 3 "how do you say" · 2 "what does it mean" · 2 listening
 *
 * Word choices have six options taken from the whole level's vocabulary; sentence builds use sentences
 * of at least four words plus wrong tiles. A listening item is only used for a word whose clip is
 * already stored (otherwise it becomes a "what does it mean" item). The exercises themselves come from
 * the lesson builder, so they are graded by the same grader as lessons.
 */

export const STAGE_WORD_ITEMS = 12;
export const ITEMS_PER_UNIT = 2;
/** Wrong options on word choices: six options in all. */
export const CHOICE_DISTRACTORS = 5;
/** Fewer options than this and a word choice is not used. */
export const MIN_CHOICE_OPTIONS = 5;
export const MIN_BUILD_TOKENS = 4;
const MAX_BUILD_TOKENS = 10;
const MAX_TYPED_CHARS = 24;
/** A stage with fewer gradable items than this is not worth running (content too thin). */
export const MIN_STAGE_ITEMS = 12;

type SlotFormat = Exclude<TestItemFormat, "story">;

export const COMPOSITION: Record<"typed" | "untyped", Record<SlotFormat, number>> = {
  typed: { type: 4, build: 3, recall: 2, meaning: 1, listen: 2 },
  untyped: { type: 0, build: 5, recall: 3, meaning: 2, listen: 2 },
};

/** What to try instead when a unit can't supply an item of a format. */
const SUBSTITUTES: Record<SlotFormat, SlotFormat[]> = {
  type: ["recall", "meaning"],
  build: ["recall", "meaning"],
  recall: ["meaning"],
  meaning: ["recall"],
  listen: ["meaning", "recall"],
};

export interface UnitMaterial {
  unit: Pick<CurriculumUnit, "id" | "title">;
  /** The unit's pooled lessons (validated), newest first. */
  lessons: LessonContent[];
}

export interface StoryMaterial {
  storyId: string;
  unitId: string;
  content: StoryContent;
  /** Per line: its clip is stored. */
  clips: boolean[];
}

export interface ComposeInput {
  language: string;
  level: number;
  seed: number;
  units: UnitMaterial[];
  story: StoryMaterial | null;
  /** Whether a word's read-aloud clip is stored (listening items need one). */
  hasWordClip: (word: { text: string; romanization: string | null }) => boolean;
}

/** Transcript on screen while listening up to level 4 (as the level's own stories do), audio only above. */
export function storyTextShown(level: number): boolean {
  return level <= 4;
}

interface UnitPool {
  unitId: string;
  words: PlanWord[];
  sentences: Array<{ sentence: LessonSentence; vocabulary: LessonContent["vocabulary"] }>;
}

function unitPools(units: UnitMaterial[], language: string): UnitPool[] {
  const seenWords = new Set<string>();
  const seenSentences = new Set<string>();
  return units.map(({ unit, lessons }) => {
    const words: PlanWord[] = [];
    const sentences: UnitPool["sentences"] = [];
    for (const content of lessons) {
      for (const item of content.vocabulary) {
        const word = toPlanWord(item, language);
        if (!word.key || seenWords.has(word.key)) continue;
        seenWords.add(word.key);
        words.push(word);
      }
      for (const sentence of content.sentences) {
        const key = normalizeForCompare(sentence.text, language);
        if (seenSentences.has(key)) continue;
        const tokens = tokenizeSentence(sentence.text, language, sentence.words).length;
        if (tokens < MIN_BUILD_TOKENS || tokens > MAX_BUILD_TOKENS) continue;
        seenSentences.add(key);
        sentences.push({ sentence, vocabulary: content.vocabulary });
      }
    }
    return { unitId: unit.id, words, sentences };
  });
}

function asMeaning(word: PlanWord): Meaning {
  return { word: word.word, romanization: word.romanization, translation: word.translation };
}

/** Other words of the level that mean the same in English are accepted as typed answers too. */
function sameMeaningWords(word: PlanWord, all: PlanWord[], language: string): string[] {
  const meaning = normalizeForCompare(word.translation, "en");
  return all.filter((other) => other.key !== word.key && normalizeForCompare(other.translation, "en") === meaning).map((other) => other.word).filter((text) => normalizeForCompare(text, language).length > 0);
}

interface Built {
  format: SlotFormat;
  unitId: string;
  step: ChoiceStep | TypeStep | BuildStep;
  word?: PlanWord;
  listen?: boolean;
}

/** A slot's target before any options are drawn: a word, or a sentence to build. */
type SlotPick =
  | { format: Exclude<SlotFormat, "build">; pool: UnitPool; word: PlanWord }
  | { format: "build"; pool: UnitPool; sentence: UnitPool["sentences"][number] };

interface PickContext {
  allWords: PlanWord[];
  usedWords: Set<string>;
  usedSentences: Set<string>;
  language: string;
  rng: Rng;
  hasWordClip: ComposeInput["hasWordClip"];
}

function pickWord(format: Exclude<SlotFormat, "build">, pool: UnitPool, context: PickContext): PlanWord | null {
  const { allWords, usedWords, language } = context;
  for (const word of shuffle(pool.words.filter((candidate) => !usedWords.has(candidate.key)), context.rng)) {
    if (format === "type") {
      if (!supportsTypedRecall(language) || Array.from(word.word).length > MAX_TYPED_CHARS) continue;
      // An English prompt that fits another word of the level too would be unfair to type from.
      const clash = allWords.some((other) => other.key !== word.key && meaningsOverlap(other.translation, word.translation) && normalizeForCompare(other.translation, "en") !== normalizeForCompare(word.translation, "en"));
      if (clash) continue;
    }
    if (format === "listen" && !context.hasWordClip({ text: word.word, romanization: word.romanization })) continue;
    usedWords.add(word.key);
    return word;
  }
  return null;
}

/** A sentence to build that shows none of the stage's other answers (if the unit has one; else any unused). */
function pickSentence(pool: UnitPool, reserved: PlanWord[], context: PickContext): UnitPool["sentences"][number] | null {
  const { language, usedSentences } = context;
  const candidates = shuffle(pool.sentences, context.rng).filter((entry) => !usedSentences.has(normalizeForCompare(entry.sentence.text, language)));
  const clean = candidates.find((entry) => !reserved.some((word) => containsPhrase(entry.sentence.text, word.word, language)));
  const chosen = clean ?? candidates[0] ?? null;
  if (chosen) usedSentences.add(normalizeForCompare(chosen.sentence.text, language));
  return chosen;
}

/**
 * Turns the picks into exercises. Wrong options and spare tiles never include another item's answer
 * word, so no item gives another away.
 */
function buildItem(pick: SlotPick, reservedKeys: Set<string>, reserved: PlanWord[], context: PickContext): Built | null {
  const { allWords, language, rng } = context;
  if (pick.format === "build") {
    const { sentence, vocabulary } = pick.sentence;
    const showsReserved = (text: string) => reserved.some((word) => containsPhrase(text, word.word, language));
    const others = pick.pool.sentences.filter((other) => other !== pick.sentence && !showsReserved(other.sentence.text)).map((other) => other.sentence);
    const spare = pick.pool.words.filter((word) => !reservedKeys.has(word.key));
    const tracked = sentenceWords({ text: sentence.text, words: sentence.words, tags: sentence.tags ?? null, language, vocabulary });
    const draft = sentenceExercise({ sentence, index: 0, others, words: tracked.words, untracked: tracked.untracked, blank: null, distractors: spare, language, rng });
    return draft && draft.kind === "build" ? { format: "build", unitId: pick.pool.unitId, step: { ...draft, id: "" } } : null;
  }

  const { word } = pick;
  const ref = { kind: "word" as const, key: word.key };
  const meanings = allWords.filter((other) => other.key === word.key || !reservedKeys.has(other.key)).map(asMeaning);
  let step: ChoiceStep | TypeStep | null = null;
  if (pick.format === "type") {
    const draft = typeStep(word);
    step = { ...draft, id: "", ref, accepted: Array.from(new Set([...draft.accepted, ...sameMeaningWords(word, allWords, language)])) };
  } else if (pick.format === "recall") {
    const draft = choiceToTarget({ item: asMeaning(word), pool: meanings, language, rng, ref, isReview: false, distractors: CHOICE_DISTRACTORS });
    step = draft && draft.options.length >= MIN_CHOICE_OPTIONS ? { ...draft, id: "", picture: null } : null;
  } else {
    const draft = choiceToEnglish({ item: asMeaning(word), pool: meanings, language, rng, ref, isReview: false, distractors: CHOICE_DISTRACTORS });
    step = draft && draft.options.length >= MIN_CHOICE_OPTIONS ? { ...draft, id: "" } : null;
  }
  return step ? { format: pick.format, unitId: pick.pool.unitId, step, word, listen: pick.format === "listen" } : null;
}

function stageStory(material: StoryMaterial, level: number, seed: number): StageStory {
  const { content } = material;
  return {
    storyId: material.storyId,
    unitId: material.unitId,
    title: content.title,
    setting: content.setting,
    speakers: content.speakers.map((speaker) => ({ ...speaker, voice: voiceForSpeaker(speaker.gender) })),
    lines: content.lines.map((line, index) => ({
      speaker: line.speaker,
      text: line.text,
      romanization: line.romanization,
      translation: line.translation,
      voice: voiceForSpeaker(content.speakers[line.speaker].gender),
      words: line.words,
      tags: line.tags,
      hasClip: Boolean(material.clips[index]),
    })),
    questions: buildStoryQuestionItems(content, seed),
    showText: storyTextShown(level),
  };
}

/**
 * The stage plan, or null when the material can't make a stage worth running (fewer than
 * MIN_STAGE_ITEMS items, or no story).
 */
export function composeStage(input: ComposeInput, startedAt: string): StagePlan | null {
  const { language, level, seed } = input;
  if (!input.story || input.units.length === 0) return null;
  const rng = createRng(seed);
  const pools = unitPools(input.units, language);
  const allWords = pools.flatMap((pool) => pool.words);
  const composition = COMPOSITION[supportsTypedRecall(language) ? "typed" : "untyped"];

  const slots = shuffle(
    (Object.entries(composition) as Array<[SlotFormat, number]>).flatMap(([format, count]) => Array.from({ length: count }, () => format)),
    rng
  );
  // Slots shared out evenly, units in a fresh order each round.
  const unitOrder = Array.from({ length: Math.ceil(slots.length / pools.length) }, () => shuffle(pools, rng)).flat();
  const perUnit = new Map(pools.map((pool) => [pool.unitId, 0]));
  const context: PickContext = { allWords, usedWords: new Set(), usedSentences: new Set(), language, rng, hasWordClip: input.hasWordClip };
  const candidatesFor = (index: number) => {
    const preferred = unitOrder[index];
    const rest = [...pools].sort((a, b) => (perUnit.get(a.unitId) ?? 0) - (perUnit.get(b.unitId) ?? 0)).filter((pool) => pool !== preferred);
    return [preferred, ...rest];
  };

  // Words first (so sentences can avoid showing them), then sentences; a slot a unit can't fill goes to
  // the unit with the fewest items, then to a substitute format.
  const picks: Array<SlotPick | null> = slots.map(() => null);
  const pickInto = (index: number, formats: SlotFormat[], allowBuild: boolean) => {
    for (const format of formats) {
      if (format === "build" && !allowBuild) return false;
      for (const pool of candidatesFor(index)) {
        if (format === "build") {
          const reserved = picks.flatMap((pick) => (pick && pick.format !== "build" ? [pick.word] : []));
          const sentence = pickSentence(pool, reserved, context);
          if (sentence) {
            picks[index] = { format, pool, sentence };
            perUnit.set(pool.unitId, (perUnit.get(pool.unitId) ?? 0) + 1);
            return true;
          }
        } else {
          const word = pickWord(format, pool, context);
          if (word) {
            picks[index] = { format, pool, word };
            perUnit.set(pool.unitId, (perUnit.get(pool.unitId) ?? 0) + 1);
            return true;
          }
        }
      }
    }
    return false;
  };
  slots.forEach((format, index) => {
    if (format !== "build") pickInto(index, [format, ...SUBSTITUTES[format]], false);
  });
  slots.forEach((format, index) => {
    if (format === "build" && !pickInto(index, ["build"], true)) pickInto(index, SUBSTITUTES.build, false);
  });

  const chosen = picks.filter((pick): pick is SlotPick => Boolean(pick));
  const reserved = chosen.flatMap((pick) => (pick.format !== "build" ? [pick.word] : []));
  const reservedKeys = new Set(reserved.map((word) => word.key));
  const built = chosen.map((pick) => buildItem(pick, reservedKeys, reserved, context)).filter((item): item is Built => Boolean(item));

  const story = stageStory(input.story, level, seed);
  const ordered = shuffle(built, rng);
  const items: TestItem[] = ordered.map((entry, index) => {
    const id = `i${index + 1}`;
    return {
      id,
      unitId: entry.unitId,
      skill: entry.format === "build" ? "sentences" : "words",
      format: entry.format,
      step: { ...entry.step, id },
      ...(entry.word
        ? { word: { word: entry.word.word, translation: entry.word.translation, romanization: entry.word.romanization, partOfSpeech: entry.word.partOfSpeech || null } }
        : {}),
      ...(entry.listen && entry.word ? { audio: { text: entry.word.word, romanization: entry.word.romanization } } : {}),
    };
  });
  story.questions.forEach((question) => {
    items.push({ id: `i${items.length + 1}`, unitId: story.unitId, skill: "story", format: "story", questionId: question.id });
  });

  if (items.length < MIN_STAGE_ITEMS || story.questions.length === 0) return null;
  return { level, seed, items, story, startedAt, answers: {}, result: null };
}

/** The chance that one item is answered right by guessing (an upper bound for sentence builds). */
export function itemGuessChance(item: TestItem, story: StageStory | null, language: string): number {
  if (item.format === "story") {
    const question = story?.questions.find((candidate) => candidate.id === item.questionId);
    return question && question.options.length > 0 ? 1 / question.options.length : 1;
  }
  const step = item.step;
  if (!step) return 1;
  if (step.kind === "type") return 0;
  if (step.kind === "build") {
    const solution = step.solutions[0] ?? [];
    return buildGuessChance({ tiles: step.tiles.map((tile) => normalizeForCompare(tile.text, language)), solutionLength: solution.length, solutions: step.solutions.length });
  }
  return step.options.length > 0 ? 1 / step.options.length : 1;
}

/** Probability that random answers pass this stage at `passMark`. */
export function stageGuessChance(stage: Pick<StagePlan, "items" | "story">, language: string, passMark: number): number {
  const chances = stage.items.map((item) => itemGuessChance(item, stage.story, language));
  return chanceOfAtLeast(chances, requiredCorrect(stage.items.length, passMark));
}
