import { describe, expect, it } from "vitest";
import { CHECKPOINT_UNITS, getCheckpointById, getCheckpointsForLevel, toPathCheckpoints } from "@/lib/checkpoints";
import { getUnitsForLevel } from "@/lib/curriculum";
import { applyEvidenceEvents, EMPTY_EVIDENCE, type EvidenceEvent, type WordEvidence } from "@/lib/knowledge/rules";
import { wordStrength, type WordStrength } from "@/lib/knowledge/strength";
import { isGradedStep, type LessonPlan } from "@/lib/lesson/types";
import { xpForPractice } from "@/lib/gamification";
import { buildCheckpointPlan, buildWorkoutPlan, pickCheckpointWords, workoutLadder, type PracticeTarget } from "../plan";

const DAY = 86_400_000;
const START = Date.parse("2026-11-01T09:00:00.000Z");
const day = (n: number) => new Date(START + n * DAY);

function evidence(...sessions: Array<[number, EvidenceEvent[]]>): WordEvidence {
  return sessions.reduce<WordEvidence>((current, [n, events]) => applyEvidenceEvents(current, events, day(n)), { ...EMPTY_EVIDENCE });
}
const recall = (correct = true): EvidenceEvent => ({ tier: "recall", correct });
const recognition = (correct = true): EvidenceEvent => ({ tier: "recognition", correct });

function target(index: number, strength: WordStrength, word = `Wort${index}`): PracticeTarget {
  return { id: `w${index}`, word, translation: `meaning ${index}`, romanization: null, partOfSpeech: "noun", recognized: strength >= 2, lemmaKey: word.toLowerCase(), status: "learning", strength };
}

/** The word each step is about, in order. */
const wordIds = (plan: LessonPlan) =>
  plan.steps.map((step) => (step.kind === "intro" ? step.word.key.slice(3) : isGradedStep(step) && step.ref.kind === "check" ? step.ref.vocabId : null));

describe("wordStrength", () => {
  it("climbs from new to solid with the evidence, and drops on a miss", () => {
    expect(wordStrength({ ...EMPTY_EVIDENCE }, day(0))).toBe(0);
    // Meeting a word inside sentences is not knowing it.
    expect(wordStrength(evidence([0, [{ tier: "context", correct: true }]]), day(0))).toBe(0);
    expect(wordStrength(evidence([0, [recognition()]]), day(0))).toBe(2);
    expect(wordStrength(evidence([0, [recognition(), recall()]]), day(0))).toBe(3);
    // Any number of right answers on one day is still one day.
    expect(wordStrength(evidence([0, [recall(), recall(), recall(), recall()]]), day(0))).toBe(3);
    expect(wordStrength(evidence([0, [recall()]], [2, [recall()]]), day(2))).toBe(4);
    expect(wordStrength(evidence([0, [recall()]], [2, [recall()]]), day(2), 30)).toBe(5);
    expect(wordStrength(evidence([0, [recall()]], [2, [recall()]], [5, [recall()]], [9, [recall()]]), day(9))).toBe(5);
    expect(wordStrength(evidence([0, [recall()]], [2, [recall()]], [3, [recognition(false)]]), day(3))).toBe(1);
    // A known word nobody has asked about for months is not called known.
    expect(wordStrength(evidence([0, [recall()]], [2, [recall()]]), day(120))).toBe(3);
  });
});

describe("a word workout", () => {
  it("starts each word at the rung its strength calls for, and never asks for typing in scripts it can't", () => {
    expect(workoutLadder(target(1, 0), "de")).toEqual({ intro: true, formats: ["meaning", "listen", "pick", "type"] });
    expect(workoutLadder(target(1, 2), "de")).toEqual({ intro: false, formats: ["listen", "pick", "type"] });
    expect(workoutLadder(target(1, 4), "de")).toEqual({ intro: false, formats: ["listen", "type"] });
    expect(workoutLadder(target(1, 0, "你好"), "zh")).toEqual({ intro: true, formats: ["meaning", "listen", "pick"] });
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])("asks about every word on every rung, with other words in between (seed %i)", (seed) => {
    const targets = [0, 0, 1, 2, 3, 4].map((strength, index) => target(index + 1, strength as WordStrength));
    const plan = buildWorkoutPlan({ sessionId: "s", language: "de", targets, pool: [], seed });
    const ids = wordIds(plan);
    expect(ids).not.toContain(null);
    expect(plan.steps.filter((step) => step.kind === "intro")).toHaveLength(3);
    for (const entry of targets) {
      const asked = plan.steps.filter((step) => isGradedStep(step) && step.ref.kind === "check" && step.ref.vocabId === entry.id);
      expect(asked).toHaveLength(workoutLadder(entry, "de").formats.length);
      // Typing it comes last.
      expect(asked[asked.length - 1].kind).toBe("type");
    }
    // A question never follows directly on the same word.
    plan.steps.forEach((step, index) => {
      if (index > 0 && isGradedStep(step)) expect(ids[index]).not.toBe(ids[index - 1]);
    });
    expect(new Set(plan.steps.map((step) => step.id)).size).toBe(plan.steps.length);
    expect(plan.maxRetries).toBe(2);
  });

  it("still works for a single word with nothing to choose from", () => {
    const plan = buildWorkoutPlan({ sessionId: "s", language: "de", targets: [target(1, 0)], pool: [], seed: 1 });
    expect(plan.steps.map((step) => step.kind)).toEqual(["intro", "type"]);
  });

  it("pays for at most fifteen answers", () => {
    expect(xpForPractice({ total: 24, correct: 24 })).toBe(xpForPractice({ total: 15, correct: 15 }));
    expect(xpForPractice({ total: 24, correct: 12 })).toBeLessThan(xpForPractice({ total: 24, correct: 24 }));
    expect(xpForPractice({ total: 10, correct: 7 })).toBe(7 * 2 + 3 + 5);
    expect(xpForPractice({ total: 0, correct: 0 })).toBe(0);
  });
});

describe("checkpoints", () => {
  it("cover every unit of levels one to eight, six at a time", () => {
    for (let level = 1; level <= 8; level += 1) {
      const checkpoints = getCheckpointsForLevel(level);
      expect(checkpoints).toHaveLength(2);
      expect(checkpoints.flatMap((checkpoint) => checkpoint.units.map((unit) => unit.id))).toEqual(getUnitsForLevel(level).map((unit) => unit.id));
    }
    expect(getCheckpointsForLevel(10)).toHaveLength(1);
    expect(getCheckpointById("l1-checkpoint-2")?.units).toHaveLength(CHECKPOINT_UNITS);
    expect(getCheckpointById("nope")).toBeNull();
  });

  it("unlock when their own six units are passed, and are passed at 80%", () => {
    const units = getUnitsForLevel(1).map((unit) => unit.id);
    const [first, second] = toPathCheckpoints(1, units.slice(0, 7), new Map([["l1-checkpoint-1", 79]]));
    expect(first).toMatchObject({ unlocked: true, unitsLeft: 0, bestPercent: 79, passed: false, afterUnitId: units[5] });
    expect(second).toMatchObject({ unlocked: false, unitsLeft: 5, bestPercent: null, passed: false, afterUnitId: units[11] });
    expect(toPathCheckpoints(1, units, new Map([["l1-checkpoint-1", 80]]))[0].passed).toBe(true);
  });

  it("take an even share of words from each unit", () => {
    const words = Array.from({ length: 6 }, (_, unit) => Array.from({ length: unit === 0 ? 1 : 9 }, (_, index) => ({ id: `${unit}-${index}`, unitId: `u${unit}` }))).flat();
    const picked = pickCheckpointWords(words, 3);
    expect(picked).toHaveLength(14);
    const perUnit = [0, 1, 2, 3, 4, 5].map((unit) => picked.filter((word) => word.unitId === `u${unit}`).length);
    expect(perUnit[0]).toBe(1);
    for (const count of perUnit.slice(1)) expect(count).toBeGreaterThanOrEqual(2);
    expect(new Set(picked.map((word) => word.id)).size).toBe(14);
  });

  it("ask about each word once, in mixed formats, without second tries", () => {
    const targets = Array.from({ length: 14 }, (_, index) => target(index + 1, 3));
    const plan = buildCheckpointPlan({ sessionId: "s", language: "de", title: "Checkpoint 1", targets, sentences: [], pool: [], seed: 5 });
    expect(new Set(wordIds(plan)).size).toBe(14);
    expect(plan.steps).toHaveLength(14);
    expect(new Set(plan.steps.map((step) => step.kind))).toEqual(new Set(["type", "listen", "choice"]));
    expect(plan.maxRetries).toBe(0);
    // Chinese has no typing, so it becomes picking the word.
    const zh = buildCheckpointPlan({ sessionId: "s", language: "zh", title: "Checkpoint 1", targets, sentences: [], pool: [], seed: 5 });
    expect(zh.steps).toHaveLength(14);
    expect(zh.steps.some((step) => step.kind === "type")).toBe(false);
  });
});
