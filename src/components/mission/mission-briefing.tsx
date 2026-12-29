"use client";

import Link from "next/link";
import { Lightbulb, Lock, MessageSquareText, Mic, Timer } from "lucide-react";
import brand from "@/components/brand/brand.module.css";
import { StarRating } from "@/components/learn";
import type { LanguageConfig } from "@/lib/language-config";
import type { MissionDetailResponse } from "@/lib/mission/types";
import { cn } from "@/lib/utils";

/** What the learner reads before starting: who, where, what to achieve, and the goal checklist. In English. */
export function MissionBriefing({ detail, language }: { detail: MissionDetailResponse; language: LanguageConfig }) {
  const { mission, summary, lastResult } = detail;

  return (
    <article aria-labelledby="mission-title" className="flex flex-col gap-7 pb-6">
      <header className="flex items-center gap-4">
        <span aria-hidden className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-field text-[34px] sm:h-20 sm:w-20 sm:text-[42px]">
          {mission.emoji}
        </span>
        <div className="min-w-0">
          <p className="text-base font-semibold text-quiet">Mission · Level {mission.level}</p>
          <h1 id="mission-title" className="text-balance text-[32px] font-extrabold leading-[1.1] sm:text-[44px]">
            {mission.title}
          </h1>
          {lastResult && (
            <p className="mt-1.5 flex items-center gap-2 text-base text-quiet">
              {summary.passed ? (
                <>
                  <StarRating stars={summary.bestStars} size="sm" />
                  <span>Best {summary.bestScore ?? lastResult.score}%</span>
                </>
              ) : (
                <span>Last try: {lastResult.score}%, not passed yet</span>
              )}
            </p>
          )}
        </div>
      </header>

      <section className="rounded-[24px] bg-lilac-100 p-5 sm:p-7">
        <p className="text-lg leading-snug">
          You&apos;re talking to <strong className="font-extrabold">{mission.characterName}</strong>, {mission.characterRole}.
        </p>
        <p className="mt-1.5 text-pretty text-[17px] leading-snug text-ink-600">{mission.setting}</p>
        <h2 className="mt-5 text-base font-semibold text-ink-600">Your goal</h2>
        <p className="mt-1 text-balance text-[22px] font-extrabold leading-tight sm:text-[26px]">{mission.goal}</p>
        {mission.details.length > 0 && (
          <ul className="mt-4 space-y-1.5 text-[17px] leading-snug">
            {mission.details.map((detailLine) => (
              <li key={detailLine} className="flex gap-2">
                <span aria-hidden className="text-ink-500">•</span>
                <span>{detailLine}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-[22px] font-extrabold leading-tight sm:text-[26px]">To pass, in {language.name}</h2>
        <ol className="mt-3 divide-y divide-line border-y border-line">
          {mission.objectives.map((objective, index) => (
            <li key={objective.id} className="flex items-center gap-3.5 py-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-lilac-200 text-base font-extrabold tabular-nums">{index + 1}</span>
              <span className="text-lg leading-snug">{objective.label}</span>
            </li>
          ))}
        </ol>
      </section>

      <ul className="grid grid-cols-1 gap-2.5 text-base text-quiet sm:grid-cols-3 sm:gap-5">
        <li className="flex items-center gap-2.5 leading-snug">
          <Timer aria-hidden className="h-5 w-5 shrink-0 text-ink-500" />
          {mission.turnBudget} turns to get there
        </li>
        <li className="flex items-center gap-2.5 leading-snug">
          <Mic aria-hidden className="h-5 w-5 shrink-0 text-ink-500" />
          Speak or type in {language.name}
        </li>
        <li className="flex items-center gap-2.5 leading-snug">
          <Lightbulb aria-hidden className="h-5 w-5 shrink-0 text-ink-500" />
          Hints help, but count a little less
        </li>
      </ul>
    </article>
  );
}

/** Shown instead of the start button when the mission isn't open yet. */
export function MissionLocked({ reason, language }: { reason: string; language: string }) {
  return (
    <div role="status" className="rounded-[20px] bg-lilac-100 p-4 text-base leading-snug">
      <p className="flex items-center gap-2 text-lg font-extrabold">
        <Lock aria-hidden className="h-5 w-5 text-ink-500" />
        Locked
      </p>
      <p className="mt-1">{reason}</p>
      <Link
        href={`/learn/journey?lang=${encodeURIComponent(language)}`}
        className={cn(brand.cta, "mt-4")}
      >
        Go to your path
      </Link>
    </div>
  );
}

/** No model configured (or it is down): missions can't run, so point to what still works. */
export function MissionUnavailable({ language, compact = false }: { language: string; compact?: boolean }) {
  return (
    <div role="status" className="rounded-[20px] bg-lilac-100 p-4 text-base leading-snug">
      <p className="flex items-center gap-2 text-lg font-extrabold">
        <MessageSquareText aria-hidden className="h-5 w-5 text-ink-500" />
        Missions are taking a break
      </p>
      <p className="mt-1">
        {compact ? "Your progress is saved. Come back to finish this mission later." : "Role-play missions aren't available right now."} Lessons and reviews still work.
      </p>
      <Link
        href={`/learn/journey?lang=${encodeURIComponent(language)}`}
        className={cn(brand.cta, "mt-4")}
      >
        Continue your lessons
      </Link>
    </div>
  );
}
