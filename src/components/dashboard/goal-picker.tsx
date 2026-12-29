"use client";

import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export const GOAL_NAMES: Record<number, string> = { 10: "Casual", 20: "Regular", 30: "Serious", 50: "Intense" };

/** The choice of daily XP goal. The parent closes it once saved. */
export function GoalPicker({
  options,
  current,
  saving,
  error,
  onPick,
}: {
  options: number[];
  current: number;
  saving: boolean;
  error: string | null;
  onPick: (goal: number) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Daily goal" className="grid gap-2.5">
      {options.map((option) => {
        const active = option === current;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={saving}
            onClick={() => onPick(option)}
            className={cn(
              "flex min-h-[58px] items-center gap-3 rounded-2xl px-4 text-left transition-colors focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-[3px] focus-visible:outline-[#302184] disabled:opacity-60",
              active ? "bg-[#e0d8ff] shadow-[inset_0_0_0_2px_#5f50ad]" : "bg-[#f6f4fc] hover:bg-[#ede8ff]"
            )}
          >
            <span className="flex-1 text-[18px] font-bold">{GOAL_NAMES[option] ?? "Custom"}</span>
            <span className="text-[16px] tabular-nums text-[#625e74]">{option} XP a day</span>
            <Check aria-hidden strokeWidth={3} className={cn("h-5 w-5 text-ink-500", !active && "invisible")} />
          </button>
        );
      })}
      <p role="status" className={cn("min-h-6 text-[15px]", error ? "text-[#8e2d1a]" : "text-[#625e74]")}>
        {saving ? "Saving…" : error}
      </p>
    </div>
  );
}
