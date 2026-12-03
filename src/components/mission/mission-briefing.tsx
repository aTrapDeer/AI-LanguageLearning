"use client";

import Link from "next/link";
import { Lightbulb, Lock, MessageSquareText, Mic, Timer } from "lucide-react";
import { StarRating } from "@/components/learn";
import type { LanguageConfig } from "@/lib/language-config";
import type { MissionDetailResponse } from "@/lib/mission/types";

/** What the learner reads before starting: who, where, what to achieve, and the goal checklist. In English. */
export function MissionBriefing({ detail, language }: { detail: MissionDetailResponse; language: LanguageConfig }) {
  const { mission, summary, lastResult } = detail;

  return (
    <article aria-labelledby="mission-title" className="flex flex-col gap-4 pb-4">
      <header className="flex items-start gap-3">
        <span aria-hidden className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-3xl ring-1 ring-white/15">
          {mission.emoji}
        </span>
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wider text-amber-200">Mission · Level {mission.level}</p>
          <h1 id="mission-title" className="text-2xl font-extrabold leading-tight tracking-tight">
            {mission.title}
          </h1>
          {lastResult && (
            <p className="mt-1 flex items-center gap-2 text-sm text-indigo-100/80">
              {summary.passed ? (
                <>
                  <StarRating stars={summary.bestStars} size="sm" surface="dark" />
                  <span>Best {summary.bestScore ?? lastResult.score}%</span>
                </>
              ) : (
                <span>Last try: {lastResult.score}% — not passed yet</span>
              )}
            </p>
          )}
        </div>
      </header>

      <section className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/15">
        <p className="text-[15px] leading-relaxed">
          You&apos;re talking to <strong className="text-white">{mission.characterName}</strong>, {mission.characterRole}.
        </p>
        <p className="mt-1 text-sm leading-relaxed text-indigo-100/80">{mission.setting}</p>
        <h2 className="mt-4 text-xs font-bold uppercase tracking-wider text-indigo-100/70">Your goal</h2>
        <p className="mt-1 text-[15px] font-semibold leading-snug text-white">{mission.goal}</p>
        {mission.details.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm leading-snug text-indigo-50">
            {mission.details.map((detailLine) => (
              <li key={detailLine} className="flex gap-2">
                <span aria-hidden className="text-amber-200">•</span>
                <span>{detailLine}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/15">
        <h2 className="text-xs font-bold uppercase tracking-wider text-indigo-100/70">To pass, in {language.name}</h2>
        <ol className="mt-2 space-y-2">
          {mission.objectives.map((objective, index) => (
            <li key={objective.id} className="flex items-start gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/15 text-xs font-bold tabular-nums">{index + 1}</span>
              <span className="pt-0.5 text-[15px] leading-snug">{objective.label}</span>
            </li>
          ))}
        </ol>
      </section>

      <ul className="grid grid-cols-1 gap-2 text-sm text-indigo-50 sm:grid-cols-3">
        <li className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 ring-1 ring-white/10">
          <Timer aria-hidden className="h-4 w-4 shrink-0 text-amber-200" />
          {mission.turnBudget} turns to get there
        </li>
        <li className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 ring-1 ring-white/10">
          <Mic aria-hidden className="h-4 w-4 shrink-0 text-amber-200" />
          Speak or type in {language.name}
        </li>
        <li className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 ring-1 ring-white/10">
          <Lightbulb aria-hidden className="h-4 w-4 shrink-0 text-amber-200" />
          Hints help, but count a little less
        </li>
      </ul>
    </article>
  );
}

/** Shown instead of the start button when the mission isn't open yet. */
export function MissionLocked({ reason, language }: { reason: string; language: string }) {
  return (
    <div role="status" className="rounded-2xl bg-white/10 p-4 text-sm ring-1 ring-white/15">
      <p className="flex items-center gap-2 font-semibold text-white">
        <Lock aria-hidden className="h-4 w-4 text-amber-200" />
        Locked
      </p>
      <p className="mt-1 text-indigo-50">{reason}</p>
      <Link
        href={`/learn/journey?lang=${encodeURIComponent(language)}`}
        className="mt-3 inline-flex h-11 items-center justify-center rounded-xl bg-white px-4 font-bold text-indigo-700 shadow hover:bg-indigo-50"
      >
        Go to your path
      </Link>
    </div>
  );
}

/** No model configured (or it is down): missions can't run, so point to what still works. */
export function MissionUnavailable({ language, compact = false }: { language: string; compact?: boolean }) {
  return (
    <div role="status" className="rounded-2xl bg-white/10 p-4 text-sm text-indigo-50 ring-1 ring-white/15">
      <p className="flex items-center gap-2 font-semibold text-white">
        <MessageSquareText aria-hidden className="h-4 w-4 text-amber-200" />
        Missions are taking a break
      </p>
      <p className="mt-1">
        {compact ? "Your progress is saved — come back to finish this mission later." : "Role-play missions aren't available right now."} Lessons and reviews still work.
      </p>
      <Link
        href={`/learn/journey?lang=${encodeURIComponent(language)}`}
        className="mt-3 inline-flex h-11 items-center justify-center rounded-xl bg-white px-4 font-bold text-indigo-700 shadow hover:bg-indigo-50"
      >
        Continue your lessons
      </Link>
    </div>
  );
}
