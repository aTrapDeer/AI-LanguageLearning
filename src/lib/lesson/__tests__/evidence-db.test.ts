import { createClient, type Client } from "@libsql/client";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { STARTER_UNIT_ID } from "../starter-content";
import { normalizeForCompare } from "../text";
import type { GradedStep, LessonAnswer, LessonPlan } from "../types";

/**
 * A learner plays the Portuguese starter lesson against a real SQLite file: sentence words get context
 * evidence and stay unverified (and out of the review deck), lesson words are measured, a matching
 * mix-up counts against both words, a wrong sentence build penalises nobody, and the next lesson asks a
 * quick check that verifies a sentence word and brings it into the deck.
 */

// Lesson plans are shuffled from a random seed; a fixed one keeps the lesson's shape (and this test) stable.
vi.mock("../rng", async (importOriginal) => ({ ...(await importOriginal<typeof import("../rng")>()), randomSeed: () => 20261101 }));

type Db = typeof import("../../database");
type Service = typeof import("../service");

let dir: string;
let raw: Client;
let db: Db;
let service: Service;
const T = "2026-11-01T00:00:00.000Z";
const LATER = () => new Date(Date.now() + 5 * 60 * 1000);

function correct(step: GradedStep, language: string): LessonAnswer {
  switch (step.kind) {
    case "choice":
    case "fill":
    case "listen":
      return { type: "choice", optionId: step.answerId };
    case "match":
      return { type: "match", attempts: step.pairs.map((pair) => [pair.id, pair.id] as [string, string]) };
    case "build": {
      const remaining = [...step.tiles];
      return { type: "build", tileIds: step.solutions[0].map((norm) => remaining.splice(remaining.findIndex((tile) => normalizeForCompare(tile.text, language) === norm), 1)[0].id) };
    }
    case "type":
      return { type: "type", text: step.answer };
  }
}

const graded = (plan: LessonPlan) => plan.steps.filter((step): step is GradedStep => step.graded);
const wordRow = async (word: string) => (await raw.execute({ sql: "SELECT * FROM learning WHERE user_id = 'u1' AND word = ?", args: [word] })).rows[0] as Record<string, unknown> | undefined;

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "flucent-evidence-"));
  const url = `file:${path.join(dir, "test.db")}`;
  process.env.TURSO_DATABASE_URL = url;
  delete process.env.TURSO_AUTH_TOKEN;
  delete process.env.OPENAI_API_KEY;
  process.env.LESSON_IMAGES = "off";
  db = await import("../../database");
  service = await import("../service");
  await db.initializeDatabaseSchema();
  raw = createClient({ url, intMode: "number" });
  await raw.batch(
    [
      `INSERT INTO users (id, email, active_language, learning_languages, account_setup, created_at, updated_at) VALUES ('u1', 'u1@example.com', 'pt-BR', '["pt-BR"]', 1, '${T}', '${T}')`,
      `INSERT INTO progress (id, user_id, language, level, xp, created_at, updated_at) VALUES ('p1', 'u1', 'pt-BR', 1, 0, '${T}', '${T}')`,
    ],
    "write"
  );
});

afterAll(() => {
  raw?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("lesson evidence", () => {
  it("credits sentence words weakly, measures lesson words, and is fair about misses", async () => {
    const started = await service.startLesson({ userId: "u1", language: "pt-BR", unitId: STARTER_UNIT_ID, deps: { defer: () => undefined } });
    if (!started.ok) throw new Error(started.error);
    const plan = started.data.plan;
    const steps = graded(plan);
    const match = steps.find((step) => step.kind === "match");
    const build = steps.find((step) => step.kind === "build");
    if (!match || match.kind !== "match" || !build || build.kind !== "build") throw new Error("lesson shape");
    const [a, b] = match.pairs;

    const results = steps.map((step) => {
      if (step === match) return { stepId: step.id, answer: { type: "match" as const, attempts: [[a.id, b.id] as [string, string], ...match.pairs.map((pair) => [pair.id, pair.id] as [string, string])] } };
      if (step === build) return { stepId: step.id, answer: { type: "build" as const, tileIds: [...build.tiles].reverse().map((tile) => tile.id) } };
      return { stepId: step.id, answer: correct(step, "pt-BR") };
    });
    const done = await service.completeLesson({ userId: "u1", attemptId: started.data.attemptId, body: { results, localDate: null }, now: LATER(), deps: { defer: () => undefined } });
    if (!done.ok) throw new Error(done.error);

    // Words met only in sentences answered right: tracked with their gloss, unverified, never due.
    const lessonWords = new Set(plan.newWords.map((word) => word.word));
    const contextOnly = steps
      .filter((step) => step.kind === "fill")
      .flatMap((step) => (step.kind === "fill" ? (step.words ?? []) : []))
      .filter((word) => !lessonWords.has(word.lemma));
    expect(contextOnly.length).toBeGreaterThan(0);
    const due = (await db.listDueVocabulary({ userId: "u1", language: "pt-BR", now: new Date(Date.now() + 400 * 86_400_000), limit: 200 })).map((item) => item.word);
    for (const word of contextOnly) {
      const row = await wordRow(word.lemma);
      expect(row).toMatchObject({ in_deck: 0, knowledge: "unverified", translation: word.gloss, recognition_correct: 0 });
      expect(Number(row?.context_correct)).toBeGreaterThanOrEqual(1);
      expect(due).not.toContain(word.lemma);
    }
    // Names and glue words never become words.
    for (const name of ["Ana", "Pedro", "Maria", "Um", "e"]) expect(await wordRow(name)).toBeUndefined();

    // Both mixed-up words got a recognition miss.
    for (const pair of [a, b]) expect(Number((await wordRow(pair.target.text))?.recognition_wrong)).toBeGreaterThanOrEqual(1);

    // A wrong build penalised none of its words.
    const contextWrong = await raw.execute("SELECT COALESCE(SUM(context_wrong), 0) AS n FROM learning WHERE user_id = 'u1'");
    expect(contextWrong.rows[0].n).toBe(0);

    // Lesson words are measured (learning); nothing can be known after one lesson.
    const statuses = (await raw.execute("SELECT knowledge, COUNT(*) AS n FROM learning WHERE user_id = 'u1' AND in_deck = 1 GROUP BY knowledge")).rows;
    expect(statuses.map((row) => row.knowledge)).toEqual(["learning"]);

    expect(done.data.knowledge.needsWork.map((word) => word.word)).toEqual(expect.arrayContaining([a.target.text, b.target.text]));
    expect(done.data.knowledge.seenInContext).toBeGreaterThan(0);
    expect(done.data.knowledge.verified).toEqual([]);
  });

  it("asks a quick check in the next lesson, and a right answer verifies the word and brings it into the deck", async () => {
    const started = await service.startLesson({ userId: "u1", language: "pt-BR", unitId: STARTER_UNIT_ID, deps: { defer: () => undefined } });
    if (!started.ok) throw new Error(started.error);
    const steps = graded(started.data.plan);
    const checks = steps.filter((step) => step.ref.kind === "check");
    expect(checks.length).toBeGreaterThanOrEqual(1);
    expect(checks.length).toBeLessThanOrEqual(2);
    const checked = checks[0].ref.kind === "check" ? checks[0].ref.word : "";
    const before = await wordRow(checked);

    const done = await service.completeLesson({
      userId: "u1",
      attemptId: started.data.attemptId,
      body: { results: steps.map((step) => ({ stepId: step.id, answer: correct(step, "pt-BR") })), localDate: null },
      now: LATER(),
      deps: { defer: () => undefined },
    });
    if (!done.ok) throw new Error(done.error);
    const after = await wordRow(checked);
    expect(after).toMatchObject({ in_deck: 1, knowledge: "learning" });
    expect(Number(after?.recognition_correct) + Number(after?.recall_correct)).toBeGreaterThan(Number(before?.recognition_correct) + Number(before?.recall_correct));
    if (before?.knowledge === "unverified") expect(done.data.knowledge.verified.map((word) => word.word)).toContain(checked);
  });

  it("cannot be inflated by completing an attempt twice", async () => {
    const counts = await db.countKnowledge("u1", "pt-BR");
    const attempt = (await raw.execute("SELECT id FROM lesson_attempts WHERE user_id = 'u1' AND status = 'completed' LIMIT 1")).rows[0];
    const again = await service.completeLesson({ userId: "u1", attemptId: String(attempt.id), body: { results: [], localDate: null }, now: LATER() });
    expect(again.ok && again.data.alreadyCompleted).toBe(true);
    expect(await db.countKnowledge("u1", "pt-BR")).toEqual(counts);
  });
});
