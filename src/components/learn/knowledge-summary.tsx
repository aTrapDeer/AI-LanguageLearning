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
      <h3 className="flex items-center gap-1.5 text-[17px] font-bold">
        {icon}
        {title}
        <span className="font-semibold text-quiet">{words.length}</span>
      </h3>
      {hint && <p className="text-[15px] leading-snug text-quiet">{hint}</p>}
      <ul className="mt-2 flex flex-wrap gap-2">
        {words.slice(0, MAX_SHOWN).map((word) => (
          <li key={word.id} className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[15px]", tone)} title={word.translation}>
            <span lang={config?.speechLocale} dir={config?.rtl ? "rtl" : "ltr"} className="font-bold">
              {word.word}
            </span>
            <span className="opacity-80">{word.translation}</span>
            {word.after === "known" && word.before !== "known" && <span className="text-[13px] font-bold text-mint-700">known</span>}
          </li>
        ))}
        {words.length > MAX_SHOWN && <li className="self-center text-sm text-quiet">+{words.length - MAX_SHOWN} more</li>}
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
    <div className={cn("space-y-5", className)}>
      <Group
        icon={<BadgeCheck aria-hidden className="h-5 w-5 text-mint-700" />}
        title="Verified"
        hint="Proved on their own, not just inside a sentence."
        words={verified}
        language={language}
        tone="bg-mint-100"
      />
      <Group icon={<Sparkles aria-hidden className="h-5 w-5 text-ink-500" />} title="Strengthened" words={strengthened} language={language} tone="bg-lilac-100" />
      <Group
        icon={<TriangleAlert aria-hidden className="h-5 w-5 text-ember-600" />}
        title="Needs work"
        hint="These come back in reviews and Smart practice."
        words={needsWork}
        language={language}
        tone="bg-ember-50"
      />
      {seenInContext > 0 && (
        <p className="text-[15px] leading-snug text-quiet">
          +{seenInContext} new {seenInContext === 1 ? "word" : "words"} met inside sentences. We&apos;ll check {seenInContext === 1 ? "it" : "them"} on {seenInContext === 1 ? "its" : "their"} own soon.
        </p>
      )}
    </div>
  );
}
