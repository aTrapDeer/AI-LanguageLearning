import { asNumber, asString, createId, execute, executeBatch, getFirstRow, getRows, nowIso, parseJson, toJson, type DbRow } from "@/lib/db/client";
import { normaliseSpeechText } from "@/lib/speech/text";
import { readStoredStory, STORY_CONTENT_VERSION, type StoryContent } from "./content";
import { voiceForSpeaker } from "./voices";

/**
 * Server-only persistence for stories. The tables are owned by this module and created on first use:
 *
 *   unit_stories    one row per (language, unit): the pooled story, and the claim that makes concurrent
 *                   requests pay for one generation (pending → ready, or failed with a back-off)
 *   story_attempts  one listen-through by one learner: the option order (seed), the answers in order
 *                   given (first answer per question counts) and, once completed, the result
 *   story_results   per (learner, story): best score, completions, and XP earned so far (which caps
 *                   what any later completion can pay)
 */

export type StoryStatus = "pending" | "ready" | "failed";
export type StorySource = "generated" | "starter";

export interface StoredStory {
  id: string;
  language: string;
  unitId: string;
  status: StoryStatus;
  content: StoryContent | null;
  source: StorySource | null;
  attempts: number;
  claimedAt: string | null;
  retryAfter: string | null;
}

export interface StoryAttemptState {
  v: 1;
  seed: number;
  /** First answer per question id, in the order given. */
  answers: Record<string, string>;
  /** Whether the learner showed a hidden transcript before finishing. */
  transcriptRevealed: boolean;
  /** Policy level used when the attempt started. */
  policyLevel: number;
}

export interface StoryAttempt {
  id: string;
  userId: string;
  storyId: string;
  language: string;
  unitId: string;
  status: "in_progress" | "completed";
  state: StoryAttemptState;
  result: unknown;
  createdAt: string;
}

export interface StoryResult {
  storyId: string;
  unitId: string;
  bestCorrect: number;
  bestTotal: number;
  completions: number;
  xpEarned: number;
}

/** Longer than a generation can take inside one serverless invocation. */
export const STALE_STORY_CLAIM_MS = 90 * 1000;
const FIRST_RETRY_MS = 60 * 1000;
const MAX_RETRY_MS = 60 * 60 * 1000;
/** Unfinished attempts are pruned after this long. */
const ATTEMPT_RETENTION_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Back-off after the n-th failed generation: 1 min, 2 min, 4 min … capped at an hour. */
export function storyRetryDelayMs(attempts: number): number {
  return Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** Math.max(0, attempts - 1));
}

let tablesPromise: Promise<void> | null = null;

/** Creates the story tables if they are missing (idempotent, additive). */
export async function ensureStoryTables(): Promise<void> {
  if (!tablesPromise) {
    tablesPromise = executeBatch([
      `CREATE TABLE IF NOT EXISTS unit_stories (
        id TEXT PRIMARY KEY,
        language TEXT NOT NULL,
        unit_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        content TEXT,
        content_version INTEGER NOT NULL DEFAULT ${STORY_CONTENT_VERSION},
        source TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        claimed_at TEXT,
        retry_after TEXT,
        last_error TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(language, unit_id)
      )`,
      `CREATE TABLE IF NOT EXISTS story_attempts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        story_id TEXT NOT NULL,
        language TEXT NOT NULL,
        unit_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'in_progress',
        state TEXT NOT NULL,
        correct_count INTEGER,
        total_count INTEGER,
        xp_awarded INTEGER NOT NULL DEFAULT 0,
        result TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
      `CREATE INDEX IF NOT EXISTS idx_story_attempts_user ON story_attempts(user_id, created_at)`,
      `CREATE TABLE IF NOT EXISTS story_results (
        user_id TEXT NOT NULL,
        story_id TEXT NOT NULL,
        language TEXT NOT NULL,
        unit_id TEXT NOT NULL,
        best_correct INTEGER NOT NULL DEFAULT 0,
        best_total INTEGER NOT NULL DEFAULT 0,
        completions INTEGER NOT NULL DEFAULT 0,
        xp_earned INTEGER NOT NULL DEFAULT 0,
        transcript_revealed INTEGER NOT NULL DEFAULT 0,
        first_completed_at TEXT,
        last_completed_at TEXT,
        PRIMARY KEY (user_id, story_id),
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
      `CREATE INDEX IF NOT EXISTS idx_story_results_unit ON story_results(user_id, language, unit_id)`,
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

/** Test-only: forget that the tables were created (a new database file). */
export function resetStoryTablesForTests(): void {
  tablesPromise = null;
}

function toStatus(value: unknown): StoryStatus {
  return value === "ready" || value === "failed" ? value : "pending";
}

function mapStory(row: DbRow): StoredStory {
  const status = toStatus(row.status);
  return {
    id: String(row.id),
    language: String(row.language),
    unitId: String(row.unit_id),
    status,
    content: status === "ready" ? readStoredStory(parseJson(row.content, null)) : null,
    source: row.source === "starter" ? "starter" : row.source === "generated" ? "generated" : null,
    attempts: asNumber(row.attempts, 0),
    claimedAt: asString(row.claimed_at),
    retryAfter: asString(row.retry_after),
  };
}

export async function findStoryRow(language: string, unitId: string): Promise<StoredStory | null> {
  await ensureStoryTables();
  const row = await getFirstRow("SELECT * FROM unit_stories WHERE language = ? AND unit_id = ? LIMIT 1", [language, unitId]);
  return row ? mapStory(row) : null;
}

export async function getStoryById(id: string): Promise<StoredStory | null> {
  await ensureStoryTables();
  const row = await getFirstRow("SELECT * FROM unit_stories WHERE id = ? LIMIT 1", [id]);
  return row ? mapStory(row) : null;
}

/** Ready stories among `unitIds`, by unit id. */
export async function listReadyStoryUnits(language: string, unitIds: string[]): Promise<Map<string, string>> {
  await ensureStoryTables();
  if (unitIds.length === 0) return new Map();
  const rows = await getRows(
    `SELECT id, unit_id FROM unit_stories WHERE language = ? AND status = 'ready' AND unit_id IN (${unitIds.map(() => "?").join(", ")})`,
    [language, ...unitIds]
  );
  return new Map(rows.map((row) => [String(row.unit_id), String(row.id)]));
}

/**
 * Claims the generation of (language, unit)'s story. Resolves `claimed: true` for exactly one of several
 * concurrent callers. A failed row can be claimed again after its back-off (`force`: a learner is
 * waiting, ignore the back-off), an abandoned pending claim once it is stale; a ready row never.
 */
export async function claimStoryGeneration(params: { language: string; unitId: string; force?: boolean; now?: Date }): Promise<{ claimed: boolean; story: StoredStory | null }> {
  await ensureStoryTables();
  const now = params.now ?? new Date();
  const timestamp = nowIso(now);
  const inserted = await execute(
    `INSERT INTO unit_stories (id, language, unit_id, status, attempts, claimed_at, created_at, updated_at)
      VALUES (?, ?, ?, 'pending', 1, ?, ?, ?)
      ON CONFLICT(language, unit_id) DO NOTHING`,
    [createId(), params.language, params.unitId, timestamp, timestamp, timestamp]
  );
  let claimed = inserted.rowsAffected > 0;
  if (!claimed) {
    const takenOver = await execute(
      `UPDATE unit_stories SET status = 'pending', attempts = attempts + 1, claimed_at = ?, updated_at = ?
        WHERE language = ? AND unit_id = ? AND (
          (status = 'failed' AND (? = 1 OR retry_after IS NULL OR retry_after <= ?))
          OR (status = 'pending' AND claimed_at < ?)
        )`,
      [timestamp, timestamp, params.language, params.unitId, params.force ? 1 : 0, timestamp, nowIso(new Date(now.getTime() - STALE_STORY_CLAIM_MS))]
    );
    claimed = takenOver.rowsAffected > 0;
  }
  return { claimed, story: await findStoryRow(params.language, params.unitId) };
}

export async function completeStoryGeneration(params: { id: string; content: StoryContent; source: StorySource; createdBy: string | null; now?: Date }): Promise<boolean> {
  await ensureStoryTables();
  const result = await execute(
    `UPDATE unit_stories SET status = 'ready', content = ?, content_version = ?, source = ?, created_by = ?, last_error = NULL, retry_after = NULL, updated_at = ?
      WHERE id = ? AND status = 'pending'`,
    [toJson(params.content), STORY_CONTENT_VERSION, params.source, params.createdBy, nowIso(params.now), params.id]
  );
  return result.rowsAffected > 0;
}

export async function failStoryGeneration(params: { id: string; error: string; now?: Date }): Promise<void> {
  await ensureStoryTables();
  const now = params.now ?? new Date();
  const row = await getFirstRow("SELECT attempts FROM unit_stories WHERE id = ? LIMIT 1", [params.id]);
  const retryAfter = new Date(now.getTime() + storyRetryDelayMs(asNumber(row?.attempts, 1)));
  await execute(
    `UPDATE unit_stories SET status = 'failed', last_error = ?, retry_after = ?, updated_at = ? WHERE id = ? AND status = 'pending'`,
    [params.error.slice(0, 500), nowIso(retryAfter), nowIso(now), params.id]
  );
}

/** Gives a claim back without counting it (the learner's quota was used up). */
export async function releaseStoryClaim(id: string, now: Date = new Date()): Promise<void> {
  await ensureStoryTables();
  await execute(
    `UPDATE unit_stories SET status = 'failed', attempts = MAX(0, attempts - 1), retry_after = ?, updated_at = ? WHERE id = ? AND status = 'pending'`,
    [nowIso(now), nowIso(now), id]
  );
}

/** Stores a hand-written story as ready (it replaces a pending or failed row, never a ready one). */
export async function upsertStarterStory(params: { language: string; unitId: string; content: StoryContent; now?: Date }): Promise<StoredStory | null> {
  await ensureStoryTables();
  const timestamp = nowIso(params.now);
  await execute(
    `INSERT INTO unit_stories (id, language, unit_id, status, content, content_version, source, attempts, created_at, updated_at)
      VALUES (?, ?, ?, 'ready', ?, ?, 'starter', 0, ?, ?)
      ON CONFLICT(language, unit_id) DO UPDATE SET
        status = 'ready', content = excluded.content, content_version = excluded.content_version, source = 'starter',
        last_error = NULL, retry_after = NULL, updated_at = excluded.updated_at
      WHERE unit_stories.status != 'ready'`,
    [createId(), params.language, params.unitId, toJson(params.content), STORY_CONTENT_VERSION, timestamp, timestamp]
  );
  return findStoryRow(params.language, params.unitId);
}

/**
 * Whether `text` is a line of a stored story in `language` spoken in `voice`: what /api/speech may
 * generate in a named voice (so it never becomes a general text-to-speech service with a voice choice).
 */
export async function isKnownStoryLine(params: { language: string; text: string; voice: string }): Promise<boolean> {
  await ensureStoryTables();
  const text = normaliseSpeechText(params.text);
  if (!text) return false;
  const quoted = JSON.stringify(text).slice(1, -1);
  const rows = await getRows(`SELECT content FROM unit_stories WHERE language = ? AND status = 'ready' AND instr(content, ?) > 0 LIMIT 5`, [params.language, quoted]);
  for (const row of rows) {
    const story = readStoredStory(parseJson(row.content, null));
    if (!story) continue;
    if (story.lines.some((line) => normaliseSpeechText(line.text) === text && voiceForSpeaker(story.speakers[line.speaker].gender) === params.voice)) return true;
  }
  return false;
}

// --- Attempts and results ----------------------------------------------------------------------------

function mapAttempt(row: DbRow): StoryAttempt {
  const state = parseJson<Partial<StoryAttemptState> | null>(row.state, null);
  return {
    id: String(row.id),
    userId: String(row.user_id),
    storyId: String(row.story_id),
    language: String(row.language),
    unitId: String(row.unit_id),
    status: row.status === "completed" ? "completed" : "in_progress",
    state: {
      v: 1,
      seed: asNumber(state?.seed, 1),
      answers: state?.answers && typeof state.answers === "object" ? (state.answers as Record<string, string>) : {},
      transcriptRevealed: Boolean(state?.transcriptRevealed),
      policyLevel: asNumber(state?.policyLevel, 1),
    },
    result: parseJson(row.result, null),
    createdAt: String(row.created_at),
  };
}

export async function createStoryAttempt(params: { userId: string; story: Pick<StoredStory, "id" | "language" | "unitId">; state: StoryAttemptState; now?: Date }): Promise<StoryAttempt> {
  await ensureStoryTables();
  const now = params.now ?? new Date();
  const id = createId();
  const timestamp = nowIso(now);
  await executeBatch([
    {
      sql: "DELETE FROM story_attempts WHERE user_id = ? AND status = 'in_progress' AND created_at < ?",
      args: [params.userId, nowIso(new Date(now.getTime() - ATTEMPT_RETENTION_DAYS * DAY_MS))],
    },
    {
      sql: `INSERT INTO story_attempts (id, user_id, story_id, language, unit_id, status, state, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'in_progress', ?, ?, ?)`,
      args: [id, params.userId, params.story.id, params.story.language, params.story.unitId, JSON.stringify(params.state), timestamp, timestamp],
    },
  ]);
  return { id, userId: params.userId, storyId: params.story.id, language: params.story.language, unitId: params.story.unitId, status: "in_progress", state: params.state, result: null, createdAt: timestamp };
}

export async function getStoryAttempt(userId: string, attemptId: string): Promise<StoryAttempt | null> {
  await ensureStoryTables();
  const row = await getFirstRow("SELECT * FROM story_attempts WHERE id = ? AND user_id = ? LIMIT 1", [attemptId, userId]);
  return row ? mapAttempt(row) : null;
}

/**
 * Records the first answer to a question on an attempt in progress. Atomic: a question that already has
 * an answer keeps it. Resolves the answer that stands (the given one, or the earlier one).
 */
export async function recordStoryAnswer(params: { userId: string; attemptId: string; questionId: string; optionId: string; now?: Date }): Promise<string | null> {
  await ensureStoryTables();
  const path = `$.answers.${params.questionId}`;
  await execute(
    `UPDATE story_attempts SET state = json_set(state, ?, ?), updated_at = ?
      WHERE id = ? AND user_id = ? AND status = 'in_progress' AND json_extract(state, ?) IS NULL`,
    [path, params.optionId, nowIso(params.now), params.attemptId, params.userId, path]
  );
  const row = await getFirstRow("SELECT json_extract(state, ?) AS answer FROM story_attempts WHERE id = ? AND user_id = ? LIMIT 1", [path, params.attemptId, params.userId]);
  return asString(row?.answer);
}

export async function markTranscriptRevealed(userId: string, attemptId: string): Promise<void> {
  await ensureStoryTables();
  await execute(
    `UPDATE story_attempts SET state = json_set(state, '$.transcriptRevealed', json('true')), updated_at = ? WHERE id = ? AND user_id = ? AND status = 'in_progress'`,
    [nowIso(), attemptId, userId]
  );
}

/**
 * Completes an attempt exactly once and settles its XP against what the learner already earned from the
 * story, in one transaction, so two completions racing (two tabs, a double tap) cannot both pay.
 * Resolves null when the attempt was not in progress (already completed or not this learner's).
 */
export async function completeStoryAttempt(params: {
  userId: string;
  attemptId: string;
  correct: number;
  total: number;
  /** Total XP the story is worth at this score; the attempt is paid what exceeds earlier earnings. */
  worth: number;
  transcriptRevealed: boolean;
  now?: Date;
}): Promise<{ xpAwarded: number; previous: StoryResult | null; result: StoryResult } | null> {
  await ensureStoryTables();
  const now = params.now ?? new Date();
  const timestamp = nowIso(now);
  const claimed = await execute(
    `UPDATE story_attempts SET status = 'completed', correct_count = ?, total_count = ?, completed_at = ?, updated_at = ?
      WHERE id = ? AND user_id = ? AND status = 'in_progress'`,
    [params.correct, params.total, timestamp, timestamp, params.attemptId, params.userId]
  );
  if (claimed.rowsAffected === 0) return null;

  const attempt = await getStoryAttempt(params.userId, params.attemptId);
  if (!attempt) return null;
  const select = {
    sql: "SELECT * FROM story_results WHERE user_id = ? AND story_id = ? LIMIT 1",
    args: [params.userId, attempt.storyId],
  };
  const [before, , , after, paid] = await executeBatch([
    select,
    {
      sql: `UPDATE story_attempts SET xp_awarded = MAX(0, ? - COALESCE((SELECT xp_earned FROM story_results WHERE user_id = ? AND story_id = ?), 0))
        WHERE id = ?`,
      args: [params.worth, params.userId, attempt.storyId, params.attemptId],
    },
    {
      sql: `INSERT INTO story_results (user_id, story_id, language, unit_id, best_correct, best_total, completions, xp_earned, transcript_revealed, first_completed_at, last_completed_at)
        VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
        ON CONFLICT(user_id, story_id) DO UPDATE SET
          best_correct = CASE WHEN excluded.best_correct * MAX(story_results.best_total, 1) > story_results.best_correct * MAX(excluded.best_total, 1)
            THEN excluded.best_correct ELSE story_results.best_correct END,
          best_total = CASE WHEN excluded.best_correct * MAX(story_results.best_total, 1) > story_results.best_correct * MAX(excluded.best_total, 1)
            THEN excluded.best_total ELSE story_results.best_total END,
          completions = story_results.completions + 1,
          xp_earned = MAX(story_results.xp_earned, excluded.xp_earned),
          transcript_revealed = MAX(story_results.transcript_revealed, excluded.transcript_revealed),
          last_completed_at = excluded.last_completed_at`,
      args: [params.userId, attempt.storyId, attempt.language, attempt.unitId, params.correct, params.total, params.worth, params.transcriptRevealed ? 1 : 0, timestamp, timestamp],
    },
    select,
    { sql: "SELECT xp_awarded FROM story_attempts WHERE id = ? LIMIT 1", args: [params.attemptId] },
  ]);
  const toResult = (row: DbRow | undefined): StoryResult | null =>
    row
      ? {
          storyId: String(row.story_id),
          unitId: String(row.unit_id),
          bestCorrect: asNumber(row.best_correct, 0),
          bestTotal: asNumber(row.best_total, 0),
          completions: asNumber(row.completions, 0),
          xpEarned: asNumber(row.xp_earned, 0),
        }
      : null;
  const result = toResult(after.rows[0] as DbRow | undefined);
  if (!result) return null;
  return { xpAwarded: asNumber((paid.rows[0] as DbRow | undefined)?.xp_awarded, 0), previous: toResult(before.rows[0] as DbRow | undefined), result };
}

export async function saveStoryAttemptResult(userId: string, attemptId: string, result: unknown): Promise<void> {
  await ensureStoryTables();
  await execute("UPDATE story_attempts SET result = ?, updated_at = ? WHERE id = ? AND user_id = ? AND status = 'completed'", [toJson(result), nowIso(), attemptId, userId]);
}

export async function getStoryResult(userId: string, storyId: string): Promise<StoryResult | null> {
  await ensureStoryTables();
  const row = await getFirstRow("SELECT * FROM story_results WHERE user_id = ? AND story_id = ? LIMIT 1", [userId, storyId]);
  return row
    ? { storyId: String(row.story_id), unitId: String(row.unit_id), bestCorrect: asNumber(row.best_correct, 0), bestTotal: asNumber(row.best_total, 0), completions: asNumber(row.completions, 0), xpEarned: asNumber(row.xp_earned, 0) }
    : null;
}

/** The learner's results for a language's stories, by unit id. */
export async function listStoryResults(userId: string, language: string): Promise<Map<string, StoryResult>> {
  await ensureStoryTables();
  const rows = await getRows(
    `SELECT story_results.* FROM story_results JOIN unit_stories ON unit_stories.id = story_results.story_id
      WHERE story_results.user_id = ? AND story_results.language = ?`,
    [userId, language]
  );
  return new Map(
    rows.map((row) => [
      String(row.unit_id),
      { storyId: String(row.story_id), unitId: String(row.unit_id), bestCorrect: asNumber(row.best_correct, 0), bestTotal: asNumber(row.best_total, 0), completions: asNumber(row.completions, 0), xpEarned: asNumber(row.xp_earned, 0) },
    ])
  );
}
