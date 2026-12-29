"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { ProgressBar } from "@/components/learn";
import type { LearnerSummary } from "@/hooks/use-learn-summary";
import { getLevelInfo, MAX_LEVEL, MIN_LEVEL } from "@/lib/levels";

export interface PathHeaderProps {
  summary: LearnerSummary;
  viewLevel: number;
  completedInView: number;
  totalInView: number;
  onLevelChange: (level: number) => void;
  /** "Test out of Level N", shown on the learner's own level. */
  testEntry?: ReactNode;
}

const STEP = "grid h-11 w-11 shrink-0 place-items-center rounded-full bg-lilac-200 text-[#503e9d] shadow-[0_3px_#c8baf5] hover:bg-[#d9ceff] disabled:bg-[#f1eeea] disabled:text-[#8d899c] disabled:shadow-none";

/** The level on screen, how far through it the learner is, and the way to the levels around it. */
export function PathHeader({ summary, viewLevel, completedInView, totalInView, onLevelChange, testEntry }: PathHeaderProps) {
  const info = getLevelInfo(viewLevel);
  const isCurrent = viewLevel === summary.level;

  return (
    <header className="lg:col-start-1">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-semibold text-quiet">{isCurrent ? "Your level" : viewLevel < summary.level ? "Earlier level" : "Coming up"}</p>
          <h1 className="text-[32px] font-extrabold leading-[1.1] sm:text-[44px]">
            Level {info.level} <span className="whitespace-nowrap text-xl font-bold sm:text-2xl">{info.cefr} {info.label}</span>
          </h1>
        </div>
        <div className="flex shrink-0 gap-2.5 pb-1">
          <button type="button" onClick={() => onLevelChange(viewLevel - 1)} disabled={viewLevel <= MIN_LEVEL} aria-label="Previous level" className={STEP}>
            <ChevronLeft aria-hidden className="h-6 w-6" strokeWidth={2.4} />
          </button>
          <button type="button" onClick={() => onLevelChange(viewLevel + 1)} disabled={viewLevel >= MAX_LEVEL} aria-label="Next level" className={STEP}>
            <ChevronRight aria-hidden className="h-6 w-6" strokeWidth={2.4} />
          </button>
        </div>
      </div>

      <div className="mt-4 flex items-center gap-4">
        <ProgressBar value={totalInView ? completedInView / totalInView : 0} label={`Level ${viewLevel} progress`} size="md" />
        <span className="shrink-0 text-base font-bold tabular-nums">
          {completedInView} of {totalInView} units
        </span>
      </div>
      {viewLevel > summary.level && (
        <p className="mt-3 text-pretty text-base leading-snug text-quiet">Finish level {summary.level} or pass its level test to unlock these units.</p>
      )}
      {isCurrent && testEntry && <div className="mt-5">{testEntry}</div>}
    </header>
  );
}
