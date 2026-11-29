import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const BADGES = {
  review: { label: "Review", className: "bg-amber-300/20 text-amber-200" },
  new: { label: "New word", className: "bg-fuchsia-300/20 text-fuchsia-200" },
  check: { label: "Quick check", className: "border border-sky-200/40 bg-sky-300/15 text-sky-100" },
} as const;

/** The instruction line above every exercise, with an optional "Review" / "New word" / "Quick check" badge. */
export function PromptHeader({ children, badge, className }: { children: ReactNode; badge?: keyof typeof BADGES; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      {badge && (
        <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide", BADGES[badge].className)}>{BADGES[badge].label}</span>
      )}
      <h2 className="text-xl font-extrabold text-white sm:text-2xl">{children}</h2>
    </div>
  );
}
