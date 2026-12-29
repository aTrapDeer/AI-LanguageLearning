"use client";

import Link from "next/link";
import { Lock } from "lucide-react";
import { useMissionList } from "./mission-api";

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
