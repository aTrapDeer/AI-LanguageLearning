import { lemmaKey, sentenceWords, type SentenceWord, type VocabularyRef } from "@/lib/knowledge/lemma";
import type { KnowledgeStatus } from "@/lib/knowledge/rules";
import type { WordStrength } from "@/lib/knowledge/strength";
import { canTypeWord, quickCheckStep, sentenceExercise, wordQuestionStep, type WordQuestionFormat } from "@/lib/lesson/builder";
import type { LessonSentence } from "@/lib/lesson/content";
import { createRng, shuffle, type Rng } from "@/lib/lesson/rng";
import { normalizeForCompare, tokenizeSentence } from "@/lib/lesson/text";
import type { CheckWordInput, LessonPlan, LessonStep, PlanWord } from "@/lib/lesson/types";
import type { PracticeSentence } from "@/lib/db/practice";

/**
 * Smart practice sessions, built from the learner's weakest words. Pure.
 *
 * A session has up to MAX_TARGETS target words — unverified ones first, then the weakest — and for each a
 * quick check, plus up to MAX_SENTENCES stored sentences that use several targets together (fill the
 * blank or build the sentence). Sentences are chosen to cover the targets while their other words are
 * ones the learner already knows, so the target words carry the difficulty.
 */

export const MAX_TARGETS = 5;
/** With no sentences, more words can be checked in the same few minutes. */
export const MAX_CHECK_ONLY_TARGETS = 8;
export const MAX_SENTENCES = 6;
const MAX_SENTENCES_PER_TARGET = 2;
/** Missed items come back once. */
export const PRACTICE_MAX_RETRIES = 1;

export interface PracticeTarget extends CheckWordInput {
  lemmaKey: string;
  status: KnowledgeStatus;
  strength: WordStrength;
  example?: string | null;
  exampleTranslation?: string | null;
  /** Concept key of the word's picture and where to load it, when it has one. */
  picture?: { key: string; url: string | null } | null;
}

function asVocabulary(targets: PracticeTarget[]): VocabularyRef[] {
  return targets.map((target) => ({ word: target.word, translation: target.translation, romanization: target.romanization, partOfSpeech: target.partOfSpeech, vocabId: target.id }));
}

export interface ScoredSentence {
  sentence: PracticeSentence;
  targets: string[];
  score: number;
}

/**
 * Scores each sentence for these targets: each target it uses counts most; each other content word the
 * learner knows helps a little, one they have not been tested on costs a little, one they have never
 * met costs more; long sentences cost a little.
 */
export function scoreSentences(params: {
  sentences: PracticeSentence[];
  targetKeys: string[];
  statusByKey: Map<string, KnowledgeStatus>;
  language: string;
}): ScoredSentence[] {
  const targetSet = new Set(params.targetKeys);
  return params.sentences
    .map((sentence) => {
      const targets = sentence.lemmaKeys.filter((key) => targetSet.has(key));
      const others = sentence.lemmaKeys.filter((key) => !targetSet.has(key));
      const support = others.reduce((sum, key) => {
        const status = params.statusByKey.get(key);
        return sum + (status === "known" ? 2 : status === "learning" ? 1 : status === "unverified" ? -1 : -3);
      }, 0);
      const length = tokenizeSentence(sentence.text, params.language, sentence.words).length;
      return { sentence, targets, score: targets.length * 10 + support - Math.max(0, length - 8) };
    })
    .filter((entry) => entry.targets.length > 0);
}

/** Greedy cover: best sentences first, each target in at most two sentences, preferring uncovered targets. */
export function selectSentences(scored: ScoredSentence[], max = MAX_SENTENCES): ScoredSentence[] {
  const uses = new Map<string, number>();
  const chosen: ScoredSentence[] = [];
  const remaining = [...scored];
  while (chosen.length < max && remaining.length > 0) {
    let best = -1;
    let bestValue = -Infinity;
    remaining.forEach((entry, index) => {
      const fresh = entry.targets.filter((key) => (uses.get(key) ?? 0) === 0).length;
      const usable = entry.targets.filter((key) => (uses.get(key) ?? 0) < MAX_SENTENCES_PER_TARGET).length;
      if (usable === 0) return;
      const value = entry.score + fresh * 15;
      if (value > bestValue) {
        bestValue = value;
        best = index;
      }
    });
    if (best === -1) break;
    const [entry] = remaining.splice(best, 1);
    chosen.push(entry);
    for (const key of entry.targets) uses.set(key, (uses.get(key) ?? 0) + 1);
  }
  return chosen;
}

/** Target keys no chosen sentence uses. */
export function uncoveredTargets(targetKeys: string[], chosen: ScoredSentence[]): string[] {
  const covered = new Set(chosen.flatMap((entry) => entry.targets));
  return targetKeys.filter((key) => !covered.has(key));
}

/** A word as a fill-the-blank option, without a leading article (the blank holds just the word). */
function optionWord(word: CheckWordInput, language: string): PlanWord {
  const bare = word.word.split(" ");
  const display = bare.length > 1 && lemmaKey(word.word, language) === normalizeForCompare(bare.slice(1).join(" "), language) ? bare.slice(1).join(" ") : word.word;
  return {
    key: `id:${word.id}`,
    word: display,
    translation: word.translation,
    romanization: word.romanization,
    partOfSpeech: word.partOfSpeech ?? "",
    alternatives: [],
    example: null,
    exampleTranslation: null,
    exampleRomanization: null,
  };
}

function toLessonSentence(sentence: PracticeSentence): LessonSentence {
  return { text: sentence.text, translation: sentence.translation, romanization: sentence.romanization, words: sentence.words, focusWord: null, alternatives: [], tags: sentence.tags };
}

type StepDraft = Omit<LessonStep, "id">;

/** Fill-the-blank and build exercises for these sentences, blanking a target where one fits. */
function sentenceSteps(params: { targets: PracticeTarget[]; sentences: PracticeSentence[]; pool: CheckWordInput[]; language: string; rng: Rng }): StepDraft[] {
  const { language, rng } = params;
  const vocabulary = asVocabulary(params.targets);
  const targetByKey = new Map(params.targets.map((target) => [target.lemmaKey, target]));
  const lessonSentences = params.sentences.map(toLessonSentence);
  return lessonSentences
    .map((sentence, index) => {
      const found = sentenceWords({ text: sentence.text, words: sentence.words, tags: sentence.tags ?? null, language, vocabulary });
      const tokens = tokenizeSentence(sentence.text, language, sentence.words);
      // Blank a target that appears in its dictionary form, so the options can all be dictionary forms.
      let blank: { word: PlanWord; target: SentenceWord } | null = null;
      for (const token of tokens) {
        const target = targetByKey.get(lemmaKey(token.core, language));
        if (target && tokens.filter((other) => other.norm === token.norm).length === 1) {
          const word = found.words.find((candidate) => candidate.vocabId === target.id);
          if (word) blank = { word: { ...optionWord(target, language), word: token.core }, target: word };
          break;
        }
      }
      const blankTarget = blank ? targetByKey.get(lemmaKey(blank.word.word, language)) : null;
      const distractors = params.pool
        .filter((word) => word.id !== blankTarget?.id && (!blankTarget?.partOfSpeech || !word.partOfSpeech || word.partOfSpeech === blankTarget.partOfSpeech))
        .map((word) => optionWord(word, language));
      return sentenceExercise({
        sentence,
        index,
        others: lessonSentences.filter((_, other) => other !== index),
        words: found.words,
        untracked: found.untracked,
        blank,
        distractors: shuffle(distractors, rng).slice(0, 12),
        language,
        rng,
      });
    })
    .filter((step): step is NonNullable<typeof step> => Boolean(step));
}

function toPlan(params: { sessionId: string; language: string; title: string; drafts: StepDraft[]; maxRetries: number }): LessonPlan {
  return {
    version: 1,
    lessonId: params.sessionId,
    unitId: "practice",
    language: params.language,
    title: params.title,
    steps: params.drafts.map((draft, index) => ({ ...draft, id: `p${index + 1}-${draft.kind}` }) as LessonStep),
    newWords: [],
    reviewWords: [],
    tip: null,
    culture: null,
    maxRetries: params.maxRetries,
  };
}

export function buildPracticePlan(params: {
  sessionId: string;
  language: string;
  targets: PracticeTarget[];
  sentences: PracticeSentence[];
  /** The learner's other words: wrong options for checks and blanks. */
  pool: CheckWordInput[];
  seed: number;
}): LessonPlan {
  const { language } = params;
  const rng = createRng(params.seed);
  const checkPool = [...params.targets, ...params.pool];
  const checks = params.targets
    .map((target) => quickCheckStep({ word: target, pool: checkPool, language, rng }))
    .filter((step): step is NonNullable<typeof step> => Boolean(step));
  const sentences = sentenceSteps({ ...params, rng });

  const drafts: StepDraft[] = [];
  for (let index = 0; index < Math.max(checks.length, sentences.length); index += 1) {
    if (index < checks.length) drafts.push(checks[index]);
    if (index < sentences.length) drafts.push(sentences[index]);
  }
  return toPlan({ sessionId: params.sessionId, language, title: "Smart practice", drafts, maxRetries: PRACTICE_MAX_RETRIES });
}

/** Words in one workout when the learner has not picked them, and the most they can pick. */
export const WORKOUT_WORDS = 6;
export const MAX_WORKOUT_WORDS = 10;
export const WORKOUT_MAX_RETRIES = 2;
/** New words shown before their first questions: few enough to hold in mind. */
const WORKOUT_BATCH = 3;

/**
 * The questions one word gets in a workout, easiest first. A new or shaky word is shown again and climbs
 * from its meaning to producing it; a word already recognised or recalled starts further up.
 */
export function workoutLadder(target: Pick<PracticeTarget, "word" | "strength">, language: string): { intro: boolean; formats: WordQuestionFormat[] } {
  const produce: WordQuestionFormat[] = canTypeWord(target.word, language) ? ["pick", "type"] : ["pick"];
  if (target.strength <= 1) return { intro: true, formats: ["meaning", "listen", ...produce] };
  if (target.strength === 2) return { intro: false, formats: ["listen", ...produce] };
  return { intro: false, formats: ["listen", produce[produce.length - 1]] };
}

function introDraft(target: PracticeTarget): StepDraft {
  const word: PlanWord = {
    key: `id:${target.id}`,
    word: target.word,
    translation: target.translation,
    romanization: target.romanization,
    partOfSpeech: target.partOfSpeech ?? "",
    alternatives: [],
    example: target.example ?? null,
    exampleTranslation: target.exampleTranslation ?? null,
    exampleRomanization: null,
    picture: target.picture ? { key: target.picture.key, description: target.translation, url: target.picture.url } : null,
  };
  return { kind: "intro", graded: false, word, again: true } as StepDraft;
}

/**
 * A word workout: every word climbs its ladder, one rung per round, with the other words in between so
 * each question has to be remembered rather than echoed.
 */
export function buildWorkoutPlan(params: { sessionId: string; language: string; targets: PracticeTarget[]; pool: CheckWordInput[]; seed: number }): LessonPlan {
  const { language, targets } = params;
  const rng = createRng(params.seed);
  const pool = [...targets, ...params.pool];
  const ladders = targets.map((target) => {
    const ladder = workoutLadder(target, language);
    const questions = ladder.formats
      .map((format) => wordQuestionStep({ word: target, pool, format, language, rng }))
      .filter((step): step is NonNullable<typeof step> => Boolean(step));
    return { target, intro: ladder.intro, questions };
  });

  const drafts: StepDraft[] = [];
  const lastWord = () => {
    const last = drafts[drafts.length - 1] as { ref?: { vocabId?: string }; word?: { key: string } } | undefined;
    return last?.ref?.vocabId ?? last?.word?.key.slice(3) ?? null;
  };
  /** One question per word, never the word that was on screen a moment ago if there is another. */
  const ask = (group: typeof ladders, round: number) => {
    let order = shuffle(group.filter((ladder) => ladder.questions[round]), rng);
    if (order.length > 1 && order[0].target.id === lastWord()) order = [...order.slice(1), order[0]];
    for (const ladder of order) drafts.push(ladder.questions[round]);
  };

  // First round in small groups, so a new word is asked about soon after it is shown.
  for (let start = 0; start < ladders.length; start += WORKOUT_BATCH) {
    const group = ladders.slice(start, start + WORKOUT_BATCH);
    for (const ladder of group) if (ladder.intro && ladder.questions.length > 0) drafts.push(introDraft(ladder.target));
    ask(group, 0);
  }
  const rounds = Math.max(0, ...ladders.map((ladder) => ladder.questions.length));
  for (let round = 1; round < rounds; round += 1) ask(ladders, round);

  return toPlan({ sessionId: params.sessionId, language, title: "Word workout", drafts, maxRetries: WORKOUT_MAX_RETRIES });
}

export const CHECKPOINT_WORDS = 14;
export const CHECKPOINT_SENTENCES = 4;
/** Fewer of the units' words than this and there is nothing worth scoring. */
export const CHECKPOINT_MIN_WORDS = 8;

/** Words for a checkpoint: an even, random share from each of its units. */
export function pickCheckpointWords<T extends { unitId: string | null }>(words: T[], seed: number, max = CHECKPOINT_WORDS): T[] {
  const rng = createRng(seed);
  const byUnit = new Map<string, T[]>();
  for (const word of shuffle(words, rng)) byUnit.set(word.unitId ?? "", [...(byUnit.get(word.unitId ?? "") ?? []), word]);
  const lists = shuffle(Array.from(byUnit.values()), rng);
  const picked: T[] = [];
  for (let round = 0; picked.length < max && lists.some((list) => list.length > round); round += 1) {
    for (const list of lists) if (list.length > round && picked.length < max) picked.push(list[round]);
  }
  return picked;
}

/** A checkpoint: one question per word, in mixed formats, with a few sentences among them. No second tries. */
export function buildCheckpointPlan(params: {
  sessionId: string;
  language: string;
  title: string;
  targets: PracticeTarget[];
  sentences: PracticeSentence[];
  pool: CheckWordInput[];
  seed: number;
}): LessonPlan {
  const { language } = params;
  const rng = createRng(params.seed);
  const pool = [...params.targets, ...params.pool];
  const mix: WordQuestionFormat[] = ["type", "listen", "pick", "type", "meaning"];
  const words = shuffle(params.targets, rng)
    .map((target, index) => {
      const wanted = mix[index % mix.length];
      const formats: WordQuestionFormat[] = [wanted, "pick", "meaning"];
      for (const format of formats) {
        const step = wordQuestionStep({ word: target, pool, format, language, rng });
        if (step) return step;
      }
      return null;
    })
    .filter((step): step is NonNullable<typeof step> => Boolean(step));
  const sentences = sentenceSteps({ ...params, rng });
  const drafts: StepDraft[] = [];
  const every = sentences.length > 0 ? Math.max(1, Math.floor(words.length / sentences.length)) : 0;
  words.forEach((step, index) => {
    drafts.push(step);
    if (every > 0 && (index + 1) % every === 0) drafts.push(...sentences.splice(0, 1));
  });
  drafts.push(...sentences);
  return toPlan({ sessionId: params.sessionId, language, title: params.title, drafts, maxRetries: 0 });
}
