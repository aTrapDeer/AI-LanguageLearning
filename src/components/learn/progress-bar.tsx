"use client";

import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";

export interface ProgressBarProps {
  /** 0..1 (values outside are clamped). */
  value: number;
  /** Accessible name, e.g. "Lesson progress". */
  label?: string;
  /** Colour of the fill. */
  tone?: "brand" | "success" | "warning";
  /** The bar sits on a language's colour instead of white or paper. */
  onField?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const FILL: Record<NonNullable<ProgressBarProps["tone"]>, string> = {
  brand: "bg-ink-500",
  success: "bg-[#2fae77]",
  warning: "bg-ember-400",
};

const HEIGHT = { sm: "h-1.5", md: "h-2.5", lg: "h-3" } as const;

export function ProgressBar({ value, label = "Progress", tone = "brand", onField = false, size = "md", className }: ProgressBarProps) {
  const reduceMotion = usePrefersReducedMotion();
  const clamped = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  const percent = Math.round(clamped * 100);

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={cn("relative w-full overflow-hidden rounded-full", onField ? "bg-white/70" : "bg-[#e6e1f2]", HEIGHT[size], className)}
    >
      <motion.div
        className={cn("h-full rounded-full", FILL[tone])}
        initial={false}
        animate={{ width: `${percent}%` }}
        transition={reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 120, damping: 20 }}
      />
    </div>
  );
}
