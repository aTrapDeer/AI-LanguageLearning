import { REALTIME_VOICES } from "@/lib/openai-realtime";
import type { SpeakerGender } from "./content";

/**
 * The two story voices. OpenAI's built-in voices carry no gender label in the docs; by ear `marin` is a
 * woman's voice and `cedar` a man's, and they are the two the docs recommend for quality, so they are
 * the defaults. `OPENAI_STORY_VOICE_FEMALE` / `OPENAI_STORY_VOICE_MALE` change them (built-in names
 * only). The two must differ, or the speakers would sound like one person. Server-only.
 */

export const DEFAULT_STORY_VOICES: Readonly<Record<SpeakerGender, string>> = { female: "marin", male: "cedar" };

function configured(envName: string): string | null {
  const value = process.env[envName]?.trim().toLowerCase();
  return value && (REALTIME_VOICES as readonly string[]).includes(value) ? value : null;
}

export function storyVoices(): Record<SpeakerGender, string> {
  const female = configured("OPENAI_STORY_VOICE_FEMALE") ?? DEFAULT_STORY_VOICES.female;
  const male = configured("OPENAI_STORY_VOICE_MALE") ?? DEFAULT_STORY_VOICES.male;
  return female === male ? { ...DEFAULT_STORY_VOICES } : { female, male };
}

export function voiceForSpeaker(gender: SpeakerGender): string {
  return storyVoices()[gender];
}

export function isStoryVoice(voice: string | null | undefined): voice is string {
  if (!voice) return false;
  const voices = storyVoices();
  return voice === voices.female || voice === voices.male;
}
