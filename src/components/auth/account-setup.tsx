"use client";

import { Check, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import brand from "@/components/brand/brand.module.css";
import { Flag } from "@/components/brand/flag";
import { TargetText } from "@/components/brand/target-text";
import { getLanguageConfig, plainLanguageName, SUPPORTED_LANGUAGES, type SupportedLanguageCode } from "@/lib/language-config";
import { getCefrBand, ONBOARDING_PROFICIENCY_OPTIONS } from "@/lib/levels";
import { cn } from "@/lib/utils";
import { AuthLayout } from "./auth-layout";

/** Where to go after adding a language: the requested page, switched to that language where it matters. */
function buildLanguageRedirect(language: string, requested: string | null) {
  try {
    const url = new URL(requested || "/dashboard", window.location.origin);
    if (url.pathname.startsWith("/learn/")) {
      const segments = url.pathname.split("/").filter(Boolean);
      if (segments.length === 2 && getLanguageConfig(segments[1])) url.pathname = `/learn/${language}`;
      else url.searchParams.set("lang", language);
    } else if (url.pathname === "/flashcards" || url.pathname === "/travel") {
      url.searchParams.set("lang", language);
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/dashboard";
  }
}

const LEVEL_CHOICES = ONBOARDING_PROFICIENCY_OPTIONS.map((option) => ({ ...option, cefr: getCefrBand(option.level) }));

export interface AccountSetupProps {
  /** Already chosen (on the landing page or in the language picker): goes straight to the level. */
  initialLanguage: SupportedLanguageCode | null;
  /** Words learned on the landing page, by number. */
  starterWords: number[];
  /** The account exists already and this adds a language to it. */
  addingLanguage: boolean;
  redirectTo: string | null;
}

/** Two taps to a first lesson: which language, and how much of it you know. */
export function AccountSetup({ initialLanguage, starterWords, addingLanguage, redirectTo }: AccountSetupProps) {
  const router = useRouter();
  const [language, setLanguage] = useState(initialLanguage);
  const [level, setLevel] = useState<string>("1");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const config = language ? getLanguageConfig(language) : null;
  const words = language === initialLanguage ? starterWords : [];

  async function save() {
    if (!config) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/user/account-setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          learningLanguages: [config.code],
          activeLanguage: config.code,
          proficiencyLevels: { [config.code]: level },
          starterWords: words,
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "We couldn't save that. Please try again.");
      }
      localStorage.setItem("selectedLanguage", JSON.stringify(config));
      window.dispatchEvent(new Event("selected-language-updated"));
      router.push(buildLanguageRedirect(config.code, redirectTo));
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't save that. Please try again.");
      setSaving(false);
    }
  }

  const later = addingLanguage ? (
    <Link href="/dashboard" className={brand.textlink}>
      Not now
    </Link>
  ) : null;

  if (!config) {
    return (
      <AuthLayout action={later} wide>
        <h1 className="text-balance text-center text-[30px] font-extrabold leading-[1.08] sm:text-[38px]">Which language first?</h1>
        <p className="mt-2 text-center text-[17px] text-[#625e74]">You can add more any time.</p>
        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          {SUPPORTED_LANGUAGES.map((option) => (
            <li key={option.code}>
              <button
                type="button"
                onClick={() => setLanguage(option.code)}
                className="flex min-h-[64px] w-full items-center gap-3.5 rounded-2xl bg-[#f1eeff] px-4 text-left shadow-[0_3px_#d6cef3] hover:bg-[#e4dcff]"
              >
                <Flag language={option.code} className="h-[22px] w-8" />
                <span className="min-w-0">
                  <span className="block text-[18px] font-bold leading-tight">{plainLanguageName(option.name)}</span>
                  <span className="block text-[15px] text-[#625e74]">
                    <TargetText language={option.code}>{option.nativeName}</TargetText>
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout language={config.code} action={later} wide>
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2.5 text-[17px] font-bold">
          <Flag language={config.code} />
          {plainLanguageName(config.name)}
        </p>
        {!addingLanguage && (
          <button type="button" onClick={() => setLanguage(null)} className={cn(brand.textlink, "!text-base text-ink-500")}>
            Change
          </button>
        )}
      </div>
      <h1 id="level-question" className="mt-2 text-balance text-[30px] font-extrabold leading-[1.08] sm:text-[38px]">
        How much do you know?
      </h1>
      {words.length > 0 && (
        <p className="mt-2 text-[17px] text-[#625e74]">
          {words.length === 1 ? "Your word from the café is coming with you." : `Your ${words.length} phrases from the café are coming with you.`}
        </p>
      )}
      <div role="radiogroup" aria-labelledby="level-question" className="mt-5 grid gap-2.5">
        {LEVEL_CHOICES.map((option) => {
          const active = option.choice === level;
          return (
            <label
              key={option.choice}
              className={cn(
                "flex min-h-[64px] cursor-pointer items-center gap-3 rounded-2xl px-4 py-2.5 has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-[3px] has-[:focus-visible]:outline-[#302184]",
                active ? "bg-[#e0d8ff] shadow-[inset_0_0_0_2px_#5f50ad]" : "bg-[#f6f4fc] hover:bg-[#ede8ff]"
              )}
            >
              <input type="radio" name="level" value={option.choice} checked={active} onChange={() => setLevel(option.choice)} className="sr-only" />
              <span className="min-w-0 flex-1">
                <span className="block text-[18px] font-bold leading-tight">{option.label}</span>
                <span className="mt-0.5 block text-[15px] leading-snug text-[#625e74]">{option.description}</span>
              </span>
              <span className="text-[15px] font-bold text-ink-500">{option.cefr}</span>
              <Check aria-hidden strokeWidth={3} className={cn("h-5 w-5 text-ink-500", !active && "invisible")} />
            </label>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="mt-4 rounded-[14px] bg-[#ffe3da] px-4 py-3 text-[15px] font-semibold text-[#8e2d1a]">
          {error}
        </p>
      )}
      <button type="button" onClick={save} disabled={saving} className={cn(brand.cta, "mt-5 w-full")}>
        {saving && <Loader2 aria-hidden className="animate-spin" />}
        {saving ? "Getting your first lesson ready" : `Start learning ${plainLanguageName(config.name)}`}
      </button>
    </AuthLayout>
  );
}
