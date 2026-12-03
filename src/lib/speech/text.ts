import { getLanguageConfig } from "@/lib/language-config";

/**
 * Read-aloud clip identity shared by the browser and the server. Client-safe (no I/O).
 *
 * A clip is identified by its language, its text and, for languages shown with a reading aid
 * (Pinyin, Revised Romanization, Arabic transliteration), that reading: it tells the voice which of
 * several possible pronunciations is meant (Chinese tones, unvowelled Arabic), so it is part of the key.
 */

/** Longest text the app reads aloud (tutor replies are the longest). */
export const SPEECH_MAX_CHARS = 600;
const ROMANIZATION_MAX_CHARS = 400;

/**
 * Bumped when the instructions or the audio processing change in a way that should produce new clips.
 * Part of both the clip key and the URL, so browsers drop their cached copies too.
 */
export const SPEECH_CLIP_FORMAT = "1";

/** Unicode NFC, no zero-width characters, single spaces, trimmed. Case and punctuation are kept: they change intonation. */
export function normaliseSpeechText(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[​-‍⁠﻿]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The reading aid that belongs to the key, or null for languages that do not use one. */
export function normaliseRomanization(language: string, romanization: string | null | undefined): string | null {
  if (!romanization || !getLanguageConfig(language)?.needsRomanization) return null;
  const value = normaliseSpeechText(romanization).toLocaleLowerCase("en").slice(0, ROMANIZATION_MAX_CHARS);
  return value || null;
}

export interface SpeechClipRequest {
  language: string;
  text: string;
  romanization?: string | null;
  /**
   * A particular built-in voice (story dialogues give each speaker their own). Omitted: the app's one
   * read-aloud voice, exactly as before voices could be chosen.
   */
  voice?: string | null;
}

/** A voice name as it may appear in a clip URL (lower-case letters), or null. */
export function normaliseVoice(voice: string | null | undefined): string | null {
  const value = voice?.trim().toLowerCase() ?? "";
  return /^[a-z]{2,24}$/.test(value) ? value : null;
}

/** Same-origin URL of a clip. Stable for a given clip, so the browser can cache it. */
export function speechClipUrl(request: SpeechClipRequest): string {
  const params = new URLSearchParams({ l: request.language, t: normaliseSpeechText(request.text) });
  const romanization = normaliseRomanization(request.language, request.romanization);
  if (romanization) params.set("r", romanization);
  const voice = normaliseVoice(request.voice);
  // The voice's name (not a role) is in the URL: clips are cached as immutable per URL.
  if (voice) params.set("vo", voice);
  params.set("v", SPEECH_CLIP_FORMAT);
  return `/api/speech?${params.toString()}`;
}
