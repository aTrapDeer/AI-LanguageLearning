import { Flame } from "lucide-react";
import { cn } from "@/lib/utils";

export interface StreakBadgeProps {
  /** Current streak in days. */
  streak: number;
  /** Today already counts. When false the flame is dimmed. */
  todayDone?: boolean;
  /** Streak will be lost unless the learner practises today; adds a gentle nudge style. */
  atRisk?: boolean;
  size?: "sm" | "md";
  className?: string;
}

export function StreakBadge({ streak, todayDone = true, atRisk = false, size = "md", className }: StreakBadgeProps) {
  const days = Math.max(0, Math.floor(streak));
  const lit = days > 0 && todayDone;
  const label = days === 0 ? "No streak yet" : `${days}-day streak${atRisk ? ", practise today to keep it" : ""}`;

  return (
    <span
      title={label}
      aria-label={label}
      className={cn(
        "inline-flex items-center gap-1 rounded-full font-bold tabular-nums",
        size === "sm" ? "px-2 py-0.5 text-xs" : "px-3 py-1 text-sm",
        "bg-ember-50 text-ember-800",
        atRisk && "ring-2 ring-ember-300",
        className
      )}
    >
      <Flame
        aria-hidden
        className={cn(
          size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4",
          lit ? "fill-ember-400 text-ember-500" : "text-ember-400"
        )}
      />
      {days}
    </span>
  );
}
