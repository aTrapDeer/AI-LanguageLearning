"use client";

import { Check, X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type OptionState = "idle" | "selected" | "correct" | "wrong" | "dimmed";

export interface OptionButtonProps {
  state: OptionState;
  onClick: () => void;
  disabled?: boolean;
  /** 1-based keyboard shortcut shown in the corner. */
  hotkey?: number;
  children: ReactNode;
  className?: string;
  layout?: "row" | "tile";
}

const STATE_CLASSES: Record<OptionState, string> = {
  idle: "bg-lilac-100 shadow-[0_3px_#d6cef3] hover:bg-[#e4dcff]",
  selected: "bg-[#e0d8ff] shadow-[inset_0_0_0_2px_#5f50ad]",
  correct: "bg-mint-200 text-mint-800 shadow-[0_3px_#74d2a7]",
  wrong: "bg-coral-200 text-coral-800 shadow-[0_3px_#f4a78f]",
  dimmed: "bg-[#f5f3f9] text-quiet",
};

/** Large, thumb-friendly answer button with selected / correct / wrong states. */
export function OptionButton({ state, onClick, disabled, hotkey, children, className, layout = "row" }: OptionButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={state === "selected"}
      className={cn(
        "group relative flex min-h-[54px] w-full items-center gap-3 rounded-[14px] px-4 py-2.5 text-left text-lg font-bold leading-snug disabled:cursor-default sm:min-h-[60px] sm:text-xl",
        layout === "tile" && "justify-center text-center",
        STATE_CLASSES[state],
        className
      )}
    >
      {hotkey !== undefined && layout === "row" && (
        <kbd
          aria-hidden
          className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white font-sans text-sm font-bold text-quiet sm:inline-flex"
        >
          {hotkey}
        </kbd>
      )}
      <span className={cn("min-w-0 flex-1", layout === "tile" && "flex justify-center")}>{children}</span>
      {state === "correct" && <Check aria-hidden strokeWidth={3} className="h-5 w-5 shrink-0" />}
      {state === "wrong" && <X aria-hidden strokeWidth={3} className="h-5 w-5 shrink-0" />}
    </button>
  );
}
