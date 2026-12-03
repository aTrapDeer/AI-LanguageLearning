import { getUnitById } from "@/lib/curriculum";
import { gradeStep } from "@/lib/lesson/grader";
import type { LessonAnswer } from "@/lib/lesson/types";
import { getLevelInfo } from "@/lib/levels";
import { gradeStoryAnswers, toPublicQuestion } from "@/lib/story/questions";
import { requiredCorrect, stagePassed } from "./rules";
import type { ItemOutcome, PublicStageStory, PublicTestItem, StagePlan, StageReport, StageResult, TestAnswer, TestItem, TestSkill } from "./types";

/**
 * Grading a stage and turning a plan into what a client may see. Pure. Grading only ever uses the
 * stored plan and the answers the server recorded; "I don't know" and unanswered items are wrong.
 */

function gradeItem(item: TestItem, answer: TestAnswer | undefined, stage: Pick<StagePlan, "story">, language: string): ItemOutcome {
  if (item.format === "story") {
    const question = stage.story?.questions.find((candidate) => candidate.id === item.questionId);
    if (!question) return { itemId: item.id, correct: false, expected: "", given: "" };
    const optionId = answer && answer.type === "story" ? answer.optionId : null;
    const [result] = gradeStoryAnswers([question], { [question.id]: optionId }).results;
    const text = (id: string | null) => question.options.find((option) => option.id === id)?.text ?? "";
    return { itemId: item.id, correct: result.correct, expected: text(question.correctOptionId), given: text(optionId) };
  }
  if (!item.step) return { itemId: item.id, correct: false, expected: "", given: "" };
  const lessonAnswer = answer && answer.type !== "story" ? (answer as LessonAnswer) : null;
  const step = item.step;
  const result = gradeStep(step, lessonAnswer, language);
  // A missing answer grades without an expected text; the review still shows the right one.
  const key = step.kind === "type" ? step.answer : step.kind === "build" ? step.sentence.text : (step.options.find((option) => option.id === step.answerId)?.text ?? "");
  return { itemId: item.id, correct: result.correct, expected: result.expected || key, given: result.given };
}

/** Grades every item of the stage (unanswered = wrong) against the pass mark. */
export function gradeStage(stage: StagePlan, language: string, passMark: number, params: { timedOut?: boolean; now?: Date } = {}): StageResult {
  const outcomes = stage.items.map((item) => gradeItem(item, stage.answers[item.id], stage, language));
  const correct = outcomes.filter((outcome) => outcome.correct).length;
  const total = stage.items.length;
  return {
    level: stage.level,
    correct,
    total,
    required: requiredCorrect(total, passMark),
    passed: stagePassed(correct, total, passMark),
    timedOut: Boolean(params.timedOut),
    outcomes,
    completedAt: (params.now ?? new Date()).toISOString(),
  };
}

/** The index of the first item not answered yet (= items answered so far, since answers go in order). */
export function stagePosition(stage: Pick<StagePlan, "items" | "answers">): number {
  const index = stage.items.findIndex((item) => !(item.id in stage.answers));
  return index === -1 ? stage.items.length : index;
}

export function audioPath(sittingId: string, ref: { item: string } | { line: number }): string {
  const params = new URLSearchParams("item" in ref ? { item: ref.item } : { line: String(ref.line) });
  return `/api/level-test/sittings/${encodeURIComponent(sittingId)}/audio?${params.toString()}`;
}

/** What the learner sees for an item: prompts and options, never the answer. */
export function toPublicItem(item: TestItem, stage: Pick<StagePlan, "story" | "items">, sittingId: string): PublicTestItem | null {
  if (item.format === "story") {
    const questions = stage.story?.questions ?? [];
    const index = questions.findIndex((question) => question.id === item.questionId);
    if (index < 0) return null;
    return { id: item.id, format: "story", question: toPublicQuestion(questions[index]), number: index + 1, count: questions.length };
  }
  const step = item.step;
  if (!step) return null;
  switch (item.format) {
    case "type":
      return step.kind === "type" ? { id: item.id, format: "type", prompt: step.prompt } : null;
    case "build":
      return step.kind === "build" ? { id: item.id, format: "build", translation: step.translation, tiles: step.tiles } : null;
    case "recall":
      return step.kind === "choice" ? { id: item.id, format: "recall", prompt: step.prompt.text, options: step.options } : null;
    case "meaning":
      return step.kind === "choice" ? { id: item.id, format: "meaning", prompt: step.prompt, options: step.options } : null;
    case "listen":
      return step.kind === "choice" ? { id: item.id, format: "listen", audioUrl: audioPath(sittingId, { item: item.id }), options: step.options } : null;
    default:
      return null;
  }
}

/** The stage's story as the learner gets it: text only where the level shows it or there is no clip to play. */
export function toPublicStory(stage: Pick<StagePlan, "story">, sittingId: string): PublicStageStory | null {
  const story = stage.story;
  if (!story) return null;
  return {
    title: story.title,
    setting: story.setting,
    speakers: story.speakers,
    showText: story.showText,
    lines: story.lines.map((line, index) => {
      const visible = story.showText || !line.hasClip;
      return {
        index,
        speaker: line.speaker,
        text: visible ? line.text : "",
        romanization: visible ? line.romanization : null,
        audioUrl: line.hasClip ? audioPath(sittingId, { line: index }) : null,
      };
    }),
  };
}

/** Whether a submitted answer has the shape the item expects (anything else is refused, not graded). */
export function answerFits(item: TestItem, answer: unknown): answer is TestAnswer {
  if (answer === null) return true;
  if (!answer || typeof answer !== "object") return false;
  const value = answer as Record<string, unknown>;
  if (JSON.stringify(value).length > 2000) return false;
  switch (item.format) {
    case "story":
      return value.type === "story" && typeof value.optionId === "string";
    case "type":
      return value.type === "type" && typeof value.text === "string";
    case "build":
      return value.type === "build" && Array.isArray(value.tileIds) && value.tileIds.every((id) => typeof id === "string");
    default:
      return value.type === "choice" && typeof value.optionId === "string" && value.variant === undefined;
  }
}

function itemPrompt(item: TestItem, stage: StagePlan): string {
  if (item.format === "story") return stage.story?.questions.find((question) => question.id === item.questionId)?.prompt ?? "";
  const step = item.step;
  if (!step) return "";
  if (step.kind === "type") return step.prompt;
  if (step.kind === "build") return step.translation;
  if (item.format === "listen") return item.audio?.text ?? step.prompt.text;
  return step.prompt.text;
}

/** A finished stage for the results screen: by skill, by unit, and what was missed. */
export function stageReport(stage: StagePlan, result: StageResult): StageReport {
  const info = getLevelInfo(stage.level);
  const bySkill: Record<TestSkill, { correct: number; total: number }> = { words: { correct: 0, total: 0 }, sentences: { correct: 0, total: 0 }, story: { correct: 0, total: 0 } };
  const units = new Map<string, { correct: number; total: number }>();
  const outcomes = new Map(result.outcomes.map((outcome) => [outcome.itemId, outcome]));
  const missed: StageReport["missed"] = [];
  for (const item of stage.items) {
    const outcome = outcomes.get(item.id);
    const correct = Boolean(outcome?.correct);
    bySkill[item.skill].total += 1;
    if (correct) bySkill[item.skill].correct += 1;
    const unit = units.get(item.unitId) ?? { correct: 0, total: 0 };
    unit.total += 1;
    if (correct) unit.correct += 1;
    units.set(item.unitId, unit);
    if (!correct) missed.push({ format: item.format, prompt: itemPrompt(item, stage), expected: outcome?.expected ?? "", given: outcome?.given ?? "", unitId: item.unitId });
  }
  return {
    level: stage.level,
    cefr: info.cefr,
    label: info.label,
    correct: result.correct,
    total: result.total,
    required: result.required,
    passed: result.passed,
    timedOut: result.timedOut,
    bySkill,
    byUnit: Array.from(units.entries()).map(([unitId, score]) => {
      const unit = getUnitById(unitId);
      return { unitId, title: unit?.title ?? unitId, emoji: unit?.emoji ?? "", ...score };
    }),
    missed,
  };
}
