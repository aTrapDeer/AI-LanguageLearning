import { createClient, type Client } from "@libsql/client";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getUnitById, type CurriculumUnit } from "@/lib/curriculum";
import { migrateSchema } from "@/lib/db/schema";
import type { SynthesizedSpeech } from "@/lib/openai-realtime";
import { speechClipUrl } from "@/lib/speech/text";
import { validateLessonContent } from "@/lib/lesson/content";
import { getStarterContent } from "@/lib/lesson/starter-content";
import { validateStoryContent, type StoryContent } from "../content";
import type { StoryVocabulary } from "../generate";
import { storyXpWorth } from "../rules";
import { germanWorkStory } from "./fixtures";

/**
 * Stories against a real SQLite file that starts from the schema as it is before stories existed: one
 * generation per unit however many learners ask at once, one clip per line in its speaker's voice and
 * none twice, server-side grading where the first answer counts, the best score kept, XP paid once
 * (a replay only for an improved best, even when two completions race), and /api/speech generating
 * story lines only in their speaker's voice.
 */

const state = vi.hoisted(() => ({
  userId: null as string | null,
  /** Every synthesis: the text read and the voice asked for. */
  calls: [] as Array<{ text: string; voice: string | null }>,
}));

/** A tone whose pitch depends on the voice (the stub's stand-in for two different people). */
function speech(text: string, voice: string | null): Buffer {
  const hz = voice === "cedar" ? 110 : 230;
  const seconds = 0.3 + Array.from(text).length * 0.05;
  const pad = 7200;
  const length = Math.round(seconds * 24_000);
  const pcm = Buffer.alloc((pad * 2 + length) * 2);
  for (let i = 0; i < length; i += 1) pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / 24_000) * 9000), (pad + i) * 2);
  return pcm;
}

vi.mock("@/lib/openai-realtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/openai-realtime")>();
  return {
    ...actual,
    synthesizeSpeech: vi.fn(async ({ instructions, voice }: { instructions: string; voice?: string }): Promise<SynthesizedSpeech> => {
      const text = instructions.split("# Text\n")[1] ?? "";
      state.calls.push({ text, voice: voice ?? null });
      return { pcm: speech(text, voice ?? null), transcript: text, sampleRate: 24_000 };
    }),
  };
});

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

type Db = typeof import("../../database");
type Service = typeof import("../service");
type Store = typeof import("../store");

let dir: string;
let raw: Client;
let db: Db;
let service: Service;
let store: Store;

const T = "2026-11-01T00:00:00.000Z";
const WORK_UNIT = getUnitById("l5-work")!;

function workStory(): StoryContent {
  const result = validateStoryContent(germanWorkStory(), { language: "de", level: 5 });
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.content;
}

/** A valid stored lesson (the German starter's content), pooled for the work unit. */
function starterLesson() {
  const result = validateLessonContent(getStarterContent("de", "l1-greetings"), "de");
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.content;
}

function fakeGenerator(delayMs = 0) {
  const calls: Array<{ unit: string; vocabulary: StoryVocabulary }> = [];
  const generate = vi.fn(async ({ unit, vocabulary }: { language: string; unit: CurriculumUnit; vocabulary: StoryVocabulary }) => {
    calls.push({ unit: unit.id, vocabulary });
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    return workStory();
  });
  return { calls, generate };
}

/** The schema as it is before this change, with a learner's existing data in it. */
async function createPreviousDatabase(url: string) {
  const client = createClient({ url, intMode: "number" });
  await migrateSchema(client);
  await client.batch(
    [
      `INSERT INTO users (id, name, email, password, active_language, learning_languages, account_setup, created_at, updated_at)
        VALUES ('u-old', 'Old', 'old@example.com', '$2a$12$hash', 'de', '["de"]', 1, '${T}', '${T}')`,
      `INSERT INTO progress (id, user_id, language, level, xp, created_at, updated_at) VALUES ('p-old', 'u-old', 'de', 2, 340, '${T}', '${T}')`,
      {
        sql: `INSERT INTO lessons (id, language, level, unit_id, content, content_version, created_at) VALUES ('l-old', 'de', 5, 'l5-work', ?, 3, '${T}')`,
        args: [JSON.stringify(starterLesson())],
      },
    ],
    "write"
  );
  client.close();
}

async function learner(id: string, passed: string[], level = 1) {
  await raw.batch(
    [
      `INSERT INTO users (id, email, active_language, learning_languages, account_setup, created_at, updated_at)
        VALUES ('${id}', '${id}@example.com', 'de', '["de"]', 1, '${T}', '${T}')`,
      `INSERT INTO progress (id, user_id, language, level, xp, created_at, updated_at) VALUES ('p-${id}', '${id}', 'de', ${level}, 0, '${T}', '${T}')`,
      ...passed.map(
        (unitId, index) => `INSERT INTO lesson_attempts (id, user_id, lesson_id, language, level, unit_id, status, stars, started_at, updated_at, completed_at)
          VALUES ('a-${id}-${index}', '${id}', 'l-old', 'de', 1, '${unitId}', 'completed', 2, '${T}', '${T}', '${T}')`
      ),
    ],
    "write"
  );
}

const count = async (sql: string, args: Array<string | number> = []) => Number((await raw.execute({ sql, args })).rows[0].n);
const xpOf = async (userId: string) => count("SELECT xp AS n FROM progress WHERE user_id = ? AND language = 'de'", [userId]);

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "laingfy-story-"));
  const url = `file:${path.join(dir, "test.db")}`;
  await createPreviousDatabase(url);
  process.env.TURSO_DATABASE_URL = url;
  delete process.env.TURSO_AUTH_TOKEN;
  delete process.env.OPENAI_API_KEY;
  raw = createClient({ url, intMode: "number" });
  db = await import("../../database");
  service = await import("../service");
  store = await import("../store");
});

afterAll(() => {
  raw?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  state.calls = [];
  state.userId = null;
  delete process.env.OPENAI_API_KEY;
  delete process.env.AI_DAILY_LIMIT_TEXT;
});

describe("schema", () => {
  it("adds the story tables to an existing database without touching its data, idempotently", async () => {
    await store.ensureStoryTables();
    store.resetStoryTablesForTests();
    await store.ensureStoryTables();
    const tables = (await raw.execute("SELECT name FROM sqlite_master WHERE type = 'table'")).rows.map((row) => String(row.name));
    expect(tables).toEqual(expect.arrayContaining(["unit_stories", "story_attempts", "story_results"]));
    expect(await xpOf("u-old")).toBe(340);
    expect(await count("SELECT COUNT(*) AS n FROM lessons")).toBe(1);
    const columns = (await raw.execute("PRAGMA table_info(unit_stories)")).rows.map((row) => String(row.name));
    expect(columns).toEqual(expect.arrayContaining(["language", "unit_id", "status", "content", "retry_after"]));
  });
});

describe("the pooled story per unit", () => {
  it("is written once however many learners ask at the same time, charged once, from the unit's lesson words", async () => {
    await learner("g1", []);
    const fake = fakeGenerator(80);
    const results = await Promise.all(
      Array.from({ length: 6 }, () => service.ensureUnitStory({ language: "de", unitId: WORK_UNIT.id, userId: "g1", waitMs: 5_000, deps: { generate: fake.generate, pollMs: 20 } }))
    );
    expect(fake.generate).toHaveBeenCalledTimes(1);
    expect(results.every((result) => result.status === "ready")).toBe(true);
    const ids = new Set(results.map((result) => (result.status === "ready" ? result.story.id : null)));
    expect(ids.size).toBe(1);
    expect(results.filter((result) => result.status === "ready" && result.created)).toHaveLength(1);
    expect(fake.calls[0].vocabulary.unitWords.map((item) => item.word)).toEqual(starterLesson().vocabulary.map((item) => item.word));
    // Earlier units (l4-*) have no pooled lessons here, so there are no earlier words.
    expect(fake.calls[0].vocabulary.earlierWords).toEqual([]);
    expect(await db.getAiUsage("g1", "text")).toBe(1);

    // A second learner later: straight from the pool.
    const again = await service.ensureUnitStory({ language: "de", unitId: WORK_UNIT.id, userId: "u-old", deps: { generate: fake.generate } });
    expect(again).toMatchObject({ status: "ready", created: false });
    expect(fake.generate).toHaveBeenCalledTimes(1);
    expect(await count("SELECT COUNT(*) AS n FROM unit_stories WHERE unit_id = ?", [WORK_UNIT.id])).toBe(1);
  });

  it("uses the hand-written story for the first unit without any model, and is unavailable elsewhere without one", async () => {
    const starter = await service.ensureUnitStory({ language: "ko", unitId: "l1-greetings", userId: null });
    expect(starter).toMatchObject({ status: "ready", created: false, story: { source: "starter", unitId: "l1-greetings" } });
    expect(await service.findUnitStory("ko", "l1-greetings")).toMatchObject({ source: "starter" });
    expect(await service.ensureUnitStory({ language: "ko", unitId: "l2-family", userId: null })).toEqual({ status: "unavailable" });
    expect(await service.findUnitStory("ko", "l2-family")).toBeNull();
    expect(await service.ensureUnitStory({ language: "ko", unitId: "nope", userId: null })).toEqual({ status: "unknown_unit" });
  });

  it("backs off after a failed generation unless a learner is waiting, and releases the claim when the quota is used up", async () => {
    const failing = vi.fn(async () => {
      throw new Error("model said no");
    });
    const unit = "l5-opinions";
    expect(await service.ensureUnitStory({ language: "de", unitId: unit, userId: null, deps: { generate: failing } })).toEqual({ status: "failed", error: "model said no" });
    expect(await service.ensureUnitStory({ language: "de", unitId: unit, userId: null, deps: { generate: failing } })).toEqual({ status: "failed", error: null });
    expect(failing).toHaveBeenCalledTimes(1);

    process.env.AI_DAILY_LIMIT_TEXT = "1";
    await learner("q1", []);
    await db.consumeAiQuota({ userId: "q1", kind: "text" });
    const fake = fakeGenerator();
    expect(await service.ensureUnitStory({ language: "de", unitId: unit, userId: "q1", force: true, deps: { generate: fake.generate } })).toEqual({ status: "quota" });
    expect(fake.generate).not.toHaveBeenCalled();
    delete process.env.AI_DAILY_LIMIT_TEXT;
    expect(await service.ensureUnitStory({ language: "de", unitId: unit, userId: null, force: true, deps: { generate: fake.generate } })).toMatchObject({ status: "ready", created: true });
  });
});

describe("story audio", () => {
  it("prepares one clip per line in its speaker's voice, and nothing on a second preparation", async () => {
    const speechDeps = { synthesize: async (instructions: string, voice?: string | null) => {
      const text = instructions.split("# Text\n")[1] ?? "";
      state.calls.push({ text, voice: voice ?? null });
      return { pcm: speech(text, voice ?? null), transcript: text, sampleRate: 24_000 };
    } };
    const deadline = Date.now() + 60_000;
    const first = await service.prepareUnitStory({ userId: "u-old", language: "de", unitId: "l1-greetings", deadline, deps: { speech: speechDeps } });
    const story = (await service.findUnitStory("de", "l1-greetings"))!;
    expect(first).toMatchObject({ status: "ready", clips: { generated: story.content.lines.length, failed: 0 } });
    expect(state.calls).toHaveLength(story.content.lines.length);
    story.content.lines.forEach((line, index) => {
      expect(state.calls[index]?.text ?? "").toBeTruthy();
      const call = state.calls.find((entry) => entry.text === line.text);
      expect(call?.voice).toBe(story.content.speakers[line.speaker].gender === "female" ? "marin" : "cedar");
    });
    expect(new Set(state.calls.map((call) => call.voice))).toEqual(new Set(["marin", "cedar"]));
    expect(await db.getAiUsage("u-old", "speech")).toBe(story.content.lines.length);

    state.calls = [];
    const second = await service.prepareUnitStory({ userId: "g1", language: "de", unitId: "l1-greetings", deadline, deps: { speech: speechDeps } });
    expect(second).toMatchObject({ status: "ready", clips: { existing: story.content.lines.length, generated: 0 } });
    expect(state.calls).toHaveLength(0);
  });

  it("serves story lines from /api/speech only in their speaker's voice, generating a missing one once", async () => {
    process.env.OPENAI_API_KEY = "sk-test";
    const { GET } = await import("@/app/api/speech/route");
    const story = (await service.findUnitStory("pt-BR", "l1-greetings"))!;
    const lucasLine = story.content.lines.find((line) => story.content.speakers[line.speaker].gender === "male")!;
    const url = (voice: string, text = lucasLine.text) => `http://localhost${speechClipUrl({ language: "pt-BR", text, voice })}`;
    state.userId = "u-old";

    const served = await GET(new Request(url("cedar")));
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("audio/mpeg");
    expect(state.calls).toEqual([{ text: lucasLine.text, voice: "cedar" }]);
    expect((await GET(new Request(url("cedar")))).status).toBe(200);
    expect(state.calls).toHaveLength(1);

    // The other speaker's voice for this line, a voice stories don't use, a text no story has.
    expect((await GET(new Request(url("marin")))).status).toBe(404);
    expect((await GET(new Request(url("alloy")))).status).toBe(400);
    expect((await GET(new Request(url("cedar", "Isto não está na história.")))).status).toBe(404);
    expect(state.calls).toHaveLength(1);
    state.userId = null;
    expect((await GET(new Request(url("cedar")))).status).toBe(401);
  });
});

describe("a learner's listen-through", () => {
  async function start(userId: string, unitId = "l1-greetings") {
    const result = await service.startStory({ userId, language: "de", unitId, waitMs: 0 });
    if (!result.ok || result.data.status !== "ready") throw new Error(`start failed: ${JSON.stringify(result)}`);
    return result.data;
  }

  /** The option ids for a question: the right one, and one wrong one (graded through the real service). */
  async function keyFor(userId: string, attemptId: string) {
    const attempt = await store.getStoryAttempt(userId, attemptId);
    const story = (await store.getStoryById(attempt!.storyId))!.content!;
    const { buildStoryQuestionItems } = await import("../questions");
    return buildStoryQuestionItems(story, attempt!.state.seed);
  }

  it("needs the unit's lesson passed first", async () => {
    await learner("s0", []);
    expect(await service.startStory({ userId: "s0", language: "de", unitId: "l1-greetings", waitMs: 0 })).toMatchObject({ ok: false, status: 403, code: "unit_locked" });
    expect(await service.startStory({ userId: "nobody", language: "de", unitId: "l1-greetings", waitMs: 0 })).toMatchObject({ ok: false, status: 409 });
  });

  it("grades on the server, counts the first answer, keeps the best score and pays XP once", async () => {
    await learner("s1", ["l1-greetings"]);
    await raw.execute({
      sql: `INSERT INTO learning (id, user_id, language, word, translation, last_recalled, next_review, created_at, updated_at, normalized_word, lemma_key, source)
        VALUES ('w-kaffee', 's1', 'de', 'Kaffee', 'coffee', ?, ?, ?, ?, 'kaffee', 'kaffee', 'journey')`,
      args: [T, T, T, T],
    });
    const learningBefore = await count("SELECT COUNT(*) AS n FROM learning WHERE user_id = 's1'");

    const opened = await start("s1");
    const { response } = opened;
    expect(response.lines.every((line) => line.voice === (response.speakers[line.speaker].gender === "female" ? "marin" : "cedar"))).toBe(true);
    expect(response.policy.transcript).toBe("visible");
    expect(JSON.stringify(response.questions)).not.toContain("correctOptionId");
    expect(response.best).toBeNull();

    const items = await keyFor("s1", response.attemptId);
    const wrongFirst = items[0].options.find((option) => option.id !== items[0].correctOptionId)!.id;
    const first = await service.answerStoryQuestion({ userId: "s1", attemptId: response.attemptId, questionId: "q1", optionId: wrongFirst });
    expect(first).toMatchObject({ ok: true, data: { correct: false, correctOptionId: items[0].correctOptionId, evidence: items[0].evidence, alreadyAnswered: false } });
    // Changing the answer afterwards does not count.
    const changed = await service.answerStoryQuestion({ userId: "s1", attemptId: response.attemptId, questionId: "q1", optionId: items[0].correctOptionId });
    expect(changed).toMatchObject({ ok: true, data: { correct: false, optionId: wrongFirst, alreadyAnswered: true } });
    expect(await service.answerStoryQuestion({ userId: "s1", attemptId: response.attemptId, questionId: "q7", optionId: "a" })).toMatchObject({ ok: false, status: 400 });
    expect(await service.answerStoryQuestion({ userId: "u-old", attemptId: response.attemptId, questionId: "q2", optionId: "a" })).toMatchObject({ ok: false, status: 404 });
    expect(await service.completeStory({ userId: "s1", attemptId: response.attemptId })).toMatchObject({ ok: false, code: "incomplete" });

    for (const item of items.slice(1)) {
      await service.answerStoryQuestion({ userId: "s1", attemptId: response.attemptId, questionId: item.id, optionId: item.correctOptionId });
    }
    const done = await service.completeStory({ userId: "s1", attemptId: response.attemptId, localDate: null });
    if (!done.ok) throw new Error(done.error);
    const day = done.data.activity!.localDate;
    expect(done.data).toMatchObject({ correctCount: 3, totalCount: 4, xpAwarded: storyXpWorth(3, 4), firstCompletion: true, best: { correct: 3, total: 4 } });
    expect(done.data.activity).toMatchObject({ xpGained: 14, leveledUp: false });
    expect(await xpOf("s1")).toBe(14);
    expect(await count("SELECT stories AS n FROM daily_activity WHERE user_id = 's1' AND local_date = ?", [day])).toBe(1);

    // Context evidence (and only context) for a word the learner has, in a line that answered a question
    // they got right ("Einen Kaffee, bitte"); no new words are added.
    expect(await count("SELECT context_correct AS n FROM learning WHERE id = 'w-kaffee'")).toBe(1);
    expect(await count("SELECT recognition_correct + recall_correct AS n FROM learning WHERE id = 'w-kaffee'")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM learning WHERE user_id = 's1'")).toBe(learningBefore);

    // Completing again pays nothing and returns the stored result.
    const repeat = await service.completeStory({ userId: "s1", attemptId: response.attemptId });
    expect(repeat).toMatchObject({ ok: true, data: { alreadyCompleted: true, activity: null, xpAwarded: 14 } });
    expect(await xpOf("s1")).toBe(14);

    // A perfect replay pays only the improvement; another perfect replay pays nothing.
    const replay = (await start("s1")).response;
    expect(replay.best).toEqual({ correct: 3, total: 4 });
    for (const item of await keyFor("s1", replay.attemptId)) {
      await service.answerStoryQuestion({ userId: "s1", attemptId: replay.attemptId, questionId: item.id, optionId: item.correctOptionId });
    }
    expect(await service.completeStory({ userId: "s1", attemptId: replay.attemptId, localDate: null })).toMatchObject({
      ok: true,
      data: { xpAwarded: storyXpWorth(4, 4) - storyXpWorth(3, 4), improved: true, firstCompletion: false, best: { correct: 4, total: 4 } },
    });
    const third = (await start("s1")).response;
    for (const item of await keyFor("s1", third.attemptId)) {
      await service.answerStoryQuestion({ userId: "s1", attemptId: third.attemptId, questionId: item.id, optionId: item.correctOptionId });
    }
    expect(await service.completeStory({ userId: "s1", attemptId: third.attemptId, localDate: null })).toMatchObject({ ok: true, data: { xpAwarded: 0, improved: false } });
    expect(await xpOf("s1")).toBe(storyXpWorth(4, 4));
    expect(await count("SELECT stories AS n FROM daily_activity WHERE user_id = 's1' AND local_date = ?", [day])).toBe(3);
    expect(await count("SELECT completions AS n FROM story_results WHERE user_id = 's1'")).toBe(3);

    const statuses = await service.listUnitStoryStatuses({ userId: "s1", language: "de", unitIds: ["l1-greetings", "l1-introductions"], passedUnitIds: ["l1-greetings"] });
    expect(statuses).toEqual({ "l1-greetings": { available: true, ready: true, completed: true, bestCorrect: 4, bestTotal: 4 }, "l1-introductions": null });
  });

  it("pays once when two perfect listen-throughs finish at the same moment", async () => {
    await learner("s2", ["l1-greetings"]);
    const attempts = [(await start("s2")).response, (await start("s2")).response];
    for (const attempt of attempts) {
      for (const item of await keyFor("s2", attempt.attemptId)) {
        await service.answerStoryQuestion({ userId: "s2", attemptId: attempt.attemptId, questionId: item.id, optionId: item.correctOptionId });
      }
    }
    const results = await Promise.all(attempts.map((attempt) => service.completeStory({ userId: "s2", attemptId: attempt.attemptId })));
    const paid = results.map((result) => (result.ok ? result.data.xpAwarded : -1)).sort((a, b) => a - b);
    expect(paid).toEqual([0, storyXpWorth(4, 4)]);
    expect(await xpOf("s2")).toBe(storyXpWorth(4, 4));
  });

  it("hides the transcript for an advanced learner and notes a reveal", async () => {
    await learner("s3", ["l1-greetings"], 7);
    const response = (await start("s3")).response;
    expect(response.policyLevel).toBe(7);
    expect(response.policy).toMatchObject({ transcript: "after_questions", translations: "after_questions" });
    await service.revealStoryTranscript({ userId: "s3", attemptId: response.attemptId });
    for (const item of await keyFor("s3", response.attemptId)) {
      await service.answerStoryQuestion({ userId: "s3", attemptId: response.attemptId, questionId: item.id, optionId: item.correctOptionId });
    }
    expect(await service.completeStory({ userId: "s3", attemptId: response.attemptId })).toMatchObject({ ok: true, data: { transcriptRevealed: true, xpAwarded: storyXpWorth(4, 4) } });
  });
});

describe("prepared with the unit's lesson", () => {
  it("writes the unit's story and its clips in the background, from the lesson just prepared", async () => {
    const prepare = await import("@/lib/lesson/prepare");
    const { getStarterContent } = await import("@/lib/lesson/starter-content");
    const { validateLessonContent } = await import("@/lib/lesson/content");
    const lessonContent = validateLessonContent(getStarterContent("de", "l1-greetings"), "de");
    if (!lessonContent.ok) throw new Error("starter lesson invalid");
    const generateContent = vi.fn(async () => lessonContent.content);
    const fake = fakeGenerator();
    const synthesize = vi.fn(async (instructions: string, voice?: string | null) => {
      const text = instructions.split("# Text\n")[1] ?? "";
      return { pcm: speech(text, voice ?? null), transcript: text, sampleRate: 24_000 };
    });
    const result = await prepare.prepareLesson({
      userId: "u-old",
      language: "de",
      unitId: "l6-news",
      deadline: Date.now() + 60_000,
      deps: { generateContent, story: { generate: fake.generate, speech: { synthesize } } },
    });
    expect(result).toMatchObject({ status: "ready", source: "generated", story: { status: "ready", created: true } });
    expect(fake.calls[0].vocabulary.unitWords.map((item) => item.word)).toEqual(lessonContent.content.vocabulary.map((item) => item.word));
    const lines = workStory().lines;
    expect(result.status === "ready" && result.story?.status === "ready" ? result.story.clips?.generated : -1).toBe(lines.length);
    expect(new Set(synthesize.mock.calls.map((call) => call[1]))).toEqual(new Set(["marin", "cedar"]));
  });
});
