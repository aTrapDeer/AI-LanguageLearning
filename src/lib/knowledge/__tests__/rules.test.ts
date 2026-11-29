import { describe, expect, it } from "vitest";
import {
  applyEvidence,
  applyEvidenceEvents,
  classifyChange,
  EMPTY_EVIDENCE,
  evidenceStatus,
  hasOpenMiss,
  isFading,
  knowledgeStatus,
  needsWork,
  practicePriority,
  sanitizeEvidence,
  STRONG_SPACING_HOURS,
  type EvidenceEvent,
  type WordEvidence,
} from "../rules";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const T0 = new Date("2026-11-01T09:00:00.000Z");
const at = (ms: number) => new Date(T0.getTime() + ms);

const recall = (correct = true): EvidenceEvent => ({ tier: "recall", correct });
const recognition = (correct = true): EvidenceEvent => ({ tier: "recognition", correct });
const context = (correct = true): EvidenceEvent => ({ tier: "context", correct });

function steps(...entries: Array<[number, EvidenceEvent]>): WordEvidence {
  return entries.reduce<WordEvidence>((evidence, [ms, event]) => applyEvidence(evidence, event, at(ms)), { ...EMPTY_EVIDENCE });
}

describe("knowledge status", () => {
  it("never leaves unverified on sentence context alone, however much there is", () => {
    const evidence = applyEvidenceEvents(EMPTY_EVIDENCE, Array.from({ length: 30 }, () => context()), T0);
    expect(evidence.contextCorrect).toBe(30);
    expect(evidenceStatus(evidence)).toBe("unverified");
    expect(knowledgeStatus(evidence, T0)).toBe("unverified");
  });

  it("is learning after a first answer on its own, right or wrong", () => {
    expect(knowledgeStatus(steps([0, recognition()]), T0)).toBe("learning");
    expect(knowledgeStatus(steps([0, recognition(false)]), T0)).toBe("learning");
    expect(knowledgeStatus(steps([0, recall()]), T0)).toBe("learning");
  });

  it("needs correct recall on two separately spaced occasions to be known", () => {
    // Recognition never makes a word known.
    const recognised = steps([0, recognition()], [2 * DAY, recognition()], [4 * DAY, recognition()]);
    expect(evidenceStatus(recognised)).toBe("learning");

    // Many recalls in one sitting are one occasion.
    const crammed = steps([0, recall()], [10 * 60 * 1000, recall()], [2 * HOUR, recall()]);
    expect(crammed.strongDays).toBe(1);
    expect(evidenceStatus(crammed)).toBe("learning");

    // Just short of the spacing still counts once; past it, twice.
    const tooSoon = steps([0, recall()], [(STRONG_SPACING_HOURS - 1) * HOUR, recall()]);
    expect(evidenceStatus(tooSoon)).toBe("learning");
    const spaced = steps([0, recall()], [STRONG_SPACING_HOURS * HOUR, recall()]);
    expect(spaced.strongDays).toBe(2);
    expect(evidenceStatus(spaced)).toBe("known");
  });

  it("revokes a freshly known word after a miss until it is recalled again on a later day", () => {
    const known = steps([0, recall()], [DAY, recall()]);
    expect(evidenceStatus(known)).toBe("known");

    const missed = applyEvidence(known, recognition(false), at(DAY + HOUR));
    expect(missed.strongDays).toBe(1);
    expect(evidenceStatus(missed)).toBe("learning");
    expect(hasOpenMiss(missed)).toBe(true);

    // Right again the same day: the miss is resolved but the spacing clock restarted.
    const sameDay = applyEvidence(missed, recall(), at(DAY + 2 * HOUR));
    expect(sameDay.strongDays).toBe(1);
    expect(evidenceStatus(sameDay)).toBe("learning");

    const nextDay = applyEvidence(sameDay, recall(), at(2 * DAY + 2 * HOUR));
    expect(nextDay.strongDays).toBe(2);
    expect(evidenceStatus(nextDay)).toBe("known");
  });

  it("forgives a slip on a long-established word once it is answered right again", () => {
    const established = steps([0, recall()], [DAY, recall()], [3 * DAY, recall()], [7 * DAY, recall()], [14 * DAY, recall()]);
    expect(established.strongDays).toBe(5);
    const slipped = applyEvidence(established, recall(false), at(20 * DAY));
    expect(evidenceStatus(slipped)).toBe("learning");
    const recovered = applyEvidence(slipped, recall(), at(20 * DAY + 5 * 60 * 1000));
    expect(recovered.strongDays).toBe(4);
    expect(evidenceStatus(recovered)).toBe("known");
  });

  it("does not let a wrong sentence (context) answer revoke anything", () => {
    const known = steps([0, recall()], [DAY, recall()]);
    const afterContextMiss = applyEvidence(known, context(false), at(DAY + HOUR));
    expect(afterContextMiss.contextWrong).toBe(1);
    expect(evidenceStatus(afterContextMiss)).toBe("known");
  });

  it("fades a known word that has not been confirmed for long, and one recall restores it", () => {
    const known = steps([0, recall()], [DAY, recall()]);
    expect(knowledgeStatus(known, at(40 * DAY))).toBe("known");
    expect(knowledgeStatus(known, at(70 * DAY))).toBe("learning");
    expect(isFading(known, at(70 * DAY))).toBe(true);
    // A long review interval keeps it fresh for longer.
    expect(knowledgeStatus(known, at(70 * DAY), 45)).toBe("known");
    const restored = applyEvidence(known, recall(), at(70 * DAY));
    expect(knowledgeStatus(restored, at(70 * DAY))).toBe("known");
  });

  it("sanitises stored values", () => {
    expect(sanitizeEvidence({ recallCorrect: -3, strongDays: Number.NaN, lastRecallAt: "nonsense" })).toEqual(EMPTY_EVIDENCE);
    expect(sanitizeEvidence(null)).toEqual(EMPTY_EVIDENCE);
  });
});

describe("needs work and priority", () => {
  it("flags unverified words, open misses and faded words, not words progressing normally", () => {
    expect(needsWork(steps([0, context()]), T0)).toBe(true);
    expect(needsWork(steps([0, recognition()]), T0)).toBe(false);
    expect(needsWork(steps([0, recognition(false)]), T0)).toBe(true);
    expect(needsWork(steps([0, recognition(false)], [HOUR, recall()]), T0)).toBe(false);
    const known = steps([0, recall()], [DAY, recall()]);
    expect(needsWork(known, at(2 * DAY))).toBe(false);
    expect(needsWork(known, at(90 * DAY))).toBe(true);
  });

  it("orders unverified first, then open misses, then faded, then learning; fresh known last", () => {
    const now = at(90 * DAY);
    const unverified = practicePriority(steps([0, context()]), now);
    const missed = practicePriority(steps([0, recognition(false)]), now);
    const faded = practicePriority(steps([0, recall()], [DAY, recall()]), now);
    const learning = practicePriority(steps([0, recognition()]), now);
    const fresh = practicePriority(steps([88 * DAY, recall()], [89 * DAY + HOUR, recall()]), now);
    expect(unverified).toBeGreaterThan(missed);
    expect(missed).toBeGreaterThan(faded);
    expect(faded).toBeGreaterThan(learning);
    expect(fresh).toBe(0);
  });
});

describe("classifyChange", () => {
  it("names verified, strengthened, needs work and seen", () => {
    expect(classifyChange({ before: "unverified", after: "learning", events: [recognition()] })).toBe("verified");
    expect(classifyChange({ before: "learning", after: "known", events: [recall()] })).toBe("verified");
    expect(classifyChange({ before: "learning", after: "learning", events: [recognition()] })).toBe("strengthened");
    expect(classifyChange({ before: "learning", after: "learning", events: [recognition(), recall(false)] })).toBe("needs_work");
    expect(classifyChange({ before: "unverified", after: "unverified", events: [context()] })).toBe("seen");
    expect(classifyChange({ before: "learning", after: "learning", events: [context(false)] })).toBe("seen");
  });
});
