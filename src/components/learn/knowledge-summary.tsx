"use client";

import { BadgeCheck, Sparkles, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { getLanguageConfig } from "@/lib/language-config";
import type { KnowledgeSessionSummary, WordChangeSummary } from "@/lib/knowledge/evidence";
import { cn } from "@/lib/utils";

const MAX_SHOWN = 8;

function Group({
  icon,
  title,
  hint,
  words,
  language,
  tone,
}: {
  icon: ReactNode;
  title: string;
  hint?: string;
  words: WordChangeSummary[];
  language: string;
  tone: string;
}) {
  const config = getLanguageConfig(language);
  if (words.length === 0) return null;
  return (
    <div>
      <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-700">
        {icon}
        {title}
        <span className="font-semibold text-slate-400">{words.length}</span>
      </h3>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {words.slice(0, MAX_SHOWN).map((word) => (
          <li key={word.id} className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-sm", tone)} title={word.translation}>
            <span lang={config?.speechLocale} dir={config?.rtl ? "rtl" : "ltr"} className="font-bold text-slate-900">
              {word.word}
            </span>
            <span className="text-slate-500">{word.translation}</span>
            {word.after === "known" && word.before !== "known" && <span className="text-[10px] font-bold uppercase text-emerald-700">known</span>}
          </li>
        ))}
        {words.length > MAX_SHOWN && <li className="self-center text-xs text-slate-500">+{words.length - MAX_SHOWN} more</li>}
      </ul>
    </div>
  );
}

/** What a session proved: words verified (or now known), strengthened, and still needing work. */
export function KnowledgeSummary({ summary, language, className }: { summary: KnowledgeSessionSummary | null | undefined; language: string; className?: string }) {
  if (!summary) return null;
  const { verified, strengthened, needsWork, seenInContext } = summary;
  if (verified.length + strengthened.length + needsWork.length === 0 && seenInContext === 0) return null;
  return (
    <div className={cn("space-y-3", className)}>
      <Group
        icon={<BadgeCheck aria-hidden className="h-4 w-4 text-emerald-600" />}
        title="Verified"
        hint="Proved on their own — not just inside a sentence."
        words={verified}
        language={language}
        tone="border-emerald-200 bg-emerald-50"
      />
      <Group icon={<Sparkles aria-hidden className="h-4 w-4 text-indigo-500" />} title="Strengthened" words={strengthened} language={language} tone="border-indigo-100 bg-indigo-50/60" />
      <Group
        icon={<TriangleAlert aria-hidden className="h-4 w-4 text-amber-600" />}
        title="Needs work"
        hint="These come back in reviews and Smart practice."
        words={needsWork}
        language={language}
        tone="border-amber-200 bg-amber-50"
      />
      {seenInContext > 0 && (
        <p className="text-xs text-slate-500">
          +{seenInContext} new {seenInContext === 1 ? "word" : "words"} met inside sentences — we&apos;ll check {seenInContext === 1 ? "it" : "them"} on {seenInContext === 1 ? "its" : "their"} own soon.
        </p>
      )}
    </div>
  );
}
