"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SupportedLanguageCode } from "@/lib/language-config";
import { starterAudioUrl } from "@/lib/starter-lesson";

/** Plays the recorded starter words, one at a time. `playing` is the word being heard, as "de-0". */
export function useStarterAudio() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);

  const stop = useCallback(() => {
    audio.current?.pause();
    setPlaying(null);
  }, []);

  const play = useCallback((language: SupportedLanguageCode, index: number) => {
    const element = (audio.current ??= new Audio());
    const key = `${language}-${index}`;
    const done = () => setPlaying((current) => (current === key ? null : current));
    element.onended = done;
    element.onerror = done;
    element.src = starterAudioUrl(language, index);
    setPlaying(key);
    void element.play().catch(done);
  }, []);

  useEffect(() => () => audio.current?.pause(), []);

  return { playing, play, stop };
}
