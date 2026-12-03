"use client";

import Link from "next/link";
import { CheckCircle2, Headphones, Lock, MessageCircle, Play, RotateCcw, Target } from "lucide-react";
import { StarRating } from "@/components/learn";
import type { StoryPathUnit } from "@/lib/story/api-types";
import { cn } from "@/lib/utils";

export interface UnitPanelProps {
  unit: StoryPathUnit;
  language: string;
  learnerLevel: number;
  previousTitle: string | null;
}

/** The selected unit's goal and the single primary action for it. */
export function UnitPanel({ unit, language, learnerLevel, previousTitle }: UnitPanelProps) {
  const lessonHref = `/learn/journey?lang=${encodeURIComponent(language)}&unit=${encodeURIComponent(unit.id)}`;
  const chatHref = `/learn/${encodeURIComponent(language)}?unit=${encodeURIComponent(unit.id)}`;
  const locked = !unit.unlocked;
  const lockReason =
    unit.level > learnerLevel ? `Reach level ${unit.level} to unlock` : previousTitle ? `Finish “${previousTitle}” to unlock` : "Locked";

  const label = unit.inProgress !== null ? "Continue lesson" : unit.completed ? "Replay with a new lesson" : "Start lesson";
  const Icon = unit.completed && unit.inProgress === null ? RotateCcw : Play;
  const story = unit.story?.available ? unit.story : null;
  const mission = unit.mission ?? null;
  const storyHref = `/learn/story?lang=${encodeURIComponent(language)}&unit=${encodeURIComponent(unit.id)}`;

  return (
    <section aria-labelledby="unit-panel-title" className="rounded-3xl bg-white p-4 text-slate-900 shadow-2xl sm:p-5">
      <div className="flex items-start gap-3">
        <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-3xl">
          {unit.emoji}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2">
            <h2 id="unit-panel-title" className="text-lg font-extrabold leading-tight">
              {unit.title}
            </h2>
            {unit.completed && <StarRating stars={unit.stars} size="sm" />}
            {!unit.completed && unit.testedOut && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-amber-800" title="You passed this level's test">
                Tested out
              </span>
            )}
          </div>
          <p className="mt-0.5 text-sm text-slate-600">{unit.goal}</p>
        </div>
      </div>

      <div className="mt-4 flex gap-2">
        {locked ? (
          <span className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-slate-100 px-4 text-sm font-bold text-slate-500">
            <Lock aria-hidden className="h-4 w-4" />
            {lockReason}
          </span>
        ) : (
          <Link
            href={lessonHref}
            className={cn(
              "inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-base font-extrabold text-white shadow-md transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-300",
              "bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500"
            )}
          >
            <Icon aria-hidden className="h-5 w-5" />
            {label}
          </Link>
        )}
        {!locked && (
          <Link
            href={chatHref}
            aria-label={`Practise ${unit.title} in chat`}
            title="Practise in chat"
            className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-slate-200 text-slate-600 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200"
          >
            <MessageCircle aria-hidden className="h-5 w-5" />
          </Link>
        )}
      </div>

      {story && (
        <Link
          href={storyHref}
          className="mt-2 flex h-12 items-center gap-3 rounded-xl border-2 border-amber-200 bg-amber-50 px-3 text-amber-900 transition hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-200"
        >
          <Headphones aria-hidden className="h-5 w-5 shrink-0 text-amber-600" />
          <span className="flex-1 text-sm font-extrabold">{story.completed ? "Listen to the story again" : "Listen to the story"}</span>
          {story.completed && story.bestCorrect !== null && story.bestTotal !== null && (
            <span className="inline-flex items-center gap-1 text-sm font-bold text-emerald-700" aria-label={`Done, best score ${story.bestCorrect} of ${story.bestTotal}`}>
              <CheckCircle2 aria-hidden className="h-4 w-4" />
              {story.bestCorrect}/{story.bestTotal}
            </span>
          )}
        </Link>
      )}

      {mission &&
        (mission.unlocked ? (
          <Link
            href={mission.href}
            className="mt-2 flex min-h-12 items-center gap-3 rounded-xl border-2 border-indigo-200 bg-indigo-50 px-3 py-2 text-indigo-950 transition hover:bg-indigo-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-200"
          >
            <Target aria-hidden className="h-5 w-5 shrink-0 text-indigo-600" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold uppercase tracking-wide text-indigo-600">Mission</span>
              <span className="block truncate text-sm font-extrabold">
                <span aria-hidden>{mission.emoji}</span> {mission.title}
              </span>
            </span>
            {mission.passed ? (
              <span className="inline-flex items-center gap-1 text-sm font-bold text-emerald-700" aria-label={`Passed, ${mission.bestStars} of 3 stars`}>
                <CheckCircle2 aria-hidden className="h-4 w-4" />
                <StarRating stars={mission.bestStars} size="sm" />
              </span>
            ) : (
              <span className="text-sm font-bold text-indigo-700">Play</span>
            )}
          </Link>
        ) : (
          <div className="mt-2 flex min-h-12 items-center gap-3 rounded-xl border-2 border-slate-100 bg-slate-50 px-3 py-2 text-slate-500">
            <Lock aria-hidden className="h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 text-sm">
              <span className="font-bold text-slate-700">
                <span aria-hidden>{mission.emoji}</span> {mission.title}
              </span>
              <span className="block text-xs">{mission.lockReason ?? "Pass this unit to unlock its mission."}</span>
            </span>
          </div>
        ))}
    </section>
  );
}
