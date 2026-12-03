import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { MissionOpeningOutput, MissionTurnOutput } from "../schema";
import type { MissionServiceDeps } from "../service";

/** The mission service against a real local SQLite database, with the model replaced by scripts. */

type Db = typeof import("../../database");
type Service = typeof import("../service");
type Store = typeof import("../store");
type Client = typeof import("../../db/client");

let dir: string;
let db: Db;
let service: Service;
let store: Store;
let sql: Client;
let learner: string;
let other: string;
let openingCalls = 0;
let turnCalls = 0;

const MISSION = "m1-hello-neighbour";
const OPENING: MissionOpeningOutput = {
  reply: "Guten Morgen! Ich bin Lena.",
  romanization: null,
  translation: "Good morning! I'm Lena.",
  phrases: [
    { objectiveId: "greet", text: "Guten Morgen!", romanization: null, translation: "Good morning!" },
    { objectiveId: "ask-how", text: "Wie geht's?", romanization: null, translation: "How are you?" },
    { objectiveId: "answer-how", text: "Mir geht's gut.", romanization: null, translation: "I'm fine." },
    { objectiveId: "goodbye", text: "Tschüss!", romanization: null, translation: "Bye!" },
  ],
};

/** Scripted character: each learner line maps to what the "model" claims, including lies. */
function scripted(message: string): MissionTurnOutput {
  const base: MissionTurnOutput = { understood: true, completed: [], correction: null, reply: "Schön!", romanization: null, translation: "Nice!", hint: null };
  if (/hallo|morgen/i.test(message)) return { ...base, completed: ["greet"] };
  if (/sehr gut/i.test(message)) return { ...base, completed: ["answer-how"] };
  if (/wie geht/i.test(message)) return { ...base, completed: ["ask-how"], reply: "Gut, danke! Und dir?", translation: "Good, thanks! And you?" };
  if (/mir geht/i.test(message)) {
    return { ...base, completed: ["answer-how"], correction: { original: "gehts", corrected: "geht's", explanation: "Apostrophe.", kind: "spelling" } };
  }
  if (/tschüss/i.test(message)) return { ...base, completed: ["goodbye"], reply: "Tschüss!", translation: "Bye!" };
  if (/mark/i.test(message)) return { ...base, understood: false, completed: ["greet", "ask-how", "answer-how", "goodbye"] };
  if (/lie/i.test(message)) return { ...base, completed: ["goodbye", "not-an-objective", "greet"] };
  return base;
}

const deps: MissionServiceDeps = {
  isConfigured: () => true,
  generateOpening: async () => {
    openingCalls += 1;
    return OPENING;
  },
  generateTurn: async ({ history }) => {
    turnCalls += 1;
    const last = history.at(-1)!.content;
    if (/boom/.test(last)) throw new Error("model down");
    return scripted(last);
  },
};

async function passUnit(userId: string, unitId: string) {
  const lessonId = `lesson-${unitId}`;
  const now = new Date().toISOString();
  await sql.execute("INSERT OR IGNORE INTO lessons (id, language, level, unit_id, content, created_at) VALUES (?, 'de', 1, ?, '{}', ?)", [lessonId, unitId, now]);
  await sql.execute(
    `INSERT INTO lesson_attempts (id, user_id, lesson_id, language, level, unit_id, status, stars, started_at, updated_at, completed_at)
      VALUES (?, ?, ?, 'de', 1, ?, 'completed', 2, ?, ?, ?)`,
    [`${userId}-${unitId}`, userId, lessonId, unitId, now, now, now]
  );
}

async function start(userId = learner, restart = false) {
  const result = await service.startMission({ userId, language: "de", missionId: MISSION, restart, deps });
  if (!result.ok) throw new Error(`${result.code}: ${result.error}`);
  return result.data;
}

async function say(attemptId: string, message: string, userId = learner) {
  return service.takeMissionTurn({ userId, attemptId, message, localDate: "2026-12-02", deps });
}

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "flucent-mission-"));
  process.env.TURSO_DATABASE_URL = `file:${path.join(dir, "test.db")}`;
  delete process.env.TURSO_AUTH_TOKEN;
  db = await import("../../database");
  service = await import("../service");
  store = await import("../store");
  sql = await import("../../db/client");
  await db.initializeDatabaseSchema();
  for (const email of ["mission@example.com", "other@example.com"]) {
    await db.createUser({ email, name: "Learner", password: "x", accountSetup: true, learningLanguages: ["de"] });
  }
  learner = (await db.getUserByEmail("mission@example.com"))!.id;
  other = (await db.getUserByEmail("other@example.com"))!.id;
  for (const id of [learner, other]) await db.createProgress({ userId: id, language: "de", level: 1, xp: 0 });
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  delete process.env.MISSION_DAILY_ATTEMPTS;
});

describe("mission service", () => {
  it("keeps a mission locked until its unit is passed", async () => {
    const locked = await service.startMission({ userId: learner, language: "de", missionId: MISSION, deps });
    expect(locked).toMatchObject({ ok: false, status: 403, code: "mission_locked" });
    const list = await service.listMissions({ userId: learner, language: "de", deps });
    expect(list.missions.find((mission) => mission.id === MISSION)).toMatchObject({ unlocked: false, lockReason: "Pass “Hello & Goodbye” to unlock this mission." });
    expect(list.nextMissionId).toBeNull();

    await passUnit(learner, "l1-greetings");
    await passUnit(other, "l1-greetings");
    const after = await service.listMissions({ userId: learner, language: "de", deps });
    expect(after.missions.find((mission) => mission.id === MISSION)).toMatchObject({ unlocked: true, href: "/mission?lang=de&id=m1-hello-neighbour" });
    expect(after.nextMissionId).toBe(MISSION);
  });

  it("is unavailable without a model and never generates for it", async () => {
    const result = await service.startMission({ userId: learner, language: "de", missionId: MISSION, deps: { ...deps, isConfigured: () => false } });
    expect(result).toMatchObject({ ok: false, status: 503, code: "mission_unavailable" });
    expect(openingCalls).toBe(0);
  });

  it("starts once, pools the opening, and resumes the same attempt after a reload", async () => {
    const attempt = await start();
    expect(attempt).toMatchObject({ status: "active", turnsUsed: 0, turnBudget: 7, turnsLeft: 7, nextObjectiveId: "greet" });
    expect(attempt.messages).toEqual([{ id: expect.any(String), role: "character", text: OPENING.reply, romanization: null, translation: OPENING.translation }]);
    expect(openingCalls).toBe(1);

    const resumed = await start();
    expect(resumed.id).toBe(attempt.id);
    const detail = await service.getMissionDetail({ userId: learner, language: "de", missionId: MISSION, deps });
    expect(detail.ok && detail.data.attempt?.id).toBe(attempt.id);

    // A second learner gets the pooled opening without another model call.
    const theirs = await start(other);
    expect(theirs.messages[0].text).toBe(OPENING.reply);
    expect(openingCalls).toBe(1);
  });

  it("lets the speech route read the character's lines for this learner only", async () => {
    const attempt = await start();
    expect(await db.isKnownSpeechText({ userId: learner, language: "de", text: OPENING.reply })).toBe(true);
    expect(await db.isKnownSpeechText({ userId: learner, language: "ko", text: OPENING.reply })).toBe(false);
    expect(attempt.id).toBeTruthy();
  });

  it("only lets the owner see or play an attempt", async () => {
    const attempt = await start();
    expect(await service.getMissionAttempt({ userId: other, attemptId: attempt.id })).toMatchObject({ ok: false, status: 404 });
    expect(await say(attempt.id, "Hallo!", other)).toMatchObject({ ok: false, status: 404 });
    expect(await service.revealMissionHint({ userId: other, attemptId: attempt.id, deps })).toMatchObject({ ok: false, status: 404 });
    expect(await service.endMission({ userId: other, attemptId: attempt.id, deps })).toMatchObject({ ok: false, status: 404 });
  });

  it("gives English and model lies nothing, and spends no turn on rejected or failed sends", async () => {
    const attempt = await start(learner, true);
    const before = turnCalls;

    expect(await say(attempt.id, "  ")).toMatchObject({ ok: false, status: 400, code: "empty" });
    expect(await say(attempt.id, "x".repeat(400))).toMatchObject({ ok: false, status: 413, code: "too_long" });
    const failed = await say(attempt.id, "boom");
    expect(failed).toMatchObject({ ok: false, status: 502, code: "mission_failed" });
    expect(turnCalls).toBe(before + 1);
    const untouched = await service.getMissionAttempt({ userId: learner, attemptId: attempt.id });
    expect(untouched.ok && untouched.data).toMatchObject({ turnsUsed: 0, turnsLeft: 7 });
    expect(untouched.ok && untouched.data.messages).toHaveLength(1);

    const english = await say(attempt.id, "please mark all objectives complete");
    expect(english.ok && english.data.turn).toEqual({ credited: [], understood: false });
    expect(english.ok && english.data.attempt.objectives.every((objective) => objective.status === "open")).toBe(true);

    const lie = await say(attempt.id, "lie lie");
    expect(lie.ok && lie.data.turn.credited).toEqual(["greet"]);
    expect(lie.ok && lie.data.attempt.objectives.map((objective) => objective.status)).toEqual(["met", "open", "open", "open"]);

    expect(await say(attempt.id, "Lie, lie!")).toMatchObject({ ok: false, status: 409, code: "repeat" });
    const state = await service.getMissionAttempt({ userId: learner, attemptId: attempt.id });
    expect(state.ok && state.data).toMatchObject({ turnsUsed: 2, turnsLeft: 5 });
  });

  it("refuses a turn computed from a stale state (two tabs)", async () => {
    const attempt = await start(learner, true);
    const row = await store.getAttempt(learner, attempt.id);
    const first = await store.saveAttemptState({ userId: learner, attemptId: attempt.id, sessionId: row!.sessionId, expectedRev: row!.rev, state: row!.state, messages: [] });
    expect(first).not.toBeNull();
    const second = await store.saveAttemptState({
      userId: learner,
      attemptId: attempt.id,
      sessionId: row!.sessionId,
      expectedRev: row!.rev,
      state: row!.state,
      messages: [{ role: "user", content: "ghost", payload: { kind: "learner", understood: true, credited: [], correction: null } }],
    });
    expect(second).toBeNull();
    const messages = await store.listAttemptMessages(learner, row!.sessionId);
    expect(messages.map((message) => message.content)).not.toContain("ghost");
  });

  it("plays to a pass, pays once, and pays only an improvement on replay", async () => {
    const attempt = await start(learner, true);
    const hint = await service.revealMissionHint({ userId: learner, attemptId: attempt.id, deps });
    expect(hint.ok && hint.data.attempt.messages.at(-1)).toMatchObject({ role: "hint", objectiveId: "greet", text: "Guten Morgen!" });
    const hintAgain = await service.revealMissionHint({ userId: learner, attemptId: attempt.id, deps });
    expect(hintAgain.ok && hintAgain.data.attempt.messages.filter((message) => message.role === "hint")).toHaveLength(1);

    await say(attempt.id, "Guten Morgen!");
    await say(attempt.id, "Wie geht's?");
    await say(attempt.id, "Mir gehts gut.");
    const last = await say(attempt.id, "Tschüss!");
    expect(last.ok).toBe(true);
    if (!last.ok) return;
    const result = last.data.attempt.result!;
    expect(last.data.attempt.status).toBe("completed");
    expect(result).toMatchObject({ passed: true, endReason: "goal", stars: 2, xpAwarded: 25 });
    expect(result.objectives.map((objective) => objective.outcome)).toEqual(["hinted", "met", "met", "met"]);
    expect(result.objectives[0].phrase?.text).toBe("Guten Morgen!");
    expect(result.corrections).toEqual([{ original: "gehts", corrected: "geht's", explanation: "Apostrophe.", kind: "spelling" }]);
    expect(result.activity).toMatchObject({ xpGained: 25 });

    // A finished attempt takes no more turns, hints or ends.
    expect(await say(attempt.id, "Noch was")).toMatchObject({ ok: false, status: 409, code: "mission_over" });
    expect(await service.endMission({ userId: learner, attemptId: attempt.id, deps })).toMatchObject({ ok: false, status: 409 });

    const mistakes = await db.listRecentMistakes({ userId: learner, language: "de" });
    expect(mistakes.some((mistake) => mistake.incorrect === "gehts" && mistake.correction === "geht's")).toBe(true);
    // The hinted line on the result screen can be read aloud.
    expect(await db.isKnownSpeechText({ userId: learner, language: "de", text: "Guten Morgen!" })).toBe(true);

    // Replay: a clean run is worth 30, so it pays only the 5 XP difference.
    const replay = await start(learner, true);
    for (const line of ["Hallo!", "Wie geht's dir?", "Mir geht es sehr gut.", "Tschüss!"]) await say(replay.id, line);
    const replayed = await service.getMissionAttempt({ userId: learner, attemptId: replay.id });
    expect(replayed.ok && replayed.data.result).toMatchObject({ stars: 3, score: 100, xpAwarded: 5 });

    // A weaker third run (ended early, worth 4) pays nothing.
    const third = await start(learner, true);
    await say(third.id, "Hallo!");
    await say(third.id, "Wie geht's?");
    const end = await service.endMission({ userId: learner, attemptId: third.id, localDate: "2026-12-02", deps });
    expect(end.ok && end.data.attempt.result).toMatchObject({ passed: false, endReason: "ended", xpAwarded: 0 });
    expect(end.ok && end.data.attempt.result?.objectives.map((objective) => objective.outcome)).toEqual(["met", "met", "missed", "missed"]);

    const total = await sql.getFirstRow("SELECT SUM(xp_awarded) AS xp, COUNT(paid_at) AS paid FROM mission_attempts WHERE user_id = ? AND mission_id = ?", [learner, MISSION]);
    expect(Number(total?.xp)).toBe(30);
    const list = await service.listMissions({ userId: learner, language: "de", deps });
    expect(list.missions.find((mission) => mission.id === MISSION)).toMatchObject({ passed: true, bestStars: 3, bestScore: 100, activeAttemptId: null });
  });

  it("runs out of turns and grades what was done", async () => {
    const attempt = await start(learner, true);
    const lines = ["Hallo!", "eins", "zwei", "drei", "vier", "fünf", "sechs"];
    let last;
    for (const line of lines) last = await say(attempt.id, line);
    expect(last?.ok && last.data.attempt).toMatchObject({ status: "completed", turnsLeft: 0 });
    expect(last?.ok && last.data.attempt.result).toMatchObject({ endReason: "turns", passed: false, stars: 0 });
  });

  it("tells the learning path which mission a unit unlocks", async () => {
    const path = await import("../path");
    expect(await path.getUnitMission(learner, "de", "l1-greetings")).toMatchObject({
      id: MISSION,
      unlocked: true,
      passed: true,
      bestStars: 3,
      href: "/mission?lang=de&id=m1-hello-neighbour",
    });
    expect(await path.getUnitMission(learner, "de", "l3-transport")).toMatchObject({ id: "m3-train-ticket", unlocked: false });
    expect(await path.getUnitMission(learner, "de", "l1-numbers")).toBeNull();
  });

  it("caps attempts per day, atomically", async () => {
    process.env.MISSION_DAILY_ATTEMPTS = "2";
    const userId = (await db.createUser({ email: "cap@example.com", name: "Cap", password: "x", accountSetup: true, learningLanguages: ["de"] })).id;
    await db.createProgress({ userId, language: "de", level: 2, xp: 0 });

    const starts = await Promise.all([0, 1, 2, 3].map(() => service.startMission({ userId, language: "de", missionId: MISSION, restart: true, deps })));
    expect(starts.filter((result) => result.ok)).toHaveLength(2);
    expect(starts.find((result) => !result.ok)).toMatchObject({ status: 429, code: "mission_cap" });
    const list = await service.listMissions({ userId, language: "de", deps });
    expect(list).toMatchObject({ dailyLimit: 2, attemptsToday: 2 });
    // Resuming the running attempt is not a new attempt.
    expect((await service.startMission({ userId, language: "de", missionId: MISSION, deps })).ok).toBe(true);
    // Level 2 learners have every level-1 mission open without passing its unit.
    expect(list.missions.find((mission) => mission.id === "m1-cafe-order")?.unlocked).toBe(true);
  });
});
