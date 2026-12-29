"use client";

import { ArrowLeft, Loader2 } from "lucide-react";
import { MissionPickerSection } from "@/components/mission/mission-entry";
import { SUPPORTED_LANGUAGES } from "@/lib/language-config";
import { ROLE_PLAY_SCENARIOS, getTutorScenario, type TutorScenarioId } from "@/lib/tutor/scenarios";
import type { TutorUnitDto } from "@/lib/tutor/types";
import { cn } from "@/lib/utils";

interface ScenarioPickerProps {
  languageName: string;
  levelLabel: string;
  currentUnit: TutorUnitDto | null;
  starting: TutorScenarioId | null;
  onPick: (scenarioId: TutorScenarioId) => void;
  /** Shown when there is a conversation to go back to. */
  onBack?: () => void;
}

function ScenarioCard({
  emoji,
  title,
  description,
  busy,
  disabled,
  featured = false,
  onClick,
}: {
  emoji: string;
  title: string;
  description: string;
  busy: boolean;
  disabled: boolean;
  featured?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy}
      className={cn(
        "group flex w-full items-center gap-4 rounded-[20px] p-4 text-left disabled:cursor-wait",
        featured
          ? "bg-field"
          : "bg-white shadow-[inset_0_0_0_2px_#dedbe1,0_3px_#dedbe1] hover:bg-lilac-50",
        disabled && !busy && "opacity-60"
      )}
    >
      <span aria-hidden className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-[26px]", featured ? "bg-white/60" : "bg-lilac-100")}>
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : emoji}
      </span>
      <span className="min-w-0">
        <span className="block text-lg font-extrabold leading-tight">{title}</span>
        <span className={cn("mt-1 block text-pretty text-base leading-snug", !featured && "text-quiet")}>{description}</span>
      </span>
    </button>
  );
}

/** How a conversation starts: unit practice, free chat, or a role-play the tutor opens in character. */
export function ScenarioPicker({ languageName, levelLabel, currentUnit, starting, onPick, onBack }: ScenarioPickerProps) {
  const busy = starting !== null;
  const free = getTutorScenario("free");
  // The picker only receives the display name; it maps one-to-one to a language code.
  const languageCode = SUPPORTED_LANGUAGES.find((language) => language.name === languageName)?.code ?? null;

  return (
    <section aria-labelledby="scenario-title" className="flex flex-col gap-8 pb-8">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="-ml-1 inline-flex min-h-11 w-fit items-center gap-1.5 rounded-xl px-1 text-base font-bold text-ink-500 hover:underline"
        >
          <ArrowLeft aria-hidden className="h-5 w-5" />
          Back to conversation
        </button>
      )}

      <header>
        <h1 id="scenario-title" className="text-balance text-[32px] font-extrabold leading-[1.1] sm:text-[44px]">
          Chat with your {languageName} tutor
        </h1>
        <p className="mt-2 text-[17px] text-quiet">
          Pitched at <span className="font-bold text-ink-900">{levelLabel}</span>. Pick how to start.
        </p>
      </header>

      <div className="flex flex-col gap-4">
        {currentUnit && (
          <ScenarioCard
            featured
            emoji={currentUnit.emoji}
            title={`Practise “${currentUnit.title}”`}
            description={currentUnit.goal}
            busy={starting === "unit"}
            disabled={busy}
            onClick={() => onPick("unit")}
          />
        )}
        <ScenarioCard
          emoji={free.emoji}
          title={free.title}
          description={free.description}
          busy={starting === "free"}
          disabled={busy}
          onClick={() => onPick("free")}
        />
      </div>

      {languageCode && <MissionPickerSection language={languageCode} />}

      <div>
        <h2 className="mb-3 text-[26px] font-extrabold leading-tight">Role-plays</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {ROLE_PLAY_SCENARIOS.map((scenario) => (
            <ScenarioCard
              key={scenario.id}
              emoji={scenario.emoji}
              title={scenario.title}
              description={scenario.description}
              busy={starting === scenario.id}
              disabled={busy}
              onClick={() => onPick(scenario.id)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
