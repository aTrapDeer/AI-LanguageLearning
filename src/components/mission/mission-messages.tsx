"use client";

import { Check, Eye, EyeOff, HelpCircle, Lightbulb, Loader2, Square, Volume2 } from "lucide-react";
import { useState } from "react";
import { FeedbackCard } from "@/components/chat/feedback-card";
import { LearnerBubble } from "@/components/chat/learner-bubble";
import type { LanguageConfig } from "@/lib/language-config";
import type { MissionMessageDto } from "@/lib/mission/types";
import { cn } from "@/lib/utils";

export interface BubbleAudio {
  playing: boolean;
  loading: boolean;
  onToggle: () => void;
}

function ListenButton({ audio, tone = "light" }: { audio: BubbleAudio; tone?: "light" | "amber" }) {
  return (
    <button
      type="button"
      onClick={audio.onToggle}
      aria-label={audio.playing ? "Stop audio" : "Listen"}
      aria-pressed={audio.playing}
      className={cn(
        "inline-flex h-10 items-center gap-1.5 rounded-full px-2.5 text-[15px] font-bold",
        tone === "amber"
          ? "text-ember-900 hover:bg-white/70"
          : "text-[#503e9d] hover:bg-white/60"
      )}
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
  );
}

/** The character's line: target language first; reading aid and meaning a tap away. */
export function CharacterBubble({
  message,
  language,
  speaker,
  audio,
}: {
  message: Extract<MissionMessageDto, { role: "character" }>;
  language: LanguageConfig;
  /** Shown above the bubble (the character's name on their first line). */
  speaker: string | null;
  audio: BubbleAudio;
}) {
  const [revealed, setRevealed] = useState(false);
  const hasHidden = Boolean(message.translation || message.romanization);

  return (
    <div className="flex w-full max-w-[92%] flex-col gap-1.5 sm:max-w-[80%]">
      {speaker && <p className="px-1 text-[15px] font-semibold text-quiet">{speaker}</p>}
      <div className="rounded-[22px] rounded-bl-[5px] bg-lilac-200 px-[18px] pb-2.5 pt-3.5">
        <p
          lang={language.speechLocale}
          dir={language.rtl ? "rtl" : "ltr"}
          className={cn("whitespace-pre-wrap break-words text-[18px] font-semibold leading-relaxed", language.rtl && "text-right text-[21px]")}
        >
          {message.text}
        </p>
        {revealed && message.romanization && <p className="mt-1 text-base leading-snug text-ink-600">{message.romanization}</p>}
        {revealed && message.translation && (
          <p dir="ltr" className="mt-2.5 border-t border-lilac-400 pt-2.5 text-base leading-snug text-ink-600">
            {message.translation}
          </p>
        )}
        <div className="-ml-2.5 mt-1 flex flex-wrap items-center gap-1">
          <ListenButton audio={audio} />
          {hasHidden && (
            <button
              type="button"
              onClick={() => setRevealed((value) => !value)}
              aria-expanded={revealed}
              className="inline-flex h-10 items-center gap-1.5 rounded-full px-2.5 text-[15px] font-bold text-[#503e9d] hover:bg-white/60"
            >
              {revealed ? <EyeOff aria-hidden className="h-[18px] w-[18px]" /> : <Eye aria-hidden className="h-[18px] w-[18px]" />}
              {revealed ? "Hide" : message.romanization ? "Reading & meaning" : "Translate"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** A revealed hint: a line the learner could say for the next goal. */
export function HintBubble({
  message,
  language,
  goalLabel,
  audio,
}: {
  message: Extract<MissionMessageDto, { role: "hint" }>;
  language: LanguageConfig;
  goalLabel: string;
  audio: BubbleAudio | null;
}) {
  return (
    <div className="mx-auto w-full max-w-[92%] rounded-[20px] bg-ember-50 px-[18px] py-4 sm:max-w-[80%]">
      <p className="flex items-center gap-1.5 text-base font-extrabold leading-snug">
        <Lightbulb aria-hidden className="h-5 w-5 shrink-0 text-ember-600" />
        Hint: {goalLabel}
      </p>
      {message.text ? (
        <>
          <p className="mt-2 text-base text-ink-600">You could say:</p>
          <p
            lang={language.speechLocale}
            dir={language.rtl ? "rtl" : "ltr"}
            className={cn("mt-0.5 text-[21px] font-bold leading-snug", language.rtl && "text-right text-[24px]")}
          >
            {message.text}
          </p>
          {message.romanization && <p className="mt-0.5 text-base text-ink-600">{message.romanization}</p>}
          {message.translation && <p className="mt-1 text-base text-ink-600">“{message.translation}”</p>}
          {audio && (
            <div className="-ml-2.5 mt-1">
              <ListenButton audio={audio} tone="amber" />
            </div>
          )}
        </>
      ) : (
        <p className="mt-2 text-base">Try to: {goalLabel.toLocaleLowerCase()}. Keep it short and simple.</p>
      )}
      <p className="mt-2 text-[15px] leading-snug text-ink-600">Say it in your own words if you can: a hinted goal counts a little less.</p>
    </div>
  );
}

/** The learner's line plus what it achieved: goals ticked, "not understood", or a correction. */
export function LearnerTurn({
  message,
  language,
  labels,
}: {
  message: Extract<MissionMessageDto, { role: "learner" }> | { id: string; role: "pending"; text: string };
  language: LanguageConfig;
  labels: Map<string, string>;
}) {
  if (message.role === "pending") return <LearnerBubble text={message.text} pending />;
  return (
    <div className="flex flex-col items-end gap-1.5">
      <LearnerBubble text={message.text} />
      {!message.understood && (
        <p className="ml-auto inline-flex max-w-[88%] items-center gap-1.5 rounded-2xl bg-coral-200 px-3.5 py-1.5 text-[15px] font-bold leading-snug text-coral-800">
          <HelpCircle aria-hidden className="h-4 w-4 shrink-0" />
          Not understood. Try it in {language.name}
        </p>
      )}
      {message.credited.length > 0 && (
        <ul className="ml-auto flex max-w-[88%] flex-wrap justify-end gap-1.5" aria-label="Goals reached with this line">
          {message.credited.map((id) => (
            <li key={id} className="inline-flex items-center gap-1.5 rounded-2xl bg-mint-200 px-3.5 py-1.5 text-[15px] font-bold leading-snug text-mint-800">
              <Check aria-hidden className="h-4 w-4 shrink-0" strokeWidth={3} />
              {labels.get(id) ?? id}
            </li>
          ))}
        </ul>
      )}
      {message.correction && <FeedbackCard corrections={[message.correction]} praise={null} rtl={language.rtl} />}
    </div>
  );
}
