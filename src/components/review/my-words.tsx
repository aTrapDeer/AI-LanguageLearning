"use client";

import { ArrowRight, Loader2, Plus, Search, Star, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import brand from "@/components/brand/brand.module.css";
import { DumbbellSpot } from "@/components/brand/spots";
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
    <div>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[32px] font-extrabold leading-tight sm:text-[40px]">
          {counts && counts.total > 0 ? `${counts.total} ${counts.total === 1 ? "word" : "words"}` : "My words"}
        </h2>
        <button
          type="button"
          onClick={() => setAdding((value) => !value)}
          aria-expanded={adding}
          className={cn(brand.ghost, "!min-h-11 shrink-0 !gap-1.5 !px-4 !py-1.5 !text-base")}
        >
          {adding ? <X aria-hidden /> : <Plus aria-hidden />}
          {adding ? "Close" : "Add word"}
        </button>
      </div>

      {counts && counts.total > 0 && (!filtered || chosen.length > 0) && (
        <Link
          href={workoutHref(language, chosen)}
          className="group mt-4 flex items-center gap-4 rounded-[22px] bg-field p-4 sm:p-5"
        >
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white/70">
            <DumbbellSpot className="h-auto w-10" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-xl font-extrabold leading-tight">{chosen.length > 0 ? `Train ${chosen.length === 1 ? "this word" : `these ${chosen.length} words`}` : "Word workout"}</span>
            <span className="mt-0.5 block text-pretty text-base leading-snug">
              {chosen.length > 0 ? "From recognising them to typing them" : focusCount > 0 ? "Your starred words first, then your weakest" : "Your weakest words. Star the ones you want to focus on"}
            </span>
          </span>
          <ArrowRight aria-hidden className="h-6 w-6 shrink-0 transition-transform group-hover:translate-x-0.5" />
        </Link>
      )}

      {counts && counts.total > 0 && (
        <div className="mt-4 grid grid-cols-3 gap-2.5" role="group" aria-label="Filter by how well you know them">
          {STATUS_ORDER.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={status === key}
              onClick={() => setStatus((current) => (current === key ? null : key))}
              title={STATUS_META[key].hint}
              className={cn(
                "flex flex-col-reverse rounded-2xl px-1 py-3 text-center",
                STATUS_META[key].className,
                status === key ? "shadow-[inset_0_0_0_2px_#18123f]" : status ? "opacity-60" : ""
              )}
            >
              <span className="block text-[15px] font-semibold leading-tight">{STATUS_META[key].label}</span>
              <span className="block text-2xl font-extrabold leading-tight tabular-nums">{counts[key]}</span>
            </button>
          ))}
        </div>
      )}
      {status && <p className="mt-2.5 text-[15px] text-quiet">{STATUS_META[status].hint}. Tap again to show every word.</p>}

      {(focusCount > 0 || focusedOnly) && (
        <button
          type="button"
          aria-pressed={focusedOnly}
          onClick={() => setFocusedOnly((value) => !value)}
          className={cn(
            "mt-3 inline-flex h-11 items-center gap-2 rounded-full px-4 text-base font-bold",
            focusedOnly ? "bg-ember-100 shadow-[inset_0_0_0_2px_#18123f]" : "bg-white shadow-[inset_0_0_0_2px_#dedbe1] hover:bg-lilac-50"
          )}
        >
          <Star aria-hidden className="h-5 w-5 fill-ember-400 text-ember-500" />
          Starred <span className="tabular-nums">{focusCount}</span>
        </button>
      )}

      {adding && (
        <div className="mt-4">
          <AddWordForm language={language} onAdded={handleAdded} autoFocus />
        </div>
      )}

      {flash && (
        <p role="status" className="mt-4 rounded-2xl bg-mint-100 px-4 py-2.5 text-base font-semibold text-mint-800">
          {flash}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 rounded-2xl bg-coral-200 px-4 py-2.5 text-base font-semibold text-coral-800">
          {error}
        </p>
      )}

      {(counts?.total ?? 0) > 0 && (
        <label className="relative mt-5 block">
          <span className="sr-only">Search your words</span>
          <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-quiet" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search words or meanings"
            className="h-12 w-full rounded-2xl border-2 border-[#c9c6d8] bg-white pl-12 pr-4 text-[17px] text-ink-900 outline-none placeholder:text-[#757185] focus:border-ink-500"
          />
        </label>
      )}

      {!filtered && data && data.weakest.length > 0 && (
        <section className="mt-8" aria-labelledby="weakest-words">
          <h3 id="weakest-words" className="border-b border-line pb-2 text-[22px] font-extrabold leading-tight sm:text-[26px]">
            Needs practice
          </h3>
          <ul className="divide-y divide-line">
            {data.weakest.map((item) => (
              <WordRow key={`weak-${item.id}`} item={item} language={language} onDelete={handleDelete} onFocus={handleFocus} />
            ))}
          </ul>
        </section>
      )}

      {data ? (
        <section className="mt-8" aria-labelledby="all-words">
          <h3 id="all-words" className="border-b border-line pb-2 text-[22px] font-extrabold leading-tight sm:text-[26px]">
            {debouncedQuery ? `Matches for "${debouncedQuery}"` : focusedOnly ? "Starred words" : status ? `${STATUS_META[status].label} words` : "Recently added"}
          </h3>
          {items.length === 0 ? (
            <p className="py-8 text-center text-[17px] text-quiet">
              {debouncedQuery ? "No words match that search." : status || focusedOnly ? "No words here yet." : "No words yet. Add one above, or finish a lesson."}
            </p>
          ) : (
            <ul className="divide-y divide-line">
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
              className={cn(brand.ghost, "mt-5 w-full")}
            >
              {loadingMore && <Loader2 aria-hidden className="animate-spin" />}
              Show more
            </button>
          )}
        </section>
      ) : (
        !error && <div className="mt-5 h-40 rounded-[22px] bg-paper-deep motion-safe:animate-pulse" aria-busy="true" />
      )}
    </div>
  );
}
