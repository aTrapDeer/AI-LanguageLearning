"use client";

import { previewIntervals } from "@/lib/review/intervals";
import { REVIEW_GRADES, type ReviewGrade, type SrsState } from "@/lib/srs";
import { cn } from "@/lib/utils";

const GRADE_META: Record<ReviewGrade, { label: string; className: string }> = {
  again: { label: "Again", className: "bg-coral-200 shadow-[0_4px_#f4a78f] hover:bg-[#ffd6c9]" },
  hard: { label: "Hard", className: "bg-ember-100 shadow-[0_4px_#ffc26b] hover:bg-[#ffe1b4]" },
  good: { label: "Good", className: "bg-mint-200 shadow-[0_4px_#74d2a7] hover:bg-[#b1efcd]" },
  easy: { label: "Easy", className: "bg-lilac-200 shadow-[0_4px_#c8baf5] hover:bg-[#ddd4ff]" },
};

export interface GradeButtonsProps {
  srs: SrsState;
  onGrade: (grade: ReviewGrade) => void;
  disabled?: boolean;
}

/** Again / Hard / Good / Easy, each showing when the card would come back. Keys 1–4. */
export function GradeButtons({ srs, onGrade, disabled = false }: GradeButtonsProps) {
  // Recomputed per render so the preview reflects the current time and card state.
  const preview = previewIntervals(srs, new Date());

  return (
    <div className="grid grid-cols-4 gap-2 sm:gap-3" role="group" aria-label="How well did you remember it?">
      {REVIEW_GRADES.map((grade, index) => {
        const meta = GRADE_META[grade];
        return (
          <button
            key={grade}
            type="button"
            disabled={disabled}
            onClick={() => onGrade(grade)}
            aria-label={`${meta.label}, next review in ${preview[grade].label} (key ${index + 1})`}
            className={cn(
              "flex min-h-[4rem] flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-2 text-ink-900 disabled:opacity-60",
              meta.className
            )}
          >
            <span className="text-[17px] font-extrabold leading-tight">{meta.label}</span>
            <span className="text-sm font-semibold tabular-nums">{preview[grade].label}</span>
            <kbd aria-hidden className="hidden rounded-md bg-white/70 px-1.5 font-sans text-xs font-bold leading-5 sm:inline">
              {index + 1}
            </kbd>
          </button>
        );
      })}
    </div>
  );
}
