"use client";

import Link from "next/link";
import { ArrowRight, CalendarClock, GraduationCap, PlayCircle } from "lucide-react";
import type { LevelTestStatus } from "@/lib/level-test/types";
import { getLevelInfo } from "@/lib/levels";
import { cn } from "@/lib/utils";
import { formatTestDate, levelTestHref } from "./level-test-api";

/**
 * "Test out of Level N": the way up a level without finishing its units. States the rules up front;
 * shows the running test, or when the next one unlocks. Nothing at the top level.
 */
export function LevelTestEntry({ status, surface, className }: { status: LevelTestStatus | null; surface: "light" | "dark"; className?: string }) {
  if (!status || status.state === "max_level" || status.state === "no_progress") return null;
  const href = levelTestHref(status.language);
  const level = getLevelInfo(status.learnerLevel);
  const dark = surface === "dark";

  if (status.state === "cooldown") {
    return (
      <p className={cn("flex items-center gap-2 text-sm", dark ? "text-white/75" : "text-ink-600", className)}>
        <CalendarClock aria-hidden className="h-4 w-4 shrink-0" />
        Next level test: {formatTestDate(status.nextAvailableAt)}
      </p>
    );
  }

  const running = status.state === "in_progress";
  return (
    <Link
      href={href}
      className={cn(
        "group flex min-h-12 items-center gap-3 rounded-2xl border px-3 py-2.5 transition focus-visible:outline-none focus-visible:ring-2",
        dark
          ? "border-amber-200/40 bg-amber-300/15 text-white hover:bg-amber-300/25 focus-visible:ring-white/70"
          : "border-ember-400/40 bg-ember-50 text-ink-950 hover:bg-ember-100 focus-visible:ring-ink-500",
        className
      )}
    >
      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", dark ? "bg-amber-300 text-amber-950" : "bg-ember-400 text-ink-950")}>
        {running ? <PlayCircle aria-hidden className="h-5 w-5" /> : <GraduationCap aria-hidden className="h-5 w-5" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-extrabold leading-tight">
          {running ? "Continue your level test" : `Test out of Level ${level.level} · ${level.cefr}`}
        </span>
        <span className={cn("block text-xs", dark ? "text-white/70" : "text-ink-600")}>
          {running ? "Pick up where you left off" : `${Math.round(status.passMark * 100)}% to pass · once a week · about ${status.minutesPerStage} min`}
        </span>
      </span>
      <ArrowRight aria-hidden className="h-4 w-4 shrink-0 transition group-hover:translate-x-0.5" />
    </Link>
  );
}
