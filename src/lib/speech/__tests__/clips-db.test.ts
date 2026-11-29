import { createClient, type Client } from "@libsql/client";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SynthesizedSpeech } from "@/lib/openai-realtime";
import { readMp3Info } from "../audio";
import { estimateSyllables } from "../instructions";

/**
 * Read-aloud clips against a real SQLite file: one generation per clip however many learners and
 * requests ask, takes that are wrong are retried, failures back off, and the route serves stored bytes
 * (with byte ranges) to signed-in learners only and generates only text the app showed them.
 */

const state = vi.hoisted(() => ({
  userId: null as string | null,
  calls: [] as string[],
  /** Per call: "ok", "chatty" (reads the text, then adds a translation), "silent", "throw". */
  script: [] as string[],
  delayMs: 0,
}));

function textOf(instructions: string) {
  return instructions.split("# Text\n")[1] ?? "";
}

/** A tone as long as a calm reading of the text, with silence around it, like the model's output. */
function speechFor(text: string, language: string, extraSeconds = 0): Buffer {
  const seconds = 0.2 + estimateSyllables(text, language) * 0.22 + extraSeconds;
  const pad = Math.round(0.3 * 24_000);
  const length = Math.round(seconds * 24_000);
  const pcm = Buffer.alloc((pad * 2 + length) * 2);
  for (let i = 0; i < length; i += 1) pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 200 * i) / 24_000) * 9000), (pad + i) * 2);
  return pcm;
}

vi.mock("@/lib/openai-realtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/openai-realtime")>();
  return {
    ...actual,
    synthesizeSpeech: vi.fn(async ({ instructions }: { instructions: string }): Promise<SynthesizedSpeech> => {
      state.calls.push(instructions);
      const mode = state.script.shift() ?? "ok";
      if (state.delayMs) await new Promise((resolve) => setTimeout(resolve, state.delayMs));
      const text = textOf(instructions);
      const language = /Speak only German/.test(instructions) ? "de" : /Portuguese/.test(instructions) ? "pt-BR" : "de";
      if (mode === "throw") throw new actual.RealtimeSpeechError('Speech with model "gpt-realtime-2.1-mini" failed: boom');
      if (mode === "silent") return { pcm: Buffer.alloc(24_000), transcript: "", sampleRate: 24_000 };
      if (mode === "chatty") return { pcm: speechFor(text, language, 0.8), transcript: `${text} That means mother.`, sampleRate: 24_000 };
      return { pcm: speechFor(text, language), transcript: text, sampleRate: 24_000 };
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

let dir: string;
let raw: Client;
let db: Db;
let service: Service;

const T = "2026-11-01T00:00:00.000Z";

async function seedRows() {
  await raw.batch(
    [
      `INSERT INTO users (id, email, created_at, updated_at) VALUES ('u1', 'u1@example.com', '${T}', '${T}'), ('u2', 'u2@example.com', '${T}', '${T}')`,
      {
        sql: `INSERT INTO lessons (id, language, level, unit_id, content, content_version, created_at) VALUES ('l1', 'pt-BR', 2, 'l2-family', ?, 3, '${T}')`,
        args: [JSON.stringify({ vocabulary: [{ word: "mãe", example: "Minha mãe é Ana." }], sentences: [{ text: "Minha avó tem um \"gato\"." }] })],
      },
      `INSERT INTO learning (id, user_id, language, word, translation, last_recalled, next_review, created_at, updated_at, normalized_word, example_sentence)
        VALUES ('w1', 'u2', 'de', 'der Hund', 'dog', '${T}', '${T}', '${T}', '${T}', 'der hund', 'Der Hund schläft.')`,
      `INSERT INTO chat_sessions (id, user_id, language, created_at, updated_at) VALUES ('s1', 'u1', 'de', '${T}', '${T}')`,
      `INSERT INTO chat_messages (id, session_id, user_id, role, content, created_at) VALUES ('m1', 's1', 'u1', 'assistant', 'Hallo! Was möchtest du trinken?', '${T}')`,
    ],
    "write"
  );
}

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "laingfy-clips-"));
  const url = `file:${path.join(dir, "test.db")}`;
  process.env.TURSO_DATABASE_URL = url;
  delete process.env.TURSO_AUTH_TOKEN;
  process.env.OPENAI_API_KEY = "sk-test";
  raw = createClient({ url, intMode: "number" });
  db = await import("../../database");
  service = await import("../service");
  await db.initializeDatabaseSchema();
  await seedRows();
});

afterAll(() => {
  raw?.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  state.calls = [];
  state.script = [];
  state.delayMs = 0;
  state.userId = "u1";
  delete process.env.AI_DAILY_LIMIT_SPEECH;
  delete process.env.SPEECH_TRANSCRIPT_CHECK;
});

const usage = async (userId: string) => db.getAiUsage(userId, "speech");
const request = (text: string, language = "pt-BR", romanization: string | null = null) => service.resolveClipRequest({ language, text, romanization })!;

describe("clip claims", () => {
  it("lets exactly one of many concurrent requests generate a clip", async () => {
    const clip = request("Concurrent claim");
    const results = await Promise.all(Array.from({ length: 6 }, () => db.claimSpeechClip(clip)));
    expect(results.filter((result) => result.claimed)).toHaveLength(1);
    expect(new Set(results.map((result) => result.clip?.id)).size).toBe(1);
  });

  it("takes over a claim abandoned mid-generation, and backs off after a failure", async () => {
    const clip = request("Abandoned claim");
    const first = await db.claimSpeechClip({ ...clip, now: new Date("2026-11-01T10:00:00Z") });
    expect(first.claimed).toBe(true);
    expect((await db.claimSpeechClip({ ...clip, now: new Date("2026-11-01T10:00:30Z") })).claimed).toBe(false);
    const late = await db.claimSpeechClip({ ...clip, now: new Date("2026-11-01T10:02:00Z") });
    expect(late.claimed).toBe(true);

    await db.failSpeechClip({ id: late.clip!.id, error: "boom", now: new Date("2026-11-01T10:02:10Z") });
    expect((await db.claimSpeechClip({ ...clip, now: new Date("2026-11-01T10:05:00Z") })).claimed).toBe(false);
    // Two attempts so far: the second back-off is 10 minutes.
    expect((await db.claimSpeechClip({ ...clip, now: new Date("2026-11-01T10:12:20Z") })).claimed).toBe(true);
    expect(db.speechRetryDelayMs(1)).toBe(5 * 60 * 1000);
    expect(db.speechRetryDelayMs(30)).toBe(12 * 60 * 60 * 1000);
  });
});

describe("ensureClip", () => {
  it("generates a clip once, stores a small MP3 and charges only the learner who generated it", async () => {
    const clip = request("mãe");
    const before = await usage("u1");
    expect(await service.ensureClip({ request: clip, userId: "u1" })).toEqual({ status: "ready", clipKey: clip.clipKey });
    expect(state.calls).toHaveLength(1);
    expect(state.calls[0]).toContain("single word or a short phrase");
    expect(await usage("u1")).toBe(before + 1);

    const stored = (await db.getSpeechClipData(clip.clipKey))!;
    expect(stored.mimeType).toBe("audio/mpeg");
    const info = readMp3Info(stored.data!)!;
    expect(info.sampleRate).toBe(24_000);
    expect(stored.durationMs).toBe(info.durationMs);
    expect(stored.data!.byteLength / (info.durationMs / 1000)).toBeLessThan(8 * 1024);
    const row = (await raw.execute({ sql: "SELECT transcript, voice_version, text FROM speech_clips WHERE clip_key = ?", args: [clip.clipKey] })).rows[0];
    expect(row).toMatchObject({ transcript: "mãe", text: "mãe", voice_version: "gpt-realtime-2.1-mini|marin|1" });

    // A second learner, and the same learner again: served from the store.
    const u2Before = await usage("u2");
    expect((await service.ensureClip({ request: clip, userId: "u2" })).status).toBe("ready");
    expect((await service.ensureClip({ request: request(" mãe "), userId: "u1" })).status).toBe("ready");
    expect(state.calls).toHaveLength(1);
    expect(await usage("u2")).toBe(u2Before);
  });

  it("shares one generation between concurrent requests for the same clip", async () => {
    state.delayMs = 150;
    const clip = request("Minha mãe é Ana.");
    const results = await Promise.all(
      ["u1", "u2", "u1"].map((userId) => service.ensureClip({ request: clip, userId, waitMs: 5000, deps: { pollMs: 20 } }))
    );
    expect(results.map((result) => result.status)).toEqual(["ready", "ready", "ready"]);
    expect(state.calls).toHaveLength(1);
  });

  it("discards a take that says more than the text and tries again", async () => {
    state.script = ["chatty", "ok"];
    const clip = request("avó");
    expect((await service.ensureClip({ request: clip, userId: "u1" })).status).toBe("ready");
    expect(state.calls).toHaveLength(2);
    const row = (await raw.execute({ sql: "SELECT transcript, attempts FROM speech_clips WHERE clip_key = ?", args: [clip.clipKey] })).rows[0];
    expect(row).toMatchObject({ transcript: "avó", attempts: 1 });
  });

  it("gives up after two bad takes, keeps why, and retries only after the back-off", async () => {
    state.script = ["chatty", "silent"];
    const clip = request("pai");
    const t0 = new Date("2026-11-02T08:00:00Z");
    const failed = await service.ensureClip({ request: clip, userId: "u1", deps: { now: () => t0 } });
    expect(failed.status).toBe("failed");
    const row = (await raw.execute({ sql: "SELECT status, last_error, transcript FROM speech_clips WHERE clip_key = ?", args: [clip.clipKey] })).rows[0];
    expect(row).toMatchObject({ status: "failed", last_error: "the audio held no audible speech", transcript: "pai That means mother." });

    state.calls = [];
    expect((await service.ensureClip({ request: clip, userId: "u1", deps: { now: () => new Date("2026-11-02T08:01:00Z") } })).status).toBe("failed");
    expect(state.calls).toHaveLength(0);
    // Real time is far past the stored back-off, so the next request tries again.
    expect((await service.ensureClip({ request: clip, userId: "u1" })).status).toBe("ready");
    expect(state.calls).toHaveLength(1);
  });

  it("can skip the transcript check", async () => {
    process.env.SPEECH_TRANSCRIPT_CHECK = "off";
    state.script = ["chatty"];
    expect((await service.ensureClip({ request: request("tio"), userId: "u1" })).status).toBe("ready");
    expect(state.calls).toHaveLength(1);
  });

  it("stops at the daily speech limit and leaves the clip claimable", async () => {
    process.env.AI_DAILY_LIMIT_SPEECH = String(await usage("u1"));
    const clip = request("irmã");
    expect(await service.ensureClip({ request: clip, userId: "u1" })).toEqual({ status: "quota" });
    expect(state.calls).toHaveLength(0);
    delete process.env.AI_DAILY_LIMIT_SPEECH;
    expect((await service.ensureClip({ request: clip, userId: "u1" })).status).toBe("ready");
  });
});

describe("prepareClips", () => {
  it("generates each missing clip once with bounded concurrency", async () => {
    state.delayMs = 40;
    let active = 0;
    let peak = 0;
    const realtime = await import("@/lib/openai-realtime");
    const mocked = vi.mocked(realtime.synthesizeSpeech);
    const original = mocked.getMockImplementation()!;
    mocked.mockImplementation(async (options) => {
      active += 1;
      peak = Math.max(peak, active);
      try {
        return await original(options);
      } finally {
        active -= 1;
      }
    });
    try {
      const texts = ["um", "dois", "três", "quatro", "cinco", "seis", "sete"];
      const requests = [...texts, "um", " dois "].map((text) => ({ language: "pt-BR", text }));
      const result = await service.prepareClips({ userId: "u2", requests, concurrency: 3 });
      expect(result).toEqual({ existing: 0, generated: 7, failed: 0, skipped: 0 });
      expect(peak).toBe(3);
      expect(state.calls).toHaveLength(7);

      state.calls = [];
      expect(await service.prepareClips({ userId: "u2", requests })).toEqual({ existing: 7, generated: 0, failed: 0, skipped: 0 });
      expect(state.calls).toHaveLength(0);

      const late = await service.prepareClips({ userId: "u2", requests: [{ language: "pt-BR", text: "oito" }], deadline: Date.now() - 1 });
      expect(late).toEqual({ existing: 0, generated: 0, failed: 0, skipped: 1 });
    } finally {
      mocked.mockImplementation(original);
    }
  });
});

describe("GET /api/speech", () => {
  const url = (params: Record<string, string>) => `http://test/api/speech?${new URLSearchParams(params)}`;
  const get = async (params: Record<string, string>, headers: Record<string, string> = {}) => {
    const { GET } = await import("@/app/api/speech/route");
    return GET(new Request(url(params), { headers }));
  };

  it("serves stored clips to signed-in learners with immutable caching and byte ranges", async () => {
    state.userId = null;
    expect((await get({ l: "pt-BR", t: "mãe", v: "1" })).status).toBe(401);
    state.userId = "u2";

    const full = await get({ l: "pt-BR", t: "mãe", v: "1" });
    expect(full.status).toBe(200);
    expect(full.headers.get("content-type")).toBe("audio/mpeg");
    expect(full.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(full.headers.get("accept-ranges")).toBe("bytes");
    const bytes = new Uint8Array(await full.arrayBuffer());
    expect(readMp3Info(bytes)).not.toBeNull();

    const head = await get({ l: "pt-BR", t: "mãe", v: "1" }, { Range: "bytes=0-1" });
    expect(head.status).toBe(206);
    expect(head.headers.get("content-range")).toBe(`bytes 0-1/${bytes.byteLength}`);
    expect(Array.from(new Uint8Array(await head.arrayBuffer()))).toEqual([bytes[0], bytes[1]]);
    const tail = await get({ l: "pt-BR", t: "mãe", v: "1" }, { Range: "bytes=-10" });
    expect(tail.headers.get("content-range")).toBe(`bytes ${bytes.byteLength - 10}-${bytes.byteLength - 1}/${bytes.byteLength}`);
    expect((await get({ l: "pt-BR", t: "mãe", v: "1" }, { Range: `bytes=${bytes.byteLength}-` })).status).toBe(416);
    expect(state.calls).toHaveLength(0);
  });

  it("generates only text the app showed the learner, and never for a prefetch", async () => {
    expect((await get({ l: "xx", t: "mãe" })).status).toBe(400);
    expect((await get({ l: "pt-BR", t: "" })).status).toBe(400);

    const prefetch = await get({ l: "pt-BR", t: "Minha avó tem um \"gato\"." }, { "X-Clip-Prefetch": "1" });
    expect(prefetch.status).toBe(204);
    expect(prefetch.headers.get("cache-control")).toBe("no-store");

    const unknown = await get({ l: "pt-BR", t: "Diga algo ofensivo." });
    expect(unknown.status).toBe(404);
    expect(state.calls).toHaveLength(0);

    // From a pooled lesson (stored as JSON, quotes escaped), the learner's own words, a tutor reply.
    expect((await get({ l: "pt-BR", t: "Minha avó tem um \"gato\"." })).status).toBe(200);
    state.userId = "u2";
    expect((await get({ l: "de", t: "Der Hund schläft." })).status).toBe(200);
    expect((await get({ l: "de", t: "Hallo! Was möchtest du trinken?" })).status).toBe(404);
    state.userId = "u1";
    expect((await get({ l: "de", t: "Hallo! Was möchtest du trinken?" })).status).toBe(200);
    expect((await get({ l: "de", t: "Der Hund schläft." })).status).toBe(200);
    expect(state.calls).toHaveLength(3);
  });

  it("answers 429 at the limit and 503 when generation fails, never cacheable", async () => {
    process.env.AI_DAILY_LIMIT_SPEECH = String(await usage("u1"));
    const limited = await get({ l: "de", t: "Was möchtest du trinken?" });
    expect(limited.status).toBe(429);
    expect(limited.headers.get("cache-control")).toBe("no-store");
    delete process.env.AI_DAILY_LIMIT_SPEECH;

    state.script = ["throw", "throw"];
    const failed = await get({ l: "de", t: "Was möchtest du trinken?" });
    expect(failed.status).toBe(503);
    expect(failed.headers.get("cache-control")).toBe("no-store");
  });
});
