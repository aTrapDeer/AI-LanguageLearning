"use client";

import { FeedbackBanner } from "@/components/learn";
import { ChoiceExercise } from "@/components/lesson/exercises/choice-exercise";
import { TargetText } from "@/components/lesson";
import type { ChoiceStep, GradeResult } from "@/lib/lesson/types";
import type { ReviewCardData } from "@/lib/review/types";

/** The lesson exercise for a review quick check: the same question the lesson player would ask. */
export function checkStep(card: ReviewCardData): ChoiceStep | null {
  if (!card.check) return null;
  return {
    id: `check-${card.id}`,
    kind: "choice",
    graded: true,
    ref: { kind: "check", vocabId: card.id, word: card.word },
    explanation: `${card.word}${card.romanization ? ` (${card.romanization})` : ""} means “${card.translation}”.`,
    direction: card.check.direction,
    prompt: card.check.prompt,
    options: card.check.options,
    answerId: card.check.answerId,
    isReview: false,
    quickCheck: true,
  };
}

export function gradeCheck(step: ChoiceStep, optionId: string): GradeResult {
  const expected = step.options.find((option) => option.id === step.answerId)?.text ?? "";
  const given = step.options.find((option) => option.id === optionId)?.text ?? "";
  return { correct: optionId === step.answerId, note: null, expected, given };
}

export function ReviewCheck({
  step,
  language,
  result,
  onDraft,
}: {
  step: ChoiceStep;
  language: string;
  result: GradeResult | null;
  onDraft: (optionId: string | null) => void;
}) {
  return (
    <ChoiceExercise
      step={step}
      language={language}
      showRomanization
      revealed={result}
      retry={0}
      onDraft={(answer) => onDraft(answer?.type === "choice" ? answer.optionId : null)}
      onSubmit={() => undefined}
    />
  );
}

export function ReviewCheckFeedback({
  step,
  language,
  result,
  onContinue,
}: {
  step: ChoiceStep;
  language: string;
  result: GradeResult;
  onContinue: () => void;
}) {
  const answer =
    step.direction === "toTarget" ? (
      <TargetText text={result.expected} language={language} showRomanization={false} align="start" className="font-bold" />
    ) : (
      <span className="font-bold">{result.expected}</span>
    );
  return result.correct ? (
    <FeedbackBanner status="correct" title="Right — checked on its own" onContinue={onContinue} />
  ) : (
    <FeedbackBanner
      status="incorrect"
      correctAnswer={answer}
      message={<span>{step.explanation} It joins your reviews so it comes back soon.</span>}
      onContinue={onContinue}
    />
  );
}
