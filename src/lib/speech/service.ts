import { createHash } from "node:crypto";
import {
  claimSpeechClip,
  completeSpeechClip,
  failSpeechClip,
  findSpeechClip,
  findSpeechClips,
  releaseSpeechClip,
  type SpeechClipRef,
} from "@/lib/db/speech-clips";
import { consumeAiQuota } from "@/lib/db/quota";
import { isSupportedLanguageCode } from "@/lib/language-config";
import { getSpeechModel, isOpenAIConfigured } from "@/lib/openai";
import { REALTIME_VOICES, resolveRealtimeVoice, synthesizeSpeech, type SynthesizedSpeech } from "@/lib/openai-realtime";
import { pcmToClip, type EncodedSpeech } from "./audio";
import { assessTake, buildSpeechInstructions } from "./instructions";
import { normaliseRomanization, normaliseSpeechText, normaliseVoice, SPEECH_CLIP_FORMAT, SPEECH_MAX_CHARS, type SpeechClipRequest } from "./text";

/**
 * Read-aloud clips: generated once per clip key, stored and shared by every learner (like the vocabulary
 * pictures). Everything here is best effort and never throws: a missing clip only means the browser
 * falls back to the device voice. Server-only.
 */

export interface SpeechDeps {
  /** Raw speech for a set of instructions, in `voice` when one is asked for (tests inject a fake instead of the Realtime API). */
  synthesize?: (instructions: string, voice?: string | null) => Promise<SynthesizedSpeech>;
  now?: () => Date;
  /** Milliseconds between checks while another request generates the same clip. */
  pollMs?: number;
}

/**
 * Model, voice and processing version: a change produces new clips instead of mixing voices. A clip asked
 * for in a named voice that happens to be the read-aloud voice gets the same version, so it is shared.
 */
export function speechVoiceVersion(voice?: string | null): string {
  const resolved = voice ?? resolveRealtimeVoice("OPENAI_TTS_VOICE");
  return `${getSpeechModel()}|${typeof resolved === "string" ? resolved : resolved.id}|${SPEECH_CLIP_FORMAT}`;
}

export interface ResolvedClipRequest {
  language: string;
  text: string;
  romanization: string | null;
  clipKey: string;
  voiceVersion: string;
  /** The built-in voice asked for, or null for the read-aloud voice. */
  voice: string | null;
}

/** Validates and normalises a clip request; null when it is not something the app reads aloud. */
export function resolveClipRequest(request: SpeechClipRequest): ResolvedClipRequest | null {
  if (!isSupportedLanguageCode(request.language)) return null;
  const text = normaliseSpeechText(request.text ?? "");
  if (!text || text.length > SPEECH_MAX_CHARS || !/\p{L}/u.test(text)) return null;
  const romanization = normaliseRomanization(request.language, request.romanization);
  let voice: string | null = null;
  if (request.voice !== undefined && request.voice !== null) {
    voice = normaliseVoice(request.voice);
    if (!voice || !(REALTIME_VOICES as readonly string[]).includes(voice)) return null;
  }
  const voiceVersion = speechVoiceVersion(voice);
  const clipKey = createHash("sha256")
    .update([request.language, text, romanization ?? "", voiceVersion].join("\u0000"))
    .digest("hex")
    .slice(0, 40);
  return { language: request.language, text, romanization, clipKey, voiceVersion, voice };
}

function transcriptCheckEnabled(): boolean {
  const value = process.env.SPEECH_TRANSCRIPT_CHECK?.trim().toLowerCase();
  return !(value === "off" || value === "false" || value === "0" || value === "no");
}

const MAX_TAKES = 2;

type Generated = { ok: true; clip: EncodedSpeech; transcript: string | null } | { ok: false; error: string; transcript: string | null };

/**
 * Up to two takes: a take that is far too short or long for the text, or whose transcript shows the model
 * said something else (answered the question, added a translation), is discarded and tried again.
 */
async function generate(request: ResolvedClipRequest, deps: SpeechDeps): Promise<Generated> {
  const instructions = buildSpeechInstructions(request);
  const synthesize = deps.synthesize ?? ((value: string, voice?: string | null) => synthesizeSpeech({ instructions: value, ...(voice ? { voice } : {}) }));
  let error = "no take";
  let transcript: string | null = null;
  for (let take = 1; take <= MAX_TAKES; take += 1) {
    try {
      const result = await (request.voice ? synthesize(instructions, request.voice) : synthesize(instructions));
      if (result.transcript) transcript = result.transcript;
      const clip = pcmToClip(result.pcm);
      if (!clip) {
        error = "the audio held no audible speech";
        continue;
      }
      const assessment = assessTake({
        text: request.text,
        language: request.language,
        speechMs: clip.speechMs,
        transcript: transcriptCheckEnabled() ? result.transcript : null,
      });
      if (assessment.ok) return { ok: true, clip, transcript: result.transcript };
      error = assessment.reason ?? "rejected";
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
    }
  }
  return { ok: false, error, transcript };
}

async function generateAndStore(clip: SpeechClipRef, request: ResolvedClipRequest, deps: SpeechDeps): Promise<boolean> {
  const result = await generate(request, deps);
  try {
    if (result.ok) {
      await completeSpeechClip({ id: clip.id, ...result.clip, transcript: result.transcript });
      return true;
    }
    console.error(`[SPEECH_CLIP] model "${getSpeechModel()}" failed for ${request.language} "${request.text.slice(0, 80)}": ${result.error}`);
    await failSpeechClip({ id: clip.id, error: result.error, transcript: result.transcript, now: deps.now?.() });
  } catch (storeError) {
    console.error("[SPEECH_CLIP_STATE]", storeError);
  }
  return false;
}

export type EnsureClipResult =
  | { status: "ready"; clipKey: string }
  /** Another request is still generating it. */
  | { status: "pending" }
  /** Generation failed; it is retried after a back-off. */
  | { status: "failed"; retryAfter: string | null }
  | { status: "quota" }
  /** No OpenAI key (or no generator). */
  | { status: "unavailable" };

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForOther(clipKey: string, waitMs: number, deps: SpeechDeps): Promise<SpeechClipRef | null> {
  const deadline = Date.now() + waitMs;
  let clip = await findSpeechClip(clipKey);
  while (clip?.status === "pending" && Date.now() < deadline) {
    await wait(Math.min(deps.pollMs ?? 400, Math.max(0, deadline - Date.now())));
    clip = await findSpeechClip(clipKey);
  }
  return clip;
}

function outcome(clip: SpeechClipRef | null, clipKey: string): EnsureClipResult {
  if (clip?.status === "ready") return { status: "ready", clipKey };
  if (clip?.status === "failed") return { status: "failed", retryAfter: clip.retryAfter };
  return { status: "pending" };
}

/**
 * Makes sure a clip exists: returns at once when it is stored, waits up to `waitMs` when someone else is
 * generating it, otherwise claims it, charges one `speech` unit to `userId` (scripts pass null) and
 * generates it. Never throws.
 */
export async function ensureClip(params: {
  request: ResolvedClipRequest;
  userId: string | null;
  waitMs?: number;
  deps?: SpeechDeps;
}): Promise<EnsureClipResult> {
  const { request } = params;
  const deps = params.deps ?? {};
  try {
    const existing = await findSpeechClip(request.clipKey);
    if (existing?.status === "ready") return { status: "ready", clipKey: request.clipKey };
    if (!isOpenAIConfigured() && !deps.synthesize) return existing ? outcome(existing, request.clipKey) : { status: "unavailable" };

    const claim = await claimSpeechClip({ ...request, now: deps.now?.() });
    if (!claim.claimed) {
      if (claim.clip?.status === "pending" && (params.waitMs ?? 0) > 0) {
        return outcome(await waitForOther(request.clipKey, params.waitMs ?? 0, deps), request.clipKey);
      }
      return outcome(claim.clip, request.clipKey);
    }

    if (params.userId) {
      const quota = await consumeAiQuota({ userId: params.userId, kind: "speech" }).catch((error) => {
        // A quota-store outage should not stop learning features; count it as allowed.
        console.error("[AI_QUOTA]", error);
        return { allowed: true };
      });
      if (!quota.allowed) {
        await releaseSpeechClip(claim.clip.id, deps.now?.());
        return { status: "quota" };
      }
    }

    return (await generateAndStore(claim.clip, request, deps))
      ? { status: "ready", clipKey: request.clipKey }
      : outcome(await findSpeechClip(request.clipKey), request.clipKey);
  } catch (error) {
    console.error("[SPEECH_CLIP]", error);
    return { status: "failed", retryAfter: null };
  }
}

export interface PrepareClipsResult {
  /** Already stored before this call. */
  existing: number;
  generated: number;
  failed: number;
  /** Not attempted: someone else is generating them, the quota ran out, or time ran out. */
  skipped: number;
}

function readInt(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name]?.trim();
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

/** `LESSON_AUDIO_PREPARE=off` stops generating lesson audio ahead of time (taps still generate on demand). */
export function lessonAudioPrepareEnabled(): boolean {
  const value = process.env.LESSON_AUDIO_PREPARE?.trim().toLowerCase();
  return !(value === "off" || value === "false" || value === "0" || value === "no");
}

export function lessonAudioConcurrency(): number {
  return readInt("LESSON_AUDIO_CONCURRENCY", 3, 1, 8);
}

/**
 * Generates the clips that do not exist yet, `concurrency` at a time, starting no new one after
 * `deadline`. Stops at the first quota refusal. Never throws.
 */
export async function prepareClips(params: {
  userId: string | null;
  requests: SpeechClipRequest[];
  concurrency?: number;
  deadline?: number;
  deps?: SpeechDeps;
}): Promise<PrepareClipsResult> {
  const result: PrepareClipsResult = { existing: 0, generated: 0, failed: 0, skipped: 0 };
  const deps = params.deps ?? {};
  if (!isOpenAIConfigured() && !deps.synthesize) return result;

  try {
    const seen = new Set<string>();
    const resolved: ResolvedClipRequest[] = [];
    for (const request of params.requests) {
      const value = resolveClipRequest(request);
      if (value && !seen.has(value.clipKey)) {
        seen.add(value.clipKey);
        resolved.push(value);
      }
    }
    const stored = await findSpeechClips(resolved.map((request) => request.clipKey));
    const missing = resolved.filter((request) => stored.get(request.clipKey)?.status !== "ready");
    result.existing = resolved.length - missing.length;

    let next = 0;
    let stop = false;
    const worker = async () => {
      while (!stop && next < missing.length) {
        if (params.deadline !== undefined && Date.now() > params.deadline) {
          stop = true;
          break;
        }
        const request = missing[next];
        next += 1;
        const clip = await ensureClip({ request, userId: params.userId, deps });
        if (clip.status === "ready") result.generated += 1;
        else if (clip.status === "failed") result.failed += 1;
        else {
          result.skipped += 1;
          if (clip.status === "quota" || clip.status === "unavailable") stop = true;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(params.concurrency ?? lessonAudioConcurrency(), missing.length) }, worker));
    result.skipped += missing.length - next;
    return result;
  } catch (error) {
    console.error("[SPEECH_PREPARE]", error);
    return result;
  }
}
