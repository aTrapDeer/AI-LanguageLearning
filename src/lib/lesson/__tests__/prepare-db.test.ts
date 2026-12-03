import { createClient, type Client } from "@libsql/client";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getFollowingUnit, getUnitById, getUnitsForLevel, type CurriculumUnit } from "@/lib/curriculum";
import type { SynthesizedSpeech } from "@/lib/openai-realtime";
import { migrateSchema } from "@/lib/db/schema";
import { resolveClipRequest } from "@/lib/speech/service";
import { validateLessonContent, type LessonContent } from "../content";
import { getStarterContent, STARTER_UNIT_ID } from "../starter-content";
import { normalizeForCompare } from "../text";
import type { GradedStep, LessonAnswer, MatchStep } from "../types";

/**
 * Lesson preparation against a real SQLite file that starts from the schema as it was before
 * preparation and audio existed: one generation per unit however many triggers fire at once, a start
 * that finds a generation running waits for it, the following start comes from the pool, nothing waits
 * for pictures, and matching mix-ups are recorded quietly on completion.
 */

const speech = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock("@/lib/openai-realtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/openai-realtime")>();
  return {
    ...actual,
    synthesizeSpeech: vi.fn(async ({ instructions }: { instructions: string }): Promise<SynthesizedSpeech> => {
      const text = instructions.split("# Text\n")[1] ?? "";
      speech.calls.push(text);
      // About a calm reading of the text, with silence either side.
      const speechSamples = Math.round((0.3 + text.length * 0.06) * 24_000);
      const pcm = Buffer.alloc((speechSamples + 9600) * 2);
      for (let i = 4800; i < 4800 + speechSamples; i += 1) pcm.writeInt16LE(Math.round(Math.sin(i / 6) * 8000), i * 2);
      return { pcm, transcript: text, sampleRate: 24_000 };
    }),
  };
});

type Db = typeof import("../../database");
type Service = typeof import("../service");
type Prepare = typeof import("../prepare");

let dir: string;
let raw: Client;
let db: Db;
let service: Service;
let prepare: Prepare;

const T = "2026-11-01T00:00:00.000Z";
const LEVEL_TWO = getUnitsForLevel(2);

function baseContent(): LessonContent {
  const result = validateLessonContent(getStarterContent("de", STARTER_UNIT_ID), "de");
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.content;
}

/** Fake text model: counts calls per unit and takes `delayMs`, like a real generation would. */
function fakeGenerator(delayMs = 0) {
  const calls: string[] = [];
  const generateContent = vi.fn(async ({ unit }: { unit: CurriculumUnit }) => {
    calls.push(unit.id);
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    return { ...baseContent(), title: `${unit.title} #${calls.length}` };
  });
  return { calls, generateContent };
}

/** Collects background work instead of running it after a response. */
function collector() {
  const tasks: Array<() => Promise<unknown>> = [];
  return { tasks, defer: (task: () => Promise<unknown>) => void tasks.push(task), run: () => Promise.all(tasks.splice(0).map((task) => task())) };
}

function correctAnswer(step: GradedStep, language: string): LessonAnswer {
  switch (step.kind) {
    case "choice":
    case "fill":
    case "listen":
      return { type: "choice", optionId: step.answerId };
    case "match":
      return { type: "match", attempts: step.pairs.map((pair) => [pair.id, pair.id] as [string, string]) };
    case "build": {
      const remaining = [...step.tiles];
      const tileIds = step.solutions[0].map((norm) => {
        const index = remaining.findIndex((tile) => normalizeForCompare(tile.text, language) === norm);
        return remaining.splice(index, 1)[0].id;
      });
      return { type: "build", tileIds };
    }
    case "type":
      return { type: "type", text: step.answer };
  }
}

/** The schema exactly as it was before this change: everything but the two new tables. */
async function createPreviousDatabase(url: string) {
  const client = createClient({ url, intMode: "number" });
  await migrateSchema(client);
  await client.batch(["DROP TABLE speech_clips", "DROP TABLE lesson_generations"], "write");
  await client.batch(
    [
      `INSERT INTO users (id, name, email, password, active_language, learning_languages, account_setup, created_at, updated_at)
        VALUES ('u-old', 'Old', 'old@example.com', '$2a$12$hash', 'de', '["de"]', 1, '${T}', '${T}')`,
      `INSERT INTO progress (id, user_id, language, level, xp, created_at, updated_at) VALUES ('p-old', 'u-old', 'de', 2, 340, '${T}', '${T}')`,
      {
        sql: `INSERT INTO lessons (id, language, level, unit_id, content, content_version, created_by, created_at)
          VALUES ('l-old', 'de', 1, ?, ?, 3, NULL, '${T}')`,
        args: [STARTER_UNIT_ID, JSON.stringify(baseContent())],
      },
      `INSERT INTO lesson_attempts (id, user_id, lesson_id, language, level, unit_id, status, stars, state, started_at, updated_at, completed_at)
        VALUES ('a-old', 'u-old', 'l-old', 'de', 1, '${STARTER_UNIT_ID}', 'completed', 3, NULL, '${T}', '${T}', '${T}')`,
      `INSERT INTO concept_images (id, concept_key, description, status, created_at, updated_at)
        VALUES ('11111111-1111-4111-8111-111111111111', 'apple', 'an apple', 'failed', '${T}', '${T}')`,
    ],
    "write"
  );
  client.close();
}

async function learner(id: string, level = 3) {
  await raw.batch(
    [
      `INSERT INTO users (id, email, active_language, learning_languages, account_setup, created_at, updated_at)
        VALUES ('${id}', '${id}@example.com', 'de', '["de"]', 1, '${T}', '${T}')`,
      `INSERT INTO progress (id, user_id, language, level, xp, created_at, updated_at) VALUES ('p-${id}', '${id}', 'de', ${level}, 0, '${T}', '${T}')`,
    ],
    "write"
  );
}

const lessonsFor = async (unitId: string) =>
  Number((await raw.execute({ sql: "SELECT COUNT(*) AS n FROM lessons WHERE language = 'de' AND unit_id = ?", args: [unitId] })).rows[0].n);

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "flucent-prepare-"));
  const url = `file:${path.join(dir, "test.db")}`;
  await createPreviousDatabase(url);
  process.env.TURSO_DATABASE_URL = url;
  delete process.env.TURSO_AUTH_TOKEN;
  process.env.OPENAI_API_KEY = "sk-test";
  raw = createClient({ url, intMode: "number" });
  db = await import("../../database");
  service = await import("../service");
  prepare = await import("../prepare");
  await db.initializeDatabaseSchema();
});

afterAll(() => {
  raw?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  process.env.LESSON_IMAGES = "off";
  process.env.OPENAI_API_KEY = "sk-test";
  delete process.env.AI_DAILY_LIMIT_TEXT;
  delete process.env.LESSON_IMAGES_WAIT_MS;
  speech.calls = [];
});

describe("migration from the previous schema", () => {
  it("adds the clip and generation tables and keeps every existing row", async () => {
    const tables = (await raw.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map((row) => String(row.name));
    expect(tables).toEqual(expect.arrayContaining(["speech_clips", "lesson_generations", "lessons", "concept_images"]));
    const columns = (await raw.execute("PRAGMA table_info(speech_clips)")).rows.map((row) => String(row.name));
    expect(columns).toEqual(expect.arrayContaining(["clip_key", "data", "mime_type", "duration_ms", "transcript", "retry_after", "voice_version"]));
    expect((await db.getProgress("u-old", "de"))?.xp).toBe(340);
    expect((await db.getUnitProgress("u-old", "de")).completedUnitIds).toEqual([STARTER_UNIT_ID]);
    expect((await db.getLessonById("l-old"))?.unitId).toBe(STARTER_UNIT_ID);
    expect(await db.getDatabaseTableCounts()).toMatchObject({ speech_clips: 0, lesson_generations: 0, lessons: 1, concept_images: 1 });
    // Running the migration again is a no-op.
    await migrateSchema(raw);
    expect((await db.getProgress("u-old", "de"))?.level).toBe(2);
  });
});

describe("next unit selection", () => {
  it("follows the path within a level and on into the next one", () => {
    expect(getFollowingUnit("l1-greetings")?.id).toBe("l1-introductions");
    const lastOfOne = getUnitsForLevel(1).at(-1)!;
    expect(getFollowingUnit(lastOfOne.id)?.id).toBe(LEVEL_TWO[0].id);
    expect(getFollowingUnit(getUnitsForLevel(10).at(-1)!.id)).toBeNull();
    expect(getFollowingUnit("nope")).toBeNull();
  });

  it("schedules the learner's next playable unit, or nothing", async () => {
    await learner("u-sched", 1);
    const queue = collector();
    const unit = await service.scheduleLessonPreparation({ userId: "u-sched", language: "de", startedAt: Date.now(), deps: { defer: queue.defer } });
    expect(unit?.id).toBe("l1-greetings");
    expect(queue.tasks).toHaveLength(1);
    expect(await service.scheduleLessonPreparation({ userId: "u-sched", language: "de", unitId: "l1-cafe", startedAt: Date.now(), deps: { defer: queue.defer } })).toBeNull();
    expect(await service.scheduleLessonPreparation({ userId: "u-sched", language: "ko", startedAt: Date.now(), deps: { defer: queue.defer } })).toBeNull();
    expect(queue.tasks).toHaveLength(1);
  });
});

describe("prepareLesson", () => {
  it("generates a unit once under concurrent triggers, with its audio, and the next start comes from the pool", async () => {
    await learner("u1");
    const unit = LEVEL_TWO[0];
    const fake = fakeGenerator(120);
    const deadline = Date.now() + 60_000;
    const results = await Promise.all(
      Array.from({ length: 5 }, () => prepare.prepareLesson({ userId: "u1", language: "de", unitId: unit.id, deadline, deps: { generateContent: fake.generateContent } }))
    );

    expect(fake.calls).toEqual([unit.id]);
    expect(results.filter((result) => result.status === "ready")).toHaveLength(1);
    expect(results.filter((result) => result.status === "in_flight")).toHaveLength(4);
    const ready = results.find((result) => result.status === "ready")!;
    expect(ready).toMatchObject({ source: "generated" });
    // Every word, example and sentence of the lesson, once each.
    const content = baseContent();
    const texts = new Set([...content.vocabulary.map((item) => item.word), ...content.sentences.map((sentence) => sentence.text), ...content.vocabulary.flatMap((item) => (item.example ? [item.example] : []))]);
    expect(new Set(speech.calls)).toEqual(texts);
    expect(speech.calls).toHaveLength(texts.size);
    expect((await db.getLessonGeneration("de", unit.id))?.status).toBe("done");
    expect(await db.getAiUsage("u1", "text")).toBe(1);
    expect(await db.getAiUsage("u1", "speech")).toBe(texts.size);

    // Again: nothing new to generate.
    speech.calls = [];
    expect(await prepare.prepareLesson({ userId: "u1", language: "de", unitId: unit.id, deadline, deps: { generateContent: fake.generateContent } })).toMatchObject({
      status: "ready",
      source: "pool",
      clips: { existing: texts.size, generated: 0 },
    });
    expect(speech.calls).toHaveLength(0);

    // The learner's start is served from the pool, without a text generation.
    const queue = collector();
    const started = await service.startLesson({ userId: "u1", language: "de", unitId: unit.id, deps: { generateContent: fake.generateContent, defer: queue.defer } });
    expect(started.ok && started.data.source).toBe("pool");
    expect(fake.calls).toHaveLength(1);
    expect(await lessonsFor(unit.id)).toBe(1);
  });

  it("makes a start wait for a generation that is already running instead of starting a second one", async () => {
    await learner("u2");
    const unit = LEVEL_TWO[1];
    const fake = fakeGenerator(400);
    const background = prepare.prepareLesson({ userId: "u1", language: "de", unitId: unit.id, deadline: Date.now() + 60_000, media: false, deps: { generateContent: fake.generateContent } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const queue = collector();
    const started = await service.startLesson({ userId: "u2", language: "de", unitId: unit.id, deps: { generateContent: fake.generateContent, defer: queue.defer, pollMs: 25 } });
    expect(started.ok).toBe(true);
    expect((await background).status).toBe("ready");
    expect(fake.calls).toEqual([unit.id]);
    expect(await lessonsFor(unit.id)).toBe(1);
  });

  it("does not generate again when the generation a start waited for fails", async () => {
    await learner("u7", 4);
    const unit = getUnitsForLevel(3)[4];
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      throw new Error("invalid lesson output");
    });
    const background = prepare.prepareLesson({ userId: "u1", language: "de", unitId: unit.id, deadline: Date.now() + 60_000, deps: { generateContent: failing } });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const started = await service.startLesson({ userId: "u7", language: "de", unitId: unit.id, deps: { generateContent: failing, defer: collector().defer, pollMs: 25 } });
    expect(started).toMatchObject({ ok: false, status: 502, code: "generation_failed" });
    expect((await background).status).toBe("failed");
    expect(failing).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  it("takes over a crashed generation once its claim is stale, and respects back-off and quotas", async () => {
    const unit = LEVEL_TWO[2];
    const fake = fakeGenerator();
    const deadline = Date.now() + 60_000;
    expect(await db.claimLessonGeneration({ language: "de", unitId: unit.id })).toBe(true);
    expect(await prepare.prepareLesson({ userId: "u1", language: "de", unitId: unit.id, deadline, deps: { generateContent: fake.generateContent } })).toEqual({ status: "in_flight" });
    await raw.execute({ sql: "UPDATE lesson_generations SET claimed_at = ? WHERE unit_id = ?", args: [new Date(Date.now() - 120_000).toISOString(), unit.id] });
    expect(await prepare.prepareLesson({ userId: "u1", language: "de", unitId: unit.id, deadline, media: false, deps: { generateContent: fake.generateContent } })).toMatchObject({ status: "ready", source: "generated" });

    // A failed background generation backs off; a waiting learner (force) does not.
    const other = LEVEL_TWO[3];
    const failing = vi.fn(async () => {
      throw new Error("model said no");
    });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await prepare.prepareLesson({ userId: "u1", language: "de", unitId: other.id, deadline, deps: { generateContent: failing } })).toMatchObject({ status: "failed" });
    expect(await prepare.prepareLesson({ userId: "u1", language: "de", unitId: other.id, deadline, deps: { generateContent: failing } })).toEqual({ status: "skipped", reason: "backoff" });
    expect(String(error.mock.calls[0])).toContain("model said no");
    error.mockRestore();
    expect(await db.claimLessonGeneration({ language: "de", unitId: other.id, force: true })).toBe(true);
    await db.completeLessonGeneration({ language: "de", unitId: other.id, lessonId: null });

    // No text quota left: nothing generated, and the unit stays claimable.
    process.env.AI_DAILY_LIMIT_TEXT = String(await db.getAiUsage("u1", "text"));
    const quotaUnit = LEVEL_TWO[4];
    expect(await prepare.prepareLesson({ userId: "u1", language: "de", unitId: quotaUnit.id, deadline, deps: { generateContent: fake.generateContent } })).toEqual({ status: "skipped", reason: "quota" });
    expect((await db.getLessonGeneration("de", quotaUnit.id))?.status).toBe("done");
    expect(fake.calls).toEqual([unit.id]);

    // Too little time left in the invocation to start a generation.
    delete process.env.AI_DAILY_LIMIT_TEXT;
    expect(await prepare.prepareLesson({ userId: "u1", language: "de", unitId: quotaUnit.id, deadline: Date.now() + 5_000, deps: { generateContent: fake.generateContent } })).toEqual({ status: "skipped", reason: "no_time" });
  });

  it("does nothing without OpenAI", async () => {
    delete process.env.OPENAI_API_KEY;
    const unit = LEVEL_TWO[5];
    expect(await prepare.prepareLesson({ userId: "u1", language: "de", unitId: unit.id, deadline: Date.now() + 60_000 })).toEqual({ status: "skipped", reason: "unavailable" });
    expect(await db.getLessonGeneration("de", unit.id)).toBeNull();
    expect(await lessonsFor(unit.id)).toBe(0);
  });
});

describe("startLesson in the background", () => {
  it("prepares the started lesson's audio and the following unit after the response", async () => {
    await learner("u3", 4);
    const unit = getUnitsForLevel(3)[0];
    const following = getFollowingUnit(unit.id)!;
    const fake = fakeGenerator();
    const queue = collector();
    const started = await service.startLesson({ userId: "u3", language: "de", unitId: unit.id, deps: { generateContent: fake.generateContent, defer: queue.defer } });
    expect(started.ok && started.data.source).toBe("generated");
    expect(fake.calls).toEqual([unit.id]);
    expect(speech.calls).toHaveLength(0);
    expect(queue.tasks).toHaveLength(1);

    // (The test lessons share their texts, so start from an empty clip store to see them made.)
    await raw.execute("DELETE FROM speech_clips");
    await queue.run();
    expect(fake.calls).toEqual([unit.id, following.id]);
    const stored = await db.findSpeechClips(
      prepare.lessonSpeechRequests(baseContent(), "de").map((request) => resolveClipRequest(request)!.clipKey)
    );
    expect(Array.from(stored.values()).every((clip) => clip.status === "ready")).toBe(true);
    expect(stored.size).toBe(new Set(speech.calls).size);

    const next = await service.startLesson({ userId: "u3", language: "de", unitId: following.id, deps: { generateContent: fake.generateContent, defer: queue.defer } });
    expect(next.ok && next.data.source).toBe("pool");
    expect(fake.calls).toHaveLength(2);
  });

  it("never waits for pictures, even for a newly generated lesson", async () => {
    process.env.LESSON_IMAGES = "on";
    await learner("u4", 4);
    const unit = getUnitsForLevel(3)[2];
    const withPicture = (): LessonContent => ({
      ...baseContent(),
      vocabulary: baseContent().vocabulary.map((item, index) => (index === 0 ? { ...item, picture: "a hand waving hello", partOfSpeech: "noun" } : item)),
    });
    const png = new Uint8Array(await sharp({ create: { width: 64, height: 64, channels: 3, background: "#3498db" } }).png().toBuffer());
    const slowPicture = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return png;
    });
    const deferred: Array<Promise<unknown>> = [];
    const queue = collector();
    const begin = Date.now();
    const started = await service.startLesson({
      userId: "u4",
      language: "de",
      unitId: unit.id,
      deps: { generateContent: async () => withPicture(), defer: queue.defer, pictures: { generate: slowPicture, defer: (task) => void deferred.push(task) } },
    });
    const elapsed = Date.now() - begin;
    expect(started.ok && started.data.source).toBe("generated");
    expect(elapsed).toBeLessThan(1000);
    expect(slowPicture).toHaveBeenCalledTimes(1);
    const intro = started.ok ? started.data.plan.steps.find((step) => step.kind === "intro" && step.word.picture) : null;
    // A URL for the pending picture is already in the plan; the player retries it until it is ready.
    expect(intro && intro.kind === "intro" ? intro.word.picture?.url : null).toMatch(/^\/api\/images\//);
    await Promise.all(deferred);
  });
});

describe("completing a lesson with matching mix-ups", () => {
  it("scores the matching quietly, records both words of each wrong tap and prepares the next unit", async () => {
    await learner("u5", 1);
    const queue = collector();
    const started = await service.startLesson({ userId: "u5", language: "de", unitId: STARTER_UNIT_ID, deps: { defer: queue.defer, generateContent: fakeGenerator().generateContent } });
    if (!started.ok) throw new Error(started.error);
    const plan = started.data.plan;
    const match = plan.steps.find((step): step is MatchStep => step.kind === "match")!;
    const [first, second] = match.pairs;

    const results = plan.steps
      .filter((step): step is GradedStep => step.graded)
      .map((step) => ({
        stepId: step.id,
        answer:
          step.id === match.id
            ? ({ type: "match", attempts: [[first.id, second.id], ...match.pairs.map((pair) => [pair.id, pair.id] as [string, string])] } as LessonAnswer)
            : correctAnswer(step, "de"),
      }));
    await raw.execute({ sql: "UPDATE lesson_attempts SET started_at = ? WHERE id = ?", args: [new Date(Date.now() - 10 * 60_000).toISOString(), started.data.attemptId] });

    const completeQueue = collector();
    const completed = await service.completeLesson({ userId: "u5", attemptId: started.data.attemptId, body: { results, localDate: "2026-11-29" }, deps: { defer: completeQueue.defer } });
    if (!completed.ok) throw new Error(completed.error);
    expect(completed.data.correctCount).toBe(completed.data.totalCount - 1);

    const missed = completed.data.words.filter((word) => word.missed).map((word) => word.word).sort();
    expect(missed).toEqual([first.target.text, second.target.text].sort());
    const mistakes = (await raw.execute("SELECT incorrect, correction, context FROM mistakes WHERE user_id = 'u5'")).rows;
    expect(mistakes).toEqual([
      {
        incorrect: `${first.target.text} = ${second.english}`,
        correction: `${first.target.text} = ${first.english}; ${second.target.text} = ${second.english}`,
        context: "matching (de)",
      },
    ]);
    // The mixed-up words are due now; the others first come back tomorrow.
    const due = (await db.listDueVocabulary({ userId: "u5", language: "de", limit: 50 })).map((item) => item.word).sort();
    expect(due).toEqual([first.target.text, second.target.text].sort());

    expect(completed.data.nextUnit?.id).toBe("l1-introductions");
    expect(completeQueue.tasks).toHaveLength(1);
  });

  it("ignores reported taps on tiles the step does not have", async () => {
    await learner("u6", 1);
    const queue = collector();
    const started = await service.startLesson({ userId: "u6", language: "de", unitId: STARTER_UNIT_ID, deps: { defer: queue.defer } });
    if (!started.ok) throw new Error(started.error);
    const match = started.data.plan.steps.find((step): step is MatchStep => step.kind === "match")!;
    const results = started.data.plan.steps
      .filter((step): step is GradedStep => step.graded)
      .map((step) => ({
        stepId: step.id,
        answer:
          step.id === match.id
            ? ({ type: "match", attempts: [["p1", "p99"], ...match.pairs.map((pair) => [pair.id, pair.id] as [string, string])] } as LessonAnswer)
            : correctAnswer(step, "de"),
      }));
    await raw.execute({ sql: "UPDATE lesson_attempts SET started_at = ? WHERE id = ?", args: [new Date(Date.now() - 10 * 60_000).toISOString(), started.data.attemptId] });
    const completed = await service.completeLesson({ userId: "u6", attemptId: started.data.attemptId, body: { results }, deps: { defer: collector().defer } });
    if (!completed.ok) throw new Error(completed.error);
    expect(completed.data.correctCount).toBe(completed.data.totalCount - 1);
    expect((await raw.execute("SELECT COUNT(*) AS n FROM mistakes WHERE user_id = 'u6'")).rows[0].n).toBe(0);
    expect(getUnitById(STARTER_UNIT_ID)).not.toBeNull();
  });
});
