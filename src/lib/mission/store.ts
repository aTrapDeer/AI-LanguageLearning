/**
 * Server-only persistence for missions. Tables are owned by this module and created on first use.
 *
 * The conversation itself is stored as an ordinary `chat_sessions` row (mode "mission") with its lines in
 * `chat_messages`: character lines are assistant messages, which is also what lets the read-aloud route
 * generate their audio for this learner.
 *
 * Every state change is a compare-and-set on `rev`, and the messages written with it are conditioned on
 * the `turn_token` that change set, so two tabs (or a double tap) can never both spend the same turn.
 */

import { asNumber, asString, createId, execute, executeBatch, getFirstRow, getRows, nowIso, parseJson, toJson, type DbRow } from "@/lib/db/client";
import type { InStatement } from "@libsql/client";

export const MISSION_SESSION_MODE = "mission";
/** Bump to regenerate pooled openings after a prompt change (old rows stay, unused). */
export const MISSION_OPENING_VERSION = 1;

export type AttemptStatus = "active" | "completed" | "abandoned";

export interface MissionAttemptRow<TState = unknown, TResult = unknown> {
  id: string;
  userId: string;
  language: string;
  missionId: string;
  sessionId: string;
  status: AttemptStatus;
  state: TState | null;
  rev: number;
  score: number | null;
  stars: number | null;
  passed: boolean;
  xpValue: number | null;
  xpAwarded: number;
  result: TResult | null;
  usageDate: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export type MessagePayload =
  | { kind: "character"; romanization: string | null; translation: string | null }
  | { kind: "learner"; understood: boolean; credited: string[]; correction: unknown }
  | { kind: "hint"; objectiveId: string; romanization: string | null; translation: string | null }
  /** Lines shown on the result screen; stored so their audio can be generated. Not shown in the chat. */
  | { kind: "review" };

export interface NewMessage {
  role: "user" | "assistant";
  content: string;
  payload: MessagePayload;
}

let tablesPromise: Promise<void> | null = null;

export async function ensureMissionTables(): Promise<void> {
  if (!tablesPromise) {
    tablesPromise = executeBatch([
      `CREATE TABLE IF NOT EXISTS mission_attempts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        language TEXT NOT NULL,
        mission_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        state TEXT NOT NULL,
        rev INTEGER NOT NULL DEFAULT 0,
        turn_token TEXT,
        score INTEGER,
        stars INTEGER,
        passed INTEGER NOT NULL DEFAULT 0,
        xp_value INTEGER,
        xp_awarded INTEGER NOT NULL DEFAULT 0,
        paid_at TEXT,
        result TEXT,
        usage_date TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
      `CREATE INDEX IF NOT EXISTS idx_mission_attempts_user_mission ON mission_attempts(user_id, language, mission_id, status)`,
      `CREATE INDEX IF NOT EXISTS idx_mission_attempts_user_day ON mission_attempts(user_id, usage_date)`,
      `CREATE TABLE IF NOT EXISTS mission_openings (
        language TEXT NOT NULL,
        mission_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (language, mission_id, version)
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

function mapAttempt<TState, TResult>(row: DbRow): MissionAttemptRow<TState, TResult> {
  const status = String(row.status);
  return {
    id: String(row.id),
    userId: String(row.user_id),
    language: String(row.language),
    missionId: String(row.mission_id),
    sessionId: String(row.session_id),
    status: status === "completed" || status === "abandoned" ? status : "active",
    state: parseJson<TState | null>(row.state, null),
    rev: asNumber(row.rev, 0),
    score: row.score === null || row.score === undefined ? null : asNumber(row.score),
    stars: row.stars === null || row.stars === undefined ? null : asNumber(row.stars),
    passed: asNumber(row.passed, 0) === 1,
    xpValue: row.xp_value === null || row.xp_value === undefined ? null : asNumber(row.xp_value),
    xpAwarded: asNumber(row.xp_awarded, 0),
    result: parseJson<TResult | null>(row.result, null),
    usageDate: String(row.usage_date),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    completedAt: asString(row.completed_at),
  };
}

export async function getPooledOpening<T>(language: string, missionId: string): Promise<T | null> {
  await ensureMissionTables();
  const row = await getFirstRow("SELECT content FROM mission_openings WHERE language = ? AND mission_id = ? AND version = ? LIMIT 1", [
    language,
    missionId,
    MISSION_OPENING_VERSION,
  ]);
  return row ? parseJson<T | null>(row.content, null) : null;
}

/** Keeps the first opening written for (language, mission) when two learners generate at once. */
export async function savePooledOpening(language: string, missionId: string, content: unknown): Promise<void> {
  await ensureMissionTables();
  await execute("INSERT OR IGNORE INTO mission_openings (language, mission_id, version, content, created_at) VALUES (?, ?, ?, ?, ?)", [
    language,
    missionId,
    MISSION_OPENING_VERSION,
    toJson(content),
    nowIso(),
  ]);
}

export async function countAttemptsOnDay(userId: string, usageDate: string): Promise<number> {
  await ensureMissionTables();
  const row = await getFirstRow("SELECT COUNT(*) AS n FROM mission_attempts WHERE user_id = ? AND usage_date = ?", [userId, usageDate]);
  return asNumber(row?.n, 0);
}

function messageInsert(params: { sessionId: string; userId: string; message: NewMessage; timestamp: string; attemptId: string; turnToken: string }): InStatement {
  return {
    sql: `INSERT INTO chat_messages (id, session_id, user_id, role, content, payload, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM mission_attempts WHERE id = ? AND turn_token = ?)`,
    args: [
      createId(),
      params.sessionId,
      params.userId,
      params.message.role,
      params.message.content,
      toJson(params.message.payload),
      params.timestamp,
      params.attemptId,
      params.turnToken,
    ],
  };
}

/**
 * Creates the conversation and the attempt, abandoning any other running attempt of the same mission.
 * The daily cap is checked inside the same transaction, so parallel starts cannot exceed it.
 * Returns null (and writes nothing) when the cap is reached.
 */
export async function createAttempt(params: {
  userId: string;
  language: string;
  missionId: string;
  title: string;
  state: unknown;
  opening: NewMessage;
  usageDate: string;
  dailyLimit: number | null;
  now?: Date;
}): Promise<string | null> {
  await ensureMissionTables();
  const timestamp = nowIso(params.now);
  const attemptId = createId();
  const sessionId = createId();
  const turnToken = createId();

  const [sessionInsert, attemptInsert] = await executeBatch([
    {
      sql: `INSERT INTO chat_sessions (id, user_id, language, mode, title, metadata, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?
        WHERE ? IS NULL OR (SELECT COUNT(*) FROM mission_attempts WHERE user_id = ? AND usage_date = ?) < ?`,
      args: [
        sessionId,
        params.userId,
        params.language,
        MISSION_SESSION_MODE,
        params.title,
        toJson({ missionId: params.missionId, attemptId }),
        timestamp,
        timestamp,
        params.dailyLimit,
        params.userId,
        params.usageDate,
        params.dailyLimit,
      ],
    },
    {
      sql: `INSERT INTO mission_attempts (id, user_id, language, mission_id, session_id, status, state, rev, turn_token, usage_date, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, 'active', ?, 0, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM chat_sessions WHERE id = ?)`,
      args: [
        attemptId,
        params.userId,
        params.language,
        params.missionId,
        sessionId,
        toJson(params.state),
        turnToken,
        params.usageDate,
        timestamp,
        timestamp,
        sessionId,
      ],
    },
    messageInsert({ sessionId, userId: params.userId, message: params.opening, timestamp, attemptId, turnToken }),
    {
      sql: `UPDATE mission_attempts SET status = 'abandoned', updated_at = ?
        WHERE user_id = ? AND language = ? AND mission_id = ? AND status = 'active' AND id != ?
          AND EXISTS (SELECT 1 FROM mission_attempts WHERE id = ?)`,
      args: [timestamp, params.userId, params.language, params.missionId, attemptId, attemptId],
    },
  ]);

  return sessionInsert.rowsAffected > 0 && attemptInsert.rowsAffected > 0 ? attemptId : null;
}

/** Null unless the attempt exists and belongs to `userId`. */
export async function getAttempt<TState = unknown, TResult = unknown>(userId: string, attemptId: string): Promise<MissionAttemptRow<TState, TResult> | null> {
  await ensureMissionTables();
  const row = await getFirstRow("SELECT * FROM mission_attempts WHERE id = ? AND user_id = ? LIMIT 1", [attemptId, userId]);
  return row ? mapAttempt<TState, TResult>(row) : null;
}

export async function getActiveAttempt<TState = unknown>(userId: string, language: string, missionId: string): Promise<MissionAttemptRow<TState> | null> {
  await ensureMissionTables();
  const row = await getFirstRow(
    "SELECT * FROM mission_attempts WHERE user_id = ? AND language = ? AND mission_id = ? AND status = 'active' ORDER BY created_at DESC, rowid DESC LIMIT 1",
    [userId, language, missionId]
  );
  return row ? mapAttempt<TState, never>(row) : null;
}

export async function getLatestCompletedAttempt<TResult = unknown>(userId: string, language: string, missionId: string): Promise<MissionAttemptRow<unknown, TResult> | null> {
  await ensureMissionTables();
  const row = await getFirstRow(
    "SELECT * FROM mission_attempts WHERE user_id = ? AND language = ? AND mission_id = ? AND status = 'completed' ORDER BY completed_at DESC, rowid DESC LIMIT 1",
    [userId, language, missionId]
  );
  return row ? mapAttempt<unknown, TResult>(row) : null;
}

export interface StoredMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  payload: MessagePayload | null;
}

/** The attempt's conversation, oldest first. */
export async function listAttemptMessages(userId: string, sessionId: string): Promise<StoredMessage[]> {
  const rows = await getRows(
    "SELECT id, role, content, payload FROM chat_messages WHERE session_id = ? AND user_id = ? ORDER BY created_at ASC, rowid ASC LIMIT 200",
    [sessionId, userId]
  );
  return rows.map((row) => ({
    id: String(row.id),
    role: String(row.role) === "assistant" ? "assistant" : "user",
    content: asString(row.content) ?? "",
    payload: parseJson<MessagePayload | null>(row.payload, null),
  }));
}

export interface AttemptCompletion {
  score: number;
  stars: number;
  passed: boolean;
  xpValue: number;
  result: unknown;
}

/**
 * Saves a new state and its messages if nobody changed the attempt since `expectedRev` was read. With
 * `completion` it also finishes the attempt and claims its XP in the same transaction: the attempt is
 * paid `max(0, xp_value − best xp_value already paid for this mission)` (see `missionPayout`), exactly
 * once. Returns null when the attempt moved on (another tab), else the XP awarded (0 when not finished).
 */
export async function saveAttemptState(params: {
  userId: string;
  attemptId: string;
  sessionId: string;
  expectedRev: number;
  state: unknown;
  messages: NewMessage[];
  completion?: AttemptCompletion | null;
  now?: Date;
}): Promise<{ xpAwarded: number } | null> {
  await ensureMissionTables();
  const timestamp = nowIso(params.now);
  const turnToken = createId();
  const completion = params.completion ?? null;

  const statements: InStatement[] = [
    completion
      ? {
          sql: `UPDATE mission_attempts SET state = ?, rev = rev + 1, turn_token = ?, updated_at = ?,
              status = 'completed', score = ?, stars = ?, passed = ?, xp_value = ?, result = ?, completed_at = ?
            WHERE id = ? AND user_id = ? AND rev = ? AND status = 'active'`,
          args: [
            toJson(params.state),
            turnToken,
            timestamp,
            completion.score,
            completion.stars,
            completion.passed ? 1 : 0,
            completion.xpValue,
            toJson(completion.result),
            timestamp,
            params.attemptId,
            params.userId,
            params.expectedRev,
          ],
        }
      : {
          sql: `UPDATE mission_attempts SET state = ?, rev = rev + 1, turn_token = ?, updated_at = ?
            WHERE id = ? AND user_id = ? AND rev = ? AND status = 'active'`,
          args: [toJson(params.state), turnToken, timestamp, params.attemptId, params.userId, params.expectedRev],
        },
    ...params.messages.map((message, index) =>
      // Distinct timestamps keep the order stable when messages are listed by time.
      messageInsert({
        sessionId: params.sessionId,
        userId: params.userId,
        message,
        timestamp: nowIso(new Date(new Date(timestamp).getTime() + index)),
        attemptId: params.attemptId,
        turnToken,
      })
    ),
    {
      sql: `UPDATE chat_sessions SET updated_at = ? WHERE id = ? AND user_id = ?
        AND EXISTS (SELECT 1 FROM mission_attempts WHERE id = ? AND turn_token = ?)`,
      args: [timestamp, params.sessionId, params.userId, params.attemptId, turnToken],
    },
  ];

  if (completion) {
    statements.push({
      sql: `UPDATE mission_attempts SET paid_at = ?,
          xp_awarded = MAX(0, xp_value - COALESCE((
            SELECT MAX(other.xp_value) FROM mission_attempts AS other
            WHERE other.user_id = mission_attempts.user_id AND other.language = mission_attempts.language
              AND other.mission_id = mission_attempts.mission_id AND other.paid_at IS NOT NULL AND other.id != mission_attempts.id
          ), 0))
        WHERE id = ? AND turn_token = ? AND paid_at IS NULL`,
      args: [timestamp, params.attemptId, turnToken],
    });
  }
  statements.push({ sql: "SELECT xp_awarded FROM mission_attempts WHERE id = ? AND turn_token = ?", args: [params.attemptId, turnToken] });

  const results = await executeBatch(statements);
  if (results[0].rowsAffected === 0) return null;
  const selected = results[results.length - 1].rows[0] as DbRow | undefined;
  return { xpAwarded: completion ? asNumber(selected?.xp_awarded, 0) : 0 };
}

export interface MissionStatsRow {
  missionId: string;
  bestStars: number;
  bestScore: number | null;
  passed: boolean;
  activeAttemptId: string | null;
}

/** Best result and running attempt per mission for one learner and language. */
export async function listMissionStats(userId: string, language: string): Promise<Map<string, MissionStatsRow>> {
  await ensureMissionTables();
  const rows = await getRows(
    `SELECT mission_id,
        MAX(CASE WHEN status = 'completed' AND passed = 1 THEN stars ELSE 0 END) AS best_stars,
        MAX(CASE WHEN status = 'completed' THEN score END) AS best_score,
        MAX(CASE WHEN status = 'completed' THEN passed ELSE 0 END) AS passed,
        (SELECT id FROM mission_attempts AS active WHERE active.user_id = mission_attempts.user_id AND active.language = mission_attempts.language
          AND active.mission_id = mission_attempts.mission_id AND active.status = 'active' ORDER BY active.created_at DESC LIMIT 1) AS active_id
      FROM mission_attempts WHERE user_id = ? AND language = ? GROUP BY mission_id`,
    [userId, language]
  );
  const stats = new Map<string, MissionStatsRow>();
  for (const row of rows) {
    stats.set(String(row.mission_id), {
      missionId: String(row.mission_id),
      bestStars: asNumber(row.best_stars, 0),
      bestScore: row.best_score === null || row.best_score === undefined ? null : asNumber(row.best_score),
      passed: asNumber(row.passed, 0) === 1,
      activeAttemptId: asString(row.active_id),
    });
  }
  return stats;
}
