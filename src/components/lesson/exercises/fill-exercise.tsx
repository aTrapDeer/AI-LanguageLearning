"use client";

import { useEffect, useState } from "react";
import type { FillStep } from "@/lib/lesson/types";
import { cn } from "@/lib/utils";
import { targetDir, targetLang } from "../target-text";
import { OptionList } from "./option-list";
import { PromptHeader } from "./prompt-header";
import type { ExerciseProps } from "./types";

/** Pick the word that completes the sentence; the English meaning makes the answer unambiguous. */
export function FillExercise({ step, language, showRomanization, revealed, retry, onDraft }: ExerciseProps<FillStep>) {
  const [selectedText, setSelectedText] = useState<string | null>(null);

  useEffect(() => setSelectedText(null), [step.id, retry]);

  const slotText = revealed ? step.blank : selectedText;

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PromptHeader>Complete the sentence</PromptHeader>

      <div className="flex flex-1 flex-col items-center justify-center gap-3 py-2 text-center">
        <p lang={targetLang(language)} dir={targetDir(language)} className="text-[26px] font-bold leading-relaxed sm:text-[34px] sm:leading-relaxed">
          {step.before}
          <span
            className={cn(
              "inline-block min-w-[4.5rem] rounded-xl px-2.5 align-baseline transition-colors",
              !slotText && "bg-lilac-200 text-transparent",
              slotText && !revealed && "bg-[#e0d8ff] text-ink-700",
              revealed?.correct && "bg-mint-200 text-mint-800",
              revealed && !revealed.correct && "bg-coral-200 text-coral-800"
            )}
          >
            {slotText ?? " "}
          </span>
          {step.after}
        </p>
        {revealed && showRomanization && step.sentence.romanization && <p className="text-[17px] text-quiet">{step.sentence.romanization}</p>}
        <p className="text-[17px] leading-snug text-quiet sm:text-lg">“{step.translation}”</p>
      </div>

      <OptionList
        stepId={step.id}
        options={step.options}
        answerId={step.answerId}
        language={language}
        showRomanization={showRomanization}
        revealed={revealed}
        retry={retry}
        layout="grid"
        onSelect={(optionId) => {
          setSelectedText(step.options.find((option) => option.id === optionId)?.text ?? null);
          onDraft(optionId ? { type: "choice", optionId } : null);
        }}
      />
    </div>
  );
}
