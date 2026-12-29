"use client";

import { Loader2, Snail, Volume2 } from "lucide-react";
import { useState } from "react";
import { useReadAloud } from "@/hooks/use-read-aloud";
import type { ListenStep } from "@/lib/lesson/types";
import { cn } from "@/lib/utils";
import { TargetText } from "../target-text";
import { ChoiceExercise } from "./choice-exercise";
import { OptionList } from "./option-list";
import { PromptHeader } from "./prompt-header";
import type { ExerciseProps } from "./types";

/**
 * Hear the word, pick its meaning. Plays the generated clip when the learner taps (no autoplay, which
 * phones may block); only if neither the clip nor a device voice can play does it switch to the step's
 * written fallback (a meaning question).
 */
export function ListenExercise(props: ExerciseProps<ListenStep>) {
  const { step, language, showRomanization, revealed, retry, onDraft } = props;
  const { play, statusOf } = useReadAloud(language);
  const [fallback, setFallback] = useState(false);
  const [heard, setHeard] = useState(false);
  const clip = { text: step.audio.text, romanization: step.audio.romanization, key: `listen:${step.id}` };
  const slowClip = { ...clip, key: `listen-slow:${step.id}` };
  const status = statusOf(clip);
  const slowStatus = statusOf(slowClip);

  if (fallback) {
    return <ChoiceExercise {...props} step={step.fallback} variant="fallback" />;
  }

  const listen = (item: typeof clip, slow: boolean) => {
    setHeard(true);
    play(item, {
      slow,
      onUnavailable: () => {
        onDraft(null);
        setFallback(true);
      },
    });
  };

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PromptHeader>What did you hear?</PromptHeader>

      <div className="flex flex-1 flex-col items-center justify-center gap-4 py-2">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => listen(clip, false)}
            aria-label={heard ? "Play the audio again" : "Tap to listen"}
            aria-busy={status === "loading"}
            className={cn(
              "inline-flex h-[108px] w-[108px] items-center justify-center rounded-full bg-ink-500 text-white shadow-[0_5px_#433687] hover:bg-[#52439f]",
              status === "playing" && "motion-safe:animate-pulse"
            )}
          >
            {status === "loading" ? <Loader2 aria-hidden className="h-11 w-11 animate-spin" /> : <Volume2 aria-hidden strokeWidth={2.2} className="h-12 w-12" />}
          </button>
          <button
            type="button"
            onClick={() => listen(slowClip, true)}
            aria-label="Play slowly"
            aria-busy={slowStatus === "loading"}
            className={cn(
              "inline-flex h-14 w-14 items-center justify-center rounded-full bg-lilac-200 text-[#503e9d] shadow-[0_3px_#c8baf5] hover:bg-[#d9ceff]",
              slowStatus === "playing" && "motion-safe:animate-pulse"
            )}
          >
            {slowStatus === "loading" ? <Loader2 aria-hidden className="h-6 w-6 animate-spin" /> : <Snail aria-hidden className="h-6 w-6" />}
          </button>
        </div>
        <p className="text-base font-semibold text-quiet" aria-hidden>
          {status === "loading" || slowStatus === "loading" ? "Getting the audio…" : heard ? "Tap to hear it again" : "Tap to listen"}
        </p>
        {revealed && (
          <TargetText
            text={step.audio.text}
            language={language}
            romanization={step.audio.romanization}
            showRomanization={showRomanization}
            className="text-[34px] font-extrabold leading-tight"
            romanizationClassName="text-[17px] text-quiet"
          />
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
        onSelect={(optionId) => onDraft(optionId ? { type: "choice", optionId } : null)}
      />
    </div>
  );
}
