"use client";

import { AnimatePresence, motion, type PanInfo } from "framer-motion";
import { SpeakButton, VocabPicture } from "@/components/learn";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { getLanguageConfig } from "@/lib/language-config";
import type { ReviewCardData } from "@/lib/review/types";
import { cn } from "@/lib/utils";

/** Horizontal drag distance that counts as a swipe grade. */
const SWIPE_THRESHOLD = 110;

export interface ReviewCardProps {
  card: ReviewCardData;
  language: string;
  revealed: boolean;
  onReveal: () => void;
  /** Swipe left = again, right = good (only once revealed). */
  onSwipe?: (direction: "left" | "right") => void;
}

function TargetText({ text, language, className }: { text: string; language: string; className?: string }) {
  const config = getLanguageConfig(language);
  return (
    <span lang={config?.speechLocale ?? language} dir={config?.rtl ? "rtl" : "ltr"} className={cn("break-words", className)}>
      {text}
    </span>
  );
}

export function ReviewCard({ card, language, revealed, onReveal, onSwipe }: ReviewCardProps) {
  const reduceMotion = usePrefersReducedMotion();
  const config = getLanguageConfig(language);
  const languageName = config?.name ?? "the language";
  const recognize = card.direction === "recognize";
  const isNew = card.maturity === "new";

  const handleDragEnd = (_event: unknown, info: PanInfo) => {
    if (!revealed || !onSwipe) return;
    if (info.offset.x <= -SWIPE_THRESHOLD) onSwipe("left");
    else if (info.offset.x >= SWIPE_THRESHOLD) onSwipe("right");
  };

  const romanization = card.romanization ? (
    <p className="mt-1 text-[17px] text-quiet" aria-label={`${config?.romanizationName ?? "Reading"}: ${card.romanization}`}>
      {card.romanization}
    </p>
  ) : null;

  return (
    <motion.article
      key={card.id}
      aria-live="polite"
      initial={reduceMotion ? false : { opacity: 0, y: 24, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduceMotion ? undefined : { opacity: 0, x: -40 }}
      transition={{ duration: reduceMotion ? 0 : 0.25 }}
      drag={revealed && onSwipe && !reduceMotion ? "x" : false}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.7}
      onDragEnd={handleDragEnd}
      whileDrag={{ rotate: 0 }}
      className="relative w-full touch-pan-y select-none rounded-[26px] bg-white p-6 text-center sm:rounded-[30px] sm:p-9"
    >
      <div className="flex min-h-8 items-center justify-between gap-2 text-base font-bold">
        <span className="text-left leading-tight">{recognize ? "What does this mean?" : `Say it in ${languageName}`}</span>
        {isNew && <span className="shrink-0 rounded-full bg-lilac-200 px-3 py-1 text-sm text-ink-500">New word</span>}
      </div>

      <button
        type="button"
        onClick={revealed ? undefined : onReveal}
        disabled={revealed}
        aria-label={revealed ? undefined : "Show answer"}
        className="mt-6 flex w-full flex-col items-center gap-3 rounded-2xl disabled:cursor-default sm:mt-9"
      >
        {recognize ? (
          <TargetText text={card.word} language={language} className="text-[42px] font-extrabold leading-tight sm:text-[60px]" />
        ) : (
          <span className="text-balance break-words text-[34px] font-extrabold leading-tight sm:text-[46px]">{card.translation}</span>
        )}
      </button>
      {recognize && (
        <div className="mt-4 flex justify-center">
          <SpeakButton text={card.word} romanization={card.romanization} language={language} />
        </div>
      )}

      <AnimatePresence initial={false}>
        {revealed ? (
          <motion.div
            key="back"
            initial={reduceMotion ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            transition={{ duration: reduceMotion ? 0 : 0.25 }}
            className="overflow-hidden"
          >
            <div className="my-6 border-t-2 border-dashed border-line" />
            {card.imageUrl && (
              <div className="mb-5 flex justify-center">
                <VocabPicture url={card.imageUrl} className="h-28 w-28 sm:h-32 sm:w-32" />
              </div>
            )}
            {recognize ? (
              <>
                {romanization}
                <p className="mt-1 break-words text-[26px] font-extrabold leading-tight sm:text-3xl">{card.translation}</p>
              </>
            ) : (
              <div className="flex flex-col items-center">
                <div className="flex items-center gap-3">
                  <TargetText text={card.word} language={language} className="text-[34px] font-extrabold leading-tight sm:text-[46px]" />
                  <SpeakButton text={card.word} romanization={card.romanization} language={language} />
                </div>
                {romanization}
              </div>
            )}

            {card.exampleSentence && (
              <div className="mt-6 rounded-[20px] bg-lilac-100 p-4 text-left">
                <div className="flex items-start gap-2">
                  <TargetText text={card.exampleSentence} language={language} className="flex-1 text-lg font-bold leading-snug" />
                  <SpeakButton text={card.exampleSentence} language={language} size="sm" />
                </div>
                {card.exampleTranslation && <p className="mt-1 text-[15px] leading-snug text-quiet">{card.exampleTranslation}</p>}
              </div>
            )}
          </motion.div>
        ) : (
          <motion.p key="hint" exit={{ opacity: 0 }} className="mt-8 text-balance text-base text-quiet">
            Say the answer in your head, then reveal it.
          </motion.p>
        )}
      </AnimatePresence>
    </motion.article>
  );
}
