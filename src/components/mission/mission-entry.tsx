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
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-[26px] font-extrabold leading-tight">Missions</h2>
        <Link href={allHref} className="inline-flex min-h-11 items-center text-base font-bold text-ink-500 underline-offset-4 hover:underline">
          See all
        </Link>
      </div>
      {shown.length === 0 ? (
        <Link href={allHref} className="flex items-start gap-3 rounded-[20px] bg-lilac-100 p-4 text-base leading-snug text-ink-600 hover:bg-lilac-200">
          <Lock aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
          <span>{list.missions[0]?.lockReason ?? "Missions unlock as you pass units on your path."}</span>
        </Link>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {shown.map((mission) => (
            <li key={mission.id}>
              <Link
                href={mission.href}
                className="flex h-full w-full items-center gap-4 rounded-[20px] p-4 text-left bg-white shadow-[inset_0_0_0_2px_#dedbe1,0_3px_#dedbe1] hover:bg-lilac-50"
              >
                <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-lilac-100 text-[26px]">
                  {mission.emoji}
                </span>
                <span className="min-w-0">
                  <span className="block text-lg font-extrabold leading-tight">{mission.title}</span>
                  <span className="mt-1 block text-pretty text-base leading-snug text-quiet">
                    {mission.activeAttemptId ? "In progress. Pick it up." : mission.passed ? `Passed · ${"★".repeat(mission.bestStars)}` : mission.goal}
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
