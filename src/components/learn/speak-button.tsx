"use client";

import { Loader2, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useReadAloud } from "@/hooks/use-read-aloud";
import brand from "@/components/brand/brand.module.css";
import { cn } from "@/lib/utils";

export interface SpeakButtonProps {
  /** Text to read, in the target language. */
  text: string;
  /** Language code from language-config, e.g. "de". */
  language: string;
  /** The reading aid shown with the text (Pinyin etc.); it picks the right clip. */
  romanization?: string | null;
  label?: string;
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
export function SpeakButton({ text, language, romanization, label, size = "md", prefetch = true, className }: SpeakButtonProps) {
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
      data-playing={status === "playing" || undefined}
      // The small one is drawn small but keeps a 44px touch area.
      className={cn(brand.speak, size === "sm" && "relative !h-9 !w-9 before:absolute before:-inset-1", className)}
    >
      {status === "loading" ? (
        <Loader2 aria-hidden className={cn("animate-spin", size === "sm" && "!h-[18px] !w-[18px]")} />
      ) : (
        <Volume2 aria-hidden strokeWidth={2.2} className={cn(size === "sm" && "!h-[18px] !w-[18px]")} />
      )}
    </button>
  );
}
