"use client";

import { Loader2, Lock } from "lucide-react";
import { useEffect, useState } from "react";
import { LevelTestEntry } from "@/components/level-test/level-test-entry";
import { AppSheet, AppSheetContent } from "@/components/ui/app-sheet";
import type { LevelTestStatus } from "@/lib/level-test/types";
import { LEVELS } from "@/lib/levels";
import { cn } from "@/lib/utils";

export interface LevelDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  language: string;
  languageName: string;
  currentLevel: number;
  testStatus: LevelTestStatus | null;
  onChanged: () => void;
}

/**
 * Lets a learner move their level down, with a confirmation step before anything changes. Levels above
 * theirs are shown locked: the way up is the level test (or finishing the level's units).
 */
export function LevelDialog({ open, onOpenChange, language, languageName, currentLevel, testStatus, onChanged }: LevelDialogProps) {
  const [selected, setSelected] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSelected(null);
      setError(null);
    }
  }, [open]);

  const target = selected !== null ? LEVELS[selected - 1] : null;

  const apply = async () => {
    if (!target) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/user/progress", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language, level: target.level }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "Couldn't change your level");
      }
      onChanged();
      onOpenChange(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't change your level");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppSheet open={open} onOpenChange={onOpenChange}>
      <AppSheetContent
        title={target ? `Move to level ${target.level}?` : `Your ${languageName} level`}
        description={
          target
            ? `You'll go from level ${currentLevel} to level ${target.level} (${target.cefr} ${target.label}). Your XP, streak and saved words stay; your path will show level ${target.level}'s units. Coming back up takes finishing the units or passing the level test.`
            : "Lessons too hard? Move down any time. Too easy? Pass the level test to move up."
        }
      >
        {target ? (
          <div className="mt-2 grid gap-2">
            {error && (
              <p role="alert" className="rounded-2xl bg-coral-200 px-4 py-2.5 text-base font-semibold text-coral-800">
                {error}
              </p>
            )}
            <button
              type="button"
              onClick={apply}
              disabled={saving}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-ink-500 font-bold text-white shadow-[0_4px_#433687] transition hover:bg-[#52439f] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ink-300 disabled:opacity-70"
            >
              {saving && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
              Yes, move me to level {target.level}
            </button>
            <button
              type="button"
              onClick={() => setSelected(null)}
              disabled={saving}
              className="h-12 rounded-2xl border border-ink-900/15 font-semibold text-ink-800 transition hover:bg-ink-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-500"
            >
              Pick a different level
            </button>
          </div>
        ) : (
          <>
          <LevelTestEntry status={testStatus} className="mt-1" />
          <ul className="mt-2 grid gap-1.5">
            {LEVELS.map((level) => {
              const isCurrent = level.level === currentLevel;
              const above = level.level > currentLevel;
              return (
                <li key={level.level}>
                  <button
                    type="button"
                    disabled={isCurrent || above}
                    aria-describedby={above ? "level-dialog-locked" : undefined}
                    onClick={() => setSelected(level.level)}
                    aria-current={isCurrent ? "true" : undefined}
                    className={cn(
                      "flex min-h-12 w-full items-center gap-3 rounded-2xl border px-3 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-500",
                      isCurrent ? "border-ink-500 bg-[#e9e3ff]" : above ? "border-ink-900/[0.06] text-ink-500" : "border-ink-900/[0.08] hover:border-ink-900/25 hover:bg-paper"
                    )}
                  >
                    <span
                      className={cn(
                        "inline-flex h-9 w-11 shrink-0 items-center justify-center rounded-xl text-[13px] font-bold",
                        isCurrent ? "bg-ink-500 text-white" : above ? "bg-ink-100 text-ink-500" : "bg-white text-ink-500 shadow-[inset_0_0_0_1.5px_#c8baf5]"
                      )}
                    >
                      {level.cefr}
                    </span>
                    <span className="min-w-0 flex-1 text-sm font-semibold">
                      Level {level.level} · {level.label}
                    </span>
                    {isCurrent && <span className="text-sm font-bold text-ink-500">Current</span>}
                    {above && <Lock aria-hidden className="h-4 w-4 shrink-0 text-ink-400" />}
                  </button>
                </li>
              );
            })}
          </ul>
          {currentLevel < LEVELS.length && (
            <p id="level-dialog-locked" className="text-xs text-ink-600">
              Higher levels open when you finish your level&apos;s units or pass the level test.
            </p>
          )}
          </>
        )}
      </AppSheetContent>
    </AppSheet>
  );
}
