import Link from "next/link";
import { Check, Languages, MessagesSquare } from "lucide-react";
import brand from "@/components/brand/brand.module.css";
import { LessonShell } from "@/components/learn";
import type { LanguageConfig } from "@/lib/language-config";
import type { VoiceMode } from "@/lib/tutor/voice-prompt";
import { cn } from "@/lib/utils";

const MODES: Array<{ id: VoiceMode; title: string; description: string; features: string[]; icon: typeof Languages }> = [
  {
    id: "native",
    title: "Native mode",
    description: "Full immersion: your tutor speaks only the target language.",
    features: ["Stays in the target language", "Rephrases simply when you're stuck", "Corrects by saying it right"],
    icon: Languages,
  },
  {
    id: "assisted",
    title: "Assisted mode",
    description: "The target language with English support when you need it.",
    features: ["English meanings for new phrases", "Short explanations of mistakes", "Ask for help in English anytime"],
    icon: MessagesSquare,
  },
];

/** Choose how the spoken conversation should go. Both modes adapt to the learner's level. */
export function VoiceModePicker({ language, unitId }: { language: LanguageConfig; unitId: string | null }) {
  const hrefFor = (mode: VoiceMode) => {
    const params = new URLSearchParams({ lang: language.code, mode });
    if (unitId) params.set("unit", unitId);
    return `/learn/conversation/session?${params.toString()}`;
  };

  return (
    <LessonShell layout="page" language={language.code} exitHref="/dashboard" exitLabel="Back to dashboard" topBarCenter={<p className="truncate text-lg font-extrabold">Speak {language.name}</p>}>
      <div className="flex flex-col gap-7 pb-8">
        <header>
          <h1 className="text-balance text-[32px] font-extrabold leading-[1.1] sm:text-[44px]">Have a real conversation</h1>
          <p className="mt-3 max-w-[52ch] text-pretty text-[17px] leading-snug text-quiet">
            Talk out loud with your tutor. It knows your level, your current unit and the words you&apos;re learning.
          </p>
        </header>

        <div className="grid gap-4 sm:grid-cols-2">
          {MODES.map((mode) => (
            <Link
              key={mode.id}
              href={hrefFor(mode.id)}
              scroll={false}
              className="group flex flex-col rounded-[24px] bg-white p-5 shadow-[inset_0_0_0_2px_#dedbe1,0_3px_#dedbe1] hover:bg-lilac-50 sm:p-6"
            >
              <span className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-field">
                <mode.icon aria-hidden className="h-7 w-7" />
              </span>
              <span className="mt-4 text-2xl font-extrabold leading-tight">{mode.title}</span>
              <span className="mt-1.5 text-pretty text-[17px] leading-snug text-quiet">{mode.description}</span>
              <ul className="mb-5 mt-4 space-y-2 text-base leading-snug">
                {mode.features.map((feature) => (
                  <li key={feature} className="flex items-start gap-2">
                    <Check aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-[#1f8a5b]" />
                    {feature}
                  </li>
                ))}
              </ul>
              <span className={cn(brand.cta, "mt-auto w-full")}>
                Start {mode.title.toLowerCase()}
              </span>
            </Link>
          ))}
        </div>

        <p className="text-center text-[17px] text-quiet">
          Prefer typing?{" "}
          <Link href={`/learn/${language.code}`} className="font-bold text-ink-500 underline-offset-4 hover:underline">
            Chat with your tutor
          </Link>
        </p>
      </div>
    </LessonShell>
  );
}
