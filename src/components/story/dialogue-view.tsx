"use client";

import { Loader2, Volume2 } from "lucide-react";
import { TargetText } from "@/components/lesson/target-text";
import type { StoryLineView, StorySpeakerView } from "@/lib/story/api-types";
import type { ClipStatus } from "@/lib/speech/player";
import { cn } from "@/lib/utils";

/** Speaker colours: the first speaker warm, the second cool, used on avatars and bubbles alike. */
export const SPEAKER_TONES = [
  { avatar: "bg-rose-400 text-rose-950", ring: "ring-rose-300", bubble: "border-rose-300/40 bg-rose-400/15", label: "text-rose-200" },
  { avatar: "bg-sky-400 text-sky-950", ring: "ring-sky-300", bubble: "border-sky-300/40 bg-sky-400/15", label: "text-sky-200" },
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
        size === "sm" ? "h-7 w-7 text-xs" : size === "lg" ? "h-14 w-14 text-xl" : "h-10 w-10 text-base",
        speaking && cn("ring-4 ring-offset-2 ring-offset-transparent", SPEAKER_TONES[index].ring)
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
                "relative min-w-0 max-w-[82%] rounded-2xl border px-3 py-2 transition",
                tone.bubble,
                right ? "rounded-br-md" : "rounded-bl-md",
                active && "border-white/80 bg-white/20 shadow-lg shadow-black/20",
                marked && "border-amber-300 bg-amber-300/20 ring-2 ring-amber-300/70"
              )}
            >
              <div className={cn("flex items-center gap-2 text-xs font-bold", tone.label, right && "flex-row-reverse")}>
                <span>{speakerLabel(speaker)}</span>
                {active && status !== "idle" && <SpeakingBars active={status === "playing"} className="text-white" />}
                {!textShown && <span className="font-semibold text-white/50">Line {line.index + 1}</span>}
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
                    className="text-lg font-semibold leading-snug text-white"
                    romanizationClassName="text-white/70"
                  />
                  {showTranslation && <span className="mt-1 block text-sm text-white/80">{line.translation}</span>}
                </button>
              ) : (
                <div className="mt-1 flex h-6 items-center gap-1" aria-hidden>
                  {Array.from({ length: Math.min(14, Math.max(4, Math.round(Array.from(line.text).length / 5))) }, (_, bar) => (
                    <span key={bar} className="w-1.5 rounded-full bg-white/30" style={{ height: `${30 + ((bar * 37 + line.index * 13) % 60)}%` }} />
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => onPlayLine(line.index)}
              aria-label={`Play line ${line.index + 1} (${speakerLabel(speaker)})`}
              className="mb-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/90 transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              {active && status === "loading" ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <Volume2 aria-hidden className="h-4 w-4" />}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
