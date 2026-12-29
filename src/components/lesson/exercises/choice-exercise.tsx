"use client";

import { SpeakButton, VocabPicture } from "@/components/learn";
import type { ChoiceStep } from "@/lib/lesson/types";
import { cn } from "@/lib/utils";
import { TargetText } from "../target-text";
import { OptionList } from "./option-list";
import { PromptHeader } from "./prompt-header";
import type { ExerciseProps } from "./types";

/** Meaning multiple choice in either direction. `variant` marks answers given to a listening fallback. */
export function ChoiceExercise({
  step,
  language,
  showRomanization,
  revealed,
  retry,
  onDraft,
  variant,
}: ExerciseProps<ChoiceStep> & { variant?: "fallback" }) {
  const toEnglish = step.direction === "toEnglish";
  // Never next to the target word: there the picture would give the meaning away.
  const pictureUrl = toEnglish ? null : step.picture?.url;

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PromptHeader badge={step.quickCheck ? "check" : step.isReview ? "review" : undefined}>
        {toEnglish ? "What does this mean?" : "How do you say this?"}
      </PromptHeader>

      <div className={cn("flex flex-1 items-center justify-center gap-4 py-2", pictureUrl && "flex-col gap-4")}>
        {toEnglish ? (
          <>
            <TargetText
              text={step.prompt.text}
              language={language}
              romanization={step.prompt.romanization}
              showRomanization={showRomanization}
              className="text-[42px] font-extrabold leading-tight sm:text-[56px]"
              romanizationClassName="mt-1 text-[17px] text-quiet"
            />
            <SpeakButton text={step.prompt.text} romanization={step.prompt.romanization} language={language} className="!h-[54px] !w-[54px]" />
          </>
        ) : (
          <>
            {pictureUrl && <VocabPicture url={pictureUrl} className="h-32 w-32 sm:h-40 sm:w-40" />}
            <p className="text-balance text-center text-[32px] font-extrabold leading-tight sm:text-[42px]">“{step.prompt.text}”</p>
          </>
        )}
      </div>

      <OptionList
        stepId={step.id}
        options={step.options}
        answerId={step.answerId}
        language={language}
        showRomanization={showRomanization}
        revealed={revealed}
        retry={retry}
        onSelect={(optionId) => onDraft(optionId ? { type: "choice", optionId, ...(variant ? { variant } : {}) } : null)}
      />
    </div>
  );
}
