import { lemmaKey, sentenceWords, type SentenceWord, type VocabularyRef } from "@/lib/knowledge/lemma";
import type { KnowledgeStatus } from "@/lib/knowledge/rules";
import { quickCheckStep, sentenceExercise } from "@/lib/lesson/builder";
import type { LessonSentence } from "@/lib/lesson/content";
import { createRng, shuffle } from "@/lib/lesson/rng";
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

  const vocabulary = asVocabulary(params.targets);
  const targetByKey = new Map(params.targets.map((target) => [target.lemmaKey, target]));
  const lessonSentences = params.sentences.map(toLessonSentence);
  const sentenceSteps = lessonSentences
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

  const drafts: Array<Omit<LessonStep, "id">> = [];
  for (let index = 0; index < Math.max(checks.length, sentenceSteps.length); index += 1) {
    if (index < checks.length) drafts.push(checks[index]);
    if (index < sentenceSteps.length) drafts.push(sentenceSteps[index]);
  }
  const steps = drafts.map((draft, index) => ({ ...draft, id: `p${index + 1}-${draft.kind}` }) as LessonStep);

  return {
    version: 1,
    lessonId: params.sessionId,
    unitId: "practice",
    language,
    title: "Smart practice",
    steps,
    newWords: [],
    reviewWords: [],
    tip: null,
    culture: null,
    maxRetries: PRACTICE_MAX_RETRIES,
  };
}
