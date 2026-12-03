import type { EvidenceDraft, EvidenceTarget } from "@/lib/knowledge/evidence";
import { sentenceWords } from "@/lib/knowledge/lemma";
import type { EvidenceTier } from "@/lib/knowledge/rules";
import type { StagePlan, StageResult, TestItem } from "./types";

/**
 * What a finished stage says about the learner's words. Pure; same tiers as lessons
 * (knowledge/attribution.ts), with one difference that comes from the test's purpose:
 *
 *   typed word, "how do you say" (correct)   recall: a stand-alone answer with nothing on screen to copy
 *   "what does it mean", listening (correct) recognition
 *   sentence build (correct)                 context for every word of the sentence
 *   story question (correct)                 context for the answering lines' words the learner already has
 *   wrong or skipped                         a miss at the same tier, but only for words the learner
 *                                            already has (an item from a level above theirs that they
 *                                            couldn't answer says nothing worth a new word); a wrong
 *                                            sentence build or story answer credits nothing either way
 *
 * Correct answers on words the learner never met add them as tracked words (they just proved them),
 * outside the review deck, as lessons do for sentence words.
 */

function wordTarget(item: TestItem, create: boolean): EvidenceTarget | null {
  const word = item.word;
  if (!word) return null;
  return { by: "lemma", lemma: word.word, gloss: word.translation, romanization: word.romanization, partOfSpeech: word.partOfSpeech, create };
}

function tierFor(item: TestItem): EvidenceTier | null {
  switch (item.format) {
    case "type":
    case "recall":
      return "recall";
    case "meaning":
    case "listen":
      return "recognition";
    default:
      return null;
  }
}

export function stageEvidence(stage: StagePlan, result: StageResult, language: string): EvidenceDraft[] {
  const correctById = new Map(result.outcomes.map((outcome) => [outcome.itemId, outcome.correct]));
  const drafts: EvidenceDraft[] = [];
  const storyLines = new Set<number>();

  for (const item of stage.items) {
    const correct = correctById.get(item.id) ?? false;
    const tier = tierFor(item);
    if (tier) {
      const target = wordTarget(item, correct);
      if (target) drafts.push({ target, tier, correct });
      continue;
    }
    if (!correct) continue;
    if (item.format === "build" && item.step?.kind === "build") {
      for (const word of item.step.words ?? []) {
        drafts.push({ target: word.vocabId ? { by: "id", vocabId: word.vocabId } : { by: "lemma", lemma: word.lemma, gloss: word.gloss, romanization: word.romanization, partOfSpeech: word.partOfSpeech }, tier: "context", correct: true });
      }
      for (const token of item.step.untracked ?? []) drafts.push({ target: { by: "token", token }, tier: "context", correct: true });
    } else if (item.format === "story") {
      const question = stage.story?.questions.find((candidate) => candidate.id === item.questionId);
      for (const index of question?.evidence ?? []) storyLines.add(index);
    }
  }

  const seen = new Set<string>();
  for (const index of storyLines) {
    const line = stage.story?.lines[index];
    if (!line) continue;
    const { words, untracked } = sentenceWords({ text: line.text, words: line.words, tags: line.tags, language, vocabulary: [] });
    for (const word of words) {
      if (seen.has(`l:${word.lemma}`)) continue;
      seen.add(`l:${word.lemma}`);
      drafts.push({ target: { by: "lemma", lemma: word.lemma, gloss: word.gloss, romanization: word.romanization, partOfSpeech: word.partOfSpeech, create: false }, tier: "context", correct: true });
    }
    for (const token of untracked) {
      if (seen.has(`t:${token}`)) continue;
      seen.add(`t:${token}`);
      drafts.push({ target: { by: "token", token }, tier: "context", correct: true });
    }
  }
  return drafts;
}
