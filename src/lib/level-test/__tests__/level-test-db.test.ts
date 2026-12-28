import { createClient, type Client } from "@libsql/client";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getUnitsForLevel, type CurriculumUnit } from "@/lib/curriculum";
import { migrateSchema } from "@/lib/db/schema";
import { normalizeForCompare } from "@/lib/lesson/text";
import type { StoryContent } from "@/lib/story/content";
import type { SittingState, SittingView, StagePlan, TestAnswer, TestItem } from "../types";
import { lessonFor, storyFor, testUnits } from "./fixtures";

/**
 * The level test against a real SQLite file that starts from the schema as it is before the test
 * existed: one sitting a week however many tabs start one at once, a sitting that resumes where it was,
 * expires when left, never moves anyone down, lands one level above the last stage passed in a row,
 * never sends an answer key, and costs nothing (and uses no weekly attempt) when it can't be prepared.
 */

const state = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("@/lib/api-auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-auth")>();
  return {
    ...actual,
    requireUser: vi.fn(async () =>
      state.userId
        ? { ok: true as const, userId: state.userId, session: { user: { id: state.userId }, expires: "" } }
        : { ok: false as const, response: actual.jsonError(401, "Unauthorized") }
    ),
  };
});

type Service = typeof import("../service");
type Store = typeof import("../store");
type Db = typeof import("../../database");

let dir: string;
let raw: Client;
let service: Service;
let store: Store;
let db: Db;

const T = "2026-11-01T00:00:00.000Z";
const NOW = new Date("2026-12-01T10:00:00.000Z");
const minutes = (count: number, from: Date = NOW) => new Date(from.getTime() + count * 60_000);
const days = (count: number, from: Date = NOW) => new Date(from.getTime() + count * 86_400_000);

async function createPreviousDatabase(url: string) {
  const client = createClient({ url, intMode: "number" });
  await migrateSchema(client);
  await client.batch(
    [
      `INSERT INTO users (id, name, email, password, active_language, learning_languages, account_setup, created_at, updated_at)
        VALUES ('u-old', 'Old', 'old@example.com', '$2a$12$hash', 'de', '["de"]', 1, '${T}', '${T}')`,
      `INSERT INTO progress (id, user_id, language, level, xp, created_at, updated_at) VALUES ('p-old', 'u-old', 'de', 3, 340, '${T}', '${T}')`,
    ],
    "write"
  );
  client.close();
}

async function learner(id: string, level: number, language = "de") {
  await raw.batch(
    [
      `INSERT INTO users (id, email, active_language, learning_languages, account_setup, created_at, updated_at)
        VALUES ('${id}', '${id}@example.com', '${language}', '["${language}"]', 1, '${T}', '${T}')`,
      `INSERT INTO progress (id, user_id, language, level, xp, created_at, updated_at) VALUES ('p-${id}', '${id}', '${language}', ${level}, 0, '${T}', '${T}')`,
    ],
    "write"
  );
}

let lessonCounter = 0;
async function poolLevel(level: number, units = testUnits(level)) {
  for (const unit of units) {
    lessonCounter += 1;
    await raw.execute({
      sql: `INSERT INTO lessons (id, language, level, unit_id, content, content_version, created_at) VALUES (?, 'de', ?, ?, ?, 3, '${T}')`,
      args: [`lesson-${lessonCounter}`, level, unit.id, JSON.stringify(lessonFor("de", unit.order - 1))],
    });
  }
}

async function poolStory(level: number, order = 3): Promise<StoryContent> {
  const story = storyFor("de", level);
  const { upsertStarterStory } = await import("@/lib/story/store");
  await upsertStarterStory({ language: "de", unitId: getUnitsForLevel(level)[order - 1].id, content: story });
  return story;
}

/** Stores a (fake) clip, as if it had been generated. */
async function storeClip(text: string, romanization: string | null, voice?: string) {
  const { resolveClipRequest } = await import("@/lib/speech/service");
  const clip = resolveClipRequest({ language: "de", text, romanization, ...(voice ? { voice } : {}) })!;
  await raw.execute({
    sql: `INSERT INTO speech_clips (id, clip_key, language, text, romanization, voice_version, status, mime_type, data, byte_size, created_at, updated_at)
      VALUES (?, ?, 'de', ?, ?, ?, 'ready', 'audio/mpeg', ?, 4, '${T}', '${T}') ON CONFLICT(clip_key) DO NOTHING`,
    args: [`clip-${clip.clipKey}`, clip.clipKey, clip.text, clip.romanization, clip.voiceVersion, new Uint8Array([73, 68, 51, 4])],
  });
}

async function sittingState(id: string): Promise<SittingState> {
  const row = (await raw.execute({ sql: "SELECT state FROM level_test_sittings WHERE id = ?", args: [id] })).rows[0];
  return JSON.parse(String(row.state)) as SittingState;
}

async function currentStage(id: string): Promise<StagePlan> {
  return (await sittingState(id)).stages.at(-1)!;
}

function rightAnswer(item: TestItem, stage: StagePlan): TestAnswer {
  if (item.format === "story") return { type: "story", optionId: stage.story!.questions.find((question) => question.id === item.questionId)!.correctOptionId };
  const step = item.step!;
  if (step.kind === "type") return { type: "type", text: step.answer };
  if (step.kind === "build") {
    const remaining = [...step.tiles];
    return { type: "build", tileIds: step.solutions[0].map((norm) => remaining.splice(remaining.findIndex((tile) => normalizeForCompare(tile.text, "de") === norm), 1)[0].id) };
  }
  return { type: "choice", optionId: step.answerId };
}

/** Plays the rest of the current stage: the first `wrong` remaining items skipped, the others right. Returns every view seen. */
async function play(userId: string, sittingId: string, wrong: number, now = NOW): Promise<SittingView[]> {
  const views: SittingView[] = [];
  let view = (await service.getSittingView({ userId, sittingId, now })) as { ok: true; data: SittingView };
  views.push(view.data);
  let skipped = 0;
  while (view.data.status === "in_progress" && view.data.item) {
    const stage = await currentStage(sittingId);
    const item = stage.items.find((candidate) => candidate.id === view.data.item!.id)!;
    const answer = skipped < wrong ? null : rightAnswer(item, stage);
    if (skipped < wrong) skipped += 1;
    const result = await service.answerItem({ userId, sittingId, itemId: item.id, answer, localDate: "2026-12-01", now });
    if (!result.ok) throw new Error(`${result.code}: ${result.error}`);
    view = result;
    views.push(view.data);
  }
  return views;
}

const levelOf = async (userId: string) => Number((await raw.execute({ sql: "SELECT level FROM progress WHERE user_id = ? AND language = 'de'", args: [userId] })).rows[0].level);
const count = async (sql: string, args: Array<string | number> = []) => Number((await raw.execute({ sql, args })).rows[0].n);

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "flucent-level-test-"));
  const url = `file:${path.join(dir, "test.db")}`;
  await createPreviousDatabase(url);
  process.env.TURSO_DATABASE_URL = url;
  delete process.env.TURSO_AUTH_TOKEN;
  delete process.env.OPENAI_API_KEY;
  process.env.LESSON_IMAGES = "off";
  raw = createClient({ url, intMode: "number" });
  db = await import("../../database");
  service = await import("../service");
  store = await import("../store");

  // Levels 3 and 4 are pooled (lessons and a story each); level 3's words and story lines have clips.
  await poolLevel(3);
  await poolLevel(4);
  const story = await poolStory(3);
  await poolStory(4, 2);
  for (const unit of testUnits(3)) for (const item of lessonFor("de", unit.order - 1).vocabulary) await storeClip(item.word, null);
  const { voiceForSpeaker } = await import("@/lib/story/voices");
  for (const line of story.lines) await storeClip(line.text, null, voiceForSpeaker(story.speakers[line.speaker].gender));
});

afterAll(() => {
  raw?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  state.userId = null;
  delete process.env.OPENAI_API_KEY;
  delete process.env.AI_DAILY_LIMIT_TEXT;
  delete process.env.LEVEL_TEST_COOLDOWN_DAYS;
  delete process.env.LEVEL_TEST_PASS_MARK;
});

describe("schema", () => {
  it("adds its tables to an existing database without touching its data, idempotently", async () => {
    await store.ensureLevelTestTables();
    store.resetLevelTestTablesForTests();
    await store.ensureLevelTestTables();
    const tables = (await raw.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map((row) => String(row.name));
    expect(tables).toEqual(expect.arrayContaining(["level_test_sittings", "level_test_locks", "level_test_placements"]));
    expect(await count("SELECT xp AS n FROM progress WHERE user_id = 'u-old'")).toBe(340);
    expect(await levelOf("u-old")).toBe(3);
  });
});

describe("status", () => {
  it("says what the learner can do", async () => {
    await learner("s-top", 10);
    expect(await service.getLevelTestStatus({ userId: "s-top", language: "de", now: NOW })).toMatchObject({ state: "max_level" });
    expect(await service.getLevelTestStatus({ userId: "s-top", language: "ko", now: NOW })).toMatchObject({ state: "no_progress", hasProgress: false });
    expect(await service.getLevelTestStatus({ userId: "u-old", language: "de", now: NOW })).toMatchObject({ state: "available", stageLevel: 3, passMark: 0.85, cooldownDays: 7, content: { status: "ready" } });
    await learner("s-five", 5);
    expect(await service.getLevelTestStatus({ userId: "s-five", language: "de", now: NOW })).toMatchObject({ state: "available", stageLevel: 5, content: { status: "missing", lessons: 6, story: true } });
  });
});

describe("starting", () => {
  it("allows one sitting a week, however many tabs start one at the same moment", async () => {
    await learner("w1", 3);
    const starts = await Promise.all(Array.from({ length: 6 }, () => service.startSitting({ userId: "w1", language: "de", localDate: "2026-12-01", now: NOW })));
    const ids = new Set(starts.map((result) => (result.ok ? result.data.id : result.code)));
    expect(starts.every((result) => result.ok)).toBe(true);
    expect(ids.size).toBe(1);
    expect(await count("SELECT COUNT(*) AS n FROM level_test_sittings WHERE user_id = 'w1'")).toBe(1);
    expect(await service.getLevelTestStatus({ userId: "w1", language: "de", now: NOW })).toMatchObject({ state: "in_progress", sittingId: [...ids][0] });

    await play("w1", [...ids][0], 5);
    const status = await service.getLevelTestStatus({ userId: "w1", language: "de", now: minutes(20) });
    expect(status).toMatchObject({ state: "cooldown", nextAvailableAt: "2026-12-08T10:00:00.000Z" });
    const again = await service.startSitting({ userId: "w1", language: "de", now: days(6) });
    expect(again).toMatchObject({ ok: false, status: 429, code: "cooldown", nextAvailableAt: "2026-12-08T10:00:00.000Z" });
    const nextWeek = await service.startSitting({ userId: "w1", language: "de", now: days(7) });
    expect(nextWeek.ok).toBe(true);
    expect(await count("SELECT COUNT(*) AS n FROM level_test_sittings WHERE user_id = 'w1'")).toBe(2);
  });

  it("uses no weekly attempt when the level can't be prepared", async () => {
    await learner("w2", 5);
    expect(await service.startSitting({ userId: "w2", language: "de", now: NOW })).toMatchObject({ ok: false, code: "content_preparing" });
    expect(await service.prepareLevelTest({ userId: "w2", language: "de", deadline: Date.now() + 50_000 })).toEqual({ ok: true, data: { status: "unavailable", reason: "no_model" } });
    expect(await count("SELECT COUNT(*) AS n FROM level_test_locks WHERE user_id = 'w2'")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM level_test_sittings WHERE user_id = 'w2'")).toBe(0);
    expect(await service.getLevelTestStatus({ userId: "w2", language: "de", now: NOW })).toMatchObject({ state: "available" });
  });
});

describe("preparing a level", () => {
  const level = 6;
  function fakes(delayMs = 0) {
    const lessons: string[] = [];
    const stories: string[] = [];
    const generateContent = vi.fn(async ({ unit }: { unit: CurriculumUnit }) => {
      lessons.push(unit.id);
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
      return lessonFor("de", unit.order - 1);
    });
    const generate = vi.fn(async () => {
      stories.push("story");
      return storyFor("de", level);
    });
    return { lessons, stories, deps: { lesson: { generateContent, pollMs: 20 }, story: { generate, pollMs: 20 } } };
  }

  it("refuses up front, without generating or using an attempt, when the quota can't cover it", async () => {
    await learner("p0", level);
    process.env.AI_DAILY_LIMIT_TEXT = "5";
    const fake = fakes();
    const result = await service.prepareLevelTest({ userId: "p0", language: "de", deadline: Date.now() + 50_000, deps: fake.deps });
    expect(result).toEqual({ ok: true, data: { status: "unavailable", reason: "quota" } });
    expect(fake.lessons).toHaveLength(0);
    expect(await db.getAiUsage("p0", "text")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM level_test_locks WHERE user_id = 'p0'")).toBe(0);
  });

  it("writes the missing lessons and a story once, and a second learner's test costs nothing", async () => {
    await learner("p1", level);
    await learner("p2", level);
    const fake = fakes(30);
    const [first, concurrent] = await Promise.all([
      service.prepareLevelTest({ userId: "p1", language: "de", deadline: Date.now() + 55_000, deps: fake.deps }),
      service.prepareLevelTest({ userId: "p2", language: "de", deadline: Date.now() + 55_000, deps: fake.deps }),
    ]);
    expect(first).toEqual({ ok: true, data: { status: "ready" } });
    expect(concurrent).toMatchObject({ ok: true, data: { status: expect.stringMatching(/^(ready|preparing)$/) } });
    expect(fake.lessons.sort()).toEqual(testUnits(level).map((unit) => unit.id).sort());
    expect(fake.stories).toHaveLength(1);
    expect((await db.getAiUsage("p1", "text")) + (await db.getAiUsage("p2", "text"))).toBe(7);

    const later = fakes();
    expect(await service.prepareLevelTest({ userId: "p2", language: "de", deadline: Date.now() + 55_000, deps: later.deps })).toEqual({ ok: true, data: { status: "ready" } });
    const started = await service.startSitting({ userId: "p2", language: "de", now: NOW });
    expect(started.ok).toBe(true);
    expect(later.lessons).toHaveLength(0);
    expect(later.stories).toHaveLength(0);
    // Above level 4 the story is heard (this one's lines already have clips from level 3's copy of it).
    const stage = await currentStage((started as { ok: true; data: SittingView }).data.id);
    expect(stage.story!.showText).toBe(false);
    expect(stage.story!.lines.every((line) => line.hasClip)).toBe(true);
  });
});

describe("which units a test needs", () => {
  it("needs six units with a lesson, and draws from every unit that has one", async () => {
    const { loadLevelMaterial, MIN_TEST_UNITS } = await import("../content");
    const units = getUnitsForLevel(7);
    // Two early units and two late ones pooled: only two more are written, not the other eight.
    await poolLevel(7, [units[0], units[1]]);
    for (const [index, unit] of [units[8], units[9]].entries()) {
      await raw.execute({
        sql: `INSERT INTO lessons (id, language, level, unit_id, content, content_version, created_at) VALUES (?, 'de', 7, ?, ?, 3, '${T}')`,
        args: [`late-${index}`, unit.id, JSON.stringify(lessonFor("de", index + 2))],
      });
    }
    const partial = await loadLevelMaterial("de", 7);
    expect(partial.units.map((entry) => entry.unit.id)).toEqual([units[0], units[1], units[8], units[9]].map((unit) => unit.id));
    expect(partial.missingUnits).toHaveLength(MIN_TEST_UNITS - 4);
    // Level 3 has its first six: nothing is missing although the level has twelve.
    expect(getUnitsForLevel(3)).toHaveLength(12);
    expect((await loadLevelMaterial("de", 3)).missingUnits).toHaveLength(0);
  });
});

describe("a sitting", () => {
  it("never sends an answer key, resumes at the same item, and takes each answer once", async () => {
    await learner("r1", 3);
    const started = await service.startSitting({ userId: "r1", language: "de", now: NOW });
    if (!started.ok) throw new Error(started.error);
    const id = started.data.id;
    const stage = await currentStage(id);
    expect(started.data.stage).toMatchObject({ level: 3, number: 1, itemCount: stage.items.length, position: 0 });

    // Two answers, then a reload: the same third item.
    for (const item of stage.items.slice(0, 2)) expect((await service.answerItem({ userId: "r1", sittingId: id, itemId: item.id, answer: rightAnswer(item, stage), now: NOW })).ok).toBe(true);
    const reloaded = await service.getSittingView({ userId: "r1", sittingId: id, now: minutes(3) });
    expect(reloaded.ok && reloaded.data.item?.id).toBe(stage.items[2].id);
    expect(reloaded.ok && reloaded.data.stage?.position).toBe(2);

    // Going back is refused, and two tabs answering the same item: one wins.
    expect(await service.answerItem({ userId: "r1", sittingId: id, itemId: stage.items[0].id, answer: null, now: NOW })).toMatchObject({ ok: false, code: "out_of_order" });
    const both = await Promise.all([0, 1].map(() => service.answerItem({ userId: "r1", sittingId: id, itemId: stage.items[2].id, answer: null, now: NOW })));
    expect(both.filter((result) => result.ok)).toHaveLength(1);
    expect(Object.keys((await currentStage(id)).answers)).toHaveLength(3);
    // A malformed answer is refused, not graded.
    expect(await service.answerItem({ userId: "r1", sittingId: id, itemId: stage.items[3].id, answer: { type: "match", attempts: [] }, now: NOW })).toMatchObject({ ok: false, code: "invalid_request" });
    // Someone else's sitting doesn't exist for them.
    expect(await service.getSittingView({ userId: "u-old", sittingId: id, now: NOW })).toMatchObject({ ok: false, code: "sitting_not_found" });

    // Every view of the whole sitting: prompts and options only.
    const views = [started.data, ...(await play("r1", id, 0))];
    const typedAnswers = stage.items.flatMap((item) => (item.step?.kind === "type" ? [item.step.answer] : []));
    const listenWords = stage.items.flatMap((item) => (item.audio ? [item.audio.text] : []));
    expect(listenWords.length).toBeGreaterThan(0);
    for (const view of views.filter((candidate) => candidate.status === "in_progress")) {
      const json = JSON.stringify(view);
      for (const key of ["answerId", "solutions", "correctOptionId", "accepted", "evidence", "\"answer\""]) expect(json).not.toContain(key);
      for (const word of [...typedAnswers, ...listenWords]) expect(json).not.toContain(`"${word}"`);
    }
  });

  it("passes one stage, fails the next, and lands one level up; XP and placement once", async () => {
    await learner("m1", 3);
    const started = await service.startSitting({ userId: "m1", language: "de", localDate: "2026-12-01", now: NOW });
    if (!started.ok) throw new Error(started.error);
    const id = started.data.id;
    const afterFirst = (await play("m1", id, 2)).at(-1)!;
    expect(afterFirst).toMatchObject({ status: "awaiting_continue", next: { level: 4 }, item: null, result: null });
    expect(afterFirst.finishedStages).toEqual([expect.objectContaining({ level: 3, passed: true })]);
    // Placed at once: stopping here would keep level 4.
    expect(await levelOf("m1")).toBe(4);

    const second = await service.continueSitting({ userId: "m1", sittingId: id, now: minutes(10) });
    if (!second.ok) throw new Error(second.error);
    expect(second.data.stage).toMatchObject({ level: 4, number: 2, position: 0 });
    const end = (await play("m1", id, 3, minutes(12))).at(-1)!;
    expect(end.status).toBe("completed");
    expect(end.result).toMatchObject({ startLevel: 3, finalLevel: 4, levelChanged: true, testedOutLevels: [3], endedBy: "failed", xpAwarded: 20, nextAvailableAt: "2026-12-08T10:00:00.000Z" });
    expect(end.result!.stages.map((report) => [report.level, report.passed])).toEqual([[3, true], [4, false]]);
    expect(end.result!.stages[1].missed).toHaveLength(3);
    expect(end.result!.stages[0].byUnit).toHaveLength(6);
    expect(end.result!.activity).toMatchObject({ xpGained: 20 });
    expect(await levelOf("m1")).toBe(4);
    expect(await count("SELECT COUNT(*) AS n FROM level_test_placements WHERE user_id = 'm1'")).toBe(1);
    expect(await count("SELECT placement_tests AS n FROM daily_activity WHERE user_id = 'm1'")).toBe(1);
    expect(await count("SELECT xp AS n FROM progress WHERE user_id = 'm1'")).toBe(20);
    // Words answered right on their own are tracked (outside the review deck); misses on unknown words add nothing.
    expect(await count("SELECT COUNT(*) AS n FROM learning WHERE user_id = 'm1' AND source = 'placement' AND in_deck = 0")).toBeGreaterThan(0);
    expect(await count("SELECT COUNT(*) AS n FROM learning WHERE user_id = 'm1' AND recall_correct > 0")).toBeGreaterThan(0);

    // Finishing again changes nothing and pays nothing.
    expect(await service.finishSitting({ userId: "m1", sittingId: id, now: minutes(13) })).toMatchObject({ ok: true, data: { status: "completed" } });
    expect(await count("SELECT xp AS n FROM progress WHERE user_id = 'm1'")).toBe(20);

    // The path shows level 3's units as tested out, not earned.
    const path = await (await import("@/lib/lesson/service")).getPath({ userId: "m1", language: "de", level: 3 });
    expect(path.units.every((unit) => unit.unlocked && !unit.completed && unit.testedOut)).toBe(true);
  });

  it("failing the first stage changes nothing", async () => {
    await learner("f1", 3);
    const started = await service.startSitting({ userId: "f1", language: "de", now: NOW });
    if (!started.ok) throw new Error(started.error);
    const end = (await play("f1", started.data.id, 3)).at(-1)!;
    expect(end.result).toMatchObject({ finalLevel: 3, levelChanged: false, testedOutLevels: [], xpAwarded: 10, endedBy: "failed" });
    expect(await levelOf("f1")).toBe(3);
    expect(await service.getLevelTestStatus({ userId: "f1", language: "de", now: NOW })).toMatchObject({ state: "cooldown" });
  });

  it("never moves anyone down", async () => {
    await learner("n1", 3);
    const started = await service.startSitting({ userId: "n1", language: "de", now: NOW });
    if (!started.ok) throw new Error(started.error);
    // Meanwhile the learner reached level 6 another way.
    await raw.execute("UPDATE progress SET level = 6 WHERE user_id = 'n1'");
    await play("n1", started.data.id, 0);
    const end = await service.finishSitting({ userId: "n1", sittingId: started.data.id, now: minutes(5) });
    expect(end.ok && end.data.result?.finalLevel).toBe(4);
    expect(await levelOf("n1")).toBe(6);
  });

  it("expires when left too long: unanswered items count as wrong, and the week is used", async () => {
    await learner("x1", 3);
    const started = await service.startSitting({ userId: "x1", language: "de", now: NOW });
    if (!started.ok) throw new Error(started.error);
    const stage = await currentStage(started.data.id);
    await service.answerItem({ userId: "x1", sittingId: started.data.id, itemId: stage.items[0].id, answer: rightAnswer(stage.items[0], stage), now: NOW });
    expect((await service.getSittingView({ userId: "x1", sittingId: started.data.id, now: minutes(29) })).ok).toBe(true);
    const late = await service.answerItem({ userId: "x1", sittingId: started.data.id, itemId: stage.items[1].id, answer: null, now: minutes(31) });
    expect(late).toMatchObject({ ok: false, code: "sitting_closed" });
    const view = await service.getSittingView({ userId: "x1", sittingId: started.data.id, now: minutes(31) });
    expect(view.ok && view.data).toMatchObject({ status: "expired", result: { finalLevel: 3, endedBy: "expired", stages: [{ correct: 1, passed: false, timedOut: true }] } });
    expect(await service.getLevelTestStatus({ userId: "x1", language: "de", now: minutes(32) })).toMatchObject({ state: "cooldown" });
  });

  it("ends where it stands when the offer to continue lapses", async () => {
    await learner("c1", 3);
    const started = await service.startSitting({ userId: "c1", language: "de", now: NOW });
    if (!started.ok) throw new Error(started.error);
    await play("c1", started.data.id, 0);
    const view = await service.getSittingView({ userId: "c1", sittingId: started.data.id, now: minutes(45) });
    expect(view.ok && view.data).toMatchObject({ status: "completed", result: { finalLevel: 4, endedBy: "finished" } });
    expect(await service.continueSitting({ userId: "c1", sittingId: started.data.id, now: minutes(46) })).toMatchObject({ ok: false, code: "sitting_closed" });
  });

  it("serves its audio by item and line only to its owner, without naming the text", async () => {
    await learner("a1", 3);
    const started = await service.startSitting({ userId: "a1", language: "de", now: NOW });
    if (!started.ok) throw new Error(started.error);
    const id = started.data.id;
    const stage = await currentStage(id);
    const listen = stage.items.find((item) => item.format === "listen")!;
    const { GET } = await import("@/app/api/level-test/sittings/[id]/audio/route");
    const call = (query: string) => GET(new Request(`http://localhost/api/level-test/sittings/${id}/audio?${query}`), { params: Promise.resolve({ id }) });

    state.userId = "a1";
    const response = await call(`item=${listen.id}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/mpeg");
    expect((await call("line=0")).status).toBe(200);
    expect((await call("line=99")).status).toBe(404);
    expect((await call(`item=${stage.items.find((item) => item.format === "type")!.id}`)).status).toBe(404);
    state.userId = "u-old";
    expect((await call(`item=${listen.id}`)).status).toBe(404);
    state.userId = null;
    expect((await call(`item=${listen.id}`)).status).toBe(401);
  });

  it("allows a new sitting right after one ends when the cooldown is set to 0, still one at a time", async () => {
    process.env.LEVEL_TEST_COOLDOWN_DAYS = "0";
    await learner("z1", 3);
    const first = await service.startSitting({ userId: "z1", language: "de", now: NOW });
    const again = await service.startSitting({ userId: "z1", language: "de", now: NOW });
    expect(first.ok && again.ok && first.data.id === again.data.id).toBe(true);
    await play("z1", (first as { ok: true; data: SittingView }).data.id, 4);
    const next = await service.startSitting({ userId: "z1", language: "de", now: minutes(1) });
    expect(next.ok && next.data.id !== (first as { ok: true; data: SittingView }).data.id).toBe(true);
  });
});

describe("PATCH /api/user/progress", () => {
  it("lowers freely and refuses to raise", async () => {
    await learner("g1", 4);
    const { PATCH } = await import("@/app/api/user/progress/route");
    const patch = (level: number) => PATCH(new Request("http://localhost/api/user/progress", { method: "PATCH", body: JSON.stringify({ language: "de", level }) }));
    state.userId = "g1";
    const up = await patch(5);
    expect(up.status).toBe(403);
    expect(await up.json()).toMatchObject({ code: "level_test_required" });
    expect(await levelOf("g1")).toBe(4);
    expect((await patch(4)).status).toBe(200);
    const down = await patch(2);
    expect(down.status).toBe(200);
    expect(await down.json()).toMatchObject({ level: 2 });
    expect(await levelOf("g1")).toBe(2);
    expect((await patch(3)).status).toBe(403);
    state.userId = null;
    expect((await patch(1)).status).toBe(401);
  });
});
