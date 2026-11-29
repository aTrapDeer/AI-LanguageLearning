import type { EvidenceTier, KnowledgeChange, KnowledgeStatus } from "./rules";

/** What one answer says about one word, before it is matched to the learner's rows. Client-safe. */

export type EvidenceTarget =
  /** A particular row of the learner's (review words, solo checks, practice targets). */
  | { by: "id"; vocabId: string }
  /**
   * A dictionary form. `create` (default true): a word the learner does not have yet is added as a
   * context-only word with this gloss; false: only an existing word is credited.
   */
  | { by: "lemma"; lemma: string; gloss: string; romanization: string | null; partOfSpeech: string | null; create?: boolean }
  /** A token whose dictionary form is not known: credited only when it is already one of the learner's words. */
  | { by: "token"; token: string };

export interface EvidenceDraft {
  target: EvidenceTarget;
  tier: EvidenceTier;
  correct: boolean;
  /**
   * A stand-alone question about the word (a solo check): a context-only word joins the review deck,
   * and the answer moves the word's review schedule like a review grade would.
   */
  scheduled?: boolean;
}

/** How a session changed one word, for summaries. */
export interface WordChangeSummary {
  id: string;
  word: string;
  translation: string;
  romanization: string | null;
  before: KnowledgeStatus;
  after: KnowledgeStatus;
  change: KnowledgeChange;
}

export interface KnowledgeSessionSummary {
  /** Became known, or an unverified word answered correctly on its own. */
  verified: WordChangeSummary[];
  /** Correct answers on their own, no status jump. */
  strengthened: WordChangeSummary[];
  /** Missed at least once. */
  needsWork: WordChangeSummary[];
  /** Words only met inside sentences this time (still to be checked). */
  seenInContext: number;
}

export function summarizeChanges(changes: WordChangeSummary[]): KnowledgeSessionSummary {
  return {
    verified: changes.filter((change) => change.change === "verified"),
    strengthened: changes.filter((change) => change.change === "strengthened"),
    needsWork: changes.filter((change) => change.change === "needs_work"),
    seenInContext: changes.filter((change) => change.change === "seen" && change.after === "unverified").length,
  };
}

export const EMPTY_KNOWLEDGE_SUMMARY: KnowledgeSessionSummary = Object.freeze({ verified: [], strengthened: [], needsWork: [], seenInContext: 0 }) as KnowledgeSessionSummary;
