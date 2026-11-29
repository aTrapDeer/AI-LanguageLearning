import { describe, expect, it } from "vitest";
import { buildLessonPlan, quickCheckStep } from "@/lib/lesson/builder";
import { validateLessonContent } from "@/lib/lesson/content";
import { gradeStep } from "@/lib/lesson/grader";
import { createRng } from "@/lib/lesson/rng";
import { getStarterContent, STARTER_UNIT_ID } from "@/lib/lesson/starter-content";
import { normalizeForCompare } from "@/lib/lesson/text";
import type { BuildStep, ChoiceStep, CheckWordInput, FillStep, GradedStep, LessonAnswer, LessonPlan, MatchStep } from "@/lib/lesson/types";
import { attributeStep } from "../attribution";
import type { EvidenceDraft } from "../evidence";

function plan(language: string, extra: Partial<Parameters<typeof buildLessonPlan>[1]> = {}): LessonPlan {
  const validation = validateLessonContent(getStarterContent(language, STARTER_UNIT_ID), language);
  if (!validation.ok) throw new Error(validation.errors.join("; "));
  return buildLessonPlan(validation.content, { language, lessonId: "l1", unitId: STARTER_UNIT_ID, seed: 7, ...extra });
}

function correctAnswer(step: GradedStep, language: string): LessonAnswer {
  switch (step.kind) {
    case "choice":
    case "fill":
    case "listen":
      return { type: "choice", optionId: step.answerId };
    case "match":
      return { type: "match", attempts: step.pairs.map((pair) => [pair.id, pair.id] as [string, string]) };
    case "build": {
      const remaining = [...step.tiles];
      return { type: "build", tileIds: step.solutions[0].map((norm) => remaining.splice(remaining.findIndex((tile) => normalizeForCompare(tile.text, language) === norm), 1)[0].id) };
    }
    case "type":
      return { type: "type", text: step.answer };
  }
}

function evidence(p: LessonPlan, step: GradedStep, answer: LessonAnswer) {
  return attributeStep({ plan: p, step, answer, result: gradeStep(step, answer, p.language) });
}

const label = (draft: EvidenceDraft) =>
  `${draft.target.by === "lemma" ? draft.target.lemma : draft.target.by === "id" ? `#${draft.target.vocabId}` : `~${draft.target.token}`}:${draft.tier}:${draft.correct ? "+" : "-"}${draft.scheduled ? ":s" : ""}`;

const find = <T extends GradedStep["kind"]>(p: LessonPlan, kind: T, predicate: (step: Extract<GradedStep, { kind: T }>) => boolean = () => true) =>
  p.steps.find((step): step is Extract<GradedStep, { kind: T }> => step.kind === kind && predicate(step as Extract<GradedStep, { kind: T }>))!;

describe("attributeStep", () => {
  const p = plan("pt-BR");

  it("credits a correct built sentence to every content word in it, weakly, and never names or glue words", () => {
    const build = find(p, "build", (step) => step.sentence.text === "Um café, por favor.") ?? find(p, "build");
    const drafts = evidence(p, build, correctAnswer(build, "pt-BR"));
    expect(drafts.length).toBeGreaterThan(0);
    expect(drafts.every((draft) => draft.tier === "context" && draft.correct)).toBe(true);
    const lemmas = drafts.map(label).join(" ");
    expect(lemmas).not.toMatch(/Ana|Pedro|Maria|\bUm\b|\be:/);
  });

  it("says nothing about the words of a wrongly built sentence", () => {
    const build = find(p, "build");
    const tiles = [...build.tiles].reverse().map((tile) => tile.id);
    expect(evidence(p, build, { type: "build", tileIds: tiles })).toEqual([]);
  });

  it("puts a wrong blank on the blanked word and the word chosen instead, not the rest of the sentence", () => {
    const fill = find(p, "fill") as FillStep;
    const wrongId = fill.options.find((option) => option.id !== fill.answerId)!.id;
    const drafts = evidence(p, fill, { type: "choice", optionId: wrongId });
    expect(drafts.map(label)).toEqual([`${fill.blankWord!.lemma}:recognition:-`, `${fill.optionWords![wrongId].lemma}:context:-`]);
    expect(drafts[1].target).toMatchObject({ by: "lemma", create: false });
    // Right: context for the whole sentence, including words that are not lesson vocabulary.
    const right = evidence(p, fill, correctAnswer(fill, "pt-BR"));
    expect(right.every((draft) => draft.tier === "context" && draft.correct)).toBe(true);
    expect(right.map(label)).toContain(`${fill.blankWord!.lemma}:context:+`);
  });

  it("counts a matching mix-up against both words and credits the rest", () => {
    const match = find(p, "match") as MatchStep;
    const [a, b] = match.pairs;
    const attempts: Array<[string, string]> = [[a.id, b.id], ...match.pairs.map((pair) => [pair.id, pair.id] as [string, string])];
    const drafts = evidence(p, match, { type: "match", attempts });
    const byLemma = new Map(drafts.map((draft) => [draft.target.by === "lemma" ? draft.target.lemma : "", draft.correct]));
    expect(byLemma.get(a.target.text)).toBe(false);
    expect(byLemma.get(b.target.text)).toBe(false);
    expect(drafts.filter((draft) => draft.correct)).toHaveLength(match.pairs.length - 2);
    expect(drafts.every((draft) => draft.tier === "recognition")).toBe(true);
  });

  it("treats a pick right after the word's introduction as recognition, and typing as recall (accent slips included)", () => {
    const toTarget = find(p, "choice", (step) => step.direction === "toTarget" && step.ref.kind === "word") as ChoiceStep;
    expect(evidence(p, toTarget, correctAnswer(toTarget, "pt-BR")).map((draft) => draft.tier)).toEqual(["recognition"]);
    const type = find(p, "type");
    const slip = type.answer.normalize("NFD").replace(/\p{M}/gu, "");
    const drafts = evidence(p, type, { type: "type", text: slip });
    expect(drafts.map((draft) => [draft.tier, draft.correct])).toEqual([["recall", true]]);
  });

  it("makes quick checks scheduled: meaning first, then the word itself", () => {
    const words: CheckWordInput[] = [
      { id: "w1", word: "cadeira", translation: "chair", romanization: null, partOfSpeech: "noun", recognized: false },
      { id: "w2", word: "mesa", translation: "table", romanization: null, partOfSpeech: "noun", recognized: true },
      { id: "w3", word: "janela", translation: "window", romanization: null, partOfSpeech: "noun", recognized: true },
      { id: "w4", word: "porta", translation: "door", romanization: null, partOfSpeech: "noun", recognized: false },
      { id: "w5", word: "correr", translation: "to run", romanization: null, partOfSpeech: "verb", recognized: false },
    ];
    const rng = createRng(3);
    const meaning = quickCheckStep({ word: words[0], pool: words, language: "pt-BR", rng }) as ChoiceStep;
    expect(meaning).toMatchObject({ kind: "choice", direction: "toEnglish", quickCheck: true, ref: { kind: "check", vocabId: "w1" } });
    // Distractors share the part of speech when there are enough of them.
    expect(meaning.options.map((option) => option.text)).not.toContain("to run");
    const step = { ...meaning, id: "c1" } as ChoiceStep;
    expect(evidence(p, step, correctAnswer(step, "pt-BR")).map(label)).toEqual(["#w1:recognition:+:s"]);

    const typed = quickCheckStep({ word: words[1], pool: words, language: "pt-BR", rng });
    expect(typed).toMatchObject({ kind: "type", quickCheck: true, answer: "mesa" });
    expect(evidence(p, { ...typed!, id: "c2" } as GradedStep, { type: "type", text: "mesa" }).map(label)).toEqual(["#w2:recall:+:s"]);

    // No typing in Korean: the word is picked from words instead, which is recall for a word met before.
    const korean = quickCheckStep({ word: { ...words[1], word: "책상" }, pool: words.map((word, index) => ({ ...word, word: ["의자", "책상", "창문", "문", "달리다"][index] })), language: "ko", rng }) as ChoiceStep;
    expect(korean).toMatchObject({ kind: "choice", direction: "toTarget" });
    expect(evidence(p, { ...korean, id: "c3" }, correctAnswer({ ...korean, id: "c3" }, "ko")).map(label)).toEqual(["#w2:recall:+:s"]);
  });

  it("falls back to the lesson's own words for sentence steps from plans built before tracking", () => {
    const build = { ...find(p, "build") } as BuildStep;
    delete build.words;
    delete build.untracked;
    const drafts = evidence(p, build, correctAnswer(build, "pt-BR"));
    const vocab = new Set(p.newWords.map((word) => word.word));
    expect(drafts.every((draft) => draft.target.by === "token" || (draft.target.by === "lemma" && vocab.has(draft.target.lemma)))).toBe(true);
  });
});

describe("buildLessonPlan with quick checks", () => {
  it("adds at most two checks and keeps the lesson within its budget", () => {
    const checkWords: CheckWordInput[] = ["mesa", "cadeira", "janela", "porta"].map((word, index) => ({
      id: `c${index}`,
      word,
      translation: ["table", "chair", "window", "door"][index],
      romanization: null,
      partOfSpeech: "noun",
      recognized: index % 2 === 0,
    }));
    const p = plan("pt-BR", { checkWords });
    const checks = p.steps.filter((step) => step.graded && "quickCheck" in step && step.quickCheck);
    expect(checks).toHaveLength(2);
    expect(p.steps.filter((step) => step.graded).length).toBeLessThanOrEqual(16);
    expect(checks.every((step) => step.graded && step.ref.kind === "check")).toBe(true);
  });
});
