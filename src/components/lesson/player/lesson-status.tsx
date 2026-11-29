"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import type { CurriculumUnit } from "@/lib/curriculum";
import type { LessonErrorCode } from "@/lib/lesson/api-types";

/** Short "what you'll learn" lines from the unit's curriculum entry. */
export function learnLines(unit: Pick<CurriculumUnit, "vocabularyDomain" | "grammarFocus">): string[] {
  const words = unit.vocabularyDomain
    .split(/,\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  const lines = [
    words.length > 0 ? `Words: ${words.slice(0, 4).join(", ")}${words.length > 4 ? "…" : ""}` : null,
    unit.grammarFocus ? `Grammar: ${unit.grammarFocus.split(";")[0].trim()}` : null,
    "Listen, match and build sentences",
  ];
  return lines.filter((line): line is string => Boolean(line));
}

/** Honest status for how long the learner has been waiting; no made-up percentages. */
function waitingMessage(seconds: number): string {
  if (seconds < 3) return "Getting your lesson ready…";
  if (seconds < 15) return "Writing a fresh lesson for this unit. The first one takes a few seconds.";
  return "Still putting it together. Thanks for waiting.";
}

/** Shown while a lesson is being fetched or generated (a first-time generation takes several seconds). */
export function LessonLoading({ unit }: { unit: Pick<CurriculumUnit, "emoji" | "title" | "goal" | "vocabularyDomain" | "grammarFocus"> | null }) {
  const reduceMotion = usePrefersReducedMotion();
  const [seconds, setSeconds] = useState(0);
  const lines = unit ? learnLines(unit) : [];
  const line = lines.length > 0 ? lines[Math.floor(seconds / 3) % lines.length] : null;

  useEffect(() => {
    const startedAt = Date.now();
    const interval = window.setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 500);
    return () => window.clearInterval(interval);
  }, []);

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center" role="status" aria-live="polite">
      <motion.div
        aria-hidden
        className="text-7xl"
        animate={reduceMotion ? undefined : { y: [0, -12, 0] }}
        transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
      >
        {unit?.emoji ?? "📘"}
      </motion.div>
      <div className="max-w-sm">
        <p className="text-2xl font-extrabold">{unit?.title ?? "Your lesson"}</p>
        {unit?.goal && <p className="mt-2 text-balance text-white/85">{unit.goal}</p>}
      </div>

      {line && (
        <div className="w-full max-w-sm rounded-2xl bg-white/10 px-4 py-3" aria-hidden>
          <p className="text-xs font-bold uppercase tracking-wider text-white/60">What you&apos;ll learn</p>
          <motion.p
            key={line}
            initial={reduceMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="mt-1 min-h-[2.5rem] text-pretty text-[15px] font-semibold text-white"
          >
            {line}
          </motion.p>
        </div>
      )}

      <div className="w-full max-w-sm">
        <div className="relative h-2 overflow-hidden rounded-full bg-white/15" aria-hidden>
          {reduceMotion ? (
            <div className="absolute inset-0 rounded-full bg-white/40 motion-safe:animate-pulse" />
          ) : (
            <motion.div
              className="absolute inset-y-0 w-1/3 rounded-full bg-gradient-to-r from-sky-300 to-indigo-200"
              initial={{ left: "-33%" }}
              animate={{ left: "100%" }}
              transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
            />
          )}
        </div>
        <p className="mt-3 text-sm text-white/75">{waitingMessage(seconds)}</p>
      </div>
    </div>
  );
}

const ERROR_COPY: Partial<Record<LessonErrorCode, { title: string; body: string; emoji: string }>> = {
  generation_unavailable: {
    emoji: "🛠️",
    title: "This lesson isn't ready yet",
    body: "We can't prepare new material for this unit right now. Try again in a little while — or practise the topic with your tutor in the meantime.",
  },
  generation_failed: {
    emoji: "🧩",
    title: "That didn't come together",
    body: "Something went wrong while preparing this lesson. Give it another try.",
  },
  ai_quota_exceeded: { emoji: "⏳", title: "That's all for today", body: "" },
  unit_locked: { emoji: "🔒", title: "This unit is locked", body: "" },
  unit_not_found: { emoji: "🧭", title: "Unit not found", body: "That unit doesn't exist. Head back to your path to pick one." },
  language_not_setup: { emoji: "🌍", title: "Add this language first", body: "Set up this language on your account to start its lessons." },
};

export function LessonError({
  code,
  message,
  language,
  unitId,
  pathHref,
  onRetry,
}: {
  code: LessonErrorCode;
  message: string;
  language: string;
  unitId: string | null;
  pathHref: string;
  onRetry: () => void;
}) {
  const copy = ERROR_COPY[code] ?? { emoji: "😕", title: "Something went wrong", body: message };
  const canRetry = code !== "unit_locked" && code !== "unit_not_found" && code !== "language_not_setup";
  const setupHref = `/account-setup?${new URLSearchParams({ mode: "add-language", lang: language, redirect: pathHref }).toString()}`;
  const chatHref = `/learn/${encodeURIComponent(language)}${unitId ? `?unit=${encodeURIComponent(unitId)}` : ""}`;

  return (
    <div className="flex flex-1 flex-col items-center justify-center" role="alert">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 text-center text-slate-900 shadow-xl sm:p-8">
        <div aria-hidden className="text-5xl">
          {copy.emoji}
        </div>
        <h2 className="mt-3 text-2xl font-extrabold">{copy.title}</h2>
        <p className="mt-2 text-slate-600">{copy.body || message}</p>
        <div className="mt-6 flex flex-col gap-3">
          {code === "language_not_setup" ? (
            <Link href={setupHref} className="inline-flex h-12 items-center justify-center rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 font-bold text-white">
              Add language
            </Link>
          ) : canRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="h-12 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 font-bold text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-300"
            >
              Try again
            </button>
          ) : null}
          {(code === "generation_unavailable" || code === "generation_failed" || code === "ai_quota_exceeded") && (
            <Link href={chatHref} className="inline-flex h-12 items-center justify-center rounded-xl border-2 border-slate-200 font-bold text-slate-700 hover:bg-slate-50">
              Practise with the tutor
            </Link>
          )}
          <Link href={pathHref} className="inline-flex h-12 items-center justify-center rounded-xl font-semibold text-indigo-700 hover:bg-indigo-50">
            Back to your path
          </Link>
        </div>
      </div>
    </div>
  );
}
