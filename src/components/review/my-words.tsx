"use client";

import { ArrowRight, Dumbbell, Loader2, Plus, Search, Star, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { workoutHref } from "@/lib/practice/links";
import { notifyLearnSummaryChanged } from "@/hooks/use-learn-summary";
import type { VocabularyListItem, VocabularyListResponse } from "@/lib/review/types";
import type { KnowledgeStatus } from "@/lib/knowledge/rules";
import { cn } from "@/lib/utils";
import { AddWordForm } from "./add-word-form";
import { deleteVocabularyWord, fetchVocabulary, setWordFocused } from "./api";
import { STATUS_META, WordRow } from "./word-row";

export interface MyWordsProps {
  language: string;
  /** Open the add form straight away (e.g. from the empty-deck screen). */
  startAdding?: boolean;
  onDeckChanged?: () => void;
  /** Start filtered to one status (e.g. from the dashboard). */
  initialStatus?: KnowledgeStatus | null;
}

const STATUS_ORDER: KnowledgeStatus[] = ["known", "learning", "unverified"];

export function MyWords({ language, startAdding = false, onDeckChanged, initialStatus = null }: MyWordsProps) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<KnowledgeStatus | null>(initialStatus);
  const [focusedOnly, setFocusedOnly] = useState(false);
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [data, setData] = useState<VocabularyListResponse | null>(null);
  const [extra, setExtra] = useState<VocabularyListItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [adding, setAdding] = useState(startAdding);
  const [flash, setFlash] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => setAdding(startAdding), [startAdding]);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    try {
      const next = await fetchVocabulary({ language, query: debouncedQuery, status, focusedOnly, signal: controller.signal });
      if (!controller.signal.aborted) {
        setData(next);
        setExtra([]);
        setError(null);
      }
    } catch (caught) {
      if (!controller.signal.aborted) {
        setError(caught instanceof Error ? caught.message : "Couldn't load your words");
      }
    }
  }, [language, debouncedQuery, focusedOnly, status]);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  const loadMore = async () => {
    if (!data) return;
    setLoadingMore(true);
    try {
      const next = await fetchVocabulary({ language, query: debouncedQuery, status, focusedOnly, offset: data.items.length + extra.length });
      setExtra((current) => [...current, ...next.items]);
      setData((current) => (current ? { ...current, hasMore: next.hasMore } : current));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't load more words");
    } finally {
      setLoadingMore(false);
    }
  };

  const changed = () => {
    notifyLearnSummaryChanged();
    onDeckChanged?.();
    void load();
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteVocabularyWord(id);
      setFlash("Word removed.");
      changed();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't remove this word");
    }
  };

  const handleFocus = async (id: string, focused: boolean) => {
    const apply = (value: boolean) => {
      const update = (list: VocabularyListItem[]) => list.map((item) => (item.id === id ? { ...item, focused: value } : item));
      setData((current) => (current ? { ...current, focusCount: Math.max(0, current.focusCount + (value ? 1 : -1)), items: update(current.items), weakest: update(current.weakest) } : current));
      setExtra(update);
    };
    apply(focused);
    try {
      await setWordFocused(id, focused);
    } catch (caught) {
      apply(!focused);
      setError(caught instanceof Error ? caught.message : "Couldn't update this word");
    }
  };

  const handleAdded = (word: string, created: boolean) => {
    setFlash(created ? `Added "${word}" and starred it. It's in your next word workout.` : `"${word}" is already in your deck.`);
    changed();
  };

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), 3500);
    return () => clearTimeout(timer);
  }, [flash]);

  const counts = data?.knowledge;
  const items = data ? [...data.items, ...extra] : [];
  const filtered = Boolean(debouncedQuery || status || focusedOnly);
  const focusCount = data?.focusCount ?? 0;
  // A narrowed list can be trained as it stands; otherwise the workout picks starred and weak words.
  const chosen = filtered ? items.slice(0, 10).map((item) => item.id) : [];

  return (
    <div className="rounded-3xl bg-white p-4 shadow-xl shadow-indigo-950/10 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold text-slate-900">
          My words{counts ? <span className="ml-2 text-base font-bold text-slate-400">{counts.total}</span> : null}
        </h2>
        <button
          type="button"
          onClick={() => setAdding((value) => !value)}
          aria-expanded={adding}
          className="inline-flex h-9 items-center gap-1 rounded-xl bg-indigo-50 px-3 text-sm font-bold text-indigo-700 transition hover:bg-indigo-100"
        >
          {adding ? <X aria-hidden className="h-4 w-4" /> : <Plus aria-hidden className="h-4 w-4" />}
          {adding ? "Close" : "Add word"}
        </button>
      </div>

      {counts && counts.total > 0 && (!filtered || chosen.length > 0) && (
        <Link
          href={workoutHref(language, chosen)}
          className="group mt-3 flex items-center gap-3 rounded-2xl bg-indigo-600 p-3 text-white transition hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-300"
        >
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
            <Dumbbell aria-hidden className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold">{chosen.length > 0 ? `Train ${chosen.length === 1 ? "this word" : `these ${chosen.length} words`}` : "Word workout"}</span>
            <span className="block text-sm text-white/80">
              {chosen.length > 0 ? "From recognising them to typing them" : focusCount > 0 ? "Your starred words first, then your weakest" : "Your weakest words. Star the ones you want to focus on"}
            </span>
          </span>
          <ArrowRight aria-hidden className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5" />
        </Link>
      )}

      {counts && counts.total > 0 && (
        <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label="Filter by how well you know them">
          {STATUS_ORDER.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={status === key}
              onClick={() => setStatus((current) => (current === key ? null : key))}
              title={STATUS_META[key].hint}
              className={cn(
                "rounded-xl px-1 py-2 text-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400",
                STATUS_META[key].className,
                status === key ? "ring-2 ring-slate-900/70" : status ? "opacity-60" : ""
              )}
            >
              <span className="block text-[11px] font-bold uppercase tracking-wide">{STATUS_META[key].label}</span>
              <span className="block text-lg font-extrabold tabular-nums">{counts[key]}</span>
            </button>
          ))}
        </div>
      )}
      {status && <p className="mt-2 text-xs text-slate-500">{STATUS_META[status].hint}. Tap again to show every word.</p>}

      {(focusCount > 0 || focusedOnly) && (
        <button
          type="button"
          aria-pressed={focusedOnly}
          onClick={() => setFocusedOnly((value) => !value)}
          className={cn(
            "mt-2 inline-flex h-9 items-center gap-1.5 rounded-full border-2 px-3 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400",
            focusedOnly ? "border-amber-400 bg-amber-50 text-amber-900" : "border-slate-200 text-slate-700 hover:bg-slate-50"
          )}
        >
          <Star aria-hidden className="h-4 w-4 fill-amber-400 text-amber-500" />
          Starred <span className="tabular-nums">{focusCount}</span>
        </button>
      )}

      {adding && (
        <div className="mt-4">
          <AddWordForm language={language} onAdded={handleAdded} autoFocus />
        </div>
      )}

      {flash && (
        <p role="status" className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
          {flash}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </p>
      )}

      {(counts?.total ?? 0) > 0 && (
        <label className="relative mt-4 block">
          <span className="sr-only">Search your words</span>
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search words or meanings"
            className="h-11 w-full rounded-xl border-2 border-slate-200 pl-9 pr-3 text-base text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none"
          />
        </label>
      )}

      {!filtered && data && data.weakest.length > 0 && (
        <section className="mt-4" aria-labelledby="weakest-words">
          <h3 id="weakest-words" className="text-xs font-bold uppercase tracking-wide text-rose-600">
            Needs practice
          </h3>
          <ul className="divide-y divide-slate-100">
            {data.weakest.map((item) => (
              <WordRow key={`weak-${item.id}`} item={item} language={language} onDelete={handleDelete} onFocus={handleFocus} />
            ))}
          </ul>
        </section>
      )}

      {data ? (
        <section className="mt-4" aria-labelledby="all-words">
          <h3 id="all-words" className="text-xs font-bold uppercase tracking-wide text-slate-500">
            {debouncedQuery ? `Matches for "${debouncedQuery}"` : focusedOnly ? "Starred words" : status ? `${STATUS_META[status].label} words` : "Recently added"}
          </h3>
          {items.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              {debouncedQuery ? "No words match that search." : status || focusedOnly ? "No words here yet." : "No words yet. Add one above, or finish a lesson."}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {items.map((item) => (
                <WordRow key={item.id} item={item} language={language} onDelete={handleDelete} onFocus={handleFocus} />
              ))}
            </ul>
          )}
          {data.hasMore && (
            <button
              type="button"
              onClick={loadMore}
              disabled={loadingMore}
              className="mt-2 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border-2 border-slate-200 text-sm font-bold text-slate-700 hover:bg-slate-50"
            >
              {loadingMore && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
              Show more
            </button>
          )}
        </section>
      ) : (
        !error && <div className="mt-4 h-24 animate-pulse rounded-2xl bg-slate-100" aria-busy="true" />
      )}
    </div>
  );
}
