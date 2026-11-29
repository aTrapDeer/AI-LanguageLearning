"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { useSpeech } from "@/hooks/use-speech";
import {
  canPlayClip,
  getServerSnapshot,
  getSnapshot,
  installAudioUnlock,
  playClip,
  prefetchClip,
  setDeviceSpeaking,
  stopClip,
  subscribe,
  type ClipStatus,
} from "@/lib/speech/player";
import { speechClipUrl } from "@/lib/speech/text";

export interface ReadAloudItem {
  text: string;
  romanization?: string | null;
  /** Identifies the button state; defaults to the clip itself. */
  key?: string;
}

export interface ReadAloudOptions {
  /** Plays at 75 % speed with the pitch kept. */
  slow?: boolean;
  /** Started by the app, not a tap: a refusal or failure stays silent instead of using the device voice. */
  auto?: boolean;
  /** Neither the clip nor a device voice could play it. */
  onUnavailable?: () => void;
}

export interface UseReadAloudResult {
  play: (item: ReadAloudItem, options?: ReadAloudOptions) => void;
  stop: () => void;
  statusOf: (item: ReadAloudItem) => ClipStatus;
  prefetch: (item: ReadAloudItem) => void;
  /** A device voice exists for the language (the fallback when a clip fails). */
  deviceVoice: boolean;
}

const SLOW_RATE = 0.75;

/**
 * Reads target-language text aloud with the generated, shared clips, one at a time across the whole app,
 * falling back to the device's own voice only when a clip cannot be played.
 */
export function useReadAloud(language: string): UseReadAloudResult {
  const { supported: deviceVoice, speak, cancel } = useSpeech(language);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const started = useRef(new Set<string>());

  useEffect(() => installAudioUnlock(), []);

  const keyOf = useCallback((item: ReadAloudItem) => item.key ?? speechClipUrl({ language, ...item }), [language]);

  const speakWithDevice = useCallback(
    (key: string, item: ReadAloudItem, options: ReadAloudOptions) => {
      if (!deviceVoice) {
        options.onUnavailable?.();
        return;
      }
      setDeviceSpeaking(key);
      speak(item.text, {
        rate: options.slow ? 0.6 : 0.9,
        onEnd: () => {
          if (getSnapshot().key === key) setDeviceSpeaking(null);
        },
      });
    },
    [deviceVoice, speak]
  );

  const play = useCallback(
    (item: ReadAloudItem, options: ReadAloudOptions = {}) => {
      if (!item.text.trim()) return;
      const url = speechClipUrl({ language, ...item });
      const key = item.key ?? url;
      const now = getSnapshot();
      if (!options.auto && now.key === key && now.status !== "idle") {
        stopClip();
        cancel();
        return;
      }
      started.current.add(key);
      if (!canPlayClip(url)) {
        if (!options.auto) speakWithDevice(key, item, options);
        return;
      }
      cancel();
      playClip(key, url, {
        rate: options.slow ? SLOW_RATE : 1,
        onFail: () => {
          if (!options.auto) speakWithDevice(key, item, options);
        },
      });
    },
    [cancel, language, speakWithDevice]
  );

  const stop = useCallback(() => {
    stopClip();
    cancel();
  }, [cancel]);

  const statusOf = useCallback(
    (item: ReadAloudItem): ClipStatus => (snapshot.key === keyOf(item) ? snapshot.status : "idle"),
    [keyOf, snapshot]
  );

  const prefetch = useCallback((item: ReadAloudItem) => prefetchClip(speechClipUrl({ language, ...item })), [language]);

  // A clip this component asked for that is still loading when it goes away (the learner moved on) is
  // dropped, so it does not start talking over the next screen.
  useEffect(() => {
    const keys = started.current;
    return () => {
      const now = getSnapshot();
      if (now.key && now.status === "loading" && keys.has(now.key)) stopClip(now.key);
    };
  }, []);

  return { play, stop, statusOf, prefetch, deviceVoice };
}
