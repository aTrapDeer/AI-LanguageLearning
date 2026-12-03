"use client";

import Link from "next/link";
import { CheckCircle2, ChevronDown, Clock, XCircle, Zap } from "lucide-react";
import { useState } from "react";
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
    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden>
      <div
        className={cn("h-full rounded-full", value >= 85 ? "bg-emerald-500" : value >= 60 ? "bg-amber-400" : "bg-rose-400")}
        style={{ width: `${value}%` }}
      />
    </div>
  );
}

function StageCard({ report, language, defaultOpen }: { report: StageReport; language: string; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const weakUnits = report.byUnit.filter((unit) => unit.total > 0 && unit.correct < unit.total);
  return (
    <section className="rounded-3xl bg-white p-4 text-slate-900 shadow-lg sm:p-5" aria-label={`Level ${report.level} results`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-widest text-slate-500">
            Level {report.level} · {report.cefr} {report.label}
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums">
            {report.correct}/{report.total} <span className="text-base font-bold text-slate-500">({percent(report.correct, report.total)}%)</span>
          </p>
          <p className="text-sm text-slate-600">
            {report.required} needed to pass
            {report.timedOut ? " · ran out of time" : ""}
          </p>
        </div>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-sm font-extrabold",
            report.passed ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
          )}
        >
          {report.passed ? <CheckCircle2 aria-hidden className="h-4 w-4" /> : <XCircle aria-hidden className="h-4 w-4" />}
          {report.passed ? "Passed" : "Not passed"}
        </span>
      </div>

      <dl className="mt-4 grid gap-2.5">
        {SKILLS.filter((skill) => report.bySkill[skill.key].total > 0).map((skill) => (
          <div key={skill.key} className="grid grid-cols-[7.5rem_minmax(0,1fr)_3rem] items-center gap-2 text-sm">
            <dt className="font-semibold text-slate-700">{skill.label}</dt>
            <dd className="contents">
              <Bar correct={report.bySkill[skill.key].correct} total={report.bySkill[skill.key].total} />
              <span className="text-right font-mono text-xs tabular-nums text-slate-600">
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
        className="mt-4 flex h-11 w-full items-center justify-between rounded-xl border border-slate-200 px-3 text-sm font-bold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
      >
        {weakUnits.length > 0 || report.missed.length > 0 ? `What to study (${report.missed.length} missed)` : "By unit"}
        <ChevronDown aria-hidden className={cn("h-4 w-4 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="mt-3 space-y-4">
          <ul className="grid gap-1.5">
            {report.byUnit.map((unit) => (
              <li key={unit.unitId} className="flex items-center gap-2 text-sm">
                <span aria-hidden>{unit.emoji}</span>
                <span className="min-w-0 flex-1 truncate">{unit.title}</span>
                <span className={cn("font-mono text-xs tabular-nums", unit.correct === unit.total ? "text-emerald-700" : "text-rose-700")}>
                  {unit.correct}/{unit.total}
                </span>
              </li>
            ))}
          </ul>
          {report.missed.length > 0 && (
            <ul className="grid gap-2" aria-label="Missed questions">
              {report.missed.map((entry, index) => (
                <li key={index} className="rounded-2xl bg-slate-50 px-3 py-2 text-sm">
                  <p className="text-slate-600">
                    {entry.format === "listen" ? (
                      <TargetText text={entry.prompt} language={language} showRomanization={false} className="font-semibold text-slate-800" />
                    ) : (
                      `“${entry.prompt}”`
                    )}
                  </p>
                  <p className="mt-0.5">
                    <span className="font-semibold text-emerald-800">Answer: </span>
                    {entry.format === "type" || entry.format === "build" || entry.format === "recall" ? (
                      <TargetText text={entry.expected} language={language} showRomanization={false} className="font-bold" />
                    ) : (
                      <span className="font-bold">{entry.expected}</span>
                    )}
                  </p>
                  {entry.given && <p className="text-xs text-rose-700">You: {entry.given}</p>}
                  {!entry.given && <p className="text-xs text-slate-500">Skipped</p>}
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
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 pb-4">
      <section className="rounded-3xl bg-white p-6 text-center text-slate-900 shadow-xl" aria-labelledby="test-result-title">
        <div aria-hidden className="text-5xl">
          {moved ? "🏆" : result.endedBy === "expired" ? "⏱️" : "🧭"}
        </div>
        <h1 id="test-result-title" className="mt-2 text-2xl font-extrabold">
          {moved ? `You're now Level ${landed.level}` : `You stay at Level ${landed.level}`}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {landed.cefr} · {landed.label}
        </p>
        <p className="mt-3 text-sm leading-relaxed text-slate-700">
          {moved
            ? `You tested out of ${testedOut.length === 1 ? `Level ${testedOut[0]}` : `Levels ${testedOut[0]}–${testedOut.at(-1)}`}. ${
                testedOut.length === 1 ? "Its units are" : "Their units are"
              } open on your path, marked “tested out”, and you can still play them for stars.`
            : result.endedBy === "expired"
              ? "The test timed out, so unanswered questions counted as wrong. Your level hasn't changed."
              : lastStage
                ? `You needed ${lastStage.required} of ${lastStage.total} (${Math.round(result.passMark * 100)}%) to move up. Your level hasn't changed — keep working through Level ${landed.level}.`
                : "Your level hasn't changed."}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 text-left">
          <div className="rounded-2xl border-2 border-amber-200 bg-amber-50 px-3 py-2">
            <p className="flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-amber-700">
              <Zap aria-hidden className="h-3.5 w-3.5" /> XP
            </p>
            <p className="text-xl font-extrabold tabular-nums">+{result.xpAwarded}</p>
          </div>
          <div className="rounded-2xl border-2 border-indigo-200 bg-indigo-50 px-3 py-2">
            <p className="flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-indigo-700">
              <Clock aria-hidden className="h-3.5 w-3.5" /> Next test
            </p>
            <p className="text-base font-extrabold">{result.nextAvailableAt ? formatTestDate(result.nextAvailableAt) : "Any time"}</p>
          </div>
        </div>
        <div className="mt-5 flex flex-col gap-3">
          <Link
            href={pathHref}
            className="inline-flex h-12 items-center justify-center rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-6 font-bold text-white shadow-md transition hover:from-indigo-500 hover:to-purple-500 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-300"
          >
            {moved ? `See Level ${landed.level} on your path` : "Back to your path"}
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex h-12 items-center justify-center rounded-xl border-2 border-slate-200 px-6 font-bold text-slate-700 transition hover:bg-slate-50"
          >
            Dashboard
          </Link>
        </div>
      </section>

      {result.stages.map((report, index) => (
        <StageCard key={report.level} report={report} language={language} defaultOpen={index === result.stages.length - 1 && !report.passed} />
      ))}

      {result.knowledge && (result.knowledge.verified.length > 0 || result.knowledge.strengthened.length > 0 || result.knowledge.needsWork.length > 0) && (
        <section className="rounded-3xl bg-white p-4 text-slate-900 shadow-lg sm:p-5">
          <KnowledgeSummary summary={result.knowledge} language={language} />
        </section>
      )}
    </div>
  );
}
