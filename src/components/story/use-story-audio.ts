"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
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
import type { StoryLineView, StorySpeakerView } from "@/lib/story/api-types";

/** A short pause between turns, like a real exchange (the clips themselves are trimmed tight). */
const TURN_GAP_MS = 450;
const SLOW_RATE = 0.75;

/**
 * "clips": generated voices. "device": a clip failed, the device's own voice reads instead (speakers
 * told apart by pitch). "text": nothing can be heard, so the transcript is the way in.
 */
export type StoryAudioMode = "clips" | "device" | "text";

export interface StoryAudio {
  /** The line being played (or loading), else null. */
  activeIndex: number | null;
  status: ClipStatus;
  /** Playing the whole dialogue (as opposed to one line). */
  sequence: boolean;
  /** The dialogue has played through to its last line at least once. */
  heardAll: boolean;
  mode: StoryAudioMode;
  /** The browser refused to start audio; another tap is needed. */
  blocked: boolean;
  slow: boolean;
  setSlow: (slow: boolean) => void;
  /** Call from a tap: plays every line from `from` in order. */
  playAll: (from?: number) => void;
  /** Call from a tap: plays one line. */
  playLine: (index: number) => void;
  stop: () => void;
}

function lineKey(storyKey: string, index: number) {
  return `story:${storyKey}:${index}`;
}

/**
 * Plays a story's lines on the app's one shared audio element. The first line starts inside the tap
 * (iOS only allows that); each next line starts from the previous clip's `ended` event on the same,
 * already unlocked element, so a sequence never relies on autoplay.
 */
export function useStoryAudio(params: {
  storyKey: string;
  language: string;
  lines: StoryLineView[];
  speakers: StorySpeakerView[];
  /** Where a line's clip is (default: the shared speech route); null when the line has none. */
  clipUrl?: (line: StoryLineView) => string | null;
}): StoryAudio {
  const { storyKey, language, lines, speakers, clipUrl } = params;
  const { supported: deviceVoice, speak, cancel } = useSpeech(language);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [sequence, setSequence] = useState(false);
  const [heardAll, setHeardAll] = useState(false);
  const [mode, setMode] = useState<StoryAudioMode>("clips");
  const [blocked, setBlocked] = useState(false);
  const [slow, setSlowState] = useState(false);
  const run = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const slowRef = useRef(false);
  const modeRef = useRef<StoryAudioMode>("clips");

  useEffect(() => installAudioUnlock(), []);

  const urlFor = useCallback(
    (line: StoryLineView) => (clipUrl ? clipUrl(line) : speechClipUrl({ language, text: line.text, romanization: line.romanization, voice: line.voice })),
    [clipUrl, language]
  );

  // Lines whose clips already exist are downloaded now, so the first tap plays at once.
  useEffect(() => {
    lines.forEach((line) => {
      const url = urlFor(line);
      if (url) prefetchClip(url);
    });
  }, [lines, urlFor]);

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const finish = useCallback((token: number) => {
    if (run.current !== token) return;
    setActiveIndex(null);
    setSequence(false);
  }, []);

  const setFallback = (next: StoryAudioMode) => {
    if (modeRef.current === "text" || modeRef.current === next) return;
    modeRef.current = next;
    setMode(next);
  };

  const start = useCallback(
    function startLine(index: number, all: boolean, token: number) {
      if (run.current !== token) return;
      const line = lines[index];
      if (!line) return finish(token);
      setActiveIndex(index);
      const key = lineKey(storyKey, index);
      const done = () => {
        if (run.current !== token) return;
        if (all && index + 1 < lines.length) {
          timer.current = setTimeout(() => startLine(index + 1, true, token), TURN_GAP_MS);
        } else {
          if (all) setHeardAll(true);
          finish(token);
        }
      };
      const device = () => {
        if (run.current !== token) return;
        // Without its text (a hidden line) the device can't read a line either.
        if (!deviceVoice || !line.text) {
          setFallback("text");
          finish(token);
          return;
        }
        setFallback("device");
        setDeviceSpeaking(key);
        const female = speakers[line.speaker]?.gender === "female";
        speak(line.text, {
          rate: slowRef.current ? 0.6 : 0.9,
          // Two people, one device voice: pitch tells them apart.
          pitch: female ? 1.2 : 0.8,
          onEnd: () => {
            if (getSnapshot().key === key) setDeviceSpeaking(null);
            done();
          },
        });
      };
      const url = urlFor(line);
      if (!url || !canPlayClip(url)) {
        device();
        return;
      }
      playClip(key, url, {
        rate: slowRef.current ? SLOW_RATE : 1,
        onEnded: done,
        onFail: device,
        onBlocked: () => {
          if (run.current !== token) return;
          setBlocked(true);
          finish(token);
        },
      });
    },
    [deviceVoice, finish, lines, speak, speakers, storyKey, urlFor]
  );

  const stop = useCallback(() => {
    run.current += 1;
    clearTimer();
    stopClip();
    cancel();
    setDeviceSpeaking(null);
    setActiveIndex(null);
    setSequence(false);
  }, [cancel]);

  const playAll = useCallback(
    (from = 0) => {
      stop();
      const token = run.current;
      setBlocked(false);
      setSequence(true);
      start(Math.max(0, Math.min(from, lines.length - 1)), true, token);
    },
    [lines.length, start, stop]
  );

  const playLine = useCallback(
    (index: number) => {
      stop();
      const token = run.current;
      setBlocked(false);
      start(index, false, token);
    },
    [start, stop]
  );

  const setSlow = useCallback((value: boolean) => {
    slowRef.current = value;
    setSlowState(value);
  }, []);

  // Leaving the story stops it, so nothing keeps talking over the next screen.
  useEffect(
    () => () => {
      run.current += 1;
      clearTimer();
      stopClip();
      setDeviceSpeaking(null);
    },
    []
  );

  const activeKey = activeIndex !== null ? lineKey(storyKey, activeIndex) : null;
  const status: ClipStatus = activeKey && snapshot.key === activeKey ? snapshot.status : "idle";

  return { activeIndex, status, sequence, heardAll, mode, blocked, slow, setSlow, playAll, playLine, stop };
}
