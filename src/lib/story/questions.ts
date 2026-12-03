import { createRng, shuffle } from "@/lib/lesson/rng";
import type { QuestionLanguage } from "./policy";
import type { StoryContent, StoryQuestionKind } from "./content";

/**
 * A story's questions as gradable multiple-choice items, and the grader. Pure and client-safe: the
 * server rebuilds the items from the stored story and the attempt's seed to grade, so a client only ever
 * sends which option it chose.
 */

export interface StoryOptionItem {
  /** "a", "b", … in display order. */
  id: string;
  text: string;
  translation: string | null;
}

export interface StoryQuestionItem {
  id: string;
  kind: StoryQuestionKind;
  language: QuestionLanguage;
  prompt: string;
  promptTranslation: string | null;
  options: StoryOptionItem[];
  correctOptionId: string;
  /** 0-based indices of the lines that answer it. */
  evidence: number[];
}

/** What a learner sees before answering: no answer key. */
export type PublicStoryQuestion = Omit<StoryQuestionItem, "correctOptionId" | "evidence">;

const OPTION_IDS = ["a", "b", "c", "d", "e"];

/**
 * Turns a story's questions into items with the options in an order fixed by `seed` (the same seed
 * always gives the same order, so grading can rebuild exactly what was shown). Questions keep story order.
 */
export function buildStoryQuestionItems(story: Pick<StoryContent, "questions">, seed: number): StoryQuestionItem[] {
  return story.questions.map((question, index) => {
    const rng = createRng((seed >>> 0) + index * 7919);
    const options = shuffle([{ ...question.answer, correct: true }, ...question.distractors.map((option) => ({ ...option, correct: false }))], rng).slice(0, OPTION_IDS.length);
    const items = options.map((option, position) => ({ id: OPTION_IDS[position], text: option.text, translation: option.translation, correct: option.correct }));
    return {
      id: question.id,
      kind: question.kind,
      language: question.language,
      prompt: question.prompt,
      promptTranslation: question.promptTranslation,
      options: items.map(({ id, text, translation }) => ({ id, text, translation })),
      correctOptionId: items.find((option) => option.correct)?.id ?? OPTION_IDS[0],
      evidence: [...question.evidence],
    };
  });
}

export function toPublicQuestion(item: StoryQuestionItem): PublicStoryQuestion {
  return { id: item.id, kind: item.kind, language: item.language, prompt: item.prompt, promptTranslation: item.promptTranslation, options: item.options };
}

export interface StoryAnswerResult {
  questionId: string;
  /** The option chosen; null when the question was not answered. */
  optionId: string | null;
  correct: boolean;
  correctOptionId: string;
  evidence: number[];
}

export interface StoryGrade {
  results: StoryAnswerResult[];
  correct: number;
  total: number;
  /** correct / total, 0 when there are no questions. */
  score: number;
  /** Every question has an answer. */
  complete: boolean;
}

/**
 * Grades chosen options against the items. Unknown question ids and option ids are ignored (an unknown
 * option counts as wrong); a question without an answer counts as wrong and makes the grade incomplete.
 */
export function gradeStoryAnswers(items: StoryQuestionItem[], answers: Record<string, string | null | undefined>): StoryGrade {
  const results = items.map((item): StoryAnswerResult => {
    const chosen = answers[item.id];
    const optionId = typeof chosen === "string" && item.options.some((option) => option.id === chosen) ? chosen : null;
    return { questionId: item.id, optionId, correct: optionId !== null && optionId === item.correctOptionId, correctOptionId: item.correctOptionId, evidence: item.evidence };
  });
  const correct = results.filter((result) => result.correct).length;
  return {
    results,
    correct,
    total: items.length,
    score: items.length > 0 ? correct / items.length : 0,
    complete: results.every((result) => result.optionId !== null),
  };
}
