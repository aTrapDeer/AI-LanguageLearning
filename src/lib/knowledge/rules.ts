/**
 * What the app believes a learner knows about one word, from the evidence their answers gave.
 * Pure and client-safe: the database stores the counters and timestamps; everything here derives
 * the status from them.
 *
 * Evidence comes in three strengths:
 *   - context: the word was part of a sentence the learner built or filled in correctly. Weak — the
 *     sentence's grammar, the other words and elimination can carry the answer.
 *   - recognition: the learner picked the word's meaning (from choices, by ear, or in matching pairs).
 *   - recall: the learner produced or picked the word itself from its meaning, with no sentence around
 *     it, or typed it.
 *
 * Status:
 *   - unverified: no recognition or recall answer yet — the word was only met inside sentences (or added
 *     but never tested). Context evidence alone never moves a word out of here.
 *   - known: correct recall counted on at least KNOWN_MIN_STRONG_DAYS separate occasions, each at least
 *     STRONG_SPACING_HOURS after the previous one (so "different days" by the server clock); the most
 *     recent recognition/recall answer was not a miss; and the latest correct recall is recent enough
 *     (KNOWN_FRESH_DAYS, or twice the review interval for words the review schedule has pushed far out).
 *   - learning: everything in between.
 *
 * A miss (wrong recognition or recall) takes one counted day away and restarts the spacing clock, so a
 * word known on exactly two days has to be proved again on a later day, while a long-established word
 * that slips once is known again as soon as it is answered correctly. A word that is not confirmed for a
 * long time fades back to learning (without losing its history) until one correct recall restores it.
 */

export const KNOWLEDGE_STATUSES = ["unverified", "learning", "known"] as const;
export type KnowledgeStatus = (typeof KNOWLEDGE_STATUSES)[number];

export type EvidenceTier = "context" | "recognition" | "recall";

export const KNOWN_MIN_STRONG_DAYS = 2;
/** Two correct recalls closer together than this are one occasion. */
export const STRONG_SPACING_HOURS = 20;
/** A known word needs a correct recall within this many days (or within twice its review interval). */
export const KNOWN_FRESH_DAYS = 60;
export const FRESH_INTERVAL_MULTIPLIER = 2;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export interface WordEvidence {
  contextCorrect: number;
  contextWrong: number;
  recognitionCorrect: number;
  recognitionWrong: number;
  recallCorrect: number;
  recallWrong: number;
  /** Separately spaced occasions with a correct recall, less one per later miss. */
  strongDays: number;
  /** When the spacing clock last started: the last counted recall or the last miss (ISO). */
  strongAt: string | null;
  /** Latest correct recall (ISO). */
  lastRecallAt: string | null;
  /** Latest wrong recognition or recall answer (ISO). */
  lastMissAt: string | null;
  /** Latest evidence of any kind (ISO). */
  lastSeenAt: string | null;
}

export const EMPTY_EVIDENCE: Readonly<WordEvidence> = Object.freeze({
  contextCorrect: 0,
  contextWrong: 0,
  recognitionCorrect: 0,
  recognitionWrong: 0,
  recallCorrect: 0,
  recallWrong: 0,
  strongDays: 0,
  strongAt: null,
  lastRecallAt: null,
  lastMissAt: null,
  lastSeenAt: null,
});

export interface EvidenceEvent {
  tier: EvidenceTier;
  correct: boolean;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function time(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

export function sanitizeEvidence(value: Partial<WordEvidence> | null | undefined): WordEvidence {
  return {
    contextCorrect: count(value?.contextCorrect),
    contextWrong: count(value?.contextWrong),
    recognitionCorrect: count(value?.recognitionCorrect),
    recognitionWrong: count(value?.recognitionWrong),
    recallCorrect: count(value?.recallCorrect),
    recallWrong: count(value?.recallWrong),
    strongDays: count(value?.strongDays),
    strongAt: time(value?.strongAt) === null ? null : value!.strongAt!,
    lastRecallAt: time(value?.lastRecallAt) === null ? null : value!.lastRecallAt!,
    lastMissAt: time(value?.lastMissAt) === null ? null : value!.lastMissAt!,
    lastSeenAt: time(value?.lastSeenAt) === null ? null : value!.lastSeenAt!,
  };
}

/** Adds one answer's evidence. Does not mutate `evidence`. */
export function applyEvidence(evidence: Partial<WordEvidence> | null | undefined, event: EvidenceEvent, now: Date): WordEvidence {
  const next = sanitizeEvidence(evidence);
  const at = now.toISOString();
  next.lastSeenAt = at;

  if (event.tier === "context") {
    if (event.correct) next.contextCorrect += 1;
    else next.contextWrong += 1;
    return next;
  }

  if (!event.correct) {
    if (event.tier === "recognition") next.recognitionWrong += 1;
    else next.recallWrong += 1;
    next.strongDays = Math.max(0, next.strongDays - 1);
    next.lastMissAt = at;
    next.strongAt = at;
    return next;
  }

  if (event.tier === "recognition") {
    next.recognitionCorrect += 1;
    return next;
  }

  next.recallCorrect += 1;
  next.lastRecallAt = at;
  const clock = time(next.strongAt);
  if (clock === null || now.getTime() - clock >= STRONG_SPACING_HOURS * HOUR_MS) {
    next.strongDays += 1;
    next.strongAt = at;
  }
  return next;
}

export function applyEvidenceEvents(evidence: Partial<WordEvidence> | null | undefined, events: EvidenceEvent[], now: Date): WordEvidence {
  return events.reduce<WordEvidence>((current, event) => applyEvidence(current, event, now), sanitizeEvidence(evidence));
}

/** Any recognition or recall answer, right or wrong: the word has been measured on its own. */
export function isMeasured(evidence: WordEvidence): boolean {
  return evidence.recognitionCorrect + evidence.recognitionWrong + evidence.recallCorrect + evidence.recallWrong > 0;
}

/** Whether the latest miss has been answered correctly since (or there was none). */
function missResolved(evidence: WordEvidence): boolean {
  const miss = time(evidence.lastMissAt);
  const recall = time(evidence.lastRecallAt);
  return miss === null || (recall !== null && recall > miss);
}

/** The status from evidence alone, without fading. This is what the database stores. */
export function evidenceStatus(evidence: WordEvidence): KnowledgeStatus {
  if (!isMeasured(evidence)) return "unverified";
  if (evidence.strongDays >= KNOWN_MIN_STRONG_DAYS && evidence.lastRecallAt && missResolved(evidence)) return "known";
  return "learning";
}

/** How long a known word stays known without being recalled again. */
export function freshnessDays(intervalDays: number): number {
  const interval = Number.isFinite(intervalDays) && intervalDays > 0 ? intervalDays : 0;
  return Math.max(KNOWN_FRESH_DAYS, interval * FRESH_INTERVAL_MULTIPLIER);
}

export function isFresh(evidence: WordEvidence, now: Date, intervalDays = 0): boolean {
  const recall = time(evidence.lastRecallAt);
  return recall !== null && now.getTime() - recall <= freshnessDays(intervalDays) * DAY_MS;
}

/** The status the learner sees: evidence status, with a known word that has not been confirmed lately shown as learning. */
export function knowledgeStatus(evidence: WordEvidence, now: Date, intervalDays = 0): KnowledgeStatus {
  const status = evidenceStatus(evidence);
  return status === "known" && !isFresh(evidence, now, intervalDays) ? "learning" : status;
}

/** Known by evidence but not confirmed within the freshness window. */
export function isFading(evidence: WordEvidence, now: Date, intervalDays = 0): boolean {
  return evidenceStatus(evidence) === "known" && !isFresh(evidence, now, intervalDays);
}

/** A miss that has not been answered correctly since. */
export function hasOpenMiss(evidence: WordEvidence): boolean {
  return evidence.lastMissAt !== null && !missResolved(evidence);
}

/**
 * Words that need work: unverified ones (to be measured), learning ones with an unresolved miss, and
 * known ones that have faded.
 */
export function needsWork(evidence: WordEvidence, now: Date, intervalDays = 0): boolean {
  const status = evidenceStatus(evidence);
  if (status === "unverified") return true;
  if (status === "known") return !isFresh(evidence, now, intervalDays);
  return hasOpenMiss(evidence);
}

/**
 * Order for picking words to check or practise: higher first. Unverified words first, then words with
 * open misses (more misses first), then faded words, then learning words furthest from known.
 */
export function practicePriority(evidence: WordEvidence, now: Date, intervalDays = 0, lapses = 0): number {
  const status = evidenceStatus(evidence);
  const misses = evidence.recognitionWrong + evidence.recallWrong + evidence.contextWrong;
  if (status === "unverified") return 400 + Math.min(50, evidence.contextCorrect + evidence.contextWrong * 3);
  if (hasOpenMiss(evidence)) return 300 + Math.min(80, misses * 5 + lapses * 5);
  if (status === "known") return isFresh(evidence, now, intervalDays) ? 0 : 200;
  return 100 + Math.max(0, 40 - evidence.strongDays * 15) + Math.min(30, misses * 3 + lapses * 5);
}

/** Before → after, for end-of-session summaries. */
export type KnowledgeChange = "verified" | "strengthened" | "needs_work" | "seen";

/**
 * How one session changed a word: `verified` when it became known or an unverified word was answered
 * correctly on its own; `needs_work` when any recognition/recall answer (or the blank of a sentence)
 * was missed; `strengthened` when it got correct non-context evidence; `seen` for context only.
 */
export function classifyChange(params: {
  before: KnowledgeStatus;
  after: KnowledgeStatus;
  events: EvidenceEvent[];
}): KnowledgeChange {
  const { before, after, events } = params;
  const missed = events.some((event) => !event.correct && event.tier !== "context");
  if (missed) return "needs_work";
  const solo = events.some((event) => event.correct && event.tier !== "context");
  if (after === "known" && before !== "known") return "verified";
  if (before === "unverified" && solo) return "verified";
  if (solo) return "strengthened";
  return "seen";
}
