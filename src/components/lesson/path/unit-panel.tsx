"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, Headphones, Lock, MessageCircle, RotateCcw, Target } from "lucide-react";
import brand from "@/components/brand/brand.module.css";
import { StarRating } from "@/components/learn";
import type { StoryPathUnit } from "@/lib/story/api-types";
import { sceneForUnit, sceneUrl } from "@/lib/unit-scenes";
import { cn } from "@/lib/utils";

export interface UnitPanelProps {
  unit: StoryPathUnit;
  language: string;
  learnerLevel: number;
  previousTitle: string | null;
}

const EXTRA = "flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 text-base font-bold leading-tight lg:min-h-12 lg:justify-start lg:gap-2.5 lg:text-[17px]";

/** The selected unit: its goal, the one big action, and small ways to practise it further. */
export function UnitPanel({ unit, language, learnerLevel, previousTitle }: UnitPanelProps) {
  const lessonHref = `/learn/journey?lang=${encodeURIComponent(language)}&unit=${encodeURIComponent(unit.id)}`;
  const chatHref = `/learn/${encodeURIComponent(language)}?unit=${encodeURIComponent(unit.id)}`;
  const locked = !unit.unlocked;
  const lockReason =
    unit.level > learnerLevel ? `Reach level ${unit.level} to unlock` : previousTitle ? `Finish “${previousTitle}” to unlock` : "Locked";

  const replay = unit.completed && unit.inProgress === null;
  const label = unit.inProgress !== null ? "Continue lesson" : unit.completed ? "Replay with a new lesson" : "Start lesson";
  const story = !locked && unit.story?.available ? unit.story : null;
  const mission = unit.mission ?? null;
  const storyHref = `/learn/story?lang=${encodeURIComponent(language)}&unit=${encodeURIComponent(unit.id)}`;

  return (
    <section aria-labelledby="unit-panel-title" className="rounded-[24px] bg-field p-4 pb-2.5 shadow-[0_0_0_6px_#fcfaf5] sm:p-5 lg:rounded-[30px] lg:p-9 lg:shadow-none">
      <Image src={sceneUrl(sceneForUnit(unit))} alt="" width={586} height={344} unoptimized className="mb-6 hidden h-auto w-full lg:block" />
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <h2 id="unit-panel-title" className="text-balance text-[22px] font-extrabold leading-tight lg:text-[38px] lg:leading-[1.05]">
          {unit.title}
        </h2>
        {unit.completed && <StarRating stars={unit.stars} size="sm" />}
        {!unit.completed && unit.testedOut && (
          <span className="rounded-full bg-white/70 px-2.5 py-0.5 text-sm font-bold" title="You passed this level's test">
            Tested out
          </span>
        )}
      </div>
      {/* Short screens need the room for the path itself. */}
      <p className="mt-1 text-pretty text-base leading-snug max-lg:[@media(max-height:760px)]:hidden lg:mt-3 lg:text-[19px]">{unit.goal}</p>

      {locked ? (
        <p className="mb-1.5 mt-3.5 flex min-h-[54px] items-center justify-center gap-2 rounded-2xl bg-white/60 px-4 py-2 text-center text-base font-bold leading-snug lg:mt-7">
          <Lock aria-hidden className="h-[18px] w-[18px] shrink-0" strokeWidth={2.4} />
          {lockReason}
        </p>
      ) : (
        <Link href={lessonHref} className={cn(brand.cta, "mt-3.5 w-full lg:mt-7")}>
          {label}
          {replay ? <RotateCcw aria-hidden /> : <ArrowRight aria-hidden />}
        </Link>
      )}

      {!locked && (
        <ul className="mt-2 flex justify-center gap-1 lg:mt-5 lg:flex-col lg:gap-0">
          {story && (
            <li className="min-w-0">
              <Link href={storyHref} aria-label={story.completed ? "Listen to the story again" : "Listen to the story"} className={cn(EXTRA, "hover:underline")}>
                <Headphones aria-hidden className="h-5 w-5 shrink-0" />
                <span className="lg:hidden">Story</span>
                <span className="hidden lg:inline">{story.completed ? "Listen to the story again" : "Listen to the story"}</span>
                {story.completed && story.bestCorrect !== null && story.bestTotal !== null && (
                  <span className="inline-flex items-center gap-0.5" aria-label={`Done, best score ${story.bestCorrect} of ${story.bestTotal}`}>
                    <Check aria-hidden className="h-4 w-4" strokeWidth={3} />
                    <span className="hidden lg:inline">
                      {story.bestCorrect} of {story.bestTotal}
                    </span>
                  </span>
                )}
              </Link>
            </li>
          )}
          {mission && (
            <li className="min-w-0">
              {mission.unlocked ? (
                <Link href={mission.href} aria-label={`Mission: ${mission.title}${mission.passed ? `, passed with ${mission.bestStars} of 3 stars` : ""}`} className={cn(EXTRA, "hover:underline")}>
                  <Target aria-hidden className="h-5 w-5 shrink-0" />
                  <span className="lg:hidden">Mission</span>
                  <span className="hidden min-w-0 truncate lg:inline">Mission: {mission.title}</span>
                  {mission.passed && <Check aria-hidden className="h-4 w-4 shrink-0" strokeWidth={3} />}
                </Link>
              ) : (
                <p className={cn(EXTRA, "font-semibold opacity-75")}>
                  <Lock aria-hidden className="h-[18px] w-[18px] shrink-0" />
                  <span className="lg:hidden">Mission</span>
                  <span className="sr-only lg:not-sr-only">
                    {mission.title}. {mission.lockReason ?? "Pass this unit to unlock its mission."}
                  </span>
                </p>
              )}
            </li>
          )}
          <li className="min-w-0">
            <Link href={chatHref} aria-label={`Practise ${unit.title} in chat`} className={cn(EXTRA, "hover:underline")}>
              <MessageCircle aria-hidden className="h-5 w-5 shrink-0" />
              <span className="lg:hidden">Chat</span>
              <span className="hidden lg:inline">Practise it with your tutor</span>
            </Link>
          </li>
        </ul>
      )}
    </section>
  );
}
