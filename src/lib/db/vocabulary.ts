import type { InStatement } from "@libsql/client";
import { normalizeVocabularyKey } from "../exercise-text";
import { lemmaKey } from "../knowledge/lemma";
import { EMPTY_EVIDENCE, evidenceStatus, knowledgeStatus, sanitizeEvidence, type KnowledgeStatus, type WordEvidence } from "../knowledge/rules";
import {
  getMaturity,
  MATURE_INTERVAL_DAYS,
  scheduleReview,
  YOUNG_INTERVAL_DAYS,
  type Maturity,
  type ReviewGrade,
} from "../srs";
import {
  asNumber,
  asRequiredString,
  asString,
  createId,
  execute,
  executeBatch,
  getFirstRow,
  getRows,
  nowIso,
  parseStringArray,
  type DbRow,
} from "./client";

/** Vocabulary items live in the `learning` table (one row per user, language and normalised word). */

export const VOCABULARY_SOURCES = ["journey", "chat", "flashcards", "manual", "practice", "placement"] as const;
export type VocabularySource = (typeof VOCABULARY_SOURCES)[number];

export interface VocabularyItem {
  id: string;
  userId: string;
  language: string;
  word: string;
  normalizedWord: string | null;
  translation: string;
  romanization: string | null;
  exampleSentence: string | null;
  exampleTranslation: string | null;
  source: VocabularySource;
  unitId: string | null;
  /** Concept key of the word's picture (see concept_images), when it has one. */
  imageKey: string | null;
  notes: string | null;
  tags: string[];
  intervalDays: number;
  ease: number;
  repetitions: number;
  lapses: number;
  successCount: number;
  failureCount: number;
  /** ISO timestamp. */
  nextReview: string;
  lastReviewedAt: string | null;
  maturity: Maturity;
  /** False for words met only inside sentences: tracked, but not review cards (yet). */
  inDeck: boolean;
  lemmaKey: string | null;
  partOfSpeech: string | null;
  evidence: WordEvidence;
  /** What the learner can be said to know, with fading applied (see knowledge/rules.ts). */
  knowledge: KnowledgeStatus;
  /** When the learner starred the word to focus on it (ISO), or null. */
  focusedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VocabularyInput {
  word: string;
  translation: string;
  romanization?: string | null;
  exampleSentence?: string | null;
  exampleTranslation?: string | null;
  notes?: string | null;
  tags?: string[];
  unitId?: string | null;
  /** Concept key of the word's picture. */
  imageKey?: string | null;
  partOfSpeech?: string | null;
}

export interface UpsertVocabularyInput {
  userId: string;
  language: string;
  source: VocabularySource;
  items: VocabularyInput[];
  now?: Date;
  /** When new words first become due. Defaults to `now` (immediately reviewable). */
  firstReviewAt?: Date;
}

export interface UpsertVocabularyResult {
  /** Every item from the input (new and pre-existing), in input order, de-duplicated. */
  items: VocabularyItem[];
  insertedCount: number;
  existingCount: number;
}

export interface VocabularyCounts {
  total: number;
  new: number;
  learning: number;
  young: number;
  mature: number;
}

function toSource(value: unknown): VocabularySource {
  return (VOCABULARY_SOURCES as readonly string[]).includes(String(value)) ? (value as VocabularySource) : "manual";
}

function cleanOptional(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function mapEvidence(row: DbRow): WordEvidence {
  return sanitizeEvidence({
    contextCorrect: asNumber(row.context_correct, 0),
    contextWrong: asNumber(row.context_wrong, 0),
    recognitionCorrect: asNumber(row.recognition_correct, 0),
    recognitionWrong: asNumber(row.recognition_wrong, 0),
    recallCorrect: asNumber(row.recall_correct, 0),
    recallWrong: asNumber(row.recall_wrong, 0),
    strongDays: asNumber(row.strong_days, 0),
    strongAt: asString(row.strong_at),
    lastRecallAt: asString(row.last_recall_at),
    lastMissAt: asString(row.last_miss_at),
    lastSeenAt: asString(row.last_seen_at),
  });
}

/** Column values for a word's evidence (and its stored, unfaded status). */
export function evidenceColumns(evidence: WordEvidence) {
  return {
    context_correct: evidence.contextCorrect,
    context_wrong: evidence.contextWrong,
    recognition_correct: evidence.recognitionCorrect,
    recognition_wrong: evidence.recognitionWrong,
    recall_correct: evidence.recallCorrect,
    recall_wrong: evidence.recallWrong,
    strong_days: evidence.strongDays,
    strong_at: evidence.strongAt,
    last_recall_at: evidence.lastRecallAt,
    last_miss_at: evidence.lastMissAt,
    last_seen_at: evidence.lastSeenAt,
    knowledge: evidenceStatus(evidence),
  };
}

export function mapVocabularyItem(row: DbRow): VocabularyItem {
  const now = new Date();
  const successCount = asNumber(row.success_count, 0);
  const failureCount = asNumber(row.failure_count, 0);
  const intervalDays = asNumber(row.interval_days, 0);
  const evidence = mapEvidence(row);

  return {
    id: asRequiredString(row.id, "learning.id"),
    userId: asRequiredString(row.user_id, "learning.user_id"),
    language: asRequiredString(row.language, "learning.language"),
    word: asRequiredString(row.word, "learning.word"),
    normalizedWord: asString(row.normalized_word),
    translation: asString(row.translation) ?? "",
    romanization: asString(row.romanization),
    exampleSentence: asString(row.example_sentence),
    exampleTranslation: asString(row.example_translation),
    source: toSource(row.source),
    unitId: asString(row.unit_id),
    imageKey: asString(row.image_key),
    notes: asString(row.notes),
    tags: parseStringArray(row.tags),
    intervalDays,
    ease: asNumber(row.ease, 2.5),
    repetitions: asNumber(row.repetitions, 0),
    lapses: asNumber(row.lapses, 0),
    successCount,
    failureCount,
    nextReview: asRequiredString(row.next_review, "learning.next_review"),
    lastReviewedAt: asString(row.last_reviewed_at),
    maturity: getMaturity({ intervalDays }, successCount + failureCount),
    inDeck: row.in_deck === undefined || row.in_deck === null ? true : asNumber(row.in_deck, 1) === 1,
    lemmaKey: asString(row.lemma_key),
    partOfSpeech: asString(row.part_of_speech),
    evidence,
    knowledge: knowledgeStatus(evidence, now, intervalDays),
    focusedAt: asString(row.focused_at),
    createdAt: asRequiredString(row.created_at, "learning.created_at"),
    updatedAt: asRequiredString(row.updated_at, "learning.updated_at"),
  };
}

function placeholders(count: number) {
  return Array.from({ length: count }, () => "?").join(", ");
}

/**
 * Adds words to a learner's vocabulary (a formal introduction: they become review cards). Words already
 * present (same normalised form) keep their review progress and translation; only empty optional fields
 * (romanization, example, unit, picture) are filled. A word the learner had only met inside sentences
 * (same normalised form, or the same dictionary form — "gato" for "o gato") joins the deck instead:
 * it takes the formal headword and meaning, becomes due as a new word would, and keeps its evidence.
 */
export async function upsertVocabulary(input: UpsertVocabularyInput): Promise<UpsertVocabularyResult> {
  const now = input.now ?? new Date();
  const timestamp = nowIso(now);
  const firstReview = nowIso(input.firstReviewAt ?? now);

  const seen = new Set<string>();
  const prepared: Array<{ key: string; item: VocabularyInput }> = [];
  for (const item of input.items) {
    const word = item.word?.trim();
    const translation = item.translation?.trim();
    if (!word || !translation) {
      continue;
    }

    const key = normalizeVocabularyKey(word);
    if (!key || seen.has(key)) {
      continue;
    }

    seen.add(key);
    prepared.push({ key, item: { ...item, word, translation } });
  }

  if (prepared.length === 0) {
    return { items: [], insertedCount: 0, existingCount: 0 };
  }

  const keys = prepared.map((entry) => entry.key);
  const lemmaKeys = prepared.map((entry) => lemmaKey(entry.item.word, input.language));
  const existingRows = await getRows(
    `SELECT id, normalized_word, lemma_key, in_deck FROM learning WHERE user_id = ? AND language = ?
      AND (normalized_word IN (${placeholders(keys.length)}) OR (in_deck = 0 AND lemma_key IN (${placeholders(lemmaKeys.length)})))`,
    [input.userId, input.language, ...keys, ...lemmaKeys]
  );
  const existingKeys = new Set(existingRows.map((row) => String(row.normalized_word)));
  const adoptable = new Map<string, string>();
  for (const row of existingRows) {
    if (asNumber(row.in_deck, 1) === 0 && row.lemma_key && !adoptable.has(String(row.lemma_key))) adoptable.set(String(row.lemma_key), String(row.id));
  }

  const adoptions: InStatement[] = [];
  // Adopted words count as inserted for the caller: they are new to the deck.
  const adoptedKeys = new Set<string>();
  prepared.forEach(({ key, item }, index) => {
    const rowId = adoptable.get(lemmaKeys[index]);
    if (existingKeys.has(key) || !rowId) return;
    existingKeys.add(key);
    adoptedKeys.add(key);
    adoptable.delete(lemmaKeys[index]);
    adoptions.push({
      sql: `UPDATE learning SET word = ?, normalized_word = ?, translation = ?, in_deck = 1, next_review = ?, source = ?,
          romanization = COALESCE(romanization, ?), example_sentence = COALESCE(example_sentence, ?),
          example_translation = COALESCE(example_translation, ?), unit_id = COALESCE(unit_id, ?), image_key = COALESCE(image_key, ?),
          part_of_speech = COALESCE(?, part_of_speech), updated_at = ?
        WHERE id = ? AND in_deck = 0`,
      args: [
        item.word,
        key,
        item.translation,
        firstReview,
        input.source,
        cleanOptional(item.romanization),
        cleanOptional(item.exampleSentence),
        cleanOptional(item.exampleTranslation),
        cleanOptional(item.unitId),
        cleanOptional(item.imageKey),
        cleanOptional(item.partOfSpeech),
        timestamp,
        rowId,
      ],
    });
  });

  const statements: InStatement[] = prepared.map(({ key, item }, index) => ({
    sql: `INSERT INTO learning (
        id, user_id, language, word, normalized_word, translation, difficulty, last_recalled, next_review,
        success_count, failure_count, notes, tags, interval_days, ease, repetitions, lapses, source, unit_id,
        romanization, example_sentence, example_translation, image_key, created_at, updated_at,
        in_deck, lemma_key, part_of_speech, knowledge
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 0, 0, ?, ?, 0, 2.5, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
      ON CONFLICT(user_id, language, normalized_word) DO UPDATE SET
        translation = CASE WHEN learning.in_deck = 0 THEN excluded.translation ELSE learning.translation END,
        next_review = CASE WHEN learning.in_deck = 0 THEN excluded.next_review ELSE learning.next_review END,
        in_deck = 1,
        part_of_speech = COALESCE(learning.part_of_speech, excluded.part_of_speech),
        romanization = COALESCE(learning.romanization, excluded.romanization),
        example_sentence = COALESCE(learning.example_sentence, excluded.example_sentence),
        example_translation = COALESCE(learning.example_translation, excluded.example_translation),
        unit_id = COALESCE(learning.unit_id, excluded.unit_id),
        image_key = COALESCE(learning.image_key, excluded.image_key),
        notes = COALESCE(learning.notes, excluded.notes)`,
    args: [
      createId(),
      input.userId,
      input.language,
      item.word,
      key,
      item.translation,
      timestamp,
      firstReview,
      cleanOptional(item.notes),
      JSON.stringify(item.tags ?? []),
      input.source,
      cleanOptional(item.unitId),
      cleanOptional(item.romanization),
      cleanOptional(item.exampleSentence),
      cleanOptional(item.exampleTranslation),
      cleanOptional(item.imageKey),
      timestamp,
      timestamp,
      lemmaKeys[index],
      cleanOptional(item.partOfSpeech),
      evidenceStatus(EMPTY_EVIDENCE),
    ],
  }));

  await executeBatch([...adoptions, ...statements]);

  const rows = await getRows(
    `SELECT * FROM learning WHERE user_id = ? AND language = ? AND normalized_word IN (${placeholders(keys.length)})`,
    [input.userId, input.language, ...keys]
  );
  const byKey = new Map(rows.map((row) => [String(row.normalized_word), mapVocabularyItem(row)]));
  const items = keys.map((key) => byKey.get(key)).filter((item): item is VocabularyItem => Boolean(item));

  const isNew = (key: string) => !existingKeys.has(key) || adoptedKeys.has(key);
  return {
    items,
    insertedCount: keys.filter(isNew).length,
    existingCount: keys.filter((key) => !isNew(key)).length,
  };
}

export async function getVocabularyItem(userId: string, itemId: string): Promise<VocabularyItem | null> {
  const row = await getFirstRow("SELECT * FROM learning WHERE id = ? AND user_id = ? LIMIT 1", [itemId, userId]);
  return row ? mapVocabularyItem(row) : null;
}

/** Items whose next review is at or before `now`, most overdue first. Includes never-reviewed words. */
export async function listDueVocabulary(params: {
  userId: string;
  language: string;
  limit?: number;
  now?: Date;
}): Promise<VocabularyItem[]> {
  const rows = await getRows(
    `SELECT * FROM learning
      WHERE user_id = ? AND language = ? AND in_deck = 1 AND next_review <= ?
      ORDER BY next_review ASC, created_at ASC
      LIMIT ?`,
    [params.userId, params.language, nowIso(params.now), Math.max(1, Math.min(200, params.limit ?? 20))]
  );

  return rows.map(mapVocabularyItem);
}

export async function countDueVocabulary(userId: string, language: string, now: Date = new Date()): Promise<number> {
  const row = await getFirstRow(
    "SELECT COUNT(*) AS count FROM learning WHERE user_id = ? AND language = ? AND in_deck = 1 AND next_review <= ?",
    [userId, language, nowIso(now)]
  );

  return asNumber(row?.count, 0);
}

/**
 * Applies a review grade with the SM-2 scheduler and returns the updated item,
 * or null if the item does not exist or belongs to someone else.
 */
export async function applyReviewGrade(params: {
  userId: string;
  itemId: string;
  grade: ReviewGrade;
  now?: Date;
}): Promise<VocabularyItem | null> {
  const now = params.now ?? new Date();
  const item = await getVocabularyItem(params.userId, params.itemId);
  if (!item) {
    return null;
  }

  const next = scheduleReview(item, params.grade, now);
  const correct = params.grade !== "again";
  const timestamp = nowIso(now);

  await execute(
    `UPDATE learning SET
        interval_days = ?, ease = ?, repetitions = ?, lapses = ?, next_review = ?,
        success_count = success_count + ?, failure_count = failure_count + ?,
        last_recalled = ?, last_reviewed_at = ?, updated_at = ?
      WHERE id = ? AND user_id = ?`,
    [
      next.intervalDays,
      next.ease,
      next.repetitions,
      next.lapses,
      nowIso(next.nextReview),
      correct ? 1 : 0,
      correct ? 0 : 1,
      timestamp,
      timestamp,
      timestamp,
      params.itemId,
      params.userId,
    ]
  );

  return getVocabularyItem(params.userId, params.itemId);
}

export async function listRecentVocabulary(userId: string, language: string, limit = 20): Promise<VocabularyItem[]> {
  const rows = await getRows(
    "SELECT * FROM learning WHERE user_id = ? AND language = ? AND in_deck = 1 ORDER BY created_at DESC LIMIT ?",
    [userId, language, Math.max(1, Math.min(200, limit))]
  );

  return rows.map(mapVocabularyItem);
}

/** Reviewed words the learner struggles with most (most lapses, lowest ease, most failures). */
export async function listWeakestVocabulary(userId: string, language: string, limit = 10): Promise<VocabularyItem[]> {
  const rows = await getRows(
    `SELECT * FROM learning
      WHERE user_id = ? AND language = ? AND (success_count + failure_count) > 0
      ORDER BY lapses DESC, ease ASC, failure_count DESC, next_review ASC
      LIMIT ?`,
    [userId, language, Math.max(1, Math.min(200, limit))]
  );

  return rows.map(mapVocabularyItem);
}

/** Plain list of the learner's words (most recently touched first), for prompts to reuse or avoid. */
export async function listKnownWords(userId: string, language: string, limit = 300): Promise<string[]> {
  const rows = await getRows(
    "SELECT word FROM learning WHERE user_id = ? AND language = ? AND in_deck = 1 ORDER BY updated_at DESC LIMIT ?",
    [userId, language, Math.max(1, Math.min(2000, limit))]
  );

  return rows.map((row) => String(row.word));
}

export async function countVocabularyByMaturity(userId: string, language: string): Promise<VocabularyCounts> {
  const row = await getFirstRow(
    `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN (success_count + failure_count) = 0 THEN 1 ELSE 0 END) AS new_count,
        SUM(CASE WHEN (success_count + failure_count) > 0 AND interval_days < ? THEN 1 ELSE 0 END) AS learning_count,
        SUM(CASE WHEN (success_count + failure_count) > 0 AND interval_days >= ? AND interval_days < ? THEN 1 ELSE 0 END) AS young_count,
        SUM(CASE WHEN (success_count + failure_count) > 0 AND interval_days >= ? THEN 1 ELSE 0 END) AS mature_count
      FROM learning WHERE user_id = ? AND language = ? AND in_deck = 1`,
    [YOUNG_INTERVAL_DAYS, YOUNG_INTERVAL_DAYS, MATURE_INTERVAL_DAYS, MATURE_INTERVAL_DAYS, userId, language]
  );

  return {
    total: asNumber(row?.total, 0),
    new: asNumber(row?.new_count, 0),
    learning: asNumber(row?.learning_count, 0),
    young: asNumber(row?.young_count, 0),
    mature: asNumber(row?.mature_count, 0),
  };
}
