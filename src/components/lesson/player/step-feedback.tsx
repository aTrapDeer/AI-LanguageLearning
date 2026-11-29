"use client";

import { FeedbackBanner, SpeakButton } from "@/components/learn";
import { seedFromString } from "@/lib/lesson/rng";
import type { GradeResult, GradedStep } from "@/lib/lesson/types";
import { TargetText } from "../target-text";

const PRAISE = ["Nice!", "Correct!", "You got it!", "Great job!", "Spot on!", "Excellent!"];

interface AnswerDisplay {
  text: string;
  isTarget: boolean;
  romanization?: string | null;
  /** Target-language text the speaker reads, with its reading aid. */
  speak: { text: string; romanization: string | null } | null;
}

/** The reading aid of the option whose text is the expected answer. */
function optionRomanization(step: { options: Array<{ id: string; romanization: string | null }>; answerId: string }) {
  return step.options.find((option) => option.id === step.answerId)?.romanization ?? null;
}

/** What to show and read aloud as the correct answer for each exercise type. */
function answerDisplay(step: GradedStep, result: GradeResult, variant: "fallback" | undefined): AnswerDisplay {
  switch (step.kind) {
    case "choice":
      return step.direction === "toTarget"
        ? { text: result.expected, isTarget: true, speak: { text: result.expected, romanization: optionRomanization(step) } }
        : { text: result.expected, isTarget: false, speak: { text: step.prompt.text, romanization: step.prompt.romanization } };
    case "listen":
      return variant === "fallback"
        ? { text: result.expected, isTarget: true, speak: { text: result.expected, romanization: optionRomanization(step.fallback) } }
        : { text: result.expected, isTarget: false, speak: { text: step.audio.text, romanization: step.audio.romanization } };
    case "fill":
    case "build":
      return {
        text: step.sentence.text,
        isTarget: true,
        speak: { text: step.sentence.text, romanization: step.sentence.romanization },
        romanization: step.sentence.romanization,
      };
    case "type":
      return { text: step.answer, isTarget: true, speak: { text: step.answer, romanization: null } };
    case "match":
      return { text: "", isTarget: false, speak: null };
  }
}

export interface StepFeedbackProps {
  step: GradedStep;
  result: GradeResult | null;
  language: string;
  showRomanization: boolean;
  variant?: "fallback";
  willRepeat: boolean;
  isRetry: boolean;
  onContinue: () => void;
}

export function StepFeedback({ step, result, language, showRomanization, variant, willRepeat, isRetry, onContinue }: StepFeedbackProps) {
  if (!result) {
    return <FeedbackBanner status={null} onContinue={onContinue} />;
  }

  const display = answerDisplay(step, result, variant);
  const answerNode = display.text ? (
    display.isTarget ? (
      <TargetText text={display.text} language={language} romanization={display.romanization ?? null} showRomanization={showRomanization} align="start" className="font-bold" />
    ) : (
      <span className="font-bold">{display.text}</span>
    )
  ) : null;
  const speak = display.speak ? (
    <SpeakButton text={display.speak.text} romanization={display.speak.romanization} language={language} size="sm" label="Listen to the answer" />
  ) : null;

  // Matching ends once every pair is connected: a wrong tap was already put right on the spot, so it
  // never ends on a telling-off. Mix-ups still cost the first-try score and come back in review.
  if (step.kind === "match") {
    return (
      <FeedbackBanner
        status="correct"
        title={result.correct ? PRAISE[seedFromString(step.id) % PRAISE.length] : "All matched!"}
        message={result.correct ? undefined : "The ones you mixed up will come back in your reviews."}
        onContinue={onContinue}
      />
    );
  }

  if (result.correct) {
    const title =
      result.note === "accent" ? "Almost — watch the accent!" : result.note === "typo" ? "Almost — check the spelling!" : isRetry ? "Got it this time!" : PRAISE[seedFromString(step.id) % PRAISE.length];
    return (
      <FeedbackBanner
        status="correct"
        title={title}
        message={
          result.note ? (
            <span>
              Correct spelling: {answerNode}
            </span>
          ) : step.kind === "fill" || step.kind === "build" ? (
            answerNode
          ) : undefined
        }
        extra={speak}
        onContinue={onContinue}
      />
    );
  }

  const why = [result.note === "article" ? "Don't forget the article — it's part of the word." : null, step.explanation]
    .filter(Boolean)
    .join(" ");

  return (
    <FeedbackBanner
      status="incorrect"
      correctAnswer={answerNode}
      message={
        <span>
          {why}
          {willRepeat && <span className="mt-1 block font-semibold">You&apos;ll get another go at this one in a moment.</span>}
        </span>
      }
      extra={speak}
      onContinue={onContinue}
    />
  );
}
