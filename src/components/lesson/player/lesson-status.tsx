"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { CircleAlert, Compass, Globe, Hammer, Hourglass, Lock, Puzzle, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import brand from "@/components/brand/brand.module.css";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import type { CurriculumUnit } from "@/lib/curriculum";
import type { LessonErrorCode } from "@/lib/lesson/api-types";
import { sceneForUnit, sceneUrl } from "@/lib/unit-scenes";
import { cn } from "@/lib/utils";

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
export function LessonLoading({ unit }: { unit: Pick<CurriculumUnit, "id" | "title" | "goal" | "vocabularyDomain" | "grammarFocus"> | null }) {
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
        className="flex w-full max-w-sm justify-center rounded-[22px] bg-field px-6 py-5"
        initial={reduceMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG */}
        <img src={sceneUrl(unit ? sceneForUnit(unit) : "books")} alt="" width={586} height={344} className="h-auto w-full max-w-[230px]" />
      </motion.div>
      <div className="max-w-sm">
        <p className="text-balance text-[28px] font-extrabold leading-tight">{unit?.title ?? "Your lesson"}</p>
        {unit?.goal && <p className="mt-2 text-balance text-[17px] leading-snug text-quiet">{unit.goal}</p>}
      </div>

      {line && (
        <div className="w-full max-w-sm rounded-2xl bg-lilac-100 px-4 py-3" aria-hidden>
          <p className="text-[15px] font-semibold text-quiet">What you&apos;ll learn</p>
          <motion.p
            key={line}
            initial={reduceMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="mt-0.5 min-h-[2.75rem] text-pretty text-[17px] font-bold leading-snug"
          >
            {line}
          </motion.p>
        </div>
      )}

      <div className="w-full max-w-sm">
        <div className="relative h-2.5 overflow-hidden rounded-full bg-[#e6e1f2]" aria-hidden>
          {reduceMotion ? (
            <div className="absolute inset-0 rounded-full bg-lilac-400" />
          ) : (
            <motion.div
              className="absolute inset-y-0 w-1/3 rounded-full bg-ink-500"
              initial={{ left: "-33%" }}
              animate={{ left: "100%" }}
              transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
            />
          )}
        </div>
        <p className="mt-3 text-base text-quiet">{waitingMessage(seconds)}</p>
      </div>
    </div>
  );
}

const ERROR_COPY: Partial<Record<LessonErrorCode, { title: string; body: string; icon: LucideIcon }>> = {
  generation_unavailable: {
    icon: Hammer,
    title: "This lesson isn't ready yet",
    body: "We can't prepare new material for this unit right now. Try again in a little while, or practise the topic with your tutor in the meantime.",
  },
  generation_failed: {
    icon: Puzzle,
    title: "That didn't come together",
    body: "Something went wrong while preparing this lesson. Give it another try.",
  },
  ai_quota_exceeded: { icon: Hourglass, title: "That's all for today", body: "" },
  unit_locked: { icon: Lock, title: "This unit is locked", body: "" },
  unit_not_found: { icon: Compass, title: "Unit not found", body: "That unit doesn't exist. Head back to your path to pick one." },
  language_not_setup: { icon: Globe, title: "Add this language first", body: "Set up this language on your account to start its lessons." },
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
  const copy = ERROR_COPY[code] ?? { icon: CircleAlert, title: "Something went wrong", body: message };
  const canRetry = code !== "unit_locked" && code !== "unit_not_found" && code !== "language_not_setup";
  const setupHref = `/account-setup?${new URLSearchParams({ mode: "add-language", lang: language, redirect: pathHref }).toString()}`;
  const chatHref = `/learn/${encodeURIComponent(language)}${unitId ? `?unit=${encodeURIComponent(unitId)}` : ""}`;

  return (
    <div className="flex flex-1 flex-col items-center justify-center" role="alert">
      <div className="w-full max-w-md text-center">
        <span aria-hidden className="mx-auto flex h-[72px] w-[72px] items-center justify-center rounded-full bg-lilac-200 text-ink-500">
          <copy.icon className="h-9 w-9" strokeWidth={2.2} />
        </span>
        <h2 className="mt-5 text-balance text-[28px] font-extrabold leading-tight">{copy.title}</h2>
        <p className="mt-2 text-pretty text-[17px] leading-snug text-quiet">{copy.body || message}</p>
        <div className="mt-7 flex flex-col gap-3.5">
          {code === "language_not_setup" ? (
            <Link href={setupHref} className={brand.cta}>
              Add language
            </Link>
          ) : canRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className={brand.cta}
            >
              Try again
            </button>
          ) : null}
          {(code === "generation_unavailable" || code === "generation_failed" || code === "ai_quota_exceeded") && (
            <Link href={chatHref} className={brand.ghost}>
              Practise with the tutor
            </Link>
          )}
          <Link href={pathHref} className={cn(brand.textlink, "text-ink-500")}>
            Back to your path
          </Link>
        </div>
      </div>
    </div>
  );
}
