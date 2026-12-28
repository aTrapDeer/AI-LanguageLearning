import type { InStatement } from "@libsql/client";
import { normalizeVocabularyKey } from "../exercise-text";
import type { EvidenceDraft, WordChangeSummary } from "../knowledge/evidence";
import { lemmaKey } from "../knowledge/lemma";
import {
  applyEvidenceEvents,
  classifyChange,
  FRESH_INTERVAL_MULTIPLIER,
  KNOWN_FRESH_DAYS,
  knowledgeStatus,
  practicePriority,
  type EvidenceEvent,
} from "../knowledge/rules";
import type { CheckWordInput } from "../lesson/types";
import { INITIAL_SRS_STATE, isDue, scheduleReview, type ReviewGrade } from "../srs";
import { asNumber, createId, executeBatch, getFirstRow, getRows, nowIso } from "./client";
import { evidenceColumns, mapVocabularyItem, type VocabularySource, type VocabularyItem } from "./vocabulary";

/**
 * Word knowledge in the `learning` table: crediting answers to words (server-side, from re-graded
 * results only), counting statuses and choosing words to check or practise. Server-only.
 */

function placeholders(count: number) {
  return Array.from({ length: count }, () => "?").join(", ");
}

/** SQL for "a known word's latest recall is recent enough"; mirrors isFresh() in knowledge/rules.ts. */
export function freshSql(nowParam = "?") {
  return `(last_recall_at IS NOT NULL AND julianday(${nowParam}) - julianday(last_recall_at) <= MAX(${KNOWN_FRESH_DAYS}, interval_days * ${FRESH_INTERVAL_MULTIPLIER}))`;
}

/**
 * Applies answers to the learner's words: each draft is matched to a row (by id, by dictionary form, or
 * by an untagged token against words the learner already has), words met for the first time are added
 * as context-only words, and each row's counters and status are updated in one transaction. Solo checks
 * (`scheduled`) bring a context-only word into the review deck and move the review schedule (an early
 * correct answer leaves a not-yet-due schedule alone; a miss always brings the word back soon).
 * Returns how each touched word changed.
 */
export async function recordEvidence(params: {
  userId: string;
  language: string;
  drafts: EvidenceDraft[];
  source: VocabularySource;
  now?: Date;
}): Promise<WordChangeSummary[]> {
  const { userId, language } = params;
  const now = params.now ?? new Date();
  const timestamp = nowIso(now);
  const drafts = params.drafts.slice(0, 400);
  if (drafts.length === 0) return [];

  const keyOf = (draft: EvidenceDraft): string | null =>
    draft.target.by === "lemma" ? lemmaKey(draft.target.lemma, language) || null : draft.target.by === "token" ? lemmaKey(draft.target.token, language) || null : null;
  const ids = Array.from(new Set(drafts.flatMap((draft) => (draft.target.by === "id" ? [draft.target.vocabId] : []))));
  const keys = Array.from(new Set(drafts.map(keyOf).filter((key): key is string => Boolean(key))));

  const load = async () => {
    const clauses: string[] = [];
    const args: Array<string | number> = [userId, language];
    if (ids.length > 0) {
      clauses.push(`id IN (${placeholders(ids.length)})`);
      args.push(...ids);
    }
    if (keys.length > 0) {
      clauses.push(`lemma_key IN (${placeholders(keys.length)})`);
      args.push(...keys);
    }
    if (clauses.length === 0) return [];
    // Deck words first, so a dictionary form shared by two rows credits the one being learned.
    const rows = await getRows(
      `SELECT * FROM learning WHERE user_id = ? AND language = ? AND (${clauses.join(" OR ")}) ORDER BY in_deck DESC, created_at ASC`,
      args
    );
    return rows;
  };

  let rows = await load();
  const byKey = () => {
    const map = new Map<string, string>();
    for (const row of rows) if (row.lemma_key && !map.has(String(row.lemma_key))) map.set(String(row.lemma_key), String(row.id));
    return map;
  };

  // Words met for the first time become context-only rows with the tag's gloss.
  let keyToId = byKey();
  const inserts: InStatement[] = [];
  const planned = new Set<string>();
  for (const draft of drafts) {
    const key = keyOf(draft);
    if (draft.target.by !== "lemma" || draft.target.create === false || !key || keyToId.has(key) || planned.has(key)) continue;
    const word = draft.target.lemma.trim();
    const translation = draft.target.gloss.trim();
    const normalized = normalizeVocabularyKey(word);
    if (!word || !translation || !normalized) continue;
    planned.add(key);
    inserts.push({
      sql: `INSERT INTO learning (
          id, user_id, language, word, normalized_word, translation, difficulty, last_recalled, next_review,
          success_count, failure_count, tags, interval_days, ease, repetitions, lapses, source, romanization,
          part_of_speech, lemma_key, in_deck, knowledge, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 0, 0, '[]', 0, 2.5, 0, 0, ?, ?, ?, ?, 0, 'unverified', ?, ?)
        ON CONFLICT(user_id, language, normalized_word) DO NOTHING`,
      args: [
        createId(),
        userId,
        language,
        word,
        normalized,
        translation,
        timestamp,
        timestamp,
        params.source,
        draft.target.romanization?.trim() || null,
        draft.target.partOfSpeech?.trim() || null,
        key,
        timestamp,
        timestamp,
      ],
    });
  }
  if (inserts.length > 0) {
    await executeBatch(inserts);
    rows = await load();
    keyToId = byKey();
  }

  const rowsById = new Map(rows.map((row) => [String(row.id), row]));
  const events = new Map<string, Array<EvidenceEvent & { scheduled: boolean }>>();
  for (const draft of drafts) {
    const key = keyOf(draft);
    const id = draft.target.by === "id" ? draft.target.vocabId : key ? keyToId.get(key) : undefined;
    if (!id || !rowsById.has(id)) continue;
    const list = events.get(id) ?? [];
    list.push({ tier: draft.tier, correct: draft.correct, scheduled: Boolean(draft.scheduled) });
    events.set(id, list);
  }

  const updates: InStatement[] = [];
  const changes: WordChangeSummary[] = [];
  for (const [id, list] of events) {
    const row = rowsById.get(id)!;
    const item = mapVocabularyItem(row);
    const before = knowledgeStatus(item.evidence, now, item.intervalDays);
    const evidence = applyEvidenceEvents(item.evidence, list, now);

    const scheduled = list.filter((event) => event.scheduled);
    let schedule: { intervalDays: number; ease: number; repetitions: number; lapses: number; nextReview: Date } | null = null;
    let grade: ReviewGrade | null = null;
    if (scheduled.length > 0) {
      grade = scheduled.some((event) => !event.correct) ? "again" : "good";
      if (!item.inDeck) schedule = scheduleReview(INITIAL_SRS_STATE, grade, now);
      else if (grade === "again" || isDue(item.nextReview, now)) schedule = scheduleReview(item, grade, now);
    }

    const columns = evidenceColumns(evidence);
    const sets = Object.keys(columns).map((column) => `${column} = ?`);
    const args: Array<string | number | null> = Object.values(columns);
    if (schedule && grade) {
      sets.push(
        "in_deck = 1",
        "interval_days = ?",
        "ease = ?",
        "repetitions = ?",
        "lapses = ?",
        "next_review = ?",
        "success_count = success_count + ?",
        "failure_count = failure_count + ?",
        "last_recalled = ?",
        "last_reviewed_at = ?"
      );
      args.push(
        schedule.intervalDays,
        schedule.ease,
        schedule.repetitions,
        schedule.lapses,
        nowIso(schedule.nextReview),
        grade === "again" ? 0 : 1,
        grade === "again" ? 1 : 0,
        timestamp,
        timestamp
      );
    }
    sets.push("updated_at = ?");
    args.push(timestamp, id, userId);
    updates.push({ sql: `UPDATE learning SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`, args });
    for (const event of list) {
      if (event.tier === "context") continue;
      updates.push({
        sql: "INSERT INTO word_events (id, user_id, word_id, tier, correct, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        args: [createId(), userId, id, event.tier, event.correct ? 1 : 0, params.source, timestamp],
      });
    }

    const after = knowledgeStatus(evidence, now, schedule ? schedule.intervalDays : item.intervalDays);
    changes.push({
      id,
      word: item.word,
      translation: item.translation,
      romanization: item.romanization,
      before,
      after,
      // A word added by this same session is new, not verified: it can only be strengthened or need work.
      change: classifyChange({ before: String(row.created_at) === timestamp && before === "unverified" ? "learning" : before, after, events: list }),
    });
  }

  if (updates.length > 0) await executeBatch(updates);
  return changes;
}

export interface KnowledgeCounts {
  total: number;
  known: number;
  learning: number;
  unverified: number;
  /** Unverified words, words with an unresolved miss, and known words that have faded. */
  needsWork: number;
}

/** Status counts in SQL; the CASE expressions mirror knowledgeStatus() and needsWork(). */
export async function countKnowledge(userId: string, language: string, now: Date = new Date()): Promise<KnowledgeCounts> {
  const at = nowIso(now);
  const fresh = freshSql();
  const openMiss = "(last_miss_at IS NOT NULL AND (last_recall_at IS NULL OR last_miss_at >= last_recall_at))";
  const row = await getFirstRow(
    `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN knowledge = 'known' AND ${fresh} THEN 1 ELSE 0 END) AS known,
        SUM(CASE WHEN knowledge = 'unverified' THEN 1 ELSE 0 END) AS unverified,
        SUM(CASE WHEN knowledge = 'unverified' OR (knowledge = 'learning' AND ${openMiss}) OR (knowledge = 'known' AND NOT ${fresh}) THEN 1 ELSE 0 END) AS needs_work
      FROM learning WHERE user_id = ? AND language = ?`,
    [at, at, userId, language]
  );
  const total = asNumber(row?.total, 0);
  const known = asNumber(row?.known, 0);
  const unverified = asNumber(row?.unverified, 0);
  return { total, known, unverified, learning: Math.max(0, total - known - unverified), needsWork: asNumber(row?.needs_work, 0) };
}

/**
 * Words to check or practise, most in need first (see practicePriority): unverified, then open misses,
 * then faded known words, then learning words furthest from known. Known, fresh words are left out.
 */
export async function listPracticeCandidates(params: {
  userId: string;
  language: string;
  limit?: number;
  excludeIds?: string[];
  excludeKeys?: string[];
  now?: Date;
}): Promise<VocabularyItem[]> {
  const now = params.now ?? new Date();
  const rows = await getRows(
    `SELECT * FROM learning WHERE user_id = ? AND language = ? AND (knowledge IS NULL OR knowledge != 'known' OR NOT ${freshSql()})
      ORDER BY COALESCE(last_seen_at, updated_at) DESC LIMIT 400`,
    [params.userId, params.language, nowIso(now)]
  );
  const excludeIds = new Set(params.excludeIds ?? []);
  const excludeKeys = new Set(params.excludeKeys ?? []);
  return rows
    .map(mapVocabularyItem)
    .filter((item) => !excludeIds.has(item.id) && !(item.lemmaKey && excludeKeys.has(item.lemmaKey)) && item.translation.trim())
    .map((item) => ({ item, priority: practicePriority(item.evidence, now, item.intervalDays, item.lapses) }))
    .filter((entry) => entry.priority > 0)
    .sort((a, b) => b.priority - a.priority)
    .slice(0, Math.max(1, Math.min(100, params.limit ?? 20)))
    .map((entry) => entry.item);
}

/** Known words to lean on (scaffolding in practice sentences, distractors in checks). */
export async function listKnownVocabulary(userId: string, language: string, limit = 60, now: Date = new Date()): Promise<VocabularyItem[]> {
  const rows = await getRows(
    `SELECT * FROM learning WHERE user_id = ? AND language = ? AND knowledge = 'known' AND ${freshSql()}
      ORDER BY last_recall_at DESC LIMIT ?`,
    [userId, language, nowIso(now), Math.max(1, Math.min(300, limit))]
  );
  return rows.map(mapVocabularyItem);
}

/** Any of the learner's words, for multiple-choice distractors. */
export async function listDistractorVocabulary(userId: string, language: string, limit = 80): Promise<VocabularyItem[]> {
  const rows = await getRows(
    "SELECT * FROM learning WHERE user_id = ? AND language = ? AND translation != '' ORDER BY updated_at DESC LIMIT ?",
    [userId, language, Math.max(1, Math.min(300, limit))]
  );
  return rows.map(mapVocabularyItem);
}

/** Words by dictionary-form key, for scoring sentences against what the learner knows. */
export async function listVocabularyByLemmaKeys(userId: string, language: string, keys: string[]): Promise<VocabularyItem[]> {
  const unique = Array.from(new Set(keys.filter(Boolean))).slice(0, 500);
  if (unique.length === 0) return [];
  const rows = await getRows(
    `SELECT * FROM learning WHERE user_id = ? AND language = ? AND lemma_key IN (${placeholders(unique.length)})`,
    [userId, language, ...unique]
  );
  return rows.map(mapVocabularyItem);
}

export function toCheckWord(item: VocabularyItem): CheckWordInput {
  return {
    id: item.id,
    word: item.word,
    translation: item.translation,
    romanization: item.romanization,
    partOfSpeech: item.partOfSpeech,
    recognized: item.evidence.recognitionCorrect > 0 || item.evidence.recallCorrect > 0,
  };
}
