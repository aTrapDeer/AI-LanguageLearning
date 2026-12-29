"use client";

import { Loader2, Volume2 } from "lucide-react";
import { TargetText } from "@/components/lesson/target-text";
import type { StoryLineView, StorySpeakerView } from "@/lib/story/api-types";
import type { ClipStatus } from "@/lib/speech/player";
import { cn } from "@/lib/utils";

/** Speaker colours: the first speaker warm, the second cool, used on avatars and bubbles alike. */
export const SPEAKER_TONES = [
  { avatar: "bg-ember-400 text-ink-900", ring: "ring-ember-200", bubble: "bg-ember-50", label: "text-ember-900" },
  { avatar: "bg-ink-500 text-white", ring: "ring-lilac-300", bubble: "bg-lilac-200", label: "text-ink-700" },
] as const;

/** Latin-letter name for English UI (the reading aid for non-Latin scripts). */
export function speakerLabel(speaker: StorySpeakerView): string {
  return speaker.romanization ?? speaker.name;
}

export function SpeakerAvatar({ speaker, index, speaking = false, size = "md" }: { speaker: StorySpeakerView; index: 0 | 1; speaking?: boolean; size?: "sm" | "md" | "lg" }) {
  const initial = Array.from(speakerLabel(speaker))[0]?.toUpperCase() ?? "?";
  return (
    <span
      aria-hidden
      className={cn(
        "relative isolate inline-flex shrink-0 items-center justify-center rounded-full font-extrabold",
        SPEAKER_TONES[index].avatar,
        size === "sm" ? "h-8 w-8 text-sm" : size === "lg" ? "h-[72px] w-[72px] text-[28px]" : "h-10 w-10 text-base",
        speaking && cn("ring-4", SPEAKER_TONES[index].ring)
      )}
    >
      {/* The pulse sits behind the initial, so the speaker stays readable while it moves. */}
      {speaking && <span className={cn("absolute inset-0 -z-10 rounded-full opacity-40 motion-safe:animate-ping", SPEAKER_TONES[index].avatar)} />}
      {initial}
    </span>
  );
}

/** Three bars that move while a line plays: who is talking, even with the transcript hidden. */
export function SpeakingBars({ active, className }: { active: boolean; className?: string }) {
  return (
    <span aria-hidden className={cn("inline-flex h-4 items-end gap-0.5", className)}>
      {[0, 1, 2].map((bar) => (
        <span
          key={bar}
          className={cn("w-1 rounded-full bg-current", active ? "motion-safe:animate-pulse" : "opacity-50")}
          style={{ height: active ? `${[60, 100, 75][bar]}%` : "35%", animationDelay: `${bar * 150}ms` }}
        />
      ))}
    </span>
  );
}

export interface DialogueViewProps {
  language: string;
  lines: StoryLineView[];
  speakers: [StorySpeakerView, StorySpeakerView];
  activeIndex: number | null;
  status: ClipStatus;
  /** Show the lines' text (otherwise a placeholder per line that can still be replayed); per line when a function. */
  showText: boolean | ((index: number) => boolean);
  showRomanization: boolean;
  /** "tap": a tap on a line shows its English; "all": every line shows it; "none": hidden. */
  translations: "tap" | "all" | "none";
  openTranslations: ReadonlySet<number>;
  onToggleTranslation: (index: number) => void;
  /** Lines to mark (the ones that answer the current question). */
  highlight?: ReadonlySet<number>;
  onPlayLine: (index: number) => void;
}

/** The conversation as chat bubbles: who speaks each line, what is playing now, and a replay per line. */
export function DialogueView({
  language,
  lines,
  speakers,
  activeIndex,
  status,
  showText,
  showRomanization,
  translations,
  openTranslations,
  onToggleTranslation,
  highlight,
  onPlayLine,
}: DialogueViewProps) {
  return (
    <ol className="flex flex-col gap-3" aria-label="Conversation">
      {lines.map((line) => {
        const speaker = speakers[line.speaker];
        const tone = SPEAKER_TONES[line.speaker];
        const active = activeIndex === line.index;
        const marked = highlight?.has(line.index) ?? false;
        const showTranslation = translations === "all" || (translations === "tap" && openTranslations.has(line.index));
        const right = line.speaker === 1;
        const textShown = typeof showText === "function" ? showText(line.index) : showText;
        return (
          <li key={line.index} className={cn("flex items-end gap-2", right && "flex-row-reverse")}>
            <SpeakerAvatar speaker={speaker} index={line.speaker} speaking={active && status === "playing"} size="sm" />
            <div
              className={cn(
                "relative min-w-0 max-w-[82%] rounded-[20px] px-4 py-2.5",
                tone.bubble,
                right ? "rounded-br-[5px]" : "rounded-bl-[5px]",
                active && "shadow-[inset_0_0_0_2px_#18123f]",
                marked && "bg-mint-200 shadow-[inset_0_0_0_2px_#1f8a5b]"
              )}
            >
              <div className={cn("flex items-center gap-2 text-[15px] font-bold", tone.label, right && "flex-row-reverse")}>
                <span>{speakerLabel(speaker)}</span>
                {active && status !== "idle" && <SpeakingBars active={status === "playing"} />}
                {!textShown && <span className="font-semibold text-quiet">Line {line.index + 1}</span>}
              </div>
              {textShown ? (
                <button
                  type="button"
                  disabled={translations !== "tap"}
                  onClick={() => onToggleTranslation(line.index)}
                  aria-expanded={translations === "tap" ? showTranslation : undefined}
                  aria-label={translations === "tap" ? `${line.text}. Tap for the English` : undefined}
                  className={cn("mt-0.5 block w-full text-left disabled:cursor-default", right && "text-right")}
                >
                  <TargetText
                    text={line.text}
                    language={language}
                    romanization={line.romanization}
                    showRomanization={showRomanization}
                    align="start"
                    className="text-lg font-semibold leading-snug"
                    romanizationClassName="text-ink-600"
                  />
                  {showTranslation && <span className="mt-1 block text-base leading-snug text-ink-600">{line.translation}</span>}
                </button>
              ) : (
                <div className="mt-1 flex h-6 items-center gap-1" aria-hidden>
                  {Array.from({ length: Math.min(14, Math.max(4, Math.round(Array.from(line.text).length / 5))) }, (_, bar) => (
                    <span key={bar} className="w-1.5 rounded-full bg-ink-900/25" style={{ height: `${30 + ((bar * 37 + line.index * 13) % 60)}%` }} />
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => onPlayLine(line.index)}
              aria-label={`Play line ${line.index + 1} (${speakerLabel(speaker)})`}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-lilac-100 text-[#503e9d] hover:bg-[#d9ceff]"
            >
              {active && status === "loading" ? <Loader2 aria-hidden className="h-5 w-5 animate-spin" /> : <Volume2 aria-hidden className="h-5 w-5" />}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
