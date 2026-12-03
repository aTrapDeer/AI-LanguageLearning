import { asNumber, asString, execute, executeBatch, getFirstRow, getRows, nowIso, parseJson, type DbRow } from "@/lib/db/client";
import { clampLevel } from "@/lib/levels";
import type { SittingState, SittingStatus, TestResult } from "./types";

/**
 * Server-only persistence for the level test. The tables are owned by this module and created on first
 * use (additive only):
 *
 *   level_test_sittings    one sitting: its whole plan with answer keys and the answers so far (`state`,
 *                          never sent to a client), its status and, once over, the result. `version`
 *                          makes every write a compare-and-set, so two tabs can't answer the same item.
 *   level_test_locks       per (learner, language): when the last sitting started. Starting a sitting
 *                          claims this row atomically, which is what limits sittings to one a week.
 *   level_test_placements  levels a learner moved past by passing that level's stage (their units show
 *                          as "tested out" rather than earned).
 */

export interface StoredSitting {
  id: string;
  userId: string;
  language: string;
  startLevel: number;
  status: SittingStatus;
  stageLevel: number;
  state: SittingState;
  result: TestResult | null;
  version: number;
  startedAt: string;
  updatedAt: string;
  completedAt: string | null;
}

let tablesPromise: Promise<void> | null = null;

export async function ensureLevelTestTables(): Promise<void> {
  if (!tablesPromise) {
    tablesPromise = executeBatch([
      `CREATE TABLE IF NOT EXISTS level_test_sittings (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        language TEXT NOT NULL,
        start_level INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'in_progress',
        stage_level INTEGER NOT NULL,
        final_level INTEGER,
        state TEXT NOT NULL,
        result TEXT,
        xp_awarded INTEGER NOT NULL DEFAULT 0,
        version INTEGER NOT NULL DEFAULT 1,
        started_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
      `CREATE INDEX IF NOT EXISTS idx_level_test_sittings_user ON level_test_sittings(user_id, language, started_at)`,
      `CREATE TABLE IF NOT EXISTS level_test_locks (
        user_id TEXT NOT NULL,
        language TEXT NOT NULL,
        last_started_at TEXT NOT NULL,
        sitting_id TEXT NOT NULL,
        PRIMARY KEY (user_id, language),
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS level_test_placements (
        user_id TEXT NOT NULL,
        language TEXT NOT NULL,
        level INTEGER NOT NULL,
        sitting_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (user_id, language, level),
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
    ]).then(
      () => undefined,
      (error) => {
        tablesPromise = null;
        throw error;
      }
    );
  }
  await tablesPromise;
}

export function resetLevelTestTablesForTests(): void {
  tablesPromise = null;
}

function toStatus(value: unknown): SittingStatus {
  return value === "awaiting_continue" || value === "completed" || value === "expired" ? value : "in_progress";
}

function mapSitting(row: DbRow): StoredSitting {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    language: String(row.language),
    startLevel: clampLevel(asNumber(row.start_level, 1)),
    status: toStatus(row.status),
    stageLevel: clampLevel(asNumber(row.stage_level, 1)),
    state: parseJson<SittingState>(row.state, { v: 1, stages: [], localDate: null }),
    result: parseJson<TestResult | null>(row.result, null),
    version: asNumber(row.version, 1),
    startedAt: String(row.started_at),
    updatedAt: String(row.updated_at),
    completedAt: asString(row.completed_at),
  };
}

export async function getSitting(userId: string, sittingId: string): Promise<StoredSitting | null> {
  await ensureLevelTestTables();
  if (typeof sittingId !== "string" || sittingId.length === 0 || sittingId.length > 64) return null;
  const row = await getFirstRow("SELECT * FROM level_test_sittings WHERE id = ? AND user_id = ? LIMIT 1", [sittingId, userId]);
  return row ? mapSitting(row) : null;
}

/** The learner's unfinished sitting for a language (in progress or waiting to continue), if any. */
export async function getActiveSitting(userId: string, language: string): Promise<StoredSitting | null> {
  await ensureLevelTestTables();
  const row = await getFirstRow(
    `SELECT * FROM level_test_sittings WHERE user_id = ? AND language = ? AND status IN ('in_progress', 'awaiting_continue')
      ORDER BY started_at DESC LIMIT 1`,
    [userId, language]
  );
  return row ? mapSitting(row) : null;
}

export async function getLastFinishedSitting(userId: string, language: string): Promise<StoredSitting | null> {
  await ensureLevelTestTables();
  const row = await getFirstRow(
    `SELECT * FROM level_test_sittings WHERE user_id = ? AND language = ? AND status IN ('completed', 'expired')
      ORDER BY completed_at DESC LIMIT 1`,
    [userId, language]
  );
  return row ? mapSitting(row) : null;
}

/** When the learner's last sitting for the language started (ISO), or null. */
export async function getLastStartedAt(userId: string, language: string): Promise<string | null> {
  await ensureLevelTestTables();
  const row = await getFirstRow("SELECT last_started_at FROM level_test_locks WHERE user_id = ? AND language = ? LIMIT 1", [userId, language]);
  return asString(row?.last_started_at);
}

/**
 * Starts a sitting if the weekly limit allows: in one write transaction, the lock row moves to this
 * sitting only when the previous start is at or before `cutoff` and no sitting is unfinished, and the
 * sitting is inserted only when the lock now names it. Of any number of concurrent starts, at most one
 * succeeds. Resolves whether this one did.
 */
export async function claimAndInsertSitting(params: {
  id: string;
  userId: string;
  language: string;
  startLevel: number;
  state: SittingState;
  cutoff: string;
  now: Date;
}): Promise<boolean> {
  await ensureLevelTestTables();
  const timestamp = nowIso(params.now);
  const { id, userId, language } = params;
  const [, inserted] = await executeBatch([
    {
      sql: `INSERT INTO level_test_locks (user_id, language, last_started_at, sitting_id) VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, language) DO UPDATE SET last_started_at = excluded.last_started_at, sitting_id = excluded.sitting_id
        WHERE level_test_locks.last_started_at <= ?
          AND NOT EXISTS (
            SELECT 1 FROM level_test_sittings
            WHERE user_id = ? AND language = ? AND status IN ('in_progress', 'awaiting_continue')
          )`,
      args: [userId, language, timestamp, id, params.cutoff, userId, language],
    },
    {
      sql: `INSERT INTO level_test_sittings (id, user_id, language, start_level, status, stage_level, state, version, started_at, updated_at)
        SELECT ?, ?, ?, ?, 'in_progress', ?, ?, 1, ?, ?
        WHERE EXISTS (SELECT 1 FROM level_test_locks WHERE user_id = ? AND language = ? AND sitting_id = ?)`,
      args: [id, userId, language, params.startLevel, params.startLevel, JSON.stringify(params.state), timestamp, timestamp, userId, language, id],
    },
  ]);
  return inserted.rowsAffected > 0;
}

/** Compare-and-set write of a sitting; false when someone else changed it first. */
export async function updateSitting(params: {
  sitting: StoredSitting;
  status: SittingStatus;
  stageLevel: number;
  state: SittingState;
  result?: TestResult | null;
  finalLevel?: number | null;
  xpAwarded?: number;
  now: Date;
}): Promise<boolean> {
  const timestamp = nowIso(params.now);
  const finished = params.status === "completed" || params.status === "expired";
  const result = await execute(
    `UPDATE level_test_sittings SET status = ?, stage_level = ?, state = ?, result = COALESCE(?, result), final_level = COALESCE(?, final_level),
        xp_awarded = COALESCE(?, xp_awarded), version = version + 1, updated_at = ?, completed_at = CASE WHEN ? THEN COALESCE(completed_at, ?) ELSE completed_at END
      WHERE id = ? AND user_id = ? AND version = ?`,
    [
      params.status,
      params.stageLevel,
      JSON.stringify(params.state),
      params.result ? JSON.stringify(params.result) : null,
      params.finalLevel ?? null,
      params.xpAwarded ?? null,
      timestamp,
      finished ? 1 : 0,
      timestamp,
      params.sitting.id,
      params.sitting.userId,
      params.sitting.version,
    ]
  );
  return result.rowsAffected > 0;
}

/** Replaces a finished sitting's stored result (e.g. to add what the learning side effects reported). */
export async function saveSittingResult(userId: string, sittingId: string, result: TestResult): Promise<void> {
  await execute("UPDATE level_test_sittings SET result = ? WHERE id = ? AND user_id = ?", [JSON.stringify(result), sittingId, userId]);
}

export async function recordPlacement(params: { userId: string; language: string; level: number; sittingId: string; now: Date }): Promise<void> {
  await ensureLevelTestTables();
  await execute(
    `INSERT INTO level_test_placements (user_id, language, level, sitting_id, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, language, level) DO NOTHING`,
    [params.userId, params.language, params.level, params.sittingId, nowIso(params.now)]
  );
}

/** Levels the learner moved past by passing their stage. */
export async function listTestedOutLevels(userId: string, language: string): Promise<Set<number>> {
  await ensureLevelTestTables();
  const rows = await getRows("SELECT level FROM level_test_placements WHERE user_id = ? AND language = ?", [userId, language]);
  return new Set(rows.map((row) => asNumber(row.level, 0)).filter((level) => level > 0));
}

/**
 * Raises the learner's level to `level` if it is below it; never lowers it. Resolves the level after
 * the call (null when the language isn't set up).
 */
export async function raiseLearnerLevel(userId: string, language: string, level: number, now: Date): Promise<number | null> {
  await execute("UPDATE progress SET level = ?, updated_at = ? WHERE user_id = ? AND language = ? AND level < ?", [clampLevel(level), nowIso(now), userId, language, clampLevel(level)]);
  const row = await getFirstRow("SELECT level FROM progress WHERE user_id = ? AND language = ? LIMIT 1", [userId, language]);
  return row ? clampLevel(asNumber(row.level, 1)) : null;
}
