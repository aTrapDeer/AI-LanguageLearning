"use client";

import { Check, ChevronDown, Globe } from "lucide-react";
import { useState } from "react";
import { getLanguageConfig, plainLanguageName } from "@/lib/language-config";
import { cn } from "@/lib/utils";
import { Flag } from "@/components/brand/flag";
import { TargetText } from "@/components/brand/target-text";
import { AppSheet, AppSheetContent, AppSheetTrigger } from "./app-sheet";
import { useLanguage, languages } from "@/contexts/language-context";

export interface LanguageSelectProps {
  className?: string;
}

/** Short English name for tight spaces ("Portuguese" rather than "Portuguese (Brazilian)"). */
function shortName(name: string) {
  return name.replace(/\s*\(.*\)$/, "");
}

export function LanguageSelect({ className }: LanguageSelectProps) {
  const { selectedLanguage, setLanguage } = useLanguage();
  const [open, setOpen] = useState(false);

  const handleLanguageSelect = (lang: (typeof languages)[number]) => {
    setOpen(false);
    if (lang.code !== selectedLanguage?.code) {
      setLanguage(lang);
    }
  };

  return (
    <AppSheet open={open} onOpenChange={setOpen}>
      <AppSheetTrigger asChild>
        <button
          type="button"
          aria-label={`Learning ${selectedLanguage?.name ?? "a language"}. Change language`}
          className={cn(
            "inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-[10px] px-1.5 text-[16px] font-bold text-ink-900 transition-colors hover:bg-[#e9e3ff] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#302184]",
            className
          )}
        >
          {selectedLanguage ? <Flag language={selectedLanguage.code} /> : <Globe aria-hidden className="h-5 w-5" />}
          {selectedLanguage && <span className="hidden min-[400px]:inline lg:hidden xl:inline">{shortName(selectedLanguage.name)}</span>}
          <ChevronDown aria-hidden className="h-4 w-4" strokeWidth={2.6} />
        </button>
      </AppSheetTrigger>
      <AppSheetContent title="Choose a language" description="Your progress is saved separately for each language.">
        <div className="grid gap-2.5">
          {languages.map((lang) => {
            const active = selectedLanguage?.code === lang.code;
            const config = getLanguageConfig(lang.code);
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => handleLanguageSelect(lang)}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "flex min-h-[58px] w-full items-center gap-3.5 rounded-2xl px-4 text-left transition-colors focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-[3px] focus-visible:outline-[#302184]",
                  active ? "bg-[#e0d8ff] shadow-[inset_0_0_0_2px_#5f50ad]" : "bg-[#f6f4fc] hover:bg-[#ede8ff]"
                )}
              >
                <Flag language={lang.code} className="h-5 w-[29px]" />
                <span className="min-w-0 flex-1 text-[18px] font-bold leading-tight">{plainLanguageName(lang.name)}</span>
                {config && (
                  <span className="text-[15px] text-[#625e74]">
                    <TargetText language={lang.code}>{shortName(config.nativeName)}</TargetText>
                  </span>
                )}
                {active && <Check aria-hidden strokeWidth={3} className="h-5 w-5 shrink-0 text-ink-500" />}
              </button>
            );
          })}
        </div>
      </AppSheetContent>
    </AppSheet>
  );
}
