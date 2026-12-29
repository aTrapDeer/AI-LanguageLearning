import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const BADGES = {
  review: { label: "Review", className: "bg-ember-50 text-ember-800" },
  new: { label: "New word", className: "bg-lilac-200 text-ink-500" },
  check: { label: "Quick check", className: "bg-mint-100 text-mint-700" },
} as const;

/** The instruction line above every exercise, with an optional "Review" / "New word" / "Quick check" badge. */
export function PromptHeader({ children, badge, className }: { children: ReactNode; badge?: keyof typeof BADGES; className?: string }) {
  return (
    <div className={cn("flex flex-col items-start gap-2", className)}>
      {badge && (
        <span className={cn("rounded-full px-3 py-1 text-sm font-bold", BADGES[badge].className)}>{BADGES[badge].label}</span>
      )}
      <h2 className="text-balance text-[22px] font-extrabold leading-tight sm:text-[26px]">{children}</h2>
    </div>
  );
}
