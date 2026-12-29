"use client";

import Link from "next/link";
import { BookOpen, Headphones, Map as MapIcon, RotateCcw, Target } from "lucide-react";
import { KnowledgeSummary, SessionSummary, type SessionSummaryAction } from "@/components/learn";
import brand from "@/components/brand/brand.module.css";
import type { CompleteLessonResponse, StartLessonResponse } from "@/lib/lesson/api-types";
import { sceneForUnit } from "@/lib/unit-scenes";
import { cn } from "@/lib/utils";
import { TargetText } from "../target-text";

export interface LessonCompleteProps {
  language: string;
  lesson: StartLessonResponse;
  result: CompleteLessonResponse;
  bestCombo: number;
  pathHref: string;
  onReplay: () => void;
}

function wordsHeading(total: number, added: number) {
  if (added === total) return `${total} word${total === 1 ? "" : "s"} added to your review deck`;
  if (added === 0) return `${total} words practised, all already in your review deck`;
  return `${total} words practised · ${added} new in your review deck`;
}

/** End-of-lesson screen: stars, XP, streak, celebrations, the words added to the deck and what's next. */
export function LessonComplete({ language, lesson, result, bestCombo, pathHref, onReplay }: LessonCompleteProps) {
  const activity = result.activity;
  const passed = result.stars >= 1;
  const unitHref = (unitId: string) => `/learn/journey?lang=${encodeURIComponent(language)}&unit=${encodeURIComponent(unitId)}`;
  const chatHref = `/learn/${encodeURIComponent(language)}?unit=${encodeURIComponent(lesson.unit.id)}`;
  const missed = result.words.filter((word) => word.missed).length;
  const newCount = result.words.filter((word) => word.isNew).length;

  const primary: SessionSummaryAction = !passed
    ? { label: "Try again", onClick: onReplay }
    : result.nextUnit && result.nextUnit.id !== lesson.unit.id
      ? { label: `Next: ${result.nextUnit.title}`, href: unitHref(result.nextUnit.id) }
      : { label: "Back to your path", href: pathHref };

  const title = !passed ? "Good effort!" : result.stars === 3 ? "Perfect lesson!" : "Lesson complete!";
  const subtitle = !passed
    ? `${result.correctCount} of ${result.totalCount} right first time. Get half right to pass this unit.`
    : result.alreadyCompleted
      ? "You already finished this lesson."
      : `${lesson.unit.title} · ${result.correctCount} of ${result.totalCount} right first time`;

  return (
    <div className="flex flex-1 flex-col items-center justify-center py-2">
      <SessionSummary
        title={title}
        scene={passed ? sceneForUnit(lesson.unit) : undefined}
        passed={passed}
        subtitle={subtitle}
        stars={result.stars}
        accuracy={result.accuracy}
        xpGained={result.xpAwarded}
        streak={activity?.streak.current}
        leveledUp={activity?.leveledUp}
        level={activity?.level}
        goalJustReached={activity?.goalJustReached}
        dailyXp={activity?.dailyXp}
        dailyGoal={activity?.dailyGoal}
        stats={bestCombo >= 3 ? [{ label: "Best combo", value: bestCombo }] : []}
        primaryAction={primary}
        secondaryAction={{ label: "Practise in chat", href: chatHref }}
      >
        {result.words.length > 0 && (
          <div>
            <h3 className="text-[17px] font-bold">{wordsHeading(result.words.length, newCount)}</h3>
            <ul className="mt-2 flex flex-wrap gap-2">
              {result.words.map((word) => (
                <li
                  key={word.word}
                  title={word.missed ? `${word.translation}, due for review now` : word.translation}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[15px]",
                    word.missed ? "bg-ember-100" : "bg-lilac-100"
                  )}
                >
                  <TargetText text={word.word} language={language} showRomanization={false} className="font-bold" />
                  <span className="text-ink-600">{word.translation}</span>
                </li>
              ))}
            </ul>
            {missed > 0 && <p className="mt-2 text-[15px] text-ember-800">Highlighted words come up for review first.</p>}
          </div>
        )}
        <KnowledgeSummary summary={result.knowledge} language={language} className={result.words.length > 0 ? "mt-6 border-t border-line pt-5" : undefined} />
      </SessionSummary>

      <div className="mt-7 w-full max-w-md space-y-4">
        {passed && result.storyAvailable !== false && (
          <Link
            href={`/learn/story?lang=${encodeURIComponent(language)}&unit=${encodeURIComponent(lesson.unit.id)}`}
            className="flex items-center gap-3.5 rounded-[20px] bg-field p-4 text-left"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/60">
              <Headphones aria-hidden className="h-6 w-6" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-extrabold leading-tight">Listen to the story</span>
              <span className="mt-0.5 block text-[15px] leading-snug">A short conversation that uses these words</span>
            </span>
          </Link>
        )}
        {lesson.plan.culture && (
          <div className="rounded-[20px] bg-lilac-100 p-4 text-left">
            <p className="text-base font-bold">Did you know?</p>
            <p className="mt-1 text-pretty text-base leading-relaxed text-ink-600">{lesson.plan.culture}</p>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-0 text-ink-500">
          <Link href={`/flashcards?lang=${encodeURIComponent(language)}`} className={cn(brand.textlink, "!text-base")}>
            <BookOpen aria-hidden />
            {missed > 0 ? `Review ${missed} tricky word${missed === 1 ? "" : "s"}` : "Review words"}
          </Link>
          {(result.knowledge?.needsWork.length ?? 0) + (result.knowledge?.seenInContext ?? 0) > 0 && (
            <Link href={`/practice?lang=${encodeURIComponent(language)}`} className={cn(brand.textlink, "!text-base")}>
              <Target aria-hidden />
              Smart practice
            </Link>
          )}
          {passed && (
            <button type="button" onClick={onReplay} className={cn(brand.textlink, "!text-base")}>
              <RotateCcw aria-hidden />
              Replay unit
            </button>
          )}
          <Link href={pathHref} className={cn(brand.textlink, "!text-base")}>
            <MapIcon aria-hidden />
            Your path
          </Link>
        </div>
      </div>
    </div>
  );
}
