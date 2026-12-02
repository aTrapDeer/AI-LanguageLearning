"use client";

import Link from "next/link";
import { ChevronRight, Lock, PlayCircle } from "lucide-react";
import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import { LessonShell, StarRating } from "@/components/learn";
import { TypingIndicator } from "@/components/chat/typing-indicator";
import { getLanguageConfig, type SupportedLanguageCode } from "@/lib/language-config";
import { getLevelInfo } from "@/lib/levels";
import type { MissionListResponse, MissionSummaryDto } from "@/lib/mission/types";
import { cn } from "@/lib/utils";
import { MissionUnavailable } from "./mission-briefing";
import { fetchMissionList } from "./mission-api";

function MissionCard({ mission, featured = false }: { mission: MissionSummaryDto; featured?: boolean }) {
  const status = !mission.unlocked ? (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-100/70">
      <Lock aria-hidden className="h-3.5 w-3.5" />
      Locked
    </span>
  ) : mission.activeAttemptId ? (
    <span className="rounded-full bg-amber-300 px-2 py-0.5 text-xs font-bold text-amber-950">In progress</span>
  ) : mission.passed ? (
    <StarRating stars={mission.bestStars} size="sm" surface="dark" />
  ) : (
    <span className="rounded-full bg-white/15 px-2 py-0.5 text-xs font-bold text-white">New</span>
  );

  const body = (
    <>
      <span
        aria-hidden
        className={cn(
          "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-2xl",
          featured ? "bg-white/40" : "bg-white/10",
          !mission.unlocked && "grayscale"
        )}
      >
        {mission.emoji}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="font-bold leading-tight">{mission.title}</span>
          {!featured && <span className="shrink-0 whitespace-nowrap">{status}</span>}
        </span>
        <span className={cn("mt-0.5 block text-sm leading-snug", featured ? "text-slate-800" : "text-indigo-100/80")}>
          {mission.unlocked ? mission.goal : mission.lockReason}
        </span>
      </span>
      {mission.unlocked && <ChevronRight aria-hidden className={cn("h-5 w-5 shrink-0", featured ? "text-slate-700" : "text-white/50")} />}
    </>
  );

  const classes = cn(
    "flex w-full items-center gap-3 rounded-2xl p-3.5 text-left transition focus-visible:outline-none focus-visible:ring-4",
    featured
      ? "bg-gradient-to-br from-amber-300 to-orange-400 text-slate-900 shadow-lg hover:brightness-105 focus-visible:ring-amber-200"
      : mission.unlocked
        ? "bg-white/10 text-white ring-1 ring-white/15 hover:bg-white/15 focus-visible:ring-white/50"
        : "bg-white/5 text-white/80 ring-1 ring-white/10"
  );

  return mission.unlocked ? (
    <Link href={mission.href} className={classes}>
      {body}
    </Link>
  ) : (
    <div className={classes} aria-disabled>
      {body}
    </div>
  );
}

/** Every mission, by level: locked, new, in progress, or passed with stars. */
export function MissionList({ language: languageCode }: { language: SupportedLanguageCode }) {
  const language = getLanguageConfig(languageCode)!;
  const { data: session } = useSession();
  const userId = session?.user?.id ?? null;
  const [list, setList] = useState<MissionListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    setError(null);
    fetchMissionList(languageCode, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setList(next);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : "Couldn't load missions.");
      });
    return () => controller.abort();
  }, [languageCode, reloadKey, userId]);

  const next = list?.missions.find((mission) => mission.id === list.nextMissionId) ?? null;
  const levels = list ? Array.from(new Set(list.missions.map((mission) => mission.level))) : [];
  const left = list && list.dailyLimit !== null ? Math.max(0, list.dailyLimit - list.attemptsToday) : null;

  return (
    <LessonShell
      exitHref="/dashboard"
      exitLabel="Back to dashboard"
      topBarCenter={
        <div className="min-w-0">
          <p className="truncate text-base font-bold leading-tight">Missions</p>
          <p className="truncate text-xs text-indigo-100/80">
            <span aria-hidden>{language.flag} </span>
            {language.name}
          </p>
        </div>
      }
    >
      {!list && !error && (
        <div className="flex flex-1 items-center justify-center" role="status">
          <TypingIndicator label="Loading missions" />
        </div>
      )}
      {error && (
        <div role="alert" className="mx-auto mt-10 max-w-sm rounded-2xl bg-white/10 p-5 text-center text-sm ring-1 ring-white/15">
          <p>{error}</p>
          <button type="button" onClick={() => setReloadKey((key) => key + 1)} className="mt-3 rounded-full bg-white px-4 py-2 font-semibold text-indigo-700">
            Try again
          </button>
        </div>
      )}
      {list && (
        <div className="flex flex-col gap-6 pb-8">
          <header>
            <h1 className="text-2xl font-extrabold tracking-tight">Missions</h1>
            <p className="mt-1 text-sm leading-relaxed text-indigo-100/80">
              Short role-plays with a goal. Talk your way to the end in {language.name} to pass — each one unlocks with a unit on your path.
            </p>
            {left !== null && list.available && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold">
                <PlayCircle aria-hidden className="h-3.5 w-3.5 text-amber-200" />
                {left} of {list.dailyLimit} left today
              </p>
            )}
          </header>

          {!list.available && <MissionUnavailable language={languageCode} />}

          {next && list.available && (
            <section aria-labelledby="next-mission-title">
              <h2 id="next-mission-title" className="mb-2 text-xs font-bold uppercase tracking-wider text-indigo-100/70">
                {next.activeAttemptId ? "Pick up where you left off" : "Up next"}
              </h2>
              <MissionCard mission={next} featured />
            </section>
          )}

          {levels.map((level) => {
            const info = getLevelInfo(level);
            return (
              <section key={level} aria-labelledby={`missions-level-${level}`}>
                <h2 id={`missions-level-${level}`} className="mb-2 text-xs font-bold uppercase tracking-wider text-indigo-100/70">
                  Level {level} · {info.cefr} {info.label}
                </h2>
                <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {list.missions
                    .filter((mission) => mission.level === level)
                    .map((mission) => (
                      <li key={mission.id}>
                        <MissionCard mission={mission} />
                      </li>
                    ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </LessonShell>
  );
}
