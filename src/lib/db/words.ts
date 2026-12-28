import type { EvidenceTier } from "../knowledge/rules";
import { asNumber, execute, getFirstRow, getRows, nowIso } from "./client";
import { mapVocabularyItem, type VocabularyItem } from "./vocabulary";

/** Starred words and per-word answer history, for the word trainer and "My words". Server-only. */

function placeholders(count: number) {
  return Array.from({ length: count }, () => "?").join(", ");
}

/** Stars or unstars one of the learner's words. Returns null when it does not exist or is not theirs. */
export async function setWordFocus(params: { userId: string; wordId: string; focused: boolean; now?: Date }): Promise<VocabularyItem | null> {
  await execute("UPDATE learning SET focused_at = CASE WHEN ? = 1 THEN COALESCE(focused_at, ?) ELSE NULL END WHERE id = ? AND user_id = ?", [
    params.focused ? 1 : 0,
    nowIso(params.now),
    params.wordId,
    params.userId,
  ]);
  const row = await getFirstRow("SELECT * FROM learning WHERE id = ? AND user_id = ? LIMIT 1", [params.wordId, params.userId]);
  return row ? mapVocabularyItem(row) : null;
}

export async function listFocusWords(userId: string, language: string, limit = 200): Promise<VocabularyItem[]> {
  const rows = await getRows(
    "SELECT * FROM learning WHERE user_id = ? AND language = ? AND focused_at IS NOT NULL AND translation != '' ORDER BY focused_at DESC LIMIT ?",
    [userId, language, Math.max(1, Math.min(500, limit))]
  );
  return rows.map(mapVocabularyItem);
}

export async function countFocusWords(userId: string, language: string): Promise<number> {
  const row = await getFirstRow("SELECT COUNT(*) AS n FROM learning WHERE user_id = ? AND language = ? AND focused_at IS NOT NULL", [userId, language]);
  return asNumber(row?.n, 0);
}

/** The learner's words with these ids, in the order given; unknown ids are left out. */
export async function listWordsByIds(userId: string, language: string, ids: string[]): Promise<VocabularyItem[]> {
  const unique = Array.from(new Set(ids.filter(Boolean))).slice(0, 100);
  if (unique.length === 0) return [];
  const rows = await getRows(`SELECT * FROM learning WHERE user_id = ? AND language = ? AND id IN (${placeholders(unique.length)})`, [userId, language, ...unique]);
  const byId = new Map(rows.map((row) => [String(row.id), mapVocabularyItem(row)]));
  return unique.flatMap((id) => byId.get(id) ?? []);
}

/** The deck words that lessons of these units taught the learner. */
export async function listWordsForUnits(userId: string, language: string, unitIds: string[]): Promise<VocabularyItem[]> {
  if (unitIds.length === 0) return [];
  const rows = await getRows(
    `SELECT * FROM learning WHERE user_id = ? AND language = ? AND in_deck = 1 AND translation != '' AND unit_id IN (${placeholders(unitIds.length)})
      ORDER BY created_at ASC, id ASC LIMIT 500`,
    [userId, language, ...unitIds]
  );
  return rows.map(mapVocabularyItem);
}

export interface WordEvent {
  tier: Exclude<EvidenceTier, "context">;
  correct: boolean;
  /** Where it was answered (a VocabularySource). */
  source: string;
  /** ISO timestamp. */
  at: string;
}

/** A word's answers on its own, newest first. */
export async function listWordEvents(userId: string, wordId: string, limit = 20): Promise<WordEvent[]> {
  const rows = await getRows("SELECT tier, correct, source, created_at FROM word_events WHERE user_id = ? AND word_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?", [
    userId,
    wordId,
    Math.max(1, Math.min(100, limit)),
  ]);
  return rows.map((row) => ({
    tier: row.tier === "recall" ? "recall" : "recognition",
    correct: asNumber(row.correct, 0) === 1,
    source: String(row.source),
    at: String(row.created_at),
  }));
}

/** Best finished score (whole percent) per checkpoint. */
export async function getCheckpointBests(userId: string, language: string): Promise<Map<string, number>> {
  const rows = await getRows(
    `SELECT checkpoint_id, MAX(correct_count * 100.0 / total_count) AS best FROM practice_sessions
      WHERE user_id = ? AND language = ? AND mode = 'checkpoint' AND status = 'completed' AND checkpoint_id IS NOT NULL AND total_count > 0
      GROUP BY checkpoint_id`,
    [userId, language]
  );
  return new Map(rows.map((row) => [String(row.checkpoint_id), Math.floor(asNumber(row.best, 0))]));
}
