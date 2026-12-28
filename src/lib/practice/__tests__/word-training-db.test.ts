import { createClient, type Client } from "@libsql/client";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getUnitsForLevel } from "@/lib/curriculum";
import { isGradedStep, type GradedStep, type LessonAnswer } from "@/lib/lesson/types";
import type { StartPracticeResponse } from "../types";

/** Word workouts, starred words, answer history and checkpoints against a real SQLite file. */

type Db = typeof import("../../database");
type Service = typeof import("../service");
type Ready = Extract<StartPracticeResponse, { status: "ready" }>;

let dir: string;
let raw: Client;
let db: Db;
let service: Service;
const T = "2026-11-01T00:00:00.000Z";
const LANGUAGE = "de";
const later = (minutes = 10) => new Date(Date.now() + minutes * 60_000);
const UNITS = getUnitsForLevel(1);

const WORDS = ["Hund:dog", "Katze:cat", "Baum:tree", "Haus:house", "Tisch:table", "Stuhl:chair", "Fenster:window", "Brot:bread", "Wasser:water", "Milch:milk", "Apfel:apple", "Schule:school"];

async function learner(id: string, words = WORDS): Promise<Map<string, string>> {
  await raw.batch(
    [
      `INSERT INTO users (id, email, active_language, learning_languages, account_setup, created_at, updated_at) VALUES ('${id}', '${id}@example.com', 'de', '["de"]', 1, '${T}', '${T}')`,
      `INSERT INTO progress (id, user_id, language, level, xp, created_at, updated_at) VALUES ('p-${id}', '${id}', 'de', 1, 0, '${T}', '${T}')`,
    ],
    "write"
  );
  const ids = new Map<string, string>();
  for (const [index, entry] of words.entries()) {
    const [word, translation] = entry.split(":");
    const { items } = await db.upsertVocabulary({ userId: id, language: LANGUAGE, source: "journey", items: [{ word, translation, partOfSpeech: "noun", unitId: UNITS[index % 6].id }] });
    ids.set(word, items[0].id);
  }
  return ids;
}

async function passUnits(userId: string, count: number) {
  for (const unit of UNITS.slice(0, count)) {
    const lesson = await db.insertLesson({ language: LANGUAGE, unitId: unit.id, content: {} });
    const attempt = await db.startLessonAttempt({ userId, lessonId: lesson.id });
    await db.completeLessonAttempt({ userId, attemptId: attempt.id, correctCount: 9, totalCount: 10, localDate: "2026-11-02", now: new Date() });
  }
}

function answerFor(step: GradedStep, right: boolean): LessonAnswer {
  if (step.kind === "type") return { type: "type", text: right ? step.answer : "xyzzyx" };
  if (step.kind === "choice" || step.kind === "listen" || step.kind === "fill") {
    return { type: "choice", optionId: right ? step.answerId : step.options.find((option) => option.id !== step.answerId)!.id };
  }
  throw new Error(`unexpected ${step.kind}`);
}

function ready(result: Awaited<ReturnType<Service["startPractice"]>>): Ready {
  if (!result.ok || result.data.status !== "ready") throw new Error(`expected a session, got ${JSON.stringify(result).slice(0, 200)}`);
  return result.data;
}

async function finish(userId: string, session: Ready, isRight: (step: GradedStep, index: number) => boolean, now = later()) {
  const steps = session.plan.steps.filter(isGradedStep);
  const done = await service.completePractice({ userId, sessionId: session.sessionId, now, body: { results: steps.map((step, index) => ({ stepId: step.id, answer: answerFor(step, isRight(step, index)) })) } });
  if (!done.ok) throw new Error(done.error);
  return done.data;
}

const wordOf = (step: GradedStep) => (step.ref.kind === "check" ? step.ref.vocabId : null);

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "flucent-words-"));
  const url = `file:${path.join(dir, "test.db")}`;
  process.env.TURSO_DATABASE_URL = url;
  delete process.env.TURSO_AUTH_TOKEN;
  delete process.env.OPENAI_API_KEY;
  db = await import("../../database");
  service = await import("../service");
  await db.initializeDatabaseSchema();
  raw = createClient({ url, intMode: "number" });
});

afterAll(() => {
  raw?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("word workouts", () => {
  it("train the chosen words, record every answer, and report how each word did", async () => {
    const ids = await learner("w1");
    const chosen = [ids.get("Hund")!, ids.get("Katze")!, ids.get("Baum")!];
    const session = ready(await service.startPractice({ userId: "w1", language: LANGUAGE, mode: "words", wordIds: [...chosen, "not-a-word"] }));
    expect(session).toMatchObject({ mode: "words", title: "Word workout", resumed: false });
    expect(session.targets.map((entry) => entry.id)).toEqual(chosen);

    // Everything right except the cat, which is missed once.
    let missed = false;
    const result = await finish("w1", session, (step) => {
      if (wordOf(step) === ids.get("Katze") && !missed) return !(missed = true);
      return true;
    });
    expect(result.mode).toBe("words");
    expect(result.checkpoint).toBeNull();
    expect(result.words).toHaveLength(3);
    expect(result.words[0]).toMatchObject({ word: "Katze", correct: 3, total: 4, strengthBefore: 0, strengthAfter: 1 });
    expect(result.words[1]).toMatchObject({ correct: 4, total: 4, strengthBefore: 0, strengthAfter: 3 });

    const history = await db.listWordEvents("w1", ids.get("Hund")!);
    expect(history).toHaveLength(4);
    expect(history.every((event) => event.correct && event.source === "practice")).toBe(true);
    expect(history.filter((event) => event.tier === "recall")).toHaveLength(2);
    expect((await db.listWordEvents("w1", ids.get("Katze")!)).filter((event) => !event.correct)).toHaveLength(1);
    // Nobody else's history, and untouched words have none.
    expect(await db.listWordEvents("someone", ids.get("Hund")!)).toHaveLength(0);
    expect(await db.listWordEvents("w1", ids.get("Milch")!)).toHaveLength(0);
  });

  it("become known only after a second day, however much is practised on the first", async () => {
    const ids = await learner("w2");
    const wordIds = [ids.get("Hund")!, ids.get("Katze")!, ids.get("Baum")!];
    for (const minutes of [10, 30]) {
      const result = await finish("w2", ready(await service.startPractice({ userId: "w2", language: LANGUAGE, mode: "words", wordIds })), () => true, later(minutes));
      expect(result.words.every((word) => word.strengthAfter === 3)).toBe(true);
    }
    const nextDay = await finish("w2", ready(await service.startPractice({ userId: "w2", language: LANGUAGE, mode: "words", wordIds })), () => true, later(25 * 60));
    expect(nextDay.words.every((word) => word.strengthBefore === 3 && word.strengthAfter === 4)).toBe(true);
  });

  it("without a choice, take starred words first and top up with the weakest; an unfinished one is resumed", async () => {
    const ids = await learner("w3");
    for (const word of ["Milch", "Apfel"]) await db.setWordFocus({ userId: "w3", wordId: ids.get(word)!, focused: true });
    expect(await db.countFocusWords("w3", LANGUAGE)).toBe(2);
    const session = ready(await service.startPractice({ userId: "w3", language: LANGUAGE, mode: "words" }));
    expect(session.targets).toHaveLength(6);
    expect(new Set(session.targets.slice(0, 2).map((entry) => entry.word))).toEqual(new Set(["Milch", "Apfel"]));

    expect(ready(await service.startPractice({ userId: "w3", language: LANGUAGE, mode: "words" })).sessionId).toBe(session.sessionId);
    // Smart practice is its own session, and picking words replaces the unfinished workout.
    const smart = ready(await service.startPractice({ userId: "w3", language: LANGUAGE }));
    expect(smart).toMatchObject({ mode: "smart", title: "Smart practice" });
    const picked = ready(await service.startPractice({ userId: "w3", language: LANGUAGE, mode: "words", wordIds: [ids.get("Hund")!, ids.get("Katze")!] }));
    expect(picked.sessionId).not.toBe(session.sessionId);
    expect(ready(await service.startPractice({ userId: "w3", language: LANGUAGE, mode: "words", wordIds: [ids.get("Katze")!, ids.get("Hund")!] })).sessionId).toBe(picked.sessionId);
    expect(await db.getPracticeSession("w3", session.sessionId)).toBeNull();
    expect(await db.getPracticeSession("w3", smart.sessionId)).not.toBeNull();
  });

  it("star and unstar only the learner's own words", async () => {
    const ids = await learner("w4");
    const id = ids.get("Hund")!;
    expect(await db.setWordFocus({ userId: "w3", wordId: id, focused: true })).toBeNull();
    expect((await db.setWordFocus({ userId: "w4", wordId: id, focused: true }))?.focusedAt).toBeTruthy();
    const { searchVocabulary } = await import("@/lib/review/store");
    expect((await searchVocabulary({ userId: "w4", language: LANGUAGE, focusedOnly: true })).items.map((item) => item.id)).toEqual([id]);
    expect((await db.setWordFocus({ userId: "w4", wordId: id, focused: false }))?.focusedAt).toBeNull();
  });

  it("have a friendly answer when there is nothing to train", async () => {
    await learner("w5", []);
    const result = await service.startPractice({ userId: "w5", language: LANGUAGE, mode: "words" });
    expect(result.ok && result.data.status).toBe("empty");
  });
});

describe("checkpoints", () => {
  const start = (userId: string, checkpointId = "l1-checkpoint-1") => service.startPractice({ userId, language: LANGUAGE, mode: "checkpoint", checkpointId });

  it("stay locked until their six units are passed", async () => {
    await learner("c1");
    await passUnits("c1", 4);
    expect(await start("c1")).toMatchObject({ ok: false, status: 403, code: "checkpoint_locked", error: "Pass 2 more units to unlock this checkpoint." });
    expect(await start("c1", "l99-checkpoint-1")).toMatchObject({ ok: false, code: "invalid_request" });
  });

  it("are scored without second tries, can be retaken, and keep the best score", async () => {
    await learner("c2");
    await passUnits("c2", 6);
    const first = ready(await start("c2"));
    expect(first).toMatchObject({ mode: "checkpoint", title: "Level 1 · Checkpoint 1" });
    expect(first.plan.maxRetries).toBe(0);
    const total = first.plan.steps.filter(isGradedStep).length;
    expect(total).toBe(WORDS.length);
    expect(ready(await start("c2")).sessionId).toBe(first.sessionId);

    const failed = await finish("c2", first, (_, index) => index >= 4);
    expect(failed.checkpoint).toMatchObject({ percent: 66, bestPercent: 66, passed: false, firstPass: false, passPercent: 80 });
    const passed = await finish("c2", ready(await start("c2")), (_, index) => index !== 0);
    expect(passed.checkpoint).toMatchObject({ percent: 91, bestPercent: 91, passed: true, firstPass: true });
    const worse = await finish("c2", ready(await start("c2")), (_, index) => index >= 3);
    expect(worse.checkpoint).toMatchObject({ percent: 75, bestPercent: 91, passed: false, firstPass: false });
    expect((await db.getCheckpointBests("c2", LANGUAGE)).get("l1-checkpoint-1")).toBe(91);

    // The score outlives the clean-up of old sessions.
    await raw.execute("UPDATE practice_sessions SET created_at = '2026-01-01T00:00:00.000Z' WHERE user_id = 'c2'");
    ready(await service.startPractice({ userId: "c2", language: LANGUAGE, mode: "words" }));
    expect((await db.getCheckpointBests("c2", LANGUAGE)).get("l1-checkpoint-1")).toBe(91);
  });

  it("need enough saved words", async () => {
    await learner("c3", WORDS.slice(0, 5));
    await passUnits("c3", 6);
    const result = await start("c3");
    expect(result.ok && result.data.status).toBe("empty");
  });
});
