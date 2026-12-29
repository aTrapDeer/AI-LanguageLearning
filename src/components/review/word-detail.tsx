"use client";

import { Check, Dumbbell, Loader2, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import brand from "@/components/brand/brand.module.css";
import { SpeakButton } from "@/components/learn";
import { workoutHref } from "@/lib/practice/links";
import { getLanguageConfig } from "@/lib/language-config";
import { formatDueIn } from "@/lib/review/intervals";
import type { WordDetailResponse } from "@/lib/review/types";
import { cn } from "@/lib/utils";
import { fetchWordDetail } from "./api";

const dateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl bg-white px-2 py-2.5 text-center" title={hint}>
      <p className="text-sm font-semibold leading-tight text-quiet">{label}</p>
      <p className="text-xl font-extrabold tabular-nums">{value}</p>
    </div>
  );
}

/** What is left before the word counts as known. */
function nextStep(detail: WordDetailResponse): string {
  if (detail.word.strength >= 4) return "Known. A review now and then keeps it that way.";
  if (detail.word.strength === 1) return "Missed last time. Recall it in a later session to put that right.";
  if (detail.recall.correct === 0) return "Next: recall the word itself from its meaning.";
  if (detail.strongDays >= 2) return "It's been a while. Recall it once more to make it known again.";
  return "Recalled on one day. Recall it again tomorrow or later and it counts as known.";
}

/** One word opened up in "My words": example, answer counts, recent answers, training and removal. */
export function WordDetail({ id, language, onDelete }: { id: string; language: string; onDelete: (id: string) => Promise<void> }) {
  const config = getLanguageConfig(language);
  const [detail, setDetail] = useState<WordDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetchWordDetail(id, controller.signal)
      .then(setDetail)
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : "Couldn't load this word");
      });
    return () => controller.abort();
  }, [id]);

  if (error) return <p className="rounded-2xl bg-coral-200 px-4 py-2.5 text-base font-semibold text-coral-800">{error}</p>;
  if (!detail) return <div className="h-32 rounded-[20px] bg-paper-deep motion-safe:animate-pulse" aria-busy="true" aria-label="Loading word" />;

  const { word, recognition, recall, history } = detail;
  const due = word.inDeck ? formatDueIn(word.nextReview, new Date()) : null;
  const score = (value: { correct: number; wrong: number }) => (value.correct + value.wrong === 0 ? "–" : `${value.correct}/${value.correct + value.wrong}`);

  const remove = async () => {
    setDeleting(true);
    try {
      await onDelete(id);
    } finally {
      setDeleting(false);
      setConfirming(false);
    }
  };

  return (
    <div className="rounded-[20px] bg-lilac-100 p-4">
      <div className="flex items-start gap-3">
        <SpeakButton text={word.word} language={language} romanization={word.romanization} size="sm" />
        <div className="min-w-0 flex-1 text-base leading-snug">
          {word.exampleSentence ? (
            <>
              <p lang={config?.speechLocale} dir={config?.rtl ? "rtl" : "ltr"} className="text-[17px] font-bold">
                {word.exampleSentence}
              </p>
              {detail.exampleTranslation && <p className="mt-0.5 text-quiet">{detail.exampleTranslation}</p>}
            </>
          ) : (
            <p className="text-quiet">No example sentence yet.</p>
          )}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <Stat label="Recognised" value={score(recognition)} hint="Times you picked its meaning correctly" />
        <Stat label="Recalled" value={score(recall)} hint="Times you produced the word from its meaning" />
        <Stat label="In sentences" value={String(detail.inSentences)} hint="Times you used it correctly inside a sentence" />
      </div>
      <p className="mt-3 text-pretty text-base leading-snug">{nextStep(detail)}</p>

      {history.length > 0 && (
        <div className="mt-3">
          <p className="text-[15px] font-semibold text-quiet">Latest answers, newest first</p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {history.map((event, index) => (
              <li
                key={`${event.at}-${index}`}
                title={`${event.tier === "recall" ? "Recalled" : "Recognised"} ${event.correct ? "correctly" : "wrongly"}, ${dateFormat.format(new Date(event.at))}`}
                className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-sm font-semibold", event.correct ? "bg-mint-200 text-mint-800" : "bg-coral-200 text-coral-800")}
              >
                {event.correct ? <Check aria-hidden strokeWidth={3} className="h-3.5 w-3.5" /> : <X aria-hidden strokeWidth={3} className="h-3.5 w-3.5" />}
                <span className="sr-only">{event.correct ? "Right" : "Wrong"}</span>
                {dateFormat.format(new Date(event.at))}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-3 text-[15px] text-quiet">
        Added {dateFormat.format(new Date(detail.addedAt))}
        {due ? ` · ${due === "now" ? "review due now" : `next review ${due}`}` : word.inDeck ? "" : " · only met in sentences so far"}
      </p>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <Link href={workoutHref(language, [id])} className={cn(brand.cta, "!min-h-12 !py-2 !text-base")}>
          <Dumbbell aria-hidden />
          Train this word
        </Link>
        {confirming ? (
          <span className="flex items-center gap-1">
            <button type="button" onClick={remove} disabled={deleting} data-tone="wrong"
              className={cn(brand.cta, "!min-h-12 !gap-1.5 !px-4 !py-2 !text-base")}>
              {deleting && <Loader2 aria-hidden className="animate-spin" />}
              Remove
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="h-12 rounded-xl px-3 text-base font-bold hover:bg-white">
              Keep
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className="inline-flex h-12 items-center gap-1.5 rounded-xl px-3 text-base font-bold text-quiet hover:bg-coral-200 hover:text-coral-800">
            <Trash2 aria-hidden className="h-[18px] w-[18px]" />
            Remove
          </button>
        )}
      </div>
    </div>
  );
}
