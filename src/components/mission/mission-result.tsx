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
  if (result.passed && result.stars === 3) return "Flawless — you got there in your own words.";
  if (result.passed) return "You reached the goal. Try again for more stars.";
  const missed = result.objectives.filter((objective) => objective.outcome === "missed").length;
  return `${missed} ${missed === 1 ? "goal" : "goals"} left. Here's what you could say — then try again.`;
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
        <h3 id="mission-goals-title" className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Goals
        </h3>
        <ul className="mt-2 space-y-2">
          {result.objectives.map((objective) => (
            <li key={objective.id} className="flex items-start gap-2.5 text-sm">
              <ObjectiveIcon status={objective.outcome} />
              <span className="pt-0.5 leading-snug text-slate-800">
                {objective.label}
                <span className={cn("ml-1.5 text-xs font-semibold", objective.outcome === "met" ? "text-emerald-700" : objective.outcome === "hinted" ? "text-amber-700" : "text-rose-700")}>
                  {OUTCOME_TEXT[objective.outcome]}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {learnLines.length > 0 && (
        <section aria-labelledby="mission-lines-title" className="mt-5">
          <h3 id="mission-lines-title" className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
            <Lightbulb aria-hidden className="h-3.5 w-3.5" />
            What you could have said
          </h3>
          <ul className="mt-2 space-y-2">
            {learnLines.map((objective) => (
              <li key={objective.id} className="flex items-start gap-2 rounded-xl bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-slate-500">{objective.label}</p>
                  <p lang={language.speechLocale} dir={language.rtl ? "rtl" : "ltr"} className={cn("mt-0.5 font-semibold leading-snug text-slate-900", language.rtl && "text-right text-lg")}>
                    {objective.phrase!.text}
                  </p>
                  {objective.phrase!.romanization && <p className="text-sm italic text-slate-500">{objective.phrase!.romanization}</p>}
                  <p className="text-sm text-slate-600">“{objective.phrase!.translation}”</p>
                </div>
                <SpeakButton text={objective.phrase!.text} romanization={objective.phrase!.romanization} language={language.code} size="sm" prefetch={false} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {result.corrections.length > 0 && (
        <section aria-labelledby="mission-fixes-title" className="mt-5">
          <h3 id="mission-fixes-title" className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Worth remembering
          </h3>
          <ul className="mt-2 space-y-2">
            {result.corrections.map((correction, index) => (
              <li key={`${correction.original}-${index}`} className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm ring-1 ring-amber-200">
                <span dir={language.rtl ? "rtl" : undefined} className="rounded bg-rose-100 px-1 text-rose-800 line-through decoration-rose-400">
                  {correction.original}
                </span>
                <span aria-hidden className="mx-1 text-amber-700">
                  →
                </span>
                <span className="sr-only"> should be </span>
                <span dir={language.rtl ? "rtl" : undefined} className="rounded bg-emerald-100 px-1 font-semibold text-emerald-800">
                  {correction.corrected}
                </span>
                <span className="mt-1 block text-[13px] text-amber-900/80">{correction.explanation}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <nav aria-label="More practice" className="mt-5 flex flex-col gap-1 border-t border-slate-100 pt-3 text-sm">
        <Link
          href={unitId ? `/learn/${encodeURIComponent(language.code)}?unit=${encodeURIComponent(unitId)}` : `/learn/${encodeURIComponent(language.code)}`}
          className="flex items-center gap-2 rounded-lg px-2 py-2 font-semibold text-indigo-700 hover:bg-indigo-50"
        >
          <MessageCircle aria-hidden className="h-4 w-4" />
          Practise this freely with your tutor
          <ArrowRight aria-hidden className="ml-auto h-4 w-4" />
        </Link>
        <Link href="/dashboard" className="flex items-center gap-2 rounded-lg px-2 py-2 font-semibold text-slate-600 hover:bg-slate-50">
          Back to dashboard
          <ArrowRight aria-hidden className="ml-auto h-4 w-4" />
        </Link>
      </nav>
    </SessionSummary>
  );
}
