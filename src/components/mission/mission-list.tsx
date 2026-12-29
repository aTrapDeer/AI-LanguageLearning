"use client";

import Link from "next/link";
import { ChevronRight, Lock, PlayCircle } from "lucide-react";
import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import brand from "@/components/brand/brand.module.css";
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
    <span className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-quiet">
      <Lock aria-hidden className="h-4 w-4" />
      Locked
    </span>
  ) : mission.activeAttemptId ? (
    <span className="rounded-full bg-ember-200 px-2.5 py-0.5 text-[15px] font-bold">In progress</span>
  ) : mission.passed ? (
    <StarRating stars={mission.bestStars} size="sm" />
  ) : (
    <span className="rounded-full bg-lilac-200 px-2.5 py-0.5 text-[15px] font-bold text-ink-700">New</span>
  );

  const body = (
    <>
      <span
        aria-hidden
        className={cn(
          "flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[26px]",
          featured ? "bg-white/60 sm:h-16 sm:w-16 sm:text-[34px]" : "bg-lilac-100",
          !mission.unlocked && "opacity-60 grayscale"
        )}
      >
        {mission.emoji}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block text-balance text-lg font-extrabold leading-tight", featured && "sm:text-2xl")}>{mission.title}</span>
        <span className={cn("mt-1 block text-pretty text-base leading-snug", !featured && "text-quiet")}>{mission.unlocked ? mission.goal : mission.lockReason}</span>
        {!featured && <span className="mt-2 flex">{status}</span>}
      </span>
      {featured && <ChevronRight aria-hidden className="h-6 w-6 shrink-0" />}
    </>
  );

  const classes = cn(
    "flex w-full gap-4 rounded-[20px] p-4 text-left",
    featured
      ? "items-center bg-field sm:p-6"
      : mission.unlocked
        ? "h-full items-start bg-white shadow-[inset_0_0_0_2px_#dedbe1,0_3px_#dedbe1] hover:bg-lilac-50"
        : "h-full items-start bg-[#f3f0ee]"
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
      layout="page"
      language={languageCode}
      exitHref="/dashboard"
      exitLabel="Back to dashboard"
      topBarCenter={
        <div className="min-w-0">
          <p className="truncate text-lg font-extrabold leading-tight">Missions</p>
          <p className="truncate text-[15px] leading-tight text-quiet">{language.name}</p>
        </div>
      }
    >
      {!list && !error && (
        <div className="flex flex-1 items-center justify-center" role="status">
          <TypingIndicator label="Loading missions" />
        </div>
      )}
      {error && (
        <div role="alert" className="m-auto max-w-sm text-center text-lg">
          <p>{error}</p>
          <button type="button" onClick={() => setReloadKey((key) => key + 1)} className={cn(brand.cta, "mt-5")}>
            Try again
          </button>
        </div>
      )}
      {list && (
        <div className="flex flex-col gap-9 pb-10">
          <header>
            <h1 className="text-balance text-[32px] font-extrabold leading-[1.1] sm:text-[44px]">Talk your way to the goal</h1>
            <p className="mt-3 max-w-[52ch] text-pretty text-[17px] leading-snug text-quiet">
              Short role-plays in {language.name}. Each one unlocks with a unit on your path.
            </p>
            {left !== null && list.available && (
              <p className="mt-3 inline-flex items-center gap-2 text-base font-bold">
                <PlayCircle aria-hidden className="h-5 w-5 text-ink-500" />
                {left} of {list.dailyLimit} left today
              </p>
            )}
          </header>

          {!list.available && <MissionUnavailable language={languageCode} />}

          {next && list.available && (
            <section aria-labelledby="next-mission-title">
              <h2 id="next-mission-title" className="mb-3.5 text-[22px] font-extrabold leading-tight sm:text-[26px]">
                {next.activeAttemptId ? "Pick up where you left off" : "Up next"}
              </h2>
              <MissionCard mission={next} featured />
            </section>
          )}

          {levels.map((level) => {
            const info = getLevelInfo(level);
            return (
              <section key={level} aria-labelledby={`missions-level-${level}`}>
                <h2 id={`missions-level-${level}`} className="mb-3.5 text-[22px] font-extrabold leading-tight sm:text-[26px]">
                  Level {level} · {info.cefr} {info.label}
                </h2>
                <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
