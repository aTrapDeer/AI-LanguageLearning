"use client";

import { useEffect, useRef, useState } from "react";
import { getSupportedLanguageName } from "@/lib/language-config";
import type { TypeStep } from "@/lib/lesson/types";
import { cn } from "@/lib/utils";
import { targetLang } from "../target-text";
import { PromptHeader } from "./prompt-header";
import type { ExerciseProps } from "./types";

const SPECIAL_CHARACTERS: Record<string, string[]> = {
  de: ["ä", "ö", "ü", "ß"],
  "pt-BR": ["á", "â", "ã", "à", "ç", "é", "ê", "í", "ó", "ô", "õ", "ú"],
  no: ["æ", "ø", "å"],
};

/** Typed recall from English. Grading forgives case, punctuation and accents (with a gentle note). */
export function TypeExercise({ step, language, revealed, retry, onDraft }: ExerciseProps<TypeStep>) {
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const languageName = getSupportedLanguageName(language).replace(/ \(.*\)$/, "");
  const specials = SPECIAL_CHARACTERS[language] ?? [];

  useEffect(() => {
    setValue("");
    inputRef.current?.focus({ preventScroll: true });
  }, [step.id, retry]);

  const update = (next: string) => {
    setValue(next);
    onDraft(next.trim() ? { type: "type", text: next } : null);
  };

  const insert = (character: string) => {
    const input = inputRef.current;
    if (!input) return update(value + character);
    const start = input.selectionStart ?? value.length;
    const end = input.selectionEnd ?? value.length;
    update(value.slice(0, start) + character + value.slice(end));
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(start + character.length, start + character.length);
    });
  };

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PromptHeader badge={step.quickCheck ? "check" : undefined}>{step.quickCheck ? `How do you say this in ${languageName}?` : `Type this in ${languageName}`}</PromptHeader>
      <p className="my-auto text-balance py-2 text-center text-[32px] font-extrabold leading-tight sm:text-[42px]">“{step.prompt}”</p>

      <div className="space-y-4">
        <label htmlFor={`${step.id}-input`} className="sr-only">
          Your answer in {languageName}
        </label>
        <input
          ref={inputRef}
          id={`${step.id}-input`}
          lang={targetLang(language)}
          value={value}
          onChange={(event) => update(event.target.value)}
          disabled={Boolean(revealed)}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="done"
          placeholder={`Type in ${languageName}…`}
          className={cn(
            "h-16 w-full rounded-2xl border-2 bg-white px-4 text-[22px] font-bold text-ink-900 outline-none placeholder:font-medium placeholder:text-[#757185]",
            revealed
              ? revealed.correct
                ? "border-mint-400 bg-mint-100 text-mint-800"
                : "border-coral-400 bg-coral-100 text-coral-800"
              : "border-[#c9c6d8] focus:border-ink-500"
          )}
        />
        {specials.length > 0 && !revealed && (
          <div className="flex flex-wrap gap-2" aria-label="Special characters">
            {specials.map((character) => (
              <button
                key={character}
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insert(character)}
                className="h-11 min-w-11 rounded-xl bg-lilac-100 px-3 text-lg font-bold shadow-[0_3px_#d6cef3] hover:bg-[#e4dcff]"
              >
                {character}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
