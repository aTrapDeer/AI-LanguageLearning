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
export function LevelTestEntry({ status, className }: { status: LevelTestStatus | null; className?: string }) {
  if (!status || status.state === "max_level" || status.state === "no_progress") return null;
  const href = levelTestHref(status.language);
  const level = getLevelInfo(status.learnerLevel);

  if (status.state === "cooldown") {
    return (
      <p className={cn("flex items-center gap-2 text-base text-quiet", className)}>
        <CalendarClock aria-hidden className="h-5 w-5 shrink-0" />
        Next level test: {formatTestDate(status.nextAvailableAt)}
      </p>
    );
  }

  const running = status.state === "in_progress";
  return (
    <Link
      href={href}
      className={cn(
        "group flex min-h-16 items-center gap-3.5 rounded-[20px] bg-white px-3.5 py-3 text-ink-900 shadow-[inset_0_0_0_2px_#dedbe1,0_3px_#dedbe1] transition-colors hover:bg-lilac-50",
        className
      )}
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-lilac-200 text-ink-500">
        {running ? <PlayCircle aria-hidden className="h-6 w-6" /> : <GraduationCap aria-hidden className="h-6 w-6" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-extrabold leading-tight">{running ? "Continue your level test" : `Test out of Level ${level.level}`}</span>
        <span className="mt-0.5 block text-[15px] leading-snug text-quiet">
          {running ? "Pick up where you left off" : `${Math.round(status.passMark * 100)}% to pass · once a week · about ${status.minutesPerStage} min`}
        </span>
      </span>
      <ArrowRight aria-hidden className="h-5 w-5 shrink-0 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}
