import { describe, expect, it } from "vitest";
import { getUnitsForLevel } from "@/lib/curriculum";
import { normalizeForCompare } from "@/lib/lesson/text";
import type { LessonAnswer } from "@/lib/lesson/types";
import { COMPOSITION, composeStage, itemGuessChance, MIN_CHOICE_OPTIONS, stageGuessChance, type ComposeInput } from "../compose";
import { stageEvidence } from "../evidence";
import { answerFits, gradeStage, stagePosition, stageReport, toPublicItem, toPublicStory } from "../grading";
import {
  arrangements,
  buildGuessChance,
  canStartSitting,
  chanceOfAtLeast,
  cooldownCutoff,
  cooldownDaysFromEnv,
  landingLevel,
  nextSittingAt,
  passMarkFromEnv,
  requiredCorrect,
  manualLevelChange,
  stageLevels,
  stagePassed,
  xpForSitting,
} from "../rules";
import type { StagePlan, TestAnswer, TestItem } from "../types";
import { levelMaterial, storyFor, testUnits } from "./fixtures";

const T = "2026-12-01T10:00:00.000Z";

function input(language: "de" | "zh", seed: number, overrides: Partial<ComposeInput> = {}): ComposeInput {
  const story = storyFor(language);
  return {
    language,
    level: 3,
    seed,
    units: levelMaterial(language, 3),
    story: { storyId: "s1", unitId: getUnitsForLevel(3)[2].id, content: story, clips: story.lines.map(() => true) },
    hasWordClip: () => true,
    ...overrides,
  };
}

function stage(language: "de" | "zh", seed = 7, overrides: Partial<ComposeInput> = {}): StagePlan {
  const plan = composeStage(input(language, seed, overrides), T);
  if (!plan) throw new Error("no stage");
  return plan;
}

/** The right answer to an item, from the server-side plan. */
function rightAnswer(item: TestItem, plan: StagePlan, language: string): TestAnswer {
  if (item.format === "story") {
    const question = plan.story!.questions.find((candidate) => candidate.id === item.questionId)!;
    return { type: "story", optionId: question.correctOptionId };
  }
  const step = item.step!;
  if (step.kind === "type") return { type: "type", text: step.answer };
  if (step.kind === "build") {
    const remaining = [...step.tiles];
    return { type: "build", tileIds: step.solutions[0].map((norm) => remaining.splice(remaining.findIndex((tile) => normalizeForCompare(tile.text, language) === norm), 1)[0].id) };
  }
  return { type: "choice", optionId: step.answerId };
}

function wrongAnswer(item: TestItem): TestAnswer {
  if (item.format === "story") return { type: "story", optionId: "zz" };
  const step = item.step!;
  if (step.kind === "type") return { type: "type", text: "xyzzy" };
  if (step.kind === "build") return { type: "build", tileIds: [...step.tiles].reverse().map((tile) => tile.id) };
  return { type: "choice", optionId: step.options.find((option) => option.id !== step.answerId)!.id };
}

function answerAll(plan: StagePlan, language: string, wrongCount: number, skip = false): StagePlan {
  const answers: Record<string, TestAnswer> = {};
  plan.items.forEach((item, index) => {
    answers[item.id] = index < wrongCount ? (skip ? null : wrongAnswer(item)) : rightAnswer(item, plan, language);
  });
  return { ...plan, answers };
}

describe("rules", () => {
  it("rounds the pass mark up, and needs everything when it is 100%", () => {
    expect(requiredCorrect(16)).toBe(14);
    expect(requiredCorrect(17)).toBe(15);
    expect(requiredCorrect(20)).toBe(17);
    expect(requiredCorrect(14)).toBe(12);
    expect(requiredCorrect(10, 1)).toBe(10);
    expect(requiredCorrect(0)).toBe(1);
    expect(stagePassed(14, 16)).toBe(true);
    expect(stagePassed(13, 16)).toBe(false);
    expect(stagePassed(17, 20)).toBe(true);
    expect(stagePassed(0, 0)).toBe(false);
  });

  it("reads the pass mark and cooldown from the environment, ignoring unsafe values", () => {
    expect(passMarkFromEnv({})).toBe(0.85);
    expect(passMarkFromEnv({ LEVEL_TEST_PASS_MARK: "90" })).toBe(0.9);
    expect(passMarkFromEnv({ LEVEL_TEST_PASS_MARK: "0.8" })).toBe(0.8);
    expect(passMarkFromEnv({ LEVEL_TEST_PASS_MARK: "30" })).toBe(0.85);
    expect(passMarkFromEnv({ LEVEL_TEST_PASS_MARK: "abc" })).toBe(0.85);
    expect(cooldownDaysFromEnv({})).toBe(7);
    expect(cooldownDaysFromEnv({ LEVEL_TEST_COOLDOWN_DAYS: "0" })).toBe(0);
    expect(cooldownDaysFromEnv({ LEVEL_TEST_COOLDOWN_DAYS: "3" })).toBe(3);
    expect(cooldownDaysFromEnv({ LEVEL_TEST_COOLDOWN_DAYS: "-2" })).toBe(7);
  });

  it("lands one level above each stage passed in a row, never below the start", () => {
    expect(landingLevel(3, [])).toBe(3);
    expect(landingLevel(3, [{ level: 3, passed: false }])).toBe(3);
    expect(landingLevel(3, [{ level: 3, passed: true }])).toBe(4);
    expect(landingLevel(3, [{ level: 3, passed: true }, { level: 4, passed: false }])).toBe(4);
    expect(landingLevel(3, [{ level: 3, passed: true }, { level: 4, passed: true }, { level: 5, passed: false }])).toBe(5);
    expect(landingLevel(3, [{ level: 3, passed: true }, { level: 4, passed: true }, { level: 5, passed: true }])).toBe(6);
    // A stage out of sequence (or after a fail) counts for nothing.
    expect(landingLevel(3, [{ level: 3, passed: false }, { level: 4, passed: true }])).toBe(3);
    expect(landingLevel(3, [{ level: 5, passed: true }])).toBe(3);
    expect(landingLevel(9, [{ level: 9, passed: true }])).toBe(10);
    expect(stageLevels(8)).toEqual([8, 9]);
    expect(stageLevels(10)).toEqual([]);
  });

  it("allows one sitting per rolling cooldown window", () => {
    const start = "2026-12-01T10:00:00.000Z";
    expect(canStartSitting(null, new Date(start))).toBe(true);
    expect(nextSittingAt(start)?.toISOString()).toBe("2026-12-08T10:00:00.000Z");
    expect(canStartSitting(start, new Date("2026-12-08T09:59:59.999Z"))).toBe(false);
    expect(canStartSitting(start, new Date("2026-12-08T10:00:00.000Z"))).toBe(true);
    expect(canStartSitting(start, new Date("2026-12-02T10:00:00.000Z"), 1)).toBe(true);
    expect(canStartSitting(start, new Date(start), 0)).toBe(true);
    expect(cooldownCutoff(new Date("2026-12-08T10:00:00.000Z"))).toBe(start);
  });

  it("lets a learner move down or stay, but never up without the test", () => {
    expect(manualLevelChange(4, 2)).toBe("lower");
    expect(manualLevelChange(4, 4)).toBe("same");
    expect(manualLevelChange(4, 5)).toBe("needs_test");
    expect(manualLevelChange(1, 10)).toBe("needs_test");
    expect(manualLevelChange(10, 1)).toBe("lower");
  });

  it("pays modest, bounded XP per sitting", () => {
    expect(xpForSitting(0)).toBe(10);
    expect(xpForSitting(1)).toBe(20);
    expect(xpForSitting(3)).toBe(40);
    expect(xpForSitting(9)).toBe(40);
    expect(xpForSitting(-1)).toBe(10);
  });

  it("computes the chance of passing by luck exactly", () => {
    // Binomial(4, 1/2): P(X ≥ 3) = 5/16.
    expect(chanceOfAtLeast([0.5, 0.5, 0.5, 0.5], 3)).toBeCloseTo(5 / 16, 12);
    expect(chanceOfAtLeast([0.25, 0.25], 0)).toBe(1);
    expect(chanceOfAtLeast([0.25, 0.25], 3)).toBe(0);
    expect(chanceOfAtLeast([0, 0, 1], 1)).toBe(1);
    expect(arrangements(6, 4)).toBe(360);
    expect(buildGuessChance({ tiles: ["a", "b", "c", "d", "e", "f"], solutionLength: 4, solutions: 1 })).toBeCloseTo(1 / 360, 12);
    // Two tiles that read the same double the chance.
    expect(buildGuessChance({ tiles: ["a", "a", "c", "d", "e", "f"], solutionLength: 4, solutions: 1 })).toBeCloseTo(2 / 360, 12);
  });
});

describe("stage composition", () => {
  it.each(["de", "zh"] as const)("%s: twelve word and sentence items, two per unit, then the whole story", (language) => {
    const plan = stage(language);
    const wordItems = plan.items.filter((item) => item.format !== "story");
    expect(wordItems).toHaveLength(12);
    const counts: Record<string, number> = {};
    for (const item of wordItems) counts[item.format] = (counts[item.format] ?? 0) + 1;
    const expected = COMPOSITION[language === "de" ? "typed" : "untyped"];
    for (const [format, count] of Object.entries(expected)) expect(counts[format] ?? 0).toBe(count);
    for (const unit of testUnits(3)) expect(wordItems.filter((item) => item.unitId === unit.id)).toHaveLength(2);
    const storyItems = plan.items.filter((item) => item.format === "story");
    expect(storyItems).toHaveLength(plan.story!.questions.length);
    expect(plan.items.slice(-storyItems.length).every((item) => item.format === "story")).toBe(true);
    expect(plan.items.map((item) => item.id)).toEqual(plan.items.map((_, index) => `i${index + 1}`));
    // No word is asked twice, word choices have enough options, builds have at least four words.
    const words = wordItems.filter((item) => item.word).map((item) => item.word!.word);
    expect(new Set(words).size).toBe(words.length);
    for (const item of wordItems) {
      if (item.step?.kind === "choice") expect(item.step.options.length).toBeGreaterThanOrEqual(MIN_CHOICE_OPTIONS);
      if (item.step?.kind === "build") expect(item.step.solutions[0].length).toBeGreaterThanOrEqual(4);
    }
    if (language === "zh") expect(wordItems.some((item) => item.format === "type")).toBe(false);
  });

  it.each(["de", "zh"] as const)("%s: no item shows another item's answer word among its options or tiles", (language) => {
    for (let seed = 1; seed <= 60; seed += 1) {
      const plan = stage(language, seed);
      const answers = plan.items.flatMap((item) => (item.word ? [item.word.word] : []));
      for (const item of plan.items) {
        const step = item.step;
        const shown = step?.kind === "build" ? step.tiles.map((tile) => tile.text) : step?.kind === "choice" ? step.options.map((option) => option.text) : [];
        for (const word of answers) if (word !== item.word?.word) expect(shown).not.toContain(word);
      }
    }
  });

  it("is reproducible from its seed, and two seeds give different sittings", () => {
    expect(stage("de", 11)).toEqual(stage("de", 11));
    const a = stage("de", 11).items.map((item) => item.word?.word ?? item.step?.kind ?? item.questionId);
    const b = stage("de", 12).items.map((item) => item.word?.word ?? item.step?.kind ?? item.questionId);
    expect(a).not.toEqual(b);
  });

  it("uses listening only for words whose clip is stored, and falls back to meaning questions", () => {
    const plan = stage("de", 5, { hasWordClip: () => false });
    expect(plan.items.some((item) => item.format === "listen")).toBe(false);
    expect(plan.items.filter((item) => item.format === "meaning")).toHaveLength(3);
    const listening = stage("de", 5).items.filter((item) => item.format === "listen");
    expect(listening).toHaveLength(2);
    expect(listening.every((item) => item.audio && item.audio.text === item.word?.word)).toBe(true);
  });

  it("needs a story and enough material", () => {
    expect(composeStage(input("de", 1, { story: null }), T)).toBeNull();
    expect(composeStage(input("de", 1, { units: [] }), T)).toBeNull();
    // A unit with too little in it leaves its slots to the others; the stage stays full.
    expect(composeStage(input("de", 1, { units: levelMaterial("de", 3).slice(0, 2) }), T)?.items.filter((item) => item.format !== "story")).toHaveLength(12);
  });

  it("shows the story's text up to level 4 and only audio above", () => {
    expect(stage("de", 3, { level: 4 }).story!.showText).toBe(true);
    expect(stage("de", 3, { level: 5 }).story!.showText).toBe(false);
  });
});

describe("guessing", () => {
  it("makes passing by luck negligible for both item mixes", () => {
    for (const language of ["de", "zh"] as const) {
      let worst = 0;
      for (let seed = 1; seed <= 40; seed += 1) {
        const plan = stage(language, seed);
        worst = Math.max(worst, stageGuessChance(plan, language, 0.85));
      }
      // Typed answers can't be guessed: a German stage can't be passed by luck at all.
      if (language === "de") expect(worst).toBe(0);
      else expect(worst).toBeLessThan(1e-12);
    }
  });

  it("rates each item by its options", () => {
    const plan = stage("zh", 9);
    for (const item of plan.items) {
      const chance = itemGuessChance(item, plan.story, "zh");
      if (item.format === "build") expect(chance).toBeLessThanOrEqual(1 / 360);
      else expect(chance).toBeLessThanOrEqual(1 / 3);
    }
  });
});

describe("grading", () => {
  it.each(["de", "zh"] as const)("%s: all right passes, two wrong passes, three wrong fails, skips count as wrong", (language) => {
    const plan = stage(language, 21);
    const total = plan.items.length;
    const needed = requiredCorrect(total);
    expect(gradeStage(answerAll(plan, language, 0), language, 0.85)).toMatchObject({ correct: total, passed: true, required: needed });
    const allowed = total - needed;
    expect(gradeStage(answerAll(plan, language, allowed), language, 0.85)).toMatchObject({ correct: needed, passed: true });
    expect(gradeStage(answerAll(plan, language, allowed + 1), language, 0.85)).toMatchObject({ correct: needed - 1, passed: false });
    expect(gradeStage(answerAll(plan, language, allowed + 1, true), language, 0.85)).toMatchObject({ correct: needed - 1, passed: false });
    // Nothing answered (a timed-out stage) is a fail.
    expect(gradeStage(plan, language, 0.85, { timedOut: true })).toMatchObject({ correct: 0, passed: false, timedOut: true });
  });

  it("accepts a typed answer with a small slip, as lessons do", () => {
    const plan = stage("de", 4);
    const typed = plan.items.find((item) => item.format === "type")!;
    const step = typed.step!;
    if (step.kind !== "type") throw new Error("not typed");
    const answers = { ...answerAll(plan, "de", 0).answers, [typed.id]: { type: "type" as const, text: step.answer.toLowerCase() } };
    const result = gradeStage({ ...plan, answers }, "de", 0.85);
    expect(result.outcomes.find((outcome) => outcome.itemId === typed.id)?.correct).toBe(true);
  });

  it("reports by skill and unit, with what was missed", () => {
    const plan = answerAll(stage("de", 8), "de", 3);
    const result = gradeStage(plan, "de", 0.85);
    const report = stageReport(plan, result);
    expect(report.bySkill.words.total + report.bySkill.sentences.total + report.bySkill.story.total).toBe(plan.items.length);
    expect(report.byUnit.reduce((sum, unit) => sum + unit.total, 0)).toBe(plan.items.length);
    expect(report.missed).toHaveLength(3);
    expect(report.missed.every((entry) => entry.expected.length > 0)).toBe(true);
    expect(report).toMatchObject({ level: 3, cefr: "A2", passed: false });
  });

  it("keeps track of the position: answers go strictly in order", () => {
    const plan = stage("de", 2);
    expect(stagePosition(plan)).toBe(0);
    expect(stagePosition({ ...plan, answers: { i1: null, i2: null } })).toBe(2);
    expect(stagePosition(answerAll(plan, "de", 0))).toBe(plan.items.length);
  });

  it("accepts only answers shaped for the item", () => {
    const plan = stage("de", 2);
    const byFormat = (format: string) => plan.items.find((item) => item.format === format)!;
    expect(answerFits(byFormat("type"), { type: "type", text: "Hund" })).toBe(true);
    expect(answerFits(byFormat("type"), { type: "choice", optionId: "o1" })).toBe(false);
    expect(answerFits(byFormat("build"), { type: "build", tileIds: ["t1", "t2"] })).toBe(true);
    expect(answerFits(byFormat("recall"), { type: "choice", optionId: "o1" })).toBe(true);
    expect(answerFits(byFormat("listen"), { type: "choice", optionId: "o1", variant: "fallback" })).toBe(false);
    expect(answerFits(byFormat("story"), { type: "story", optionId: "a" })).toBe(true);
    expect(answerFits(byFormat("story"), null)).toBe(true);
    expect(answerFits(byFormat("story"), "a")).toBe(false);
  });
});

describe("what a client sees", () => {
  it.each(["de", "zh"] as const)("%s: prompts and options only, never an answer key", (language) => {
    const plan = stage(language, 31, { level: 6 });
    const forbidden = ["answerId", "solutions", "accepted", "correctOptionId", "evidence", "answer\"", "sentence", "ref", "explanation", "words", "audio\""];
    for (const item of plan.items) {
      const shown = toPublicItem(item, plan, "sit-1");
      expect(shown).not.toBeNull();
      const json = JSON.stringify(shown);
      for (const key of forbidden) expect(json).not.toContain(`"${key.replace(/"$/, "")}"`);
      if (item.format === "type" && item.step?.kind === "type") expect(json).not.toContain(item.step.answer);
      if (item.format === "listen") {
        expect(json).not.toContain(item.audio!.text);
        expect(json).toContain("/api/level-test/sittings/sit-1/audio?item=");
      }
    }
    // Above level 4 the story is heard, not read: no line text in the payload.
    const story = toPublicStory(plan, "sit-1")!;
    expect(story.showText).toBe(false);
    for (const [index, line] of story.lines.entries()) {
      expect(line.text).toBe("");
      expect(JSON.stringify(story)).not.toContain(plan.story!.lines[index].text);
    }
  });

  it("shows a story line's text when it has no clip to play", () => {
    const material = input("de", 3, { level: 6 });
    const clips = material.story!.content.lines.map((_, index) => index !== 0);
    const plan = stage("de", 3, { level: 6, story: { ...material.story!, clips } });
    const story = toPublicStory(plan, "sit-1")!;
    expect(story.lines[0]).toMatchObject({ text: plan.story!.lines[0].text, audioUrl: null });
    expect(story.lines[1].text).toBe("");
  });
});

describe("evidence", () => {
  it("credits right answers at their tier and misses only on words the learner already has", () => {
    const plan = answerAll(stage("de", 13), "de", 4);
    const result = gradeStage(plan, "de", 0.85);
    const drafts = stageEvidence(plan, result, "de");
    const correct = new Map(result.outcomes.map((outcome) => [outcome.itemId, outcome.correct]));
    for (const item of plan.items.filter((candidate) => candidate.word)) {
      const draft = drafts.find((candidate) => candidate.target.by === "lemma" && candidate.target.lemma === item.word!.word && candidate.tier !== "context");
      expect(draft).toBeDefined();
      expect(draft!.tier).toBe(item.format === "type" || item.format === "recall" ? "recall" : "recognition");
      expect(draft!.correct).toBe(correct.get(item.id));
      if (draft!.target.by === "lemma") expect(draft!.target.create).toBe(correct.get(item.id));
    }
    // A wrong build credits nothing; story context only for words already known.
    expect(drafts.filter((draft) => draft.tier === "context").every((draft) => draft.correct)).toBe(true);
    const storyDrafts = drafts.filter((draft) => draft.tier === "context" && draft.target.by === "lemma" && draft.target.create === false);
    expect(storyDrafts.length).toBeGreaterThan(0);
  });
});

describe("answers", () => {
  it("never accepts a lesson answer for a story question or the reverse", () => {
    const plan = stage("de", 2);
    const storyItem = plan.items.find((item) => item.format === "story")!;
    const answer: LessonAnswer = { type: "choice", optionId: "a" };
    expect(answerFits(storyItem, answer)).toBe(false);
  });
});
