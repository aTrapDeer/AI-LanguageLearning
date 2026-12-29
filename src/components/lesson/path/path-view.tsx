"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import brand from "@/components/brand/brand.module.css";
import { useLevelTestStatus } from "@/components/level-test/level-test-api";
import { LevelTestEntry } from "@/components/level-test/level-test-entry";
import { useLearnSummary } from "@/hooks/use-learn-summary";
import { usePrepareLesson } from "@/hooks/use-prepare-lesson";
import { getSupportedLanguageName } from "@/lib/language-config";
import type { PathUnit } from "@/lib/lesson/api-types";
import type { StoryPathResponse } from "@/lib/story/api-types";
import { cn } from "@/lib/utils";
import { CheckpointCard } from "./checkpoint-card";
import { PathHeader } from "./path-header";
import { UnitNode } from "./unit-node";
import { UnitPanel } from "./unit-panel";

const OFFSETS = [0, 56, 84, 56, 0, -56, -84, -56];

function usePath(language: string, level: number | null) {
  const [path, setPath] = useState<StoryPathResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (level === null) return;
    const controller = new AbortController();
    setError(null);
    fetch(`/api/lessons/path?${new URLSearchParams({ language, level: String(level) })}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Couldn't load your path.");
        setPath((await response.json()) as StoryPathResponse);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : "Couldn't load your path.");
      });
    return () => controller.abort();
  }, [language, level]);

  return { path: path && path.level === level && path.language === language ? path : null, error };
}

/** The current unit: an unfinished one, else the first unlocked unit not yet passed. */
function pickCurrent(units: PathUnit[]): PathUnit | null {
  return (
    units.find((unit) => unit.unlocked && unit.inProgress !== null) ??
    units.find((unit) => unit.unlocked && !unit.completed) ??
    null
  );
}

export function PathView({ language, notice }: { language: string; notice?: string | null }) {
  const { summary, loading, error: summaryError } = useLearnSummary(language);
  const [viewLevel, setViewLevel] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (summary && viewLevel === null) setViewLevel(summary.level);
  }, [summary, viewLevel]);

  const { path, error: pathError } = usePath(language, viewLevel);
  const levelTest = useLevelTestStatus(summary?.hasProgress ? language : null, summary?.level);
  const units = useMemo(() => path?.units ?? [], [path]);
  const current = useMemo(() => pickCurrent(units), [units]);
  // The "Continue"/"Start" stop on the path: have its lesson ready before the learner taps it.
  usePrepareLesson(language, current && !current.completed ? current.id : null, Boolean(path?.hasProgress));
  const selected = units.find((unit) => unit.id === selectedId) ?? current ?? units[0] ?? null;

  useEffect(() => setSelectedId(null), [viewLevel]);

  const languageName = getSupportedLanguageName(language);
  const setupHref = `/account-setup?${new URLSearchParams({ mode: "add-language", lang: language, redirect: `/learn/journey?lang=${language}` })}`;

  let body: ReactNode;
  if (summary && !summary.hasProgress) {
    body = (
      <div className="mx-auto max-w-xl rounded-[26px] bg-field px-6 py-10 text-center sm:px-10 sm:py-14">
        <h1 className="text-balance text-[34px] font-extrabold leading-tight sm:text-[46px]">Start learning {languageName}</h1>
        <p className="mx-auto mt-3 max-w-[36ch] text-pretty text-lg leading-snug">Add {languageName} to your account and we&apos;ll set up your path at the right level.</p>
        <Link href={setupHref} className={cn(brand.cta, "mt-7 w-full sm:w-auto")}>
          Add {languageName}
        </Link>
      </div>
    );
  } else if (summaryError || pathError) {
    body = (
      <div className="mx-auto mt-10 max-w-md text-center" role="alert">
        <p className="text-xl font-bold">{summaryError ?? pathError}</p>
        <button type="button" onClick={() => window.location.reload()} className={cn(brand.cta, "mt-5")}>
          Reload
        </button>
      </div>
    );
  } else if (loading || !summary || !path || viewLevel === null) {
    body = (
      <div className="mx-auto max-w-md space-y-7" aria-busy="true" aria-label="Loading your path">
        <div className="h-24 rounded-[22px] bg-paper-deep motion-safe:animate-pulse" />
        {OFFSETS.slice(0, 6).map((offset, index) => (
          <div key={index} className="flex justify-center" style={{ transform: `translateX(${offset}px)` }}>
            <div className="h-[80px] w-[80px] rounded-full bg-paper-deep motion-safe:animate-pulse" />
          </div>
        ))}
      </div>
    );
  } else {
    const index = selected ? units.findIndex((unit) => unit.id === selected.id) : -1;
    body = (
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,430px)] lg:items-start lg:gap-x-16">
        <PathHeader
          summary={summary}
          viewLevel={viewLevel}
          completedInView={units.filter((unit) => unit.completed).length}
          totalInView={units.length}
          onLevelChange={setViewLevel}
          testEntry={<LevelTestEntry status={levelTest.status} />}
        />
        {notice && (
          <p role="status" className="mt-4 rounded-2xl bg-lilac-200 px-4 py-2.5 text-base font-bold lg:col-start-1">
            {notice}
          </p>
        )}
        <ol className="relative mx-auto mt-9 flex w-full max-w-xs flex-col items-center gap-7 pb-6 lg:col-start-1 lg:mt-12" aria-label={`Level ${viewLevel} units`}>
          {units.map((unit, unitIndex) => {
            const checkpoint = path.checkpoints?.find((entry) => entry.afterUnitId === unit.id);
            return (
              <Fragment key={unit.id}>
                <li>
                  <UnitNode
                    unit={unit}
                    offset={OFFSETS[unitIndex % OFFSETS.length]}
                    isCurrent={current?.id === unit.id}
                    isSelected={selected?.id === unit.id}
                    onSelect={() => setSelectedId(unit.id)}
                  />
                </li>
                {checkpoint && (
                  <li>
                    <CheckpointCard checkpoint={checkpoint} language={language} />
                  </li>
                )}
              </Fragment>
            );
          })}
        </ol>
        {selected && (
          // Follows along at the bottom on phones; beside the path on larger screens.
          <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom)+10px)] z-10 -mx-2 lg:bottom-auto lg:top-24 lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:mx-0">
            <UnitPanel unit={selected} language={language} learnerLevel={path.learnerLevel} previousTitle={index > 0 ? units[index - 1].title : null} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={brand.page} data-field={language}>
      <div className={cn(brand.wrap, "min-h-[100dvh] max-w-[1060px] pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-[5rem] md:pt-[6.5rem] lg:pb-16")}>{body}</div>
    </div>
  );
}
