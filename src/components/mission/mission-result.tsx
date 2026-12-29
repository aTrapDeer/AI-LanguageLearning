"use client";

import Link from "next/link";
import { ArrowRight, Lightbulb, MessageCircle } from "lucide-react";
import { SessionSummary, SpeakButton, type SessionSummaryAction } from "@/components/learn";
import type { LanguageConfig } from "@/lib/language-config";
import type { MissionAttemptDto, MissionResultDto } from "@/lib/mission/types";
import { cn } from "@/lib/utils";
import { ObjectiveIcon } from "./objective-checklist";

const OUTCOME_TEXT = { met: "Done", hinted: "Done with a hint", missed: "Missed" } as const;

function titleFor(result: MissionResultDto): string {
  if (result.passed) return "Mission complete!";
  if (result.endReason === "turns") return "Out of turns";
  return "Mission ended";
}

function subtitleFor(result: MissionResultDto): string {
  if (result.passed && result.stars === 3) return "You got there in your own words.";
  if (result.passed) return "You reached the goal. Try again for more stars.";
  const missed = result.objectives.filter((objective) => objective.outcome === "missed").length;
  return `${missed} ${missed === 1 ? "goal" : "goals"} left. Here's what you could say, then try again.`;
}

/** The end of a mission: grade, each goal with ✓ / hint / missed, lines to learn, corrections, next steps. */
export function MissionResult({
  attempt,
  result,
  language,
  unitId,
  nextHref,
  onRetry,
  listHref,
}: {
  attempt: MissionAttemptDto;
  result: MissionResultDto;
  language: LanguageConfig;
  unitId: string | null;
  nextHref: string | null;
  onRetry: () => void;
  listHref: string;
}) {
  const retry: SessionSummaryAction = { label: "Try again", onClick: onRetry };
  const primary: SessionSummaryAction = result.passed ? (nextHref ? { label: "Next mission", href: nextHref } : { label: "All missions", href: listHref }) : retry;
  const secondary: SessionSummaryAction = result.passed ? retry : { label: "All missions", href: listHref };
  const learnLines = result.objectives.filter((objective) => objective.outcome !== "met" && objective.phrase);
  const activity = result.activity;

  return (
    <SessionSummary
      title={titleFor(result)}
      subtitle={subtitleFor(result)}
      stars={result.stars}
      passed={result.passed}
      xpGained={result.xpAwarded}
      streak={activity?.streak}
      goalJustReached={activity?.goalJustReached}
      dailyXp={activity?.dailyXp}
      dailyGoal={activity?.dailyGoal}
      stats={[
        { label: "Score", value: `${result.score}%` },
        { label: "Turns", value: `${attempt.turnsUsed}/${attempt.turnBudget}` },
      ]}
      primaryAction={primary}
      secondaryAction={secondary}
      className="mb-6"
    >
      <section aria-labelledby="mission-goals-title">
        <h3 id="mission-goals-title" className="text-xl font-extrabold">
          Goals
        </h3>
        <ul className="mt-3 space-y-2.5">
          {result.objectives.map((objective) => (
            <li key={objective.id} className="flex items-start gap-3 text-[17px]">
              <ObjectiveIcon status={objective.outcome} />
              <span className="leading-snug">
                {objective.label}
                <span className={cn("ml-2 text-[15px] font-bold", objective.outcome === "met" ? "text-mint-800" : objective.outcome === "hinted" ? "text-ember-800" : "text-coral-800")}>
                  {OUTCOME_TEXT[objective.outcome]}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {learnLines.length > 0 && (
        <section aria-labelledby="mission-lines-title" className="mt-7">
          <h3 id="mission-lines-title" className="flex items-center gap-2 text-xl font-extrabold">
            <Lightbulb aria-hidden className="h-5 w-5 text-ember-600" />
            What you could have said
          </h3>
          <ul className="mt-3 space-y-2.5">
            {learnLines.map((objective) => (
              <li key={objective.id} className="flex items-start gap-3 rounded-[18px] bg-lilac-100 px-4 py-3.5">
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] leading-snug text-ink-600">{objective.label}</p>
                  <p lang={language.speechLocale} dir={language.rtl ? "rtl" : "ltr"} className={cn("mt-0.5 text-xl font-bold leading-snug", language.rtl && "text-right text-[22px]")}>
                    {objective.phrase!.text}
                  </p>
                  {objective.phrase!.romanization && <p className="text-base text-ink-600">{objective.phrase!.romanization}</p>}
                  <p className="text-base text-ink-600">“{objective.phrase!.translation}”</p>
                </div>
                <SpeakButton text={objective.phrase!.text} romanization={objective.phrase!.romanization} language={language.code} size="sm" prefetch={false} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {result.corrections.length > 0 && (
        <section aria-labelledby="mission-fixes-title" className="mt-7">
          <h3 id="mission-fixes-title" className="text-xl font-extrabold">
            Worth remembering
          </h3>
          <ul className="mt-3 space-y-2.5">
            {result.corrections.map((correction, index) => (
              <li key={`${correction.original}-${index}`} className="rounded-[18px] bg-ember-50 px-4 py-3.5 text-[17px]">
                <span dir={language.rtl ? "rtl" : undefined} className="rounded-md bg-coral-200 px-1.5 text-coral-800 line-through decoration-coral-400">
                  {correction.original}
                </span>
                <span aria-hidden className="mx-1 text-ink-600">
                  →
                </span>
                <span className="sr-only"> should be </span>
                <span dir={language.rtl ? "rtl" : undefined} className="rounded-md bg-mint-200 px-1.5 font-bold text-mint-800">
                  {correction.corrected}
                </span>
                <span className="mt-1.5 block text-base text-ink-600">{correction.explanation}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <nav aria-label="More practice" className="mt-7 flex flex-col border-t border-line">
        <Link
          href={unitId ? `/learn/${encodeURIComponent(language.code)}?unit=${encodeURIComponent(unitId)}` : `/learn/${encodeURIComponent(language.code)}`}
          className="flex min-h-14 items-center gap-3 border-b border-line py-2 text-[17px] font-bold hover:text-ink-500"
        >
          <MessageCircle aria-hidden className="h-5 w-5" />
          Practise this freely with your tutor
          <ArrowRight aria-hidden className="ml-auto h-5 w-5" />
        </Link>
        <Link href="/dashboard" className="flex min-h-14 items-center gap-3 border-b border-line py-2 text-[17px] font-bold hover:text-ink-500">
          Back to dashboard
          <ArrowRight aria-hidden className="ml-auto h-5 w-5" />
        </Link>
      </nav>
    </SessionSummary>
  );
}
