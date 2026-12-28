import { ArrowRight } from "lucide-react";
import { StrengthMeter } from "@/components/learn";
import { getLanguageConfig } from "@/lib/language-config";
import type { PracticeWordScore } from "@/lib/practice/types";

/** How each word did in a session, weakest first, with its strength before and after. */
export function WordScores({ words, language }: { words: PracticeWordScore[]; language: string }) {
  const config = getLanguageConfig(language);
  if (words.length === 0) return null;
  return (
    <section aria-labelledby="word-scores">
      <h3 id="word-scores" className="text-sm font-bold text-slate-700">
        Word by word
      </h3>
      <ul className="mt-1 divide-y divide-slate-100">
        {words.map((word) => (
          <li key={word.id} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate">
                <span lang={config?.speechLocale} dir={config?.rtl ? "rtl" : "ltr"} className="font-bold text-slate-900">
                  {word.word}
                </span>{" "}
                <span className="text-sm text-slate-500">{word.translation}</span>
              </p>
              <p className="text-xs tabular-nums text-slate-500">
                {word.correct} of {word.total} right
              </p>
            </div>
            <span className="flex shrink-0 items-center gap-1.5">
              {word.strengthBefore !== word.strengthAfter && (
                <>
                  <StrengthMeter strength={word.strengthBefore} showLabel={false} />
                  <ArrowRight aria-hidden className="h-3 w-3 text-slate-400" />
                </>
              )}
              <StrengthMeter strength={word.strengthAfter} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
