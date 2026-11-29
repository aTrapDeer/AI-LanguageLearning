import { asNumber, asString, execute, getFirstRow, nowIso } from "./client";

/**
 * One row per (language, unit) that says whether a new lesson is being generated for it right now, so
 * that a background preparation and a learner starting the same unit share one generation instead of
 * paying twice. A "done" row can be claimed again (the pool may need another lesson for someone who has
 * finished the existing ones); a crashed claim is taken over once it is stale.
 */

export type LessonGenerationStatus = "pending" | "done" | "failed";

export interface LessonGeneration {
  language: string;
  unitId: string;
  status: LessonGenerationStatus;
  lessonId: string | null;
  attempts: number;
  claimedAt: string | null;
  retryAfter: string | null;
}

/** Longer than one generation can take inside a serverless function (the routes allow 60 s). */
export const STALE_GENERATION_MS = 90 * 1000;
const FIRST_RETRY_MS = 30 * 1000;
const MAX_RETRY_MS = 30 * 60 * 1000;

/** Back-off for background attempts after the n-th failure: 30 s, 1 min, 2 min … capped at 30 min. */
export function generationRetryDelayMs(attempts: number): number {
  return Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** Math.max(0, attempts - 1));
}

function toStatus(value: unknown): LessonGenerationStatus {
  return value === "done" || value === "failed" ? value : "pending";
}

export async function getLessonGeneration(language: string, unitId: string): Promise<LessonGeneration | null> {
  const row = await getFirstRow("SELECT * FROM lesson_generations WHERE language = ? AND unit_id = ? LIMIT 1", [language, unitId]);
  if (!row) return null;
  return {
    language: String(row.language),
    unitId: String(row.unit_id),
    status: toStatus(row.status),
    lessonId: asString(row.lesson_id),
    attempts: asNumber(row.attempts, 0),
    claimedAt: asString(row.claimed_at),
    retryAfter: asString(row.retry_after),
  };
}

/**
 * Claims the generation for (language, unit). Resolves true for exactly one of several concurrent
 * callers. `force` (a learner is waiting) ignores a failed row's back-off but never a live claim.
 */
export async function claimLessonGeneration(params: { language: string; unitId: string; force?: boolean; now?: Date }): Promise<boolean> {
  const now = params.now ?? new Date();
  const timestamp = nowIso(now);

  const inserted = await execute(
    `INSERT INTO lesson_generations (language, unit_id, status, attempts, claimed_at, updated_at)
      VALUES (?, ?, 'pending', 1, ?, ?)
      ON CONFLICT(language, unit_id) DO NOTHING`,
    [params.language, params.unitId, timestamp, timestamp]
  );
  if (inserted.rowsAffected > 0) return true;

  const takenOver = await execute(
    `UPDATE lesson_generations SET status = 'pending', attempts = attempts + 1, claimed_at = ?, updated_at = ?
      WHERE language = ? AND unit_id = ? AND (
        status = 'done'
        OR (status = 'failed' AND (? = 1 OR retry_after IS NULL OR retry_after <= ?))
        OR (status = 'pending' AND claimed_at < ?)
      )`,
    [
      timestamp,
      timestamp,
      params.language,
      params.unitId,
      params.force ? 1 : 0,
      timestamp,
      nowIso(new Date(now.getTime() - STALE_GENERATION_MS)),
    ]
  );
  return takenOver.rowsAffected > 0;
}

export async function completeLessonGeneration(params: { language: string; unitId: string; lessonId: string | null; now?: Date }): Promise<void> {
  const timestamp = nowIso(params.now ?? new Date());
  await execute(
    `UPDATE lesson_generations SET status = 'done', lesson_id = COALESCE(?, lesson_id), attempts = 0, last_error = NULL,
        retry_after = NULL, updated_at = ?
      WHERE language = ? AND unit_id = ? AND status = 'pending'`,
    [params.lessonId, timestamp, params.language, params.unitId]
  );
}

export async function failLessonGeneration(params: { language: string; unitId: string; error: string; now?: Date }): Promise<void> {
  const now = params.now ?? new Date();
  const row = await getLessonGeneration(params.language, params.unitId);
  const retryAfter = new Date(now.getTime() + generationRetryDelayMs(row?.attempts ?? 1));
  await execute(
    `UPDATE lesson_generations SET status = 'failed', last_error = ?, retry_after = ?, updated_at = ?
      WHERE language = ? AND unit_id = ? AND status = 'pending'`,
    [params.error.slice(0, 500), nowIso(retryAfter), nowIso(now), params.language, params.unitId]
  );
}
