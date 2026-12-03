import { createClient, type Client } from "@libsql/client";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { knowledgeStatus, needsWork } from "../../knowledge/rules";
import { migrateSchema } from "../schema";

/**
 * Word knowledge against a real SQLite file that starts from the schema as it was before knowledge
 * tracking, with real-looking rows: the migration gives existing words a status from their review
 * history, context-only words never become due cards, solo checks bring them into the deck, and the SQL
 * counts agree with the pure rules.
 */

type Db = typeof import("../../database");

let dir: string;
let raw: Client;
let db: Db;

const T = "2026-08-01T00:00:00.000Z";
const NOW = new Date("2026-11-01T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const NEW_LEARNING_COLUMNS = [
  "in_deck",
  "lemma_key",
  "part_of_speech",
  "knowledge",
  "context_correct",
  "context_wrong",
  "recognition_correct",
  "recognition_wrong",
  "recall_correct",
  "recall_wrong",
  "strong_days",
  "strong_at",
  "last_recall_at",
  "last_miss_at",
  "last_seen_at",
];

/** The schema exactly as production has it now: today's migration minus everything this change adds. */
async function createPreviousDatabase(url: string) {
  const client = createClient({ url, intMode: "number" });
  await migrateSchema(client);
  await client.batch(
    [
      "DROP INDEX idx_learning_lemma",
      "DROP INDEX idx_practice_sessions_user",
      "DROP INDEX idx_practice_sentences_language",
      "DROP TABLE practice_sessions",
      "DROP TABLE practice_sentences",
      "DROP TABLE practice_generations",
      "ALTER TABLE daily_activity DROP COLUMN practice_sessions",
      ...NEW_LEARNING_COLUMNS.map((column) => `ALTER TABLE learning DROP COLUMN ${column}`),
    ],
    "write"
  );
  const word = (id: string, values: { word: string; source: string; interval?: number; success?: number; failure?: number; lapses?: number; reviewed?: string | null }) => ({
    sql: `INSERT INTO learning (id, user_id, language, word, normalized_word, translation, last_recalled, next_review, success_count, failure_count,
        interval_days, repetitions, lapses, source, last_reviewed_at, created_at, updated_at)
      VALUES (?, 'u-old', 'de', ?, lower(?), 'meaning', '${T}', '${T}', ?, ?, ?, ?, ?, ?, ?, '${T}', '${T}')`,
    args: [id, values.word, values.word, values.success ?? 0, values.failure ?? 0, values.interval ?? 0, values.success ?? 0, values.lapses ?? 0, values.source, values.reviewed ?? null],
  });
  await client.batch(
    [
      `INSERT INTO users (id, email, active_language, learning_languages, account_setup, created_at, updated_at)
        VALUES ('u-old', 'old@example.com', 'de', '["de"]', 1, '${T}', '${T}')`,
      `INSERT INTO progress (id, user_id, language, level, xp, created_at, updated_at) VALUES ('p-old', 'u-old', 'de', 2, 340, '${T}', '${T}')`,
      // Reviewed to a mature interval recently: known.
      word("w-mature", { word: "der Hund", source: "journey", interval: 30, success: 5, reviewed: "2026-10-20T00:00:00.000Z" }),
      // Young interval: one spaced recall, still learning.
      word("w-young", { word: "die Katze", source: "journey", interval: 8, success: 3, reviewed: "2026-10-25T00:00:00.000Z" }),
      // Lapsed and being relearned: an open miss.
      word("w-lapsed", { word: "das Haus", source: "flashcards", interval: 0, success: 2, failure: 1, lapses: 1, reviewed: "2026-10-30T00:00:00.000Z" }),
      // A lesson word never reviewed: it went through the lesson's recognition exercises.
      word("w-lesson", { word: "Danke", source: "journey" }),
      // Added by hand and never tested: unverified.
      word("w-manual", { word: "Bitte", source: "manual" }),
      // Mature but not reviewed for months: known by evidence, faded now.
      word("w-stale", { word: "der Tisch", source: "journey", interval: 21, success: 4, reviewed: "2026-07-01T00:00:00.000Z" }),
    ],
    "write"
  );
  client.close();
}

async function row(id: string) {
  return (await raw.execute({ sql: "SELECT * FROM learning WHERE id = ?", args: [id] })).rows[0] as Record<string, unknown>;
}

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "flucent-knowledge-"));
  const url = `file:${path.join(dir, "test.db")}`;
  await createPreviousDatabase(url);
  process.env.TURSO_DATABASE_URL = url;
  delete process.env.TURSO_AUTH_TOKEN;
  raw = createClient({ url, intMode: "number" });
  db = await import("../../database");
  await db.initializeDatabaseSchema();
});

afterAll(() => {
  raw?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("migration from the current production schema", () => {
  it("adds the knowledge columns and practice tables and keeps every row", async () => {
    const columns = (await raw.execute("PRAGMA table_info(learning)")).rows.map((r) => String(r.name));
    expect(columns).toEqual(expect.arrayContaining(NEW_LEARNING_COLUMNS));
    const tables = (await raw.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map((r) => String(r.name));
    expect(tables).toEqual(expect.arrayContaining(["practice_sessions", "practice_sentences", "practice_generations"]));
    expect((await db.getProgress("u-old", "de"))?.xp).toBe(340);
    expect((await raw.execute("SELECT COUNT(*) AS n FROM learning")).rows[0].n).toBe(6);
  });

  it("gives existing words a starting status from their review history", async () => {
    const status = async (id: string) => {
      const item = await db.getVocabularyItem("u-old", id);
      return item ? knowledgeStatus(item.evidence, NOW, item.intervalDays) : null;
    };
    expect(await status("w-mature")).toBe("known");
    expect(await status("w-young")).toBe("learning");
    expect(await status("w-lapsed")).toBe("learning");
    expect(await status("w-lesson")).toBe("learning");
    expect(await status("w-manual")).toBe("unverified");
    expect(await status("w-stale")).toBe("learning");
    expect((await row("w-stale")).knowledge).toBe("known");
    expect((await row("w-mature")).lemma_key).toBe("hund");
    expect((await row("w-lapsed")).last_miss_at).toBeTruthy();
    // Everything already there stays a review card.
    expect((await raw.execute("SELECT COUNT(*) AS n FROM learning WHERE in_deck = 1")).rows[0].n).toBe(6);
  });

  it("is idempotent", async () => {
    const before = await row("w-young");
    await migrateSchema(raw);
    expect(await row("w-young")).toEqual(before);
  });

  it("counts statuses in SQL exactly as the pure rules do", async () => {
    const counts = await db.countKnowledge("u-old", "de", NOW);
    const items = (await raw.execute("SELECT id FROM learning WHERE user_id = 'u-old'")).rows;
    const expected = { known: 0, learning: 0, unverified: 0, needsWork: 0 };
    for (const { id } of items) {
      const item = (await db.getVocabularyItem("u-old", String(id)))!;
      expected[knowledgeStatus(item.evidence, NOW, item.intervalDays)] += 1;
      if (needsWork(item.evidence, NOW, item.intervalDays)) expected.needsWork += 1;
    }
    expect(counts).toEqual({ total: 6, ...expected });
    expect(counts).toMatchObject({ known: 1, unverified: 1, learning: 4, needsWork: 3 });
  });
});

describe("recordEvidence", () => {
  it("adds words met only in sentences as context-only words that are never due", async () => {
    const changes = await db.recordEvidence({
      userId: "u-old",
      language: "de",
      source: "journey",
      now: NOW,
      drafts: [
        { target: { by: "lemma", lemma: "Garten", gloss: "garden", romanization: null, partOfSpeech: "noun" }, tier: "context", correct: true },
        // An inflected form of a word the learner already has credits that word.
        { target: { by: "lemma", lemma: "Hund", gloss: "dog", romanization: null, partOfSpeech: "noun" }, tier: "context", correct: true },
        // Unknown token: only credited if it is already one of the learner's words.
        { target: { by: "token", token: "Katze" }, tier: "context", correct: true },
        { target: { by: "token", token: "Fahrrad" }, tier: "context", correct: true },
      ],
    });
    expect(changes.map((change) => [change.word, change.change, change.after])).toEqual(
      expect.arrayContaining([
        ["Garten", "seen", "unverified"],
        ["der Hund", "seen", "known"],
        ["die Katze", "seen", "learning"],
      ])
    );
    expect(changes).toHaveLength(3);
    const garden = (await raw.execute("SELECT * FROM learning WHERE word = 'Garten'")).rows[0];
    expect(garden).toMatchObject({ in_deck: 0, knowledge: "unverified", translation: "garden", context_correct: 1, lemma_key: "garten" });
    expect((await db.listDueVocabulary({ userId: "u-old", language: "de", now: new Date(NOW.getTime() + 365 * DAY), limit: 200 })).map((item) => item.word)).not.toContain("Garten");
    expect(await db.countDueVocabulary("u-old", "de", new Date(NOW.getTime() + 365 * DAY))).toBe(6);
  });

  it("brings a context-only word into the deck when it is checked on its own", async () => {
    const garden = (await raw.execute("SELECT id FROM learning WHERE word = 'Garten'")).rows[0];
    const [change] = await db.recordEvidence({
      userId: "u-old",
      language: "de",
      source: "journey",
      now: new Date(NOW.getTime() + DAY),
      drafts: [{ target: { by: "id", vocabId: String(garden.id) }, tier: "recognition", correct: true, scheduled: true }],
    });
    expect(change).toMatchObject({ change: "verified", before: "unverified", after: "learning" });
    const after = await row(String(garden.id));
    expect(after).toMatchObject({ in_deck: 1, interval_days: 1, repetitions: 1, success_count: 1, recognition_correct: 1 });
    expect(String(after.next_review) > NOW.toISOString()).toBe(true);
  });

  it("brings a missed word back soon but leaves an early correct answer's schedule alone", async () => {
    const before = await row("w-young");
    await db.recordEvidence({ userId: "u-old", language: "de", source: "journey", now: NOW, drafts: [{ target: { by: "id", vocabId: "w-young" }, tier: "recall", correct: true, scheduled: true }] });
    const early = await row("w-young");
    // It was due (next_review in the past), so the answer moved it on…
    expect(early.interval_days).toBeGreaterThan(Number(before.interval_days));

    // …and a second correct answer before it is due again leaves the schedule alone.
    await db.recordEvidence({ userId: "u-old", language: "de", source: "journey", now: NOW, drafts: [{ target: { by: "id", vocabId: "w-young" }, tier: "recall", correct: true, scheduled: true }] });
    expect((await row("w-young")).interval_days).toBe(early.interval_days);

    const [missed] = await db.recordEvidence({ userId: "u-old", language: "de", source: "journey", now: NOW, drafts: [{ target: { by: "id", vocabId: "w-young" }, tier: "recall", correct: false, scheduled: true }] });
    expect(missed.change).toBe("needs_work");
    expect(await row("w-young")).toMatchObject({ interval_days: 0, recall_wrong: 1 });
  });

  it("lets a formal introduction adopt a context-only word with the same dictionary form", async () => {
    await db.recordEvidence({
      userId: "u-old",
      language: "de",
      source: "journey",
      now: NOW,
      drafts: [{ target: { by: "lemma", lemma: "Apfel", gloss: "apple", romanization: null, partOfSpeech: "noun" }, tier: "context", correct: true }],
    });
    const result = await db.upsertVocabulary({ userId: "u-old", language: "de", source: "journey", items: [{ word: "der Apfel", translation: "apple (fruit)" }], now: NOW });
    expect(result.insertedCount).toBe(1);
    const rows = (await raw.execute("SELECT word, translation, in_deck, context_correct FROM learning WHERE lemma_key = 'apfel'")).rows;
    expect(rows).toEqual([expect.objectContaining({ word: "der Apfel", translation: "apple (fruit)", in_deck: 1, context_correct: 1 })]);
  });

  it("lists words to practise with unverified and missed words first", async () => {
    const candidates = await db.listPracticeCandidates({ userId: "u-old", language: "de", now: NOW });
    const words = candidates.map((item) => item.word);
    expect(words.slice(0, 2)).toEqual(expect.arrayContaining(["Bitte"]));
    expect(words).not.toContain("der Hund");
    expect(words.indexOf("die Katze")).toBeLessThan(words.indexOf("der Tisch"));
  });
});
