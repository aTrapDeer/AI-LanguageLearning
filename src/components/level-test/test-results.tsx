"use client";

import Link from "next/link";
import { CheckCircle2, ChevronDown, Clock, Compass, Trophy, XCircle, Zap } from "lucide-react";
import { useState } from "react";
import brand from "@/components/brand/brand.module.css";
import { KnowledgeSummary } from "@/components/learn";
import { TargetText } from "@/components/lesson/target-text";
import { getLevelInfo } from "@/lib/levels";
import type { StageReport, TestResult, TestSkill } from "@/lib/level-test/types";
import { cn } from "@/lib/utils";
import { formatTestDate } from "./level-test-api";

const SKILLS: Array<{ key: TestSkill; label: string }> = [
  { key: "words", label: "Words" },
  { key: "sentences", label: "Sentences" },
  { key: "story", label: "Listening story" },
];

function percent(correct: number, total: number) {
  return total > 0 ? Math.round((correct / total) * 100) : 0;
}

function Bar({ correct, total }: { correct: number; total: number }) {
  const value = percent(correct, total);
  return (
    <div className="h-3 w-full overflow-hidden rounded-full bg-lilac-100" aria-hidden>
      <div
        className={cn("h-full rounded-full", value >= 85 ? "bg-[#1f8a5b]" : value >= 60 ? "bg-ember-400" : "bg-coral-400")}
        style={{ width: `${value}%` }}
      />
    </div>
  );
}

function StageCard({ report, language, defaultOpen }: { report: StageReport; language: string; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const weakUnits = report.byUnit.filter((unit) => unit.total > 0 && unit.correct < unit.total);
  return (
    <section className="rounded-[24px] p-5 shadow-[inset_0_0_0_2px_#dedbe1] sm:p-6" aria-label={`Level ${report.level} results`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-semibold text-quiet">
            Level {report.level} · {report.cefr} {report.label}
          </p>
          <p className="mt-0.5 text-[32px] font-extrabold leading-tight tabular-nums">
            {report.correct}/{report.total} <span className="text-lg font-bold text-quiet">({percent(report.correct, report.total)}%)</span>
          </p>
          <p className="text-base text-quiet">
            {report.required} needed to pass
            {report.timedOut ? " · ran out of time" : ""}
          </p>
        </div>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-base font-bold leading-none",
            report.passed ? "bg-mint-200 text-mint-800" : "bg-coral-200 text-coral-800"
          )}
        >
          {report.passed ? <CheckCircle2 aria-hidden className="h-4 w-4" /> : <XCircle aria-hidden className="h-4 w-4" />}
          {report.passed ? "Passed" : "Not passed"}
        </span>
      </div>

      <dl className="mt-4 grid gap-2.5">
        {SKILLS.filter((skill) => report.bySkill[skill.key].total > 0).map((skill) => (
          <div key={skill.key} className="grid grid-cols-[7.5rem_minmax(0,1fr)_3rem] items-center gap-2 text-base">
            <dt className="font-semibold leading-tight">{skill.label}</dt>
            <dd className="contents">
              <Bar correct={report.bySkill[skill.key].correct} total={report.bySkill[skill.key].total} />
              <span className="text-right font-bold tabular-nums">
                {report.bySkill[skill.key].correct}/{report.bySkill[skill.key].total}
              </span>
            </dd>
          </div>
        ))}
      </dl>

      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="mt-5 flex h-12 w-full items-center justify-between rounded-2xl bg-lilac-100 px-4 text-[17px] font-bold hover:bg-lilac-200"
      >
        {weakUnits.length > 0 || report.missed.length > 0 ? `What to study (${report.missed.length} missed)` : "By unit"}
        <ChevronDown aria-hidden className={cn("h-5 w-5 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="mt-4 space-y-5">
          <ul className="divide-y divide-line">
            {report.byUnit.map((unit) => (
              <li key={unit.unitId} className="flex items-center gap-3 py-2.5 text-[17px]">
                <span className="min-w-0 flex-1 truncate">{unit.title}</span>
                <span className={cn("font-bold tabular-nums", unit.correct === unit.total ? "text-mint-800" : "text-coral-800")}>
                  {unit.correct}/{unit.total}
                </span>
              </li>
            ))}
          </ul>
          {report.missed.length > 0 && (
            <ul className="grid gap-2" aria-label="Missed questions">
              {report.missed.map((entry, index) => (
                <li key={index} className="rounded-[18px] bg-lilac-100 px-4 py-3 text-[17px] leading-snug">
                  <p className="text-ink-600">
                    {entry.format === "listen" ? (
                      <TargetText text={entry.prompt} language={language} showRomanization={false} className="font-semibold text-ink-900" />
                    ) : (
                      `“${entry.prompt}”`
                    )}
                  </p>
                  <p className="mt-0.5">
                    <span className="font-semibold text-mint-800">Answer: </span>
                    {entry.format === "type" || entry.format === "build" || entry.format === "recall" ? (
                      <TargetText text={entry.expected} language={language} showRomanization={false} className="font-bold" />
                    ) : (
                      <span className="font-bold">{entry.expected}</span>
                    )}
                  </p>
                  {entry.given && <p className="mt-0.5 text-base text-coral-800">You: {entry.given}</p>}
                  {!entry.given && <p className="mt-0.5 text-base text-quiet">Skipped</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

export function TestResults({ result, language, pathHref }: { result: TestResult; language: string; pathHref: string }) {
  const landed = getLevelInfo(result.finalLevel);
  const moved = result.levelChanged;
  const lastStage = result.stages.at(-1);
  const testedOut = result.testedOutLevels;
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 pb-2">
      <section className="text-center" aria-labelledby="test-result-title">
        <span aria-hidden className="mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-field">
          {moved ? <Trophy strokeWidth={1.8} className="h-12 w-12" /> : result.endedBy === "expired" ? <Clock strokeWidth={1.8} className="h-12 w-12" /> : <Compass strokeWidth={1.8} className="h-12 w-12" />}
        </span>
        <h1 id="test-result-title" className="mt-5 text-balance text-[38px] font-extrabold leading-[1.08] sm:text-[46px]">
          {moved ? `You're now Level ${landed.level}` : `You stay at Level ${landed.level}`}
        </h1>
        <p className="mt-1.5 text-[17px] font-semibold text-quiet">
          {landed.cefr} {landed.label}
        </p>
        <p className="mt-4 text-pretty text-[17px] leading-snug">
          {moved
            ? `You tested out of ${testedOut.length === 1 ? `Level ${testedOut[0]}` : `Levels ${testedOut[0]}–${testedOut.at(-1)}`}. ${
                testedOut.length === 1 ? "Its units are" : "Their units are"
              } open on your path, marked “tested out”, and you can still play them for stars.`
            : result.endedBy === "expired"
              ? "The test timed out, so unanswered questions counted as wrong. Your level hasn't changed."
              : lastStage
                ? `You needed ${lastStage.required} of ${lastStage.total} (${Math.round(result.passMark * 100)}%) to move up. Your level hasn't changed. Keep working through Level ${landed.level}.`
                : "Your level hasn't changed."}
        </p>
        <div className="mt-6 grid grid-cols-2 gap-3 text-left">
          <div className="rounded-[18px] bg-ember-50 px-4 py-3">
            <p className="flex items-center gap-1.5 text-base font-semibold text-ink-600">
              <Zap aria-hidden className="h-[18px] w-[18px]" /> XP
            </p>
            <p className="text-2xl font-extrabold leading-tight tabular-nums">+{result.xpAwarded}</p>
          </div>
          <div className="rounded-[18px] bg-lilac-100 px-4 py-3">
            <p className="flex items-center gap-1.5 text-base font-semibold text-ink-600">
              <Clock aria-hidden className="h-[18px] w-[18px]" /> Next test
            </p>
            <p className="text-xl font-extrabold leading-tight">{result.nextAvailableAt ? formatTestDate(result.nextAvailableAt) : "Any time"}</p>
          </div>
        </div>
        <div className="mt-5 flex flex-col gap-3">
          <Link
            href={pathHref}
            className={brand.cta}
          >
            {moved ? `See Level ${landed.level} on your path` : "Back to your path"}
          </Link>
          <Link
            href="/dashboard"
            className={brand.ghost}
          >
            Home
          </Link>
        </div>
      </section>

      {result.stages.map((report, index) => (
        <StageCard key={report.level} report={report} language={language} defaultOpen={index === result.stages.length - 1 && !report.passed} />
      ))}

      {result.knowledge && (result.knowledge.verified.length > 0 || result.knowledge.strengthened.length > 0 || result.knowledge.needsWork.length > 0) && (
        <section className="rounded-[24px] p-5 shadow-[inset_0_0_0_2px_#dedbe1] sm:p-6">
          <KnowledgeSummary summary={result.knowledge} language={language} />
        </section>
      )}
    </div>
  );
}
