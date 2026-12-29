"use client";

import { Eye, EyeOff, Loader2, Square, Volume2 } from "lucide-react";
import { useState } from "react";
import type { LanguageConfig } from "@/lib/language-config";
import type { TutorReply, TutorVocabulary } from "@/lib/tutor/schema";
import { cn } from "@/lib/utils";
import { VocabChip, type SaveState } from "./vocab-chip";

interface TutorBubbleProps {
  text: string;
  payload: TutorReply | null;
  language: LanguageConfig;
  showTranslation: boolean;
  showRomanization: boolean;
  audio: { playing: boolean; loading: boolean; onToggle: () => void };
  getSaveState: (item: TutorVocabulary) => SaveState;
  onSaveWord: (item: TutorVocabulary) => void;
}

/** A tutor message: target-language text first; translation and romanization a tap away. */
export function TutorBubble({
  text,
  payload,
  language,
  showTranslation,
  showRomanization,
  audio,
  getSaveState,
  onSaveWord,
}: TutorBubbleProps) {
  const [revealed, setRevealed] = useState(false);
  const romanization = payload?.romanization ?? null;
  const translation = payload?.translation ?? null;
  const hasHidden = Boolean(translation || romanization);
  const translationVisible = Boolean(translation) && (revealed || showTranslation);
  const romanizationVisible = Boolean(romanization) && (revealed || showRomanization);
  const prefsShowAll = (!translation || showTranslation) && (!romanization || showRomanization);

  return (
    <div className="flex w-full max-w-[92%] flex-col gap-2.5 sm:max-w-[80%]">
      <div className="rounded-[22px] rounded-bl-[5px] bg-lilac-200 px-[18px] pb-2.5 pt-3.5">
        <p
          lang={language.speechLocale}
          dir={language.rtl ? "rtl" : "ltr"}
          className={cn("whitespace-pre-wrap break-words text-[18px] font-semibold leading-relaxed", language.rtl && "text-right text-[21px]")}
        >
          {text}
        </p>

        {romanizationVisible && <p className="mt-1 text-base leading-snug text-ink-600">{romanization}</p>}
        {translationVisible && (
          <p dir="ltr" className="mt-2.5 border-t border-lilac-400 pt-2.5 text-base leading-snug text-ink-600">
            {translation}
          </p>
        )}

        <div className="-ml-2.5 mt-1 flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={audio.onToggle}
            aria-label={audio.playing ? "Stop audio" : "Listen"}
            aria-pressed={audio.playing}
            className="inline-flex h-10 items-center gap-1.5 rounded-full px-2.5 text-[15px] font-bold text-[#503e9d] hover:bg-white/60"
          >
            {audio.loading ? (
              <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
            ) : audio.playing ? (
              <Square aria-hidden className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Volume2 aria-hidden className="h-[18px] w-[18px]" />
            )}
            {audio.playing ? "Stop" : "Listen"}
          </button>
          {hasHidden && !prefsShowAll && (
            <button
              type="button"
              onClick={() => setRevealed((value) => !value)}
              aria-expanded={revealed}
              className="inline-flex h-10 items-center gap-1.5 rounded-full px-2.5 text-[15px] font-bold text-[#503e9d] hover:bg-white/60"
            >
              {revealed ? <EyeOff aria-hidden className="h-[18px] w-[18px]" /> : <Eye aria-hidden className="h-[18px] w-[18px]" />}
              {revealed ? "Hide" : romanization && !showRomanization ? "Reading & meaning" : "Translate"}
            </button>
          )}
        </div>
      </div>

      {payload?.tip && (
        <p className="px-1 text-base leading-snug text-quiet">
          <span className="font-bold text-ink-900">Tip: </span>
          {payload.tip}
        </p>
      )}

      {payload && payload.vocabulary.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Words from this message">
          {payload.vocabulary.map((item) => (
            <VocabChip
              key={item.word}
              item={item}
              rtl={language.rtl}
              state={getSaveState(item)}
              onSave={() => onSaveWord(item)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
