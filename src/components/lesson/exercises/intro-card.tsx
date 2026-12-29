"use client";

import { motion } from "framer-motion";
import { useEffect, useRef } from "react";
import { SpeakButton, VocabPicture } from "@/components/learn";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { useReadAloud } from "@/hooks/use-read-aloud";
import { getLanguageConfig } from "@/lib/language-config";
import { cn } from "@/lib/utils";
import type { IntroStep } from "@/lib/lesson/types";
import { hasUserActivation } from "../hooks";
import { TargetText } from "../target-text";
import { PromptHeader } from "./prompt-header";

/** Teaches one new word before it is tested: word, sound, reading aid, meaning and an example. */
export function IntroCard({ step, language, showRomanization }: { step: IntroStep; language: string; showRomanization: boolean }) {
  const { word } = step;
  const reduceMotion = usePrefersReducedMotion();
  const { play } = useReadAloud(language);
  const rtl = Boolean(getLanguageConfig(language)?.rtl);
  const autoPlayed = useRef<string | null>(null);

  // Say the new word once when the card appears (after the learner's first tap the shared audio element
  // is allowed to start on its own, also on iOS). If the browser refuses, the speaker button is right there.
  useEffect(() => {
    if (autoPlayed.current === step.id || !hasUserActivation()) return;
    autoPlayed.current = step.id;
    play({ text: word.word, romanization: word.romanization }, { auto: true });
  }, [play, step.id, word.romanization, word.word]);

  return (
    <div className="flex flex-1 flex-col gap-5">
      {step.again ? <PromptHeader>Look at this word again</PromptHeader> : <PromptHeader badge="new">Learn this word</PromptHeader>}
      <motion.div
        initial={reduceMotion ? false : { opacity: 0, y: 12, rotateX: -12 }}
        animate={{ opacity: 1, y: 0, rotateX: 0 }}
        transition={{ type: "spring", stiffness: 220, damping: 22 }}
        className="my-auto text-center"
      >
        {word.picture?.url && (
          <div className="mb-5 flex justify-center">
            <VocabPicture url={word.picture.url} className="h-36 w-36 sm:h-44 sm:w-44" />
          </div>
        )}
        <div className="flex items-center justify-center gap-4">
          <TargetText
            text={word.word}
            language={language}
            romanization={word.romanization}
            showRomanization={showRomanization}
            className="text-[42px] font-extrabold leading-tight sm:text-[56px]"
            romanizationClassName="mt-1 text-[17px] text-quiet"
          />
          <SpeakButton text={word.word} romanization={word.romanization} language={language} label={`Listen to ${word.word}`} className="!h-[54px] !w-[54px]" />
        </div>
        <p className="mt-4 text-[22px] font-bold sm:text-2xl">{word.translation}</p>
        {word.partOfSpeech && <p className="mt-1 text-[15px] font-semibold text-quiet">{word.partOfSpeech}</p>}

        {word.example && (
          <div className="mt-7 rounded-[20px] bg-lilac-100 p-4 text-left sm:p-5">
            <div className="flex items-start gap-2">
              <div className={cn("flex min-w-0 flex-1 flex-col", rtl ? "items-end text-right" : "items-start")}>
                <TargetText
                  as="div"
                  align="start"
                  text={word.example}
                  language={language}
                  romanization={word.exampleRomanization}
                  showRomanization={showRomanization}
                  className="text-lg font-bold leading-snug"
                  romanizationClassName="text-quiet"
                />
                {word.exampleTranslation && <p className="mt-1 text-[15px] leading-snug text-quiet">{word.exampleTranslation}</p>}
              </div>
              <SpeakButton
                text={word.example}
                romanization={word.exampleRomanization}
                language={language}
                size="sm"
                label="Listen to the example"
              />
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}
