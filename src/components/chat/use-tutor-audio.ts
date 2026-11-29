"use client";

import { useCallback, useState } from "react";
import { useReadAloud } from "@/hooks/use-read-aloud";

export type AudioSpeed = "normal" | "slow";

export interface UseTutorAudioResult {
  playingId: string | null;
  loadingId: string | null;
  error: string | null;
  /** Toggles playback of `text` for message `id` (tap again to stop). */
  toggle: (id: string, text: string, romanization?: string | null) => void;
  stop: () => void;
}

const KEY_PREFIX = "tutor:";

/**
 * Plays tutor messages through the shared read-aloud clips: generated once per reply and cached like
 * lesson audio. "Slow" plays the same clip at a slower rate, so switching speed never generates again.
 * Falls back to the device's own voice when a clip cannot be played.
 */
export function useTutorAudio(language: string, speed: AudioSpeed): UseTutorAudioResult {
  const { play, stop, statusOf } = useReadAloud(language);
  const [current, setCurrent] = useState<{ id: string; text: string; romanization: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const item = current ? { key: `${KEY_PREFIX}${current.id}`, text: current.text, romanization: current.romanization } : null;
  const status = item ? statusOf(item) : "idle";

  const toggle = useCallback(
    (id: string, text: string, romanization: string | null = null) => {
      setError(null);
      setCurrent({ id, text, romanization });
      play(
        { key: `${KEY_PREFIX}${id}`, text, romanization },
        { slow: speed === "slow", onUnavailable: () => setError("Audio isn't available on this device right now.") }
      );
    },
    [play, speed]
  );

  return {
    playingId: current && status === "playing" ? current.id : null,
    loadingId: current && status === "loading" ? current.id : null,
    error,
    toggle,
    stop,
  };
}
