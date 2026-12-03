"use client";

import Link from "next/link";
import { ArrowRight, Lock, Target } from "lucide-react";
import { useMissionList } from "./mission-api";

/**
 * The dashboard's practice-panel row for missions: the next mission to play (or what unlocks the first
 * one). Styled like the panel's other rows.
 */
export function MissionPracticeLink({ language }: { language: string }) {
  const list = useMissionList(language);
  const next = list?.missions.find((mission) => mission.id === list.nextMissionId) ?? null;
  const noneOpen = Boolean(list && list.missions.every((mission) => !mission.unlocked));

  let description = "Role-play with a goal: get to the end in the language to pass.";
  if (next) description = `${next.activeAttemptId ? "Continue" : "Next"}: ${next.emoji} ${next.title}`;
  else if (noneOpen) description = list?.missions[0]?.lockReason ?? description;
  else if (list) description = "Replay for more stars — new missions unlock on your path.";

  return (
    <Link
      href={next?.href ?? `/mission?lang=${encodeURIComponent(language)}`}
      className="group flex items-center gap-4 rounded-2xl px-3 py-3.5 transition hover:bg-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-500"
    >
      <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[0.9rem] bg-emerald-200 text-emerald-900">
        {noneOpen ? <Lock aria-hidden className="h-5 w-5" /> : <Target aria-hidden className="h-5 w-5" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-ink-950">Missions</span>
        <span className="mt-0.5 line-clamp-2 block text-sm leading-snug text-ink-600">{description}</span>
      </span>
      <ArrowRight aria-hidden className="h-4 w-4 shrink-0 text-ink-300 transition group-hover:translate-x-0.5 group-hover:text-ink-700" />
    </Link>
  );
}

/** The tutor scenario picker's "Missions" section: up to three open missions and a link to all of them. */
export function MissionPickerSection({ language }: { language: string }) {
  const list = useMissionList(language);
  if (!list || !list.available) return null;

  const open = list.missions.filter((mission) => mission.unlocked);
  const next = open.find((mission) => mission.id === list.nextMissionId);
  const shown = [...(next ? [next] : []), ...open.filter((mission) => mission !== next && !mission.passed), ...open.filter((mission) => mission !== next && mission.passed)].slice(0, 3);
  const allHref = `/mission?lang=${encodeURIComponent(language)}`;

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-indigo-100/70">Missions · graded</h2>
        <Link href={allHref} className="text-xs font-semibold text-amber-200 underline-offset-2 hover:underline">
          See all
        </Link>
      </div>
      {shown.length === 0 ? (
        <Link href={allHref} className="flex items-start gap-3 rounded-2xl bg-white/5 p-3.5 text-sm text-indigo-100/80 ring-1 ring-white/10 hover:bg-white/10">
          <Lock aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{list.missions[0]?.lockReason ?? "Missions unlock as you pass units on your path."}</span>
        </Link>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {shown.map((mission) => (
            <li key={mission.id}>
              <Link
                href={mission.href}
                className="flex w-full items-start gap-3 rounded-2xl bg-white/10 p-3.5 text-left text-white ring-1 ring-white/15 transition hover:bg-white/15 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/50"
              >
                <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-2xl">
                  {mission.emoji}
                </span>
                <span className="min-w-0">
                  <span className="block font-bold leading-tight">{mission.title}</span>
                  <span className="mt-0.5 block text-sm leading-snug text-indigo-100/80">
                    {mission.activeAttemptId ? "In progress — pick it up" : mission.passed ? `Passed · ${"★".repeat(mission.bestStars)}` : mission.goal}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
