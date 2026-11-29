import type { GradeResult, GradedStep, LessonAnswer, LessonPlan, PlanWord } from "@/lib/lesson/types";
import type { EvidenceDraft, EvidenceTarget } from "./evidence";
import { sentenceWords, type SentenceWord } from "./lemma";
import type { EvidenceTier } from "./rules";

/**
 * Which words an exercise answer is evidence about, and how strong. Pure; the server runs it on answers
 * it has re-graded itself, so a client cannot credit words by posting anything but answers.
 *
 *   intro card                          — nothing (not a question)
 *   meaning choice, word → English      — recognition
 *   choice, English → word              — recall for a word met before (review word, quick check);
 *                                         recognition for a word introduced moments ago in this lesson
 *   listening                           — recognition
 *   matching pairs                      — recognition for every pair; a mix-up is a miss for both words
 *   typing the word                     — recall (an accent slip or one typo is still correct)
 *   fill the blank, correct             — context for every word of the sentence
 *   fill the blank, wrong               — a recognition miss for the blanked word, a context miss for the
 *                                         word chosen instead; nothing for the rest of the sentence
 *   build the sentence, correct         — context for every word of the sentence
 *   build the sentence, wrong           — nothing (one misplaced tile says nothing about each word)
 *
 * Glue words, names and numbers are never in a sentence's words, so they never get evidence.
 */

function lemmaTarget(word: SentenceWord, create = true): EvidenceTarget {
  if (word.vocabId) return { by: "id", vocabId: word.vocabId };
  return { by: "lemma", lemma: word.lemma, gloss: word.gloss, romanization: word.romanization, partOfSpeech: word.partOfSpeech, create };
}

function planWordTarget(word: PlanWord): EvidenceTarget {
  return { by: "lemma", lemma: word.word, gloss: word.translation, romanization: word.romanization, partOfSpeech: word.partOfSpeech || null };
}

function sentenceEvidence(step: Extract<GradedStep, { kind: "fill" | "build" }>, plan: Pick<LessonPlan, "newWords" | "language">) {
  if (step.words) return { words: step.words, untracked: step.untracked ?? [] };
  // Plans from before word tracking: the lesson's own words that appear in the sentence.
  return sentenceWords({ text: step.sentence.text, tags: null, language: plan.language, vocabulary: plan.newWords.map((word) => ({ ...word, partOfSpeech: word.partOfSpeech || null })) });
}

function contextDrafts(evidence: { words: SentenceWord[]; untracked: string[] }, correct: boolean): EvidenceDraft[] {
  return [
    ...evidence.words.map((word): EvidenceDraft => ({ target: lemmaTarget(word), tier: "context", correct })),
    ...evidence.untracked.map((token): EvidenceDraft => ({ target: { by: "token", token }, tier: "context", correct })),
  ];
}

export function attributeStep(params: {
  plan: Pick<LessonPlan, "newWords" | "language">;
  step: GradedStep;
  answer: LessonAnswer | null | undefined;
  result: GradeResult;
}): EvidenceDraft[] {
  const { plan, step, answer, result } = params;
  const wordsByKey = new Map(plan.newWords.map((word) => [word.key, word]));
  const correct = result.correct;

  // Questions about one word: what the ref names, and how strong this kind of question is.
  const single = (tier: EvidenceTier): EvidenceDraft[] => {
    const ref = step.ref;
    if (ref.kind === "word") {
      const word = wordsByKey.get(ref.key);
      return word ? [{ target: planWordTarget(word), tier, correct }] : [];
    }
    if (ref.kind === "review") return [{ target: { by: "id", vocabId: ref.vocabId }, tier, correct }];
    if (ref.kind === "check") return [{ target: { by: "id", vocabId: ref.vocabId }, tier, correct, scheduled: true }];
    return [];
  };
  // A word introduced in this very lesson was on screen moments ago: picking it is only recognition.
  const introducedHere = step.ref.kind === "word";

  switch (step.kind) {
    case "choice":
      return single(step.direction === "toTarget" && !introducedHere ? "recall" : "recognition");
    case "listen":
      return single("recognition");
    case "type":
      return single("recall");
    case "match": {
      if (!correct && !(result.mixups && result.mixups.length > 0)) return [];
      const byPair = new Map(step.pairs.map((pair) => [pair.id, pair]));
      const missed = new Set((result.mixups ?? []).flatMap(([targetId, englishId]) => [targetId, englishId]));
      return step.pairs.flatMap((pair): EvidenceDraft[] => {
        const word = (pair.key ? wordsByKey.get(pair.key) : undefined) ?? plan.newWords.find((candidate) => candidate.word === pair.target.text);
        if (!word || !byPair.has(pair.id)) return [];
        return [{ target: planWordTarget(word), tier: "recognition", correct: !missed.has(pair.id) }];
      });
    }
    case "fill": {
      const evidence = sentenceEvidence(step, plan);
      if (correct) return contextDrafts(evidence, true);
      const blank = step.blankWord ?? (step.ref.kind === "word" ? (() => {
        const word = wordsByKey.get(step.ref.key);
        return word ? { lemma: word.word, gloss: word.translation, romanization: word.romanization, partOfSpeech: word.partOfSpeech || null } : undefined;
      })() : undefined);
      const drafts: EvidenceDraft[] = blank ? [{ target: lemmaTarget(blank), tier: "recognition", correct: false }] : [];
      const chosenId = answer?.type === "choice" ? answer.optionId : null;
      const chosen = chosenId && chosenId !== step.answerId ? step.optionWords?.[chosenId] : undefined;
      if (chosen) drafts.push({ target: lemmaTarget(chosen, false), tier: "context", correct: false });
      return drafts;
    }
    case "build":
      return correct ? contextDrafts(sentenceEvidence(step, plan), true) : [];
    default:
      return [];
  }
}

/** Every graded step's evidence for a whole session, in order. */
export function attributeSession(params: {
  plan: Pick<LessonPlan, "newWords" | "language">;
  outcomes: Array<{ step: GradedStep; answer: LessonAnswer | null | undefined; result: GradeResult }>;
}): EvidenceDraft[] {
  return params.outcomes.flatMap((outcome) => attributeStep({ plan: params.plan, ...outcome }));
}
