"use client";

import { Check, Dumbbell, Loader2, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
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
    <div className="rounded-xl bg-white px-2 py-2 text-center" title={hint}>
      <p className="text-[11px] font-semibold text-slate-500">{label}</p>
      <p className="font-extrabold tabular-nums text-slate-900">{value}</p>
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

  if (error) return <p className="rounded-2xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>;
  if (!detail) return <div className="h-32 rounded-2xl bg-slate-100 motion-safe:animate-pulse" aria-busy="true" aria-label="Loading word" />;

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
    <div className="rounded-2xl bg-slate-50 p-3">
      <div className="flex items-start gap-2">
        <SpeakButton text={word.word} language={language} romanization={word.romanization} size="sm" />
        <div className="min-w-0 flex-1 text-sm">
          {word.exampleSentence ? (
            <>
              <p lang={config?.speechLocale} dir={config?.rtl ? "rtl" : "ltr"} className="font-semibold text-slate-900">
                {word.exampleSentence}
              </p>
              {detail.exampleTranslation && <p className="text-slate-600">{detail.exampleTranslation}</p>}
            </>
          ) : (
            <p className="text-slate-500">No example sentence yet.</p>
          )}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <Stat label="Recognised" value={score(recognition)} hint="Times you picked its meaning correctly" />
        <Stat label="Recalled" value={score(recall)} hint="Times you produced the word from its meaning" />
        <Stat label="In sentences" value={String(detail.inSentences)} hint="Times you used it correctly inside a sentence" />
      </div>
      <p className="mt-2 text-sm text-slate-700">{nextStep(detail)}</p>

      {history.length > 0 && (
        <div className="mt-3">
          <p className="text-xs font-semibold text-slate-500">Latest answers, newest first</p>
          <ul className="mt-1 flex flex-wrap gap-1">
            {history.map((event, index) => (
              <li
                key={`${event.at}-${index}`}
                title={`${event.tier === "recall" ? "Recalled" : "Recognised"} ${event.correct ? "correctly" : "wrongly"}, ${dateFormat.format(new Date(event.at))}`}
                className={cn("inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold", event.correct ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800")}
              >
                {event.correct ? <Check aria-hidden className="h-3 w-3" /> : <X aria-hidden className="h-3 w-3" />}
                <span className="sr-only">{event.correct ? "Right" : "Wrong"}</span>
                {dateFormat.format(new Date(event.at))}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-3 text-xs text-slate-500">
        Added {dateFormat.format(new Date(detail.addedAt))}
        {due ? ` · ${due === "now" ? "review due now" : `next review ${due}`}` : word.inDeck ? "" : " · only met in sentences so far"}
      </p>

      <div className="mt-3 flex items-center justify-between gap-2">
        <Link href={workoutHref(language, [id])} className="inline-flex h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-bold text-white transition hover:bg-indigo-500">
          <Dumbbell aria-hidden className="h-4 w-4" />
          Train this word
        </Link>
        {confirming ? (
          <span className="flex items-center gap-1">
            <button type="button" onClick={remove} disabled={deleting} className="inline-flex h-10 items-center gap-1 rounded-xl bg-rose-600 px-3 text-sm font-bold text-white hover:bg-rose-500 disabled:opacity-70">
              {deleting && <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />}
              Remove
            </button>
            <button type="button" onClick={() => setConfirming(false)} className="h-10 rounded-xl px-2 text-sm font-semibold text-slate-600 hover:bg-slate-100">
              Keep
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className="inline-flex h-10 items-center gap-1 rounded-xl px-3 text-sm font-semibold text-slate-500 transition hover:bg-rose-50 hover:text-rose-700">
            <Trash2 aria-hidden className="h-4 w-4" />
            Remove
          </button>
        )}
      </div>
    </div>
  );
}
