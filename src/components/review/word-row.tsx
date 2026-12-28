"use client";

import { ChevronDown, Star } from "lucide-react";
import { useState } from "react";
import { StrengthMeter } from "@/components/learn";
import { getLanguageConfig } from "@/lib/language-config";
import type { VocabularyListItem } from "@/lib/review/types";
import type { KnowledgeStatus } from "@/lib/knowledge/rules";
import { cn } from "@/lib/utils";
import { WordDetail } from "./word-detail";

export const STATUS_META: Record<KnowledgeStatus, { label: string; className: string; hint: string }> = {
  known: { label: "Known", className: "bg-emerald-100 text-emerald-800", hint: "Recalled on its own on different days" },
  learning: { label: "Learning", className: "bg-sky-100 text-sky-800", hint: "Tested on its own, not yet known" },
  unverified: { label: "Unverified", className: "bg-amber-100 text-amber-800", hint: "Only met inside sentences so far" },
};

export interface WordRowProps {
  item: VocabularyListItem;
  language: string;
  onDelete: (id: string) => Promise<void>;
  onFocus: (id: string, focused: boolean) => void;
}

/** A word with its strength, a star to focus on it, and its details when opened. */
export function WordRow({ item, language, onDelete, onFocus }: WordRowProps) {
  const config = getLanguageConfig(language);
  const [open, setOpen] = useState(false);

  return (
    <li className="py-1">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onFocus(item.id, !item.focused)}
          aria-pressed={item.focused}
          aria-label={item.focused ? `Unstar ${item.word}` : `Star ${item.word} to focus on it`}
          className="inline-flex h-11 w-9 shrink-0 items-center justify-center rounded-lg transition hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <Star aria-hidden className={cn("h-5 w-5", item.focused ? "fill-amber-400 text-amber-500" : "text-slate-300")} />
        </button>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span lang={config?.speechLocale} dir={config?.rtl ? "rtl" : "ltr"} className="break-words text-base font-bold text-slate-900">
                {item.word}
              </span>
              {item.romanization && <span className="text-sm text-slate-500">{item.romanization}</span>}
            </span>
            <span className="block truncate text-sm text-slate-600">{item.translation}</span>
          </span>
          <StrengthMeter strength={item.strength} className="w-[92px] shrink-0" />
          <ChevronDown aria-hidden className={cn("h-4 w-4 shrink-0 text-slate-400 transition-transform", open && "rotate-180")} />
        </button>
      </div>
      {open && (
        <div className="pb-2 pt-1">
          <WordDetail id={item.id} language={language} onDelete={onDelete} />
        </div>
      )}
    </li>
  );
}
