"use client";

import { Loader2, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useReadAloud } from "@/hooks/use-read-aloud";
import { cn } from "@/lib/utils";

export interface SpeakButtonProps {
  /** Text to read, in the target language. */
  text: string;
  /** Language code from language-config, e.g. "de". */
  language: string;
  /** The reading aid shown with the text (Pinyin etc.); it picks the right clip. */
  romanization?: string | null;
  label?: string;
  surface?: "dark" | "light";
  size?: "sm" | "md";
  /** Download the clip when the button appears (only if it already exists), so the first tap is instant. */
  prefetch?: boolean;
  className?: string;
}

/**
 * Reads text aloud with the generated native-speaker clip (device voice only if that fails). Shows a
 * spinner while a clip is generated the first time; tap again to stop. Hidden only when nothing at all
 * can play it.
 */
export function SpeakButton({ text, language, romanization, label, surface = "light", size = "md", prefetch = true, className }: SpeakButtonProps) {
  const { play, statusOf, prefetch: prefetchClip } = useReadAloud(language);
  const [unavailable, setUnavailable] = useState(false);
  const item = { text, romanization };
  const status = statusOf(item);

  useEffect(() => {
    if (prefetch && text.trim()) prefetchClip({ text, romanization });
  }, [prefetch, prefetchClip, romanization, text]);

  if (unavailable || !text.trim()) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={() => play(item, { onUnavailable: () => setUnavailable(true) })}
      aria-label={label ?? `Listen: ${text}`}
      aria-pressed={status !== "idle"}
      aria-busy={status === "loading"}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-2",
        size === "sm" ? "h-8 w-8" : "h-11 w-11",
        surface === "dark"
          ? "bg-white/10 text-white hover:bg-white/20 focus-visible:ring-white/70"
          : "bg-indigo-50 text-indigo-600 hover:bg-indigo-100 focus-visible:ring-indigo-300",
        status === "playing" && "motion-safe:animate-pulse",
        className
      )}
    >
      {status === "loading" ? (
        <Loader2 aria-hidden className={cn("animate-spin", size === "sm" ? "h-4 w-4" : "h-5 w-5")} />
      ) : (
        <Volume2 aria-hidden className={size === "sm" ? "h-4 w-4" : "h-5 w-5"} />
      )}
    </button>
  );
}
