"use client";

import { LayoutGroup, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { createRng, seedFromString, shuffle } from "@/lib/lesson/rng";
import type { BuildStep } from "@/lib/lesson/types";
import { cn } from "@/lib/utils";
import { targetDir, targetLang } from "../target-text";
import { PromptHeader } from "./prompt-header";
import type { ExerciseProps } from "./types";

/** Build the sentence from a word bank. Tap to place, tap again to remove; Backspace removes the last. */
export function BuildExercise({ step, language, revealed, retry, onDraft }: ExerciseProps<BuildStep>) {
  const reduceMotion = usePrefersReducedMotion();
  const [placed, setPlaced] = useState<string[]>([]);
  const bank = retry > 0 ? shuffle(step.tiles, createRng(seedFromString(`${step.id}:${retry}`))) : step.tiles;
  const byId = new Map(step.tiles.map((tile) => [tile.id, tile]));
  const dir = targetDir(language);
  const lang = targetLang(language);

  useEffect(() => setPlaced([]), [step.id, retry]);

  const update = (next: string[]) => {
    setPlaced(next);
    onDraft(next.length > 0 ? { type: "build", tileIds: next } : null);
  };

  useEffect(() => {
    if (revealed) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Backspace" && placed.length > 0) {
        event.preventDefault();
        const next = placed.slice(0, -1);
        setPlaced(next);
        onDraft(next.length > 0 ? { type: "build", tileIds: next } : null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onDraft, placed, revealed]);

  const tileClass =
    "min-h-[46px] min-w-11 rounded-xl bg-lilac-100 px-3.5 py-2 text-lg font-bold text-ink-900 shadow-[0_3px_#d6cef3] disabled:cursor-default";
  const layoutTransition = reduceMotion ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 35 };

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PromptHeader>Build the sentence</PromptHeader>
      <p className="text-balance text-center text-[26px] font-extrabold leading-tight sm:text-[34px]">“{step.translation}”</p>

      <LayoutGroup id={`${step.id}-${retry}`}>
        <div
          lang={lang}
          dir={dir}
          aria-label="Your answer"
          className={cn(
            "flex min-h-[4.75rem] flex-wrap content-end items-end justify-center gap-2.5 border-b-2 border-dashed pb-4",
            revealed ? (revealed.correct ? "border-mint-400" : "border-coral-400") : "border-[#c9c6d8]"
          )}
        >
          {placed.map((id) => {
            const tile = byId.get(id);
            return tile ? (
              <motion.button
                layout
                layoutId={id}
                transition={layoutTransition}
                key={id}
                type="button"
                disabled={Boolean(revealed)}
                onClick={() => update(placed.filter((placedId) => placedId !== id))}
                className={cn(tileClass, revealed && (revealed.correct ? "bg-mint-200 text-mint-800 shadow-[0_3px_#74d2a7]" : "bg-coral-200 text-coral-800 shadow-[0_3px_#f4a78f]"))}
              >
                {tile.text}
              </motion.button>
            ) : null;
          })}
        </div>

        <div lang={lang} dir={dir} role="group" aria-label="Word bank" className="flex flex-wrap justify-center gap-2.5 pt-1">
          {bank.map((tile) => {
            const used = placed.includes(tile.id);
            return (
              <div key={tile.id} className="relative">
                <span aria-hidden className={cn(tileClass, "invisible block")}>
                  {tile.text}
                </span>
                {!used && (
                  <motion.button
                    layout
                    layoutId={tile.id}
                    transition={layoutTransition}
                    type="button"
                    disabled={Boolean(revealed)}
                    onClick={() => update([...placed, tile.id])}
                    className={cn(tileClass, "absolute inset-0 hover:bg-[#e4dcff]")}
                  >
                    {tile.text}
                  </motion.button>
                )}
                {used && <span aria-hidden className="absolute inset-0 rounded-xl bg-[#f5f3f9]" />}
              </div>
            );
          })}
        </div>
      </LayoutGroup>
    </div>
  );
}
