import { asNumber, asString, createId, execute, getFirstRow, getRows, nowIso, type DbRow } from "./client";

/**
 * Generated read-aloud clips, one row per clip key (see `@/lib/speech/text`). Same claim pattern as the
 * vocabulary pictures: a row is claimed ("pending") before anything is generated so concurrent requests
 * for the same clip pay once, a ready row is never regenerated, and a failure backs off before it can be
 * claimed again.
 */

export type SpeechClipStatus = "pending" | "ready" | "failed";

export interface SpeechClipRef {
  id: string;
  clipKey: string;
  status: SpeechClipStatus;
  /** When a failed clip may be tried again (ISO), null otherwise. */
  retryAfter: string | null;
}

export interface SpeechClipData {
  id: string;
  status: SpeechClipStatus;
  mimeType: string | null;
  data: Uint8Array | null;
  durationMs: number | null;
}

/** A pending claim older than this is treated as abandoned (the process died mid-generation). */
export const STALE_SPEECH_CLAIM_MS = 90 * 1000;
const FIRST_RETRY_MS = 5 * 60 * 1000;
const MAX_RETRY_MS = 12 * 60 * 60 * 1000;

/** Back-off after the n-th failed attempt: 5 min, 10 min, 20 min … capped at 12 hours. */
export function speechRetryDelayMs(attempts: number): number {
  return Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** Math.max(0, attempts - 1));
}

function toStatus(value: unknown): SpeechClipStatus {
  return value === "ready" || value === "failed" ? value : "pending";
}

function mapRef(row: DbRow): SpeechClipRef {
  return { id: String(row.id), clipKey: String(row.clip_key), status: toStatus(row.status), retryAfter: asString(row.retry_after) };
}

function toBytes(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return null;
}

export type SpeechClaimResult =
  /** This caller owns the generation and must finish it with complete/fail/release. */
  | { claimed: true; clip: SpeechClipRef }
  /** Someone else is generating it, it is ready, or it failed recently. */
  | { claimed: false; clip: SpeechClipRef | null };

export interface SpeechClipIdentity {
  clipKey: string;
  language: string;
  text: string;
  romanization: string | null;
  voiceVersion: string;
}

export async function claimSpeechClip(params: SpeechClipIdentity & { now?: Date }): Promise<SpeechClaimResult> {
  const now = params.now ?? new Date();
  const timestamp = nowIso(now);

  const inserted = await execute(
    `INSERT INTO speech_clips (id, clip_key, language, text, romanization, voice_version, status, attempts, claimed_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', 1, ?, ?, ?)
      ON CONFLICT(clip_key) DO NOTHING`,
    [createId(), params.clipKey, params.language, params.text, params.romanization, params.voiceVersion, timestamp, timestamp, timestamp]
  );

  let claimed = inserted.rowsAffected > 0;
  if (!claimed) {
    // The conditional UPDATE is atomic, so only one concurrent caller can take a row over.
    const takenOver = await execute(
      `UPDATE speech_clips SET status = 'pending', attempts = attempts + 1, claimed_at = ?, updated_at = ?
        WHERE clip_key = ? AND (
          (status = 'failed' AND (retry_after IS NULL OR retry_after <= ?))
          OR (status = 'pending' AND claimed_at < ?)
        )`,
      [timestamp, timestamp, params.clipKey, timestamp, nowIso(new Date(now.getTime() - STALE_SPEECH_CLAIM_MS))]
    );
    claimed = takenOver.rowsAffected > 0;
  }

  const row = await getFirstRow("SELECT id, clip_key, status, retry_after FROM speech_clips WHERE clip_key = ? LIMIT 1", [params.clipKey]);
  if (!row) {
    return { claimed: false, clip: null };
  }
  const clip = mapRef(row);
  return claimed ? { claimed: true, clip } : { claimed: false, clip };
}

export async function completeSpeechClip(params: {
  id: string;
  data: Uint8Array;
  mimeType: string;
  durationMs: number;
  transcript: string | null;
}): Promise<void> {
  await execute(
    `UPDATE speech_clips SET
        status = 'ready', data = ?, mime_type = ?, byte_size = ?, duration_ms = ?, transcript = ?,
        last_error = NULL, retry_after = NULL, updated_at = ?
      WHERE id = ? AND status = 'pending'`,
    [params.data, params.mimeType, params.data.byteLength, Math.round(params.durationMs), params.transcript?.slice(0, 2000) ?? null, nowIso(), params.id]
  );
}

export async function failSpeechClip(params: { id: string; error: string; transcript?: string | null; now?: Date }): Promise<void> {
  const now = params.now ?? new Date();
  const row = await getFirstRow("SELECT attempts FROM speech_clips WHERE id = ? LIMIT 1", [params.id]);
  const retryAfter = new Date(now.getTime() + speechRetryDelayMs(asNumber(row?.attempts, 1)));
  await execute(
    `UPDATE speech_clips SET status = 'failed', last_error = ?, transcript = COALESCE(?, transcript), retry_after = ?, updated_at = ?
      WHERE id = ? AND status = 'pending'`,
    [params.error.slice(0, 500), params.transcript?.slice(0, 2000) ?? null, nowIso(retryAfter), nowIso(now), params.id]
  );
}

/** Gives a claim back without counting it as an attempt (e.g. the learner's quota was used up). */
export async function releaseSpeechClip(id: string, now: Date = new Date()): Promise<void> {
  await execute(
    `UPDATE speech_clips SET status = 'failed', attempts = MAX(0, attempts - 1), retry_after = ?, updated_at = ?
      WHERE id = ? AND status = 'pending'`,
    [nowIso(now), nowIso(now), id]
  );
}

export async function findSpeechClip(clipKey: string): Promise<SpeechClipRef | null> {
  const row = await getFirstRow("SELECT id, clip_key, status, retry_after FROM speech_clips WHERE clip_key = ? LIMIT 1", [clipKey]);
  return row ? mapRef(row) : null;
}

/** Existing rows for the given clip keys (any status). */
export async function findSpeechClips(clipKeys: string[]): Promise<Map<string, SpeechClipRef>> {
  const keys = Array.from(new Set(clipKeys.filter(Boolean))).slice(0, 200);
  if (keys.length === 0) return new Map();
  const rows = await getRows(
    `SELECT id, clip_key, status, retry_after FROM speech_clips WHERE clip_key IN (${keys.map(() => "?").join(", ")})`,
    keys
  );
  return new Map(rows.map((row) => [String(row.clip_key), mapRef(row)]));
}

export async function getSpeechClipData(clipKey: string): Promise<SpeechClipData | null> {
  const row = await getFirstRow("SELECT id, status, mime_type, data, duration_ms FROM speech_clips WHERE clip_key = ? LIMIT 1", [clipKey]);
  if (!row) return null;
  return {
    id: String(row.id),
    status: toStatus(row.status),
    mimeType: asString(row.mime_type),
    data: toBytes(row.data),
    durationMs: row.duration_ms === null || row.duration_ms === undefined ? null : asNumber(row.duration_ms),
  };
}

/**
 * Whether `text` is something the app itself showed this learner in `language`: part of a pooled lesson,
 * one of their own words or example sentences, or a tutor reply in one of their conversations. Keeps the
 * clip endpoint from becoming a general text-to-speech service.
 */
export async function isKnownSpeechText(params: { userId: string; language: string; text: string }): Promise<boolean> {
  const quoted = JSON.stringify(params.text).slice(1, -1);
  const row = await getFirstRow(
    `SELECT 1 AS found WHERE
        EXISTS (SELECT 1 FROM lessons WHERE language = ? AND instr(content, ?) > 0)
        OR EXISTS (SELECT 1 FROM learning WHERE user_id = ? AND language = ? AND (word = ? OR instr(example_sentence, ?) > 0))
        OR EXISTS (SELECT 1 FROM practice_sentences WHERE language = ? AND text = ?)
        OR EXISTS (
          SELECT 1 FROM chat_messages JOIN chat_sessions ON chat_sessions.id = chat_messages.session_id
          WHERE chat_messages.user_id = ? AND chat_messages.role = 'assistant' AND chat_sessions.language = ?
            AND instr(chat_messages.content, ?) > 0
        )`,
    [params.language, quoted, params.userId, params.language, params.text, params.text, params.language, params.text, params.userId, params.language, params.text]
  );
  return Boolean(row);
}
