import type { InStatement } from "@libsql/client";
import type { SentenceTag } from "../knowledge/lemma";
import { asNumber, asString, createId, execute, executeBatch, getFirstRow, getRows, nowIso, parseJson, parseStringArray, toJson } from "./client";

/**
 * Smart practice storage. Sessions are per learner (one row each, pruned after a month); sentences and
 * generation claims are shared by every learner of a language, so a sentence written for one learner's
 * gaps serves the next learner with the same gaps for free. Server-only.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_RETENTION_DAYS = 30;
/** An unfinished session older than this is not resumed. */
export const PRACTICE_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/** What a session is for: the weakest words, chosen words, or a checkpoint's units. */
export const PRACTICE_MODES = ["smart", "words", "checkpoint"] as const;
export type PracticeMode = (typeof PRACTICE_MODES)[number];

export interface PracticeSessionRow<TState = unknown> {
  id: string;
  mode: PracticeMode;
  checkpointId: string | null;
  userId: string;
  language: string;
  status: "in_progress" | "completed";
  state: TState | null;
  correctCount: number;
  totalCount: number;
  xpAwarded: number;
  result: unknown;
  createdAt: string;
  updatedAt: string;
}

function mapSession<TState>(row: Record<string, unknown>): PracticeSessionRow<TState> {
  return {
    id: String(row.id),
    mode: (PRACTICE_MODES as readonly string[]).includes(String(row.mode)) ? (row.mode as PracticeMode) : "smart",
    checkpointId: asString(row.checkpoint_id),
    userId: String(row.user_id),
    language: String(row.language),
    status: row.status === "completed" ? "completed" : "in_progress",
    state: parseJson<TState | null>(row.state, null),
    correctCount: asNumber(row.correct_count, 0),
    totalCount: asNumber(row.total_count, 0),
    xpAwarded: asNumber(row.xp_awarded, 0),
    result: parseJson<unknown>(row.result, null),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

/** Starts a session. A new word workout or checkpoint replaces the learner's unfinished one of that kind. */
export async function createPracticeSession<TState>(params: {
  userId: string;
  language: string;
  state: TState;
  totalCount: number;
  mode?: PracticeMode;
  checkpointId?: string | null;
  now?: Date;
}): Promise<string> {
  const now = params.now ?? new Date();
  const mode = params.mode ?? "smart";
  const checkpointId = params.checkpointId ?? null;
  const id = createId();
  const timestamp = nowIso(now);
  await executeBatch([
    {
      // Finished checkpoints are kept: their best score is shown on the path.
      sql: "DELETE FROM practice_sessions WHERE user_id = ? AND created_at < ? AND NOT (mode = 'checkpoint' AND status = 'completed')",
      args: [params.userId, nowIso(new Date(now.getTime() - SESSION_RETENTION_DAYS * DAY_MS))],
    },
    ...(mode === "smart"
      ? []
      : [
          {
            sql: "DELETE FROM practice_sessions WHERE user_id = ? AND language = ? AND mode = ? AND checkpoint_id IS ? AND status = 'in_progress'",
            args: [params.userId, params.language, mode, checkpointId],
          },
        ]),
    {
      sql: `INSERT INTO practice_sessions (id, user_id, language, mode, checkpoint_id, status, state, total_count, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'in_progress', ?, ?, ?, ?)`,
      args: [id, params.userId, params.language, mode, checkpointId, toJson(params.state), params.totalCount, timestamp, timestamp],
    },
  ]);
  return id;
}

export async function getPracticeSession<TState = unknown>(userId: string, sessionId: string): Promise<PracticeSessionRow<TState> | null> {
  const row = await getFirstRow("SELECT * FROM practice_sessions WHERE id = ? AND user_id = ? LIMIT 1", [sessionId, userId]);
  return row ? mapSession<TState>(row) : null;
}

/** The learner's latest unfinished, still-fresh session of one kind for a language. */
export async function getOpenPracticeSession<TState = unknown>(
  userId: string,
  language: string,
  now: Date = new Date(),
  kind: { mode: PracticeMode; checkpointId?: string | null } = { mode: "smart" }
): Promise<PracticeSessionRow<TState> | null> {
  const row = await getFirstRow(
    `SELECT * FROM practice_sessions WHERE user_id = ? AND language = ? AND mode = ? AND checkpoint_id IS ? AND status = 'in_progress' AND created_at >= ?
      ORDER BY created_at DESC LIMIT 1`,
    [userId, language, kind.mode, kind.checkpointId ?? null, nowIso(new Date(now.getTime() - PRACTICE_SESSION_TTL_MS))]
  );
  return row ? mapSession<TState>(row) : null;
}

export async function savePracticeState<TState>(params: { userId: string; sessionId: string; state: TState; correctCount?: number }): Promise<boolean> {
  const result = await execute(
    `UPDATE practice_sessions SET state = ?, correct_count = COALESCE(?, correct_count), updated_at = ?
      WHERE id = ? AND user_id = ? AND status = 'in_progress'`,
    [toJson(params.state), params.correctCount ?? null, nowIso(), params.sessionId, params.userId]
  );
  return result.rowsAffected > 0;
}

/** Closes a session exactly once; false when it was already completed (or is not the learner's). */
export async function claimPracticeCompletion(params: {
  userId: string;
  sessionId: string;
  correctCount: number;
  totalCount: number;
  xpAwarded: number;
  state: unknown;
  now?: Date;
}): Promise<boolean> {
  const timestamp = nowIso(params.now);
  const result = await execute(
    `UPDATE practice_sessions SET status = 'completed', correct_count = ?, total_count = ?, xp_awarded = ?, state = ?, updated_at = ?, completed_at = ?
      WHERE id = ? AND user_id = ? AND status = 'in_progress'`,
    [params.correctCount, params.totalCount, params.xpAwarded, toJson(params.state), timestamp, timestamp, params.sessionId, params.userId]
  );
  return result.rowsAffected > 0;
}

export async function savePracticeResult(userId: string, sessionId: string, result: unknown): Promise<void> {
  await execute("UPDATE practice_sessions SET result = ? WHERE id = ? AND user_id = ?", [toJson(result), sessionId, userId]);
}

export interface PracticeSentence {
  id: string;
  language: string;
  level: number;
  text: string;
  translation: string;
  romanization: string | null;
  words: string[];
  tags: SentenceTag[] | null;
  lemmaKeys: string[];
  source: "lesson" | "generated";
}

function mapSentence(row: Record<string, unknown>): PracticeSentence {
  return {
    id: String(row.id),
    language: String(row.language),
    level: asNumber(row.level, 1),
    text: String(row.text),
    translation: String(row.translation),
    romanization: asString(row.romanization),
    words: parseStringArray(row.words),
    tags: parseJson<SentenceTag[] | null>(row.tags, null),
    lemmaKeys: String(row.lemma_keys ?? "").split("|").filter(Boolean),
    source: row.source === "lesson" ? "lesson" : "generated",
  };
}

export interface PracticeSentenceInput {
  language: string;
  level: number;
  text: string;
  translation: string;
  romanization: string | null;
  words: string[];
  tags: SentenceTag[] | null;
  /** Packed "|key|key|" form. */
  lemmaKeys: string;
  source: "lesson" | "generated";
  lessonId?: string | null;
  createdBy?: string | null;
}

/** Adds sentences to the shared pool; a sentence already there (same text) is kept as it is. */
export async function insertPracticeSentences(sentences: PracticeSentenceInput[]): Promise<number> {
  if (sentences.length === 0) return 0;
  const timestamp = nowIso();
  const statements: InStatement[] = sentences.map((sentence) => ({
    sql: `INSERT INTO practice_sentences (id, language, level, text, translation, romanization, words, tags, lemma_keys, source, lesson_id, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(language, text) DO NOTHING`,
    args: [
      createId(),
      sentence.language,
      sentence.level,
      sentence.text,
      sentence.translation,
      sentence.romanization,
      JSON.stringify(sentence.words),
      toJson(sentence.tags),
      sentence.lemmaKeys,
      sentence.source,
      sentence.lessonId ?? null,
      sentence.createdBy ?? null,
      timestamp,
    ],
  }));
  const results = await executeBatch(statements);
  return results.reduce((sum, result) => sum + result.rowsAffected, 0);
}

/** Pooled sentences that use any of `keys` (dictionary-form keys), at or below `maxLevel`. */
export async function findPracticeSentences(params: { language: string; keys: string[]; maxLevel: number; limit?: number }): Promise<PracticeSentence[]> {
  const keys = Array.from(new Set(params.keys.filter(Boolean))).slice(0, 20);
  if (keys.length === 0) return [];
  const escape = (value: string) => value.replace(/[\\%_]/g, (match) => `\\${match}`);
  const rows = await getRows(
    `SELECT * FROM practice_sentences WHERE language = ? AND level <= ? AND (${keys.map(() => "lemma_keys LIKE ? ESCAPE '\\'").join(" OR ")})
      ORDER BY created_at DESC LIMIT ?`,
    [params.language, params.maxLevel, ...keys.map((key) => `%|${escape(key)}|%`), Math.max(1, Math.min(400, params.limit ?? 200))]
  );
  return rows.map(mapSentence);
}

/** Lessons of a language whose sentences are not in the practice pool yet (pooled before practice existed). */
export async function listUnindexedLessonIds(language: string, limit = 20): Promise<string[]> {
  const rows = await getRows(
    `SELECT id FROM lessons WHERE language = ? AND NOT EXISTS (SELECT 1 FROM practice_sentences p WHERE p.lesson_id = lessons.id)
      ORDER BY created_at DESC LIMIT ?`,
    [language, limit]
  );
  return rows.map((row) => String(row.id));
}

/** Longer than one generation can take inside a route invocation. */
const STALE_CLAIM_MS = 90 * 1000;
const RETRY_MS = 10 * 60 * 1000;

/**
 * Claims the generation of practice sentences for each (language, word) not already being written by
 * someone else. Returns the keys this caller now owns.
 */
export async function claimPracticeGenerations(params: { language: string; keys: string[]; now?: Date }): Promise<string[]> {
  const now = params.now ?? new Date();
  const timestamp = nowIso(now);
  const claimed: string[] = [];
  for (const key of params.keys) {
    const inserted = await execute(
      `INSERT INTO practice_generations (language, lemma_key, status, attempts, claimed_at, updated_at)
        VALUES (?, ?, 'pending', 1, ?, ?) ON CONFLICT(language, lemma_key) DO NOTHING`,
      [params.language, key, timestamp, timestamp]
    );
    if (inserted.rowsAffected > 0) {
      claimed.push(key);
      continue;
    }
    const taken = await execute(
      `UPDATE practice_generations SET status = 'pending', attempts = attempts + 1, claimed_at = ?, updated_at = ?
        WHERE language = ? AND lemma_key = ? AND (
          status = 'done' OR (status = 'failed' AND (retry_after IS NULL OR retry_after <= ?)) OR (status = 'pending' AND claimed_at < ?))`,
      [timestamp, timestamp, params.language, key, timestamp, nowIso(new Date(now.getTime() - STALE_CLAIM_MS))]
    );
    if (taken.rowsAffected > 0) claimed.push(key);
  }
  return claimed;
}

export async function finishPracticeGenerations(params: { language: string; keys: string[]; error?: string | null; now?: Date }): Promise<void> {
  if (params.keys.length === 0) return;
  const now = params.now ?? new Date();
  await executeBatch(
    params.keys.map((key) => ({
      sql: `UPDATE practice_generations SET status = ?, last_error = ?, retry_after = ?, updated_at = ? WHERE language = ? AND lemma_key = ?`,
      args: [
        params.error ? "failed" : "done",
        params.error?.slice(0, 500) ?? null,
        params.error ? nowIso(new Date(now.getTime() + RETRY_MS)) : null,
        nowIso(now),
        params.language,
        key,
      ],
    }))
  );
}

/** Keys among `keys` that someone else is generating right now. */
export async function pendingPracticeGenerations(language: string, keys: string[], now: Date = new Date()): Promise<string[]> {
  if (keys.length === 0) return [];
  const rows = await getRows(
    `SELECT lemma_key FROM practice_generations WHERE language = ? AND status = 'pending' AND claimed_at >= ? AND lemma_key IN (${keys.map(() => "?").join(", ")})`,
    [language, nowIso(new Date(now.getTime() - STALE_CLAIM_MS)), ...keys]
  );
  return rows.map((row) => String(row.lemma_key));
}
