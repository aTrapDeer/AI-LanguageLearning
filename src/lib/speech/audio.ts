import { Mp3Encoder } from "@breezystack/lamejs";

/**
 * Turns the speech model's raw output (16-bit mono PCM at 24 kHz) into a small MP3 for the browser:
 * trims the silence around the speech, evens out the loudness a little and encodes at a speech bitrate.
 * Pure and synchronous (a few tens of milliseconds per second of audio). Server-only.
 */

export const PCM_SAMPLE_RATE = 24_000;
/** 48 kbit/s MPEG-2 Layer III: 6 KB per second, clear for speech and playable by every target browser. */
export const MP3_KBPS = 48;
export const MP3_MIME = "audio/mpeg";

const FRAME_MS = 10;
/** Kept before the first and after the last sound, so a cold audio output on a phone does not clip the onset. */
const LEAD_MS = 120;
const TAIL_MS = 220;
const FADE_MS = 8;
const TARGET_RMS = 0.1; // about -20 dBFS over the speech
const PEAK_CEILING = 0.89; // -1 dBFS
const MIN_GAIN = 0.5;
const MAX_GAIN = 4;

export function pcmBufferToSamples(pcm: Uint8Array): Int16Array {
  const length = Math.floor(pcm.byteLength / 2);
  const view = new DataView(pcm.buffer, pcm.byteOffset, length * 2);
  const samples = new Int16Array(length);
  for (let i = 0; i < length; i += 1) samples[i] = view.getInt16(i * 2, true);
  return samples;
}

export interface SpeechSpan {
  /** First and last sample (exclusive) of the audible speech; equal when there is none. */
  start: number;
  end: number;
  rms: number;
  peak: number;
}

/** Finds where the speech is: 10 ms frames louder than both -50 dBFS and 40 dB below the loudest frame. */
export function findSpeech(samples: Int16Array, sampleRate = PCM_SAMPLE_RATE): SpeechSpan {
  const frame = Math.max(1, Math.round((sampleRate * FRAME_MS) / 1000));
  const frames = Math.ceil(samples.length / frame);
  const levels = new Float64Array(frames);
  let loudest = 0;
  for (let f = 0; f < frames; f += 1) {
    let sum = 0;
    const from = f * frame;
    const to = Math.min(samples.length, from + frame);
    for (let i = from; i < to; i += 1) {
      const value = samples[i] / 32768;
      sum += value * value;
    }
    levels[f] = Math.sqrt(sum / Math.max(1, to - from));
    loudest = Math.max(loudest, levels[f]);
  }

  const threshold = Math.max(10 ** (-50 / 20), loudest * 10 ** (-40 / 20));
  let first = -1;
  let last = -1;
  for (let f = 0; f < frames; f += 1) {
    if (levels[f] >= threshold) {
      if (first < 0) first = f;
      last = f;
    }
  }
  if (first < 0) return { start: 0, end: 0, rms: 0, peak: 0 };

  const start = first * frame;
  const end = Math.min(samples.length, (last + 1) * frame);
  let sum = 0;
  let peak = 0;
  for (let i = start; i < end; i += 1) {
    const value = Math.abs(samples[i] / 32768);
    sum += value * value;
    peak = Math.max(peak, value);
  }
  return { start, end, rms: Math.sqrt(sum / Math.max(1, end - start)), peak };
}

/** Gain that brings the speech towards -20 dBFS RMS without pushing peaks past -1 dBFS, within 0.5–4x. */
export function levelGain(span: Pick<SpeechSpan, "rms" | "peak">): number {
  if (span.rms <= 0 || span.peak <= 0) return 1;
  const wanted = Math.min(MAX_GAIN, Math.max(MIN_GAIN, TARGET_RMS / span.rms));
  return Math.min(wanted, PEAK_CEILING / span.peak);
}

export interface PreparedSpeech {
  samples: Int16Array;
  /** Length of the audible speech, without the padding. */
  speechMs: number;
}

/** Trimmed, padded, levelled and faded samples ready for encoding; empty samples when nothing is audible. */
export function prepareSpeech(samples: Int16Array, sampleRate = PCM_SAMPLE_RATE): PreparedSpeech {
  const span = findSpeech(samples, sampleRate);
  if (span.end <= span.start) return { samples: new Int16Array(0), speechMs: 0 };

  const lead = Math.round((sampleRate * LEAD_MS) / 1000);
  const tail = Math.round((sampleRate * TAIL_MS) / 1000);
  const from = Math.max(0, span.start - lead);
  const to = Math.min(samples.length, span.end + tail);
  // Pad with silence where the model's own audio had less room than we keep.
  const padStart = lead - (span.start - from);
  const padEnd = tail - (to - span.end);
  const out = new Int16Array(padStart + (to - from) + padEnd);
  const gain = levelGain(span);
  const fade = Math.round((sampleRate * FADE_MS) / 1000);
  const body = to - from;
  for (let i = 0; i < body; i += 1) {
    let value = samples[from + i] * gain;
    if (i < fade) value *= i / fade;
    if (body - i <= fade) value *= (body - i - 1) / fade;
    out[padStart + i] = Math.max(-32768, Math.min(32767, Math.round(value)));
  }
  return { samples: out, speechMs: Math.round(((span.end - span.start) / sampleRate) * 1000) };
}

/** Constant-bitrate mono MP3. */
export function encodeMp3(samples: Int16Array, sampleRate = PCM_SAMPLE_RATE, kbps = MP3_KBPS): Uint8Array {
  const encoder = new Mp3Encoder(1, sampleRate, kbps);
  const parts: Uint8Array[] = [];
  const block = 1152;
  for (let i = 0; i < samples.length; i += block) {
    const chunk = encoder.encodeBuffer(samples.subarray(i, i + block));
    if (chunk.length > 0) parts.push(chunk);
  }
  const rest = encoder.flush();
  if (rest.length > 0) parts.push(rest);

  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export interface Mp3Info {
  frames: number;
  sampleRate: number;
  bitrateKbps: number;
  /** MPEG version: 1, 2 or 2.5. */
  version: number;
  durationMs: number;
}

const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SAMPLE_RATES: Record<number, number[]> = { 1: [44100, 48000, 32000], 2: [22050, 24000, 16000], 2.5: [11025, 12000, 8000] };

/** Walks the Layer III frame headers of an MP3 (no ID3 tag expected) and returns its length; null if it is not one. */
export function readMp3Info(bytes: Uint8Array): Mp3Info | null {
  let offset = 0;
  let frames = 0;
  let samples = 0;
  let first: Omit<Mp3Info, "frames" | "durationMs"> | null = null;
  while (offset + 4 <= bytes.length) {
    const b1 = bytes[offset + 1];
    const b2 = bytes[offset + 2];
    if (bytes[offset] !== 0xff || (b1 & 0xe0) !== 0xe0) return null;
    const versionBits = (b1 >> 3) & 0b11;
    const layerBits = (b1 >> 1) & 0b11;
    if (versionBits === 0b01 || layerBits !== 0b01) return null;
    const version = versionBits === 0b11 ? 1 : versionBits === 0b10 ? 2 : 2.5;
    const bitrate = (version === 1 ? BITRATES_V1_L3 : BITRATES_V2_L3)[(b2 >> 4) & 0x0f];
    const sampleRate = SAMPLE_RATES[version][(b2 >> 2) & 0b11];
    if (!bitrate || !sampleRate) return null;
    const padding = (b2 >> 1) & 1;
    const perFrame = version === 1 ? 1152 : 576;
    const length = Math.floor(((perFrame / 8) * bitrate * 1000) / sampleRate) + padding;
    if (!first) first = { sampleRate, bitrateKbps: bitrate, version };
    frames += 1;
    samples += perFrame;
    offset += length;
  }
  if (!first || frames === 0) return null;
  return { ...first, frames, durationMs: Math.round((samples / first.sampleRate) * 1000) };
}

export interface EncodedSpeech {
  data: Uint8Array;
  mimeType: string;
  durationMs: number;
  speechMs: number;
}

/** Raw model PCM → finished clip. Null when the audio holds no audible speech. */
export function pcmToClip(pcm: Uint8Array): EncodedSpeech | null {
  const prepared = prepareSpeech(pcmBufferToSamples(pcm));
  if (prepared.samples.length === 0) return null;
  const data = encodeMp3(prepared.samples);
  const info = readMp3Info(data);
  return {
    data,
    mimeType: MP3_MIME,
    durationMs: info?.durationMs ?? Math.round((prepared.samples.length / PCM_SAMPLE_RATE) * 1000),
    speechMs: prepared.speechMs,
  };
}
