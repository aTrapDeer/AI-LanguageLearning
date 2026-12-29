"use client";

import Link from "next/link";
import { BookOpen, Map as MapIcon, Target } from "lucide-react";
import { useState, type ReactNode } from "react";
import { KnowledgeSummary, SessionSummary } from "@/components/learn";
import type { CompleteStoryResponse, StartStoryResponse } from "@/lib/story/api-types";
import { sceneForUnit } from "@/lib/unit-scenes";

export interface StoryCompleteProps {
  story: StartStoryResponse;
  result: CompleteStoryResponse;
  pathHref: string;
  onReplay: () => void;
  /** The whole conversation with translations, to read back. */
  transcript: ReactNode;
}

function subtitleFor(result: CompleteStoryResponse): string {
  const score = `${result.correctCount} of ${result.totalCount} right`;
  if (result.alreadyCompleted) return `${score} · already saved`;
  if (result.firstCompletion) return score;
  if (result.improved) return `${score} · a new best!`;
  return `${score} · best ${result.best.correct}/${result.best.total}`;
}

/** End of a story: score, XP, streak, the words it strengthened and the full conversation to read back. */
export function StoryComplete({ story, result, pathHref, onReplay, transcript }: StoryCompleteProps) {
  const [showTranscript, setShowTranscript] = useState(true);
  const activity = result.activity;
  const perfect = result.correctCount === result.totalCount;
  const language = story.language;
  const stats = [{ label: "Best", value: `${result.best.correct}/${result.best.total}` }];

  return (
    <div className="flex flex-1 flex-col items-center gap-8 pb-4">
      <SessionSummary
        title={perfect ? "Perfect listening!" : result.correctCount * 2 >= result.totalCount ? "Story complete!" : "Good effort!"}
        scene={sceneForUnit(story.unit)}
        subtitle={subtitleFor(result)}
        accuracy={result.accuracy}
        xpGained={result.xpAwarded}
        streak={activity?.streak.current}
        goalJustReached={activity?.goalJustReached}
        dailyXp={activity?.dailyXp}
        dailyGoal={activity?.dailyGoal}
        stats={stats}
        primaryAction={{ label: "Back to your path", href: pathHref }}
        secondaryAction={{ label: "Listen again", onClick: onReplay }}
      >
        {result.transcriptRevealed && <p className="text-[17px] leading-snug text-quiet">You looked at the transcript this time. Next time, try listening first.</p>}
        {!result.firstCompletion && !result.improved && !result.alreadyCompleted && (
          <p className="text-[17px] leading-snug text-quiet">Replays only earn XP when you beat your best, but they still train your ear.</p>
        )}
        <KnowledgeSummary summary={result.knowledge} language={language} className={result.transcriptRevealed ? "mt-3" : undefined} />
      </SessionSummary>

      <section className="w-full max-w-md border-t border-line pt-5" aria-labelledby="story-transcript-title">
        <div className="flex items-center justify-between gap-3">
          <h2 id="story-transcript-title" className="text-[22px] font-extrabold leading-tight">
            The conversation
          </h2>
          <button type="button" onClick={() => setShowTranscript(!showTranscript)} aria-expanded={showTranscript} className="inline-flex h-11 items-center text-base font-bold text-ink-500 hover:underline">
            {showTranscript ? "Hide" : "Show"}
          </button>
        </div>
        {showTranscript && <div className="mt-3">{transcript}</div>}
      </section>

      <div className="flex flex-wrap items-center justify-center gap-x-6 text-base font-bold">
        <Link href={`/flashcards?lang=${encodeURIComponent(language)}`} className="inline-flex h-11 items-center gap-2 hover:underline">
          <BookOpen aria-hidden className="h-5 w-5 text-ink-500" />
          Review words
        </Link>
        <Link href={`/practice?lang=${encodeURIComponent(language)}`} className="inline-flex h-11 items-center gap-2 hover:underline">
          <Target aria-hidden className="h-5 w-5 text-ink-500" />
          Smart practice
        </Link>
        <Link href={pathHref} className="inline-flex h-11 items-center gap-2 hover:underline">
          <MapIcon aria-hidden className="h-5 w-5 text-ink-500" />
          Your path
        </Link>
      </div>
    </div>
  );
}
