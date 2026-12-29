"use client";

import { Loader2, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import brand from "@/components/brand/brand.module.css";
import { getLanguageConfig } from "@/lib/language-config";
import { addVocabularyWord } from "./api";

export interface AddWordFormProps {
  language: string;
  onAdded: (word: string, created: boolean) => void;
  autoFocus?: boolean;
}

const inputClass =
  "h-12 w-full rounded-2xl border-2 border-[#c9c6d8] bg-white px-4 text-[17px] font-medium text-ink-900 outline-none placeholder:text-[#757185] focus:border-ink-500";

export function AddWordForm({ language, onAdded, autoFocus = false }: AddWordFormProps) {
  const config = getLanguageConfig(language);
  const [word, setWord] = useState("");
  const [translation, setTranslation] = useState("");
  const [romanization, setRomanization] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!word.trim() || !translation.trim()) {
      setError(!word.trim() ? "Enter the word first." : "Add what it means in English.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const result = await addVocabularyWord({
        language,
        word: word.trim(),
        translation: translation.trim(),
        romanization: config?.needsRomanization ? romanization.trim() || null : null,
      });
      onAdded(result.item.word, result.created);
      setWord("");
      setTranslation("");
      setRomanization("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't save this word");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-4 rounded-[22px] bg-lilac-100 p-4 sm:p-5" aria-label="Add a word">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-base font-bold">
          {config?.name ?? "Word"}
          <input
            value={word}
            onChange={(event) => setWord(event.target.value)}
            maxLength={80}
            required
            autoFocus={autoFocus}
            lang={config?.speechLocale}
            dir={config?.rtl ? "rtl" : "ltr"}
            placeholder={config?.nativeName ? `Word in ${config.nativeName}` : "Word"}
            className={inputClass}
          />
        </label>
        <label className="grid gap-1.5 text-base font-bold">
          Meaning (English)
          <input
            value={translation}
            onChange={(event) => setTranslation(event.target.value)}
            maxLength={160}
            required
            placeholder="e.g. house"
            className={inputClass}
          />
        </label>
      </div>
      {config?.needsRomanization && (
        <label className="grid gap-1.5 text-base font-bold">
          {config.romanizationName} (optional)
          <input
            value={romanization}
            onChange={(event) => setRomanization(event.target.value)}
            maxLength={120}
            placeholder="How it's read"
            className={inputClass}
          />
        </label>
      )}
      {error && (
        <p role="alert" className="text-base font-semibold text-coral-800">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={saving}
        className={brand.cta}
      >
        {saving ? <Loader2 aria-hidden className="animate-spin" /> : <Plus aria-hidden />}
        Add to my deck
      </button>
    </form>
  );
}
