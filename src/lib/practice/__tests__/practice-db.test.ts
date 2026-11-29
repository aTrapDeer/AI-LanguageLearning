import { createClient, type Client } from "@libsql/client";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { normalizeForCompare } from "@/lib/lesson/text";
import type { GradedStep, LessonAnswer } from "@/lib/lesson/types";

/**
 * Smart practice against a real SQLite file and a fake text model: a session is built from the
 * learner's unverified words, sentences are written once per word and reused by the next learner with
 * the same gaps (also when both start at once), completion is server-graded and pays XP once, and
 * without a text model the session is quick checks only.
 */

type Db = typeof import("../../database");
type Service = typeof import("../service");

let dir: string;
let raw: Client;
let db: Db;
let service: Service;
const T = "2026-11-01T00:00:00.000Z";
const GAPS = [
  ["cadeira", "chair"],
  ["janela", "window"],
  ["mesa", "table"],
] as const;

/** Writes "Eu vejo <word> hoje." for every target word, plus two sentences whose tags must be rejected. */
function fakeModel() {
  const calls: string[] = [];
  const generate = async (prompt: { system: string; user: string }) => {
    calls.push(prompt.user);
    await new Promise((resolve) => setTimeout(resolve, 150));
    const targets = /Target words: (.+)/.exec(prompt.user)![1].split("; ").map((entry) => /^(.+) \((.+)\)$/.exec(entry)!.slice(1));
    const c = (surface: string, lemma: string, gloss: string, partOfSpeech: string) => ({ surface, lemma, gloss, partOfSpeech, romanization: null, kind: "content" as const });
    return {
      sentences: [
        ...targets.map(([word, gloss]) => ({
          text: `Eu vejo a ${word} hoje.`,
          translation: `I see the ${gloss} today.`,
          romanization: null,
          words: ["Eu", "vejo", "a", word, "hoje"],
          tags: [c("Eu", "eu", "I", "pronoun"), c("vejo", "ver", "to see", "verb"), { ...c("a", "a", "the", "article"), kind: "function" as const }, c(word, word, gloss, "noun"), c("hoje", "hoje", "today", "adverb")],
        })),
        // Tags for some other sentence: dropped, and it names no target, so it is not stored.
        { text: "O gato dorme.", translation: "The cat sleeps.", romanization: null, words: ["O", "gato", "dorme"], tags: [c("Ela", "ela", "she", "pronoun")] },
        // English in the target field: rejected.
        { text: "I see the chair.", translation: "I see the chair.", romanization: null, words: [], tags: [] },
      ],
    };
  };
  return { calls, generate };
}

function correct(step: GradedStep): LessonAnswer {
  switch (step.kind) {
    case "choice":
    case "fill":
    case "listen":
      return { type: "choice", optionId: step.answerId };
    case "match":
      return { type: "match", attempts: step.pairs.map((pair) => [pair.id, pair.id] as [string, string]) };
    case "build": {
      const remaining = [...step.tiles];
      return { type: "build", tileIds: step.solutions[0].map((norm) => remaining.splice(remaining.findIndex((tile) => normalizeForCompare(tile.text, "pt-BR") === norm), 1)[0].id) };
    }
    case "type":
      return { type: "type", text: step.answer };
  }
}

async function learner(id: string, gaps: ReadonlyArray<readonly [string, string]> = GAPS) {
  await raw.batch(
    [
      `INSERT INTO users (id, email, active_language, learning_languages, account_setup, created_at, updated_at) VALUES ('${id}', '${id}@example.com', 'pt-BR', '["pt-BR"]', 1, '${T}', '${T}')`,
      `INSERT INTO progress (id, user_id, language, level, xp, created_at, updated_at) VALUES ('p-${id}', '${id}', 'pt-BR', 1, 0, '${T}', '${T}')`,
    ],
    "write"
  );
  // Words met only inside lesson sentences, plus a few known ones to lean on.
  await db.recordEvidence({
    userId: id,
    language: "pt-BR",
    source: "journey",
    drafts: gaps.map(([lemma, gloss]) => ({ target: { by: "lemma" as const, lemma, gloss, romanization: null, partOfSpeech: "noun" }, tier: "context" as const, correct: true })),
  });
  await db.upsertVocabulary({
    userId: id,
    language: "pt-BR",
    source: "journey",
    items: [
      { word: "porta", translation: "door", partOfSpeech: "noun" },
      { word: "casa", translation: "house", partOfSpeech: "noun" },
      { word: "livro", translation: "book", partOfSpeech: "noun" },
    ],
  });
  // …recalled correctly on two separate days, so they are known and not practice targets themselves.
  for (const daysAgo of [3, 1]) {
    await db.recordEvidence({
      userId: id,
      language: "pt-BR",
      source: "journey",
      now: new Date(Date.now() - daysAgo * 86_400_000),
      drafts: ["porta", "casa", "livro"].map((lemma) => ({ target: { by: "lemma" as const, lemma, gloss: "", romanization: null, partOfSpeech: "noun", create: false }, tier: "recall" as const, correct: true })),
    });
  }
}

const generatedCount = async () => Number((await raw.execute("SELECT COUNT(*) AS n FROM practice_sentences WHERE source = 'generated'")).rows[0].n);
const later = () => new Date(Date.now() + 10 * 60 * 1000);

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "laingfy-practice-"));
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

describe("Smart practice", () => {
  it("says there is nothing to practise for a learner with no words", async () => {
    await raw.execute(`INSERT INTO users (id, email, active_language, learning_languages, account_setup, created_at, updated_at) VALUES ('u-none', 'n@example.com', 'pt-BR', '["pt-BR"]', 1, '${T}', '${T}')`);
    await raw.execute(`INSERT INTO progress (id, user_id, language, level, xp, created_at, updated_at) VALUES ('p-none', 'u-none', 'pt-BR', 1, 0, '${T}', '${T}')`);
    const result = await service.startPractice({ userId: "u-none", language: "pt-BR" });
    expect(result.ok && result.data.status).toBe("empty");
    expect((await service.startPractice({ userId: "u-none", language: "de" })).ok).toBe(false);
  });

  it("without a text model and no fitting sentences, is quick checks only, with a friendly notice", async () => {
    await learner("u-offline", [["tigela", "bowl"], ["colher", "spoon"]]);
    const result = await service.startPractice({ userId: "u-offline", language: "pt-BR" });
    if (!result.ok || result.data.status !== "ready") throw new Error("expected a session");
    expect(result.data.notice).toMatch(/quick checks/);
    expect(result.data.plan.steps.every((step) => step.graded && step.ref.kind === "check")).toBe(true);
    expect(result.data.targets.map((target) => target.word)).toEqual(expect.arrayContaining(["tigela", "colher"]));
  });

  it("writes sentences for uncovered words once, validates their tags, and builds a mixed session", async () => {
    await learner("u-a");
    const model = fakeModel();
    const started = await service.startPractice({ userId: "u-a", language: "pt-BR", deps: { generate: model.generate, defer: () => undefined } });
    if (!started.ok || started.data.status !== "ready") throw new Error("expected a session");
    expect(model.calls).toHaveLength(1);
    expect(model.calls[0]).toMatch(/cadeira \(chair\)/);
    // Three good sentences stored; the mismatched and the English ones are not.
    expect(await generatedCount()).toBe(3);
    const stored = (await raw.execute("SELECT text, lemma_keys FROM practice_sentences WHERE text = 'Eu vejo a cadeira hoje.'")).rows[0];
    expect(String(stored.lemma_keys)).toBe("|eu|ver|cadeira|hoje|");

    const steps = started.data.plan.steps.filter((step): step is GradedStep => step.graded);
    expect(steps.length).toBeGreaterThanOrEqual(5);
    expect(steps.length).toBeLessThanOrEqual(12);
    expect(steps.some((step) => step.ref.kind === "check")).toBe(true);
    expect(steps.some((step) => step.kind === "fill" || step.kind === "build")).toBe(true);
    expect(started.data.plan.maxRetries).toBe(1);

    // Resuming returns the same session.
    const again = await service.startPractice({ userId: "u-a", language: "pt-BR", deps: { generate: model.generate } });
    expect(again.ok && again.data.status === "ready" && again.data.sessionId).toBe(started.data.sessionId);
    expect(model.calls).toHaveLength(1);

    // Too fast, incomplete and unknown steps are refused.
    const answers = steps.map((step) => ({ stepId: step.id, answer: correct(step) }));
    expect(await service.completePractice({ userId: "u-a", sessionId: started.data.sessionId, body: { results: answers }, now: new Date() })).toMatchObject({ ok: false, code: "too_fast" });
    expect(await service.completePractice({ userId: "u-a", sessionId: started.data.sessionId, body: { results: answers.slice(1) }, now: later() })).toMatchObject({ ok: false, code: "incomplete" });
    expect((await service.completePractice({ userId: "u-b-nope", sessionId: started.data.sessionId, body: { results: answers }, now: later() })).ok).toBe(false);

    const done = await service.completePractice({ userId: "u-a", sessionId: started.data.sessionId, body: { results: answers, localDate: null }, now: later() });
    if (!done.ok) throw new Error(done.error);
    expect(done.data.xpAwarded).toBeGreaterThan(0);
    expect(done.data.correctCount).toBe(steps.length);
    expect(done.data.knowledge.verified.length).toBeGreaterThan(0);
    const progress = await db.getProgress("u-a", "pt-BR");
    expect(progress?.xp).toBe(done.data.xpAwarded);

    // A repeat completion pays nothing more.
    const repeat = await service.completePractice({ userId: "u-a", sessionId: started.data.sessionId, body: { results: answers }, now: later() });
    expect(repeat.ok && repeat.data.alreadyCompleted).toBe(true);
    expect((await db.getProgress("u-a", "pt-BR"))?.xp).toBe(done.data.xpAwarded);
    const activity = (await raw.execute("SELECT practice_sessions FROM daily_activity WHERE user_id = 'u-a'")).rows[0];
    expect(activity.practice_sessions).toBe(1);

    // Checked words are verified and in the deck now.
    const chair = (await raw.execute("SELECT in_deck, knowledge FROM learning WHERE user_id = 'u-a' AND word = 'cadeira'")).rows[0];
    expect(chair).toMatchObject({ in_deck: 1, knowledge: "learning" });
  });

  it("serves the next learner with the same gaps from the pool, with no new generation", async () => {
    await learner("u-b");
    const model = fakeModel();
    const started = await service.startPractice({ userId: "u-b", language: "pt-BR", deps: { generate: model.generate } });
    expect(started.ok && started.data.status).toBe("ready");
    expect(model.calls).toHaveLength(0);
    expect(await generatedCount()).toBe(3);
  });

  it("shares one generation between two learners who start with the same new gaps at the same time", async () => {
    const gaps = [["garfo", "fork"], ["faca", "knife"]] as const;
    await learner("u-c", gaps);
    await learner("u-d", gaps);
    const model = fakeModel();
    const [c, d] = await Promise.all([
      service.startPractice({ userId: "u-c", language: "pt-BR", deps: { generate: model.generate, pollMs: 50 } }),
      service.startPractice({ userId: "u-d", language: "pt-BR", deps: { generate: model.generate, pollMs: 50 } }),
    ]);
    expect(model.calls).toHaveLength(1);
    for (const result of [c, d]) {
      if (!result.ok || result.data.status !== "ready") throw new Error("expected a session");
      expect(result.data.plan.steps.some((step) => step.kind === "fill" || step.kind === "build")).toBe(true);
    }
  });
});
