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
        "inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2",
        tone === "amber"
          ? "bg-amber-100 text-amber-900 hover:bg-amber-200 focus-visible:ring-amber-300"
          : "bg-indigo-50 text-indigo-700 hover:bg-indigo-100 focus-visible:ring-indigo-300"
      )}
    >
      {audio.loading ? (
        <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
      ) : audio.playing ? (
        <Square aria-hidden className="h-3.5 w-3.5 fill-current" />
      ) : (
        <Volume2 aria-hidden className="h-4 w-4" />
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
    <div className="flex w-full max-w-[92%] flex-col gap-1 sm:max-w-[80%]">
      {speaker && <p className="px-1 text-xs font-semibold text-indigo-100/80">{speaker}</p>}
      <div className="rounded-2xl rounded-tl-md bg-white px-4 py-3 text-slate-900 shadow-md">
        <p
          lang={language.speechLocale}
          dir={language.rtl ? "rtl" : "ltr"}
          className={cn("whitespace-pre-wrap break-words text-[17px] leading-relaxed", language.rtl && "text-right text-[19px]")}
        >
          {message.text}
        </p>
        {revealed && message.romanization && <p className="mt-1 text-sm italic leading-snug text-slate-500">{message.romanization}</p>}
        {revealed && message.translation && (
          <p dir="ltr" className="mt-2 border-t border-slate-100 pt-2 text-sm leading-snug text-slate-600">
            {message.translation}
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <ListenButton audio={audio} />
          {hasHidden && (
            <button
              type="button"
              onClick={() => setRevealed((value) => !value)}
              aria-expanded={revealed}
              className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
            >
              {revealed ? <EyeOff aria-hidden className="h-4 w-4" /> : <Eye aria-hidden className="h-4 w-4" />}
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
    <div className="mx-auto w-full max-w-[92%] rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-950 shadow-sm sm:max-w-[80%]">
      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-700">
        <Lightbulb aria-hidden className="h-3.5 w-3.5" />
        Hint · {goalLabel}
      </p>
      {message.text ? (
        <>
          <p className="mt-1.5 text-sm text-amber-900">You could say:</p>
          <p
            lang={language.speechLocale}
            dir={language.rtl ? "rtl" : "ltr"}
            className={cn("mt-0.5 text-[17px] font-semibold leading-snug", language.rtl && "text-right text-[19px]")}
          >
            {message.text}
          </p>
          {message.romanization && <p className="mt-0.5 text-sm italic text-amber-800/80">{message.romanization}</p>}
          {message.translation && <p className="mt-1 text-sm text-amber-900/80">“{message.translation}”</p>}
          {audio && (
            <div className="mt-2">
              <ListenButton audio={audio} tone="amber" />
            </div>
          )}
        </>
      ) : (
        <p className="mt-1.5 text-sm">Try to: {goalLabel.toLocaleLowerCase()}. Keep it short and simple.</p>
      )}
      <p className="mt-2 text-xs text-amber-800/80">Say it in your own words if you can — a hinted goal counts a little less.</p>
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
        <p className="ml-auto inline-flex max-w-[88%] items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-800">
          <HelpCircle aria-hidden className="h-3.5 w-3.5 shrink-0" />
          Not understood — try it in {language.name}
        </p>
      )}
      {message.credited.length > 0 && (
        <ul className="ml-auto flex max-w-[88%] flex-wrap justify-end gap-1.5" aria-label="Goals reached with this line">
          {message.credited.map((id) => (
            <li key={id} className="inline-flex items-center gap-1 rounded-full bg-emerald-400 px-2.5 py-1 text-xs font-bold text-emerald-950 shadow-sm">
              <Check aria-hidden className="h-3.5 w-3.5" strokeWidth={3} />
              {labels.get(id) ?? id}
            </li>
          ))}
        </ul>
      )}
      {message.correction && <FeedbackCard corrections={[message.correction]} praise={null} rtl={language.rtl} />}
    </div>
  );
}
