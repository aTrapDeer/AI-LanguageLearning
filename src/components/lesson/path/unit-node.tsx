"use client";

import { motion } from "framer-motion";
import { Check, Lock } from "lucide-react";
import { StarRating } from "@/components/learn";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import type { PathUnit } from "@/lib/lesson/api-types";
import { cn } from "@/lib/utils";

export interface UnitNodeProps {
  unit: PathUnit;
  isCurrent: boolean;
  isSelected: boolean;
  offset: number;
  onSelect: () => void;
}

const BADGE = "absolute -bottom-1.5 -right-1.5 flex h-8 items-center justify-center rounded-full border-[3px] border-[#fcfaf5]";

/** One stop on the path: a coin that shows its state, stars, and a "Start"/"Continue" bubble when current. */
export function UnitNode({ unit, isCurrent, isSelected, offset, onSelect }: UnitNodeProps) {
  const reduceMotion = usePrefersReducedMotion();
  const locked = !unit.unlocked;
  const status = locked ? "locked" : unit.completed ? "completed" : unit.inProgress !== null ? "in progress" : unit.testedOut ? "tested out" : "not started";

  return (
    <div className="flex flex-col items-center" style={{ transform: `translateX(${offset}px)` }}>
      {isCurrent && (
        <motion.span
          aria-hidden
          className="relative mb-3 rounded-xl bg-ink-900 px-3.5 py-1.5 text-base font-bold leading-tight text-white after:absolute after:-bottom-1 after:left-1/2 after:h-2.5 after:w-2.5 after:-translate-x-1/2 after:rotate-45 after:rounded-[2px] after:bg-ink-900"
          animate={reduceMotion ? undefined : { y: [0, -4, 0] }}
          transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
        >
          {unit.inProgress !== null ? "Continue" : unit.completed ? "Replay" : "Start"}
        </motion.span>
      )}
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={isSelected}
        aria-label={`${unit.title}: ${status}${unit.completed ? `, ${unit.stars} of 3 stars` : ""}`}
        className={cn(
          "relative flex h-[80px] w-[80px] items-center justify-center rounded-full text-[38px]",
          unit.completed && "bg-ink-500 shadow-[0_5px_#433687]",
          !unit.completed && !locked && isCurrent && "bg-field shadow-[0_5px_rgb(24_18_63/0.32)]",
          !unit.completed && !locked && !isCurrent && "bg-lilac-200 shadow-[0_5px_#c8baf5]",
          locked && "bg-[#f1ede5] shadow-[0_5px_#e2dcd0]",
          isSelected && "outline outline-[3px] outline-offset-[5px] outline-ink-500"
        )}
      >
        <span aria-hidden className={cn("leading-none", locked && "opacity-45 grayscale")}>
          {unit.emoji}
        </span>
        {locked ? (
          <span aria-hidden className={cn(BADGE, "w-8 bg-[#ddd7ca] text-ink-600")}>
            <Lock className="h-3.5 w-3.5" strokeWidth={2.6} />
          </span>
        ) : unit.completed ? (
          <span aria-hidden className={cn(BADGE, "w-8 bg-mint-200 text-mint-800")}>
            <Check className="h-4 w-4" strokeWidth={3.4} />
          </span>
        ) : unit.inProgress !== null ? (
          <span aria-hidden className={cn(BADGE, "bg-ink-500 px-2 text-[13px] font-extrabold text-white")}>
            {Math.round(unit.inProgress * 100)}%
          </span>
        ) : null}
      </button>
      <div className="mt-3.5 flex flex-col items-center gap-1">
        <span className={cn("max-w-[10.5rem] text-balance text-center text-[17px] font-bold leading-tight", locked && "font-semibold text-quiet")}>{unit.title}</span>
        {unit.completed ? (
          <StarRating stars={unit.stars} size="sm" />
        ) : unit.testedOut ? (
          <span className="rounded-full bg-ember-100 px-2.5 py-0.5 text-sm font-bold text-ember-800">Tested out</span>
        ) : null}
      </div>
    </div>
  );
}
