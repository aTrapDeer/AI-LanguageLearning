import { getUnitById, getUnitsForLevel, type CurriculumUnit } from "@/lib/curriculum";
import { consumeAiQuota } from "@/lib/db/quota";
import { recordActivity } from "@/lib/db/activity";
import { recordEvidence } from "@/lib/db/knowledge";
import { getProgress } from "@/lib/db/progress";
import { getUnitProgress } from "@/lib/db/unit-progress";
import { computeAccuracy } from "@/lib/gamification";
import type { EvidenceDraft } from "@/lib/knowledge/evidence";
import { EMPTY_KNOWLEDGE_SUMMARY, summarizeChanges } from "@/lib/knowledge/evidence";
import { sentenceWords } from "@/lib/knowledge/lemma";
import type { LessonContent } from "@/lib/lesson/content";
import { randomSeed } from "@/lib/lesson/rng";
import { clampLevel } from "@/lib/levels";
import { isOpenAIConfigured } from "@/lib/openai";
import { lessonAudioPrepareEnabled, prepareClips, type PrepareClipsResult, type SpeechDeps } from "@/lib/speech/service";
import type { SpeechClipRequest } from "@/lib/speech/text";
import type { AnswerStoryResponse, CompleteStoryResponse, StartStoryResponse, StoryErrorCode, StoryLineView, UnitStoryStatus } from "./api-types";
import type { StoryContent } from "./content";
import { generateStoryContent, loadStoryVocabulary, type StoryVocabulary } from "./generate";
import { transcriptPolicy } from "./policy";
import { buildStoryQuestionItems, gradeStoryAnswers, toPublicQuestion } from "./questions";
import { storyXpWorth } from "./rules";
import { starterStoryContent } from "./starter";
import {
  claimStoryGeneration,
  completeStoryAttempt,
  completeStoryGeneration,
  createStoryAttempt,
  failStoryGeneration,
  findStoryRow,
  getStoryAttempt,
  getStoryById,
  getStoryResult,
  listReadyStoryUnits,
  listStoryResults,
  markTranscriptRevealed,
  recordStoryAnswer,
  releaseStoryClaim,
  saveStoryAttemptResult,
  upsertStarterStory,
  type StoredStory,
} from "./store";
import { voiceForSpeaker } from "./voices";

/** Story orchestration: the pooled story per unit, its clips, and a learner's listen-through. Server-only. */

export interface StoryDeps {
  /** Replaces the text model (tests). */
  generate?: (params: { language: string; unit: CurriculumUnit; vocabulary: StoryVocabulary }) => Promise<StoryContent>;
  speech?: SpeechDeps;
  now?: () => Date;
  /** Milliseconds between checks while another request generates the same story. */
  pollMs?: number;
}

/** A story that is ready to use, with its content. */
export interface ReadyStory {
  id: string;
  language: string;
  unitId: string;
  source: "generated" | "starter";
  content: StoryContent;
}

export type EnsureStoryResult =
  | { status: "ready"; story: ReadyStory; created: boolean }
  /** Another request is writing it right now. */
  | { status: "pending" }
  /** Generation failed; it is retried after a back-off. */
  | { status: "failed"; error: string | null }
  | { status: "quota" }
  /** No text model and no hand-written story for this unit. */
  | { status: "unavailable" }
  | { status: "unknown_unit" };

function toReady(row: StoredStory | null): ReadyStory | null {
  return row && row.status === "ready" && row.content ? { id: row.id, language: row.language, unitId: row.unitId, source: row.source ?? "generated", content: row.content } : null;
}

function canGenerate(deps?: StoryDeps): boolean {
  return isOpenAIConfigured() || Boolean(deps?.generate);
}

/**
 * The stored story for (language, unit), or null when none is ready. Never generates; the hand-written
 * first-unit story is stored on first use (it costs nothing).
 */
export async function findUnitStory(language: string, unitId: string): Promise<ReadyStory | null> {
  const row = await findStoryRow(language, unitId);
  const ready = toReady(row);
  if (ready) return ready;
  const starter = starterStoryContent(language, unitId);
  return starter ? toReady(await upsertStarterStory({ language, unitId, content: starter })) : null;
}

async function waitForStory(language: string, unitId: string, waitMs: number, deps: StoryDeps): Promise<StoredStory | null> {
  const deadline = Date.now() + waitMs;
  let row = await findStoryRow(language, unitId);
  while (row?.status === "pending" && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(deps.pollMs ?? 1000, Math.max(0, deadline - Date.now()))));
    row = await findStoryRow(language, unitId);
  }
  return row;
}

/**
 * A ready story for (language, unit), written now if there is none: claim-guarded, so any number of
 * concurrent callers pay for one generation; a caller that finds someone else writing it waits up to
 * `waitMs`. The generation is charged to `userId`'s `text` quota (null: a script, not charged). `force`
 * (a learner is waiting) skips a recent failure's back-off. Never throws.
 */
export async function ensureUnitStory(params: {
  language: string;
  unitId: string;
  userId: string | null;
  waitMs?: number;
  force?: boolean;
  unitLesson?: LessonContent | null;
  deps?: StoryDeps;
}): Promise<EnsureStoryResult> {
  const { language, unitId, userId } = params;
  const deps = params.deps ?? {};
  const unit = getUnitById(unitId);
  if (!unit) return { status: "unknown_unit" };
  try {
    const existing = await findUnitStory(language, unitId);
    if (existing) return { status: "ready", story: existing, created: false };
    if (!canGenerate(deps)) return { status: "unavailable" };

    const claim = await claimStoryGeneration({ language, unitId, force: params.force, now: deps.now?.() });
    if (!claim.claimed) {
      const row = claim.story?.status === "pending" && (params.waitMs ?? 0) > 0 ? await waitForStory(language, unitId, params.waitMs ?? 0, deps) : claim.story;
      const ready = toReady(row);
      if (ready) return { status: "ready", story: ready, created: false };
      return row?.status === "failed" ? { status: "failed", error: null } : { status: "pending" };
    }
    const claimed = claim.story;
    if (!claimed) return { status: "pending" };

    if (userId) {
      const quota = await consumeAiQuota({ userId, kind: "text" }).catch((error) => {
        console.error("[AI_QUOTA]", error);
        return { allowed: true };
      });
      if (!quota.allowed) {
        await releaseStoryClaim(claimed.id, deps.now?.());
        return { status: "quota" };
      }
    }

    try {
      const vocabulary = await loadStoryVocabulary(language, unit, params.unitLesson);
      const content = await (deps.generate ?? ((value) => generateStoryContent(value)))({ language, unit, vocabulary });
      await completeStoryGeneration({ id: claimed.id, content, source: "generated", createdBy: userId, now: deps.now?.() });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error("[STORY_GENERATE]", unitId, language, message);
      await failStoryGeneration({ id: claimed.id, error: message, now: deps.now?.() }).catch(() => undefined);
      return { status: "failed", error: message };
    }
    const ready = toReady(await getStoryById(claimed.id));
    return ready ? { status: "ready", story: ready, created: true } : { status: "failed", error: "story missing after generation" };
  } catch (error) {
    console.error("[STORY_ENSURE]", unitId, language, error);
    return { status: "failed", error: error instanceof Error ? error.message : String(error) };
  }
}

/** One clip per line, each in its speaker's voice. */
export function storySpeechRequests(story: Pick<ReadyStory, "language" | "content">): SpeechClipRequest[] {
  return story.content.lines.map((line) => ({
    language: story.language,
    text: line.text,
    romanization: line.romanization,
    voice: voiceForSpeaker(story.content.speakers[line.speaker].gender),
  }));
}

/** Generates the story's missing line clips (charged to `userId`'s `speech` quota), within `deadline`. */
export async function prepareStoryClips(params: { userId: string | null; story: ReadyStory; deadline: number; deps?: StoryDeps }): Promise<PrepareClipsResult | null> {
  const speech = params.deps?.speech;
  if (!lessonAudioPrepareEnabled() || !(isOpenAIConfigured() || speech?.synthesize)) return null;
  return prepareClips({ userId: params.userId, requests: storySpeechRequests(params.story), deadline: params.deadline, deps: speech });
}

export type PrepareStoryResult =
  | { status: "ready"; storyId: string; created: boolean; clips: PrepareClipsResult | null }
  | { status: "skipped"; reason: "no_time" | "pending" | "quota" | "unavailable" | "unknown_unit" }
  | { status: "failed"; error: string | null };

/** A generation needs this much of the time budget left to be worth starting. */
const STORY_GENERATION_BUDGET_MS = 20_000;

/**
 * Background preparation of a unit's story: written if missing (when there is time), then its clips.
 * Called alongside the unit's lesson preparation. Never throws.
 */
export async function prepareUnitStory(params: {
  userId: string | null;
  language: string;
  unitId: string;
  deadline: number;
  unitLesson?: LessonContent | null;
  deps?: StoryDeps;
}): Promise<PrepareStoryResult> {
  const { userId, language, unitId, deadline } = params;
  try {
    let story = await findUnitStory(language, unitId);
    let created = false;
    if (!story) {
      if (deadline - Date.now() < STORY_GENERATION_BUDGET_MS) return { status: "skipped", reason: "no_time" };
      const ensured = await ensureUnitStory({ language, unitId, userId, unitLesson: params.unitLesson, deps: params.deps });
      if (ensured.status === "failed") return { status: "failed", error: ensured.error };
      if (ensured.status !== "ready") return { status: "skipped", reason: ensured.status };
      story = ensured.story;
      created = ensured.created;
    }
    const clips = await prepareStoryClips({ userId, story, deadline, deps: params.deps });
    return { status: "ready", storyId: story.id, created, clips };
  } catch (error) {
    console.error("[STORY_PREPARE]", unitId, language, error);
    return { status: "failed", error: error instanceof Error ? error.message : String(error) };
  }
}

// --- A learner's listen-through ------------------------------------------------------------------

export type StoryServiceResult<T> = { ok: true; data: T } | { ok: false; status: number; code: StoryErrorCode; error: string };

const fail = (status: number, code: StoryErrorCode, error: string) => ({ ok: false as const, status, code, error });

/** How long a learner who opens a story that is being written waits before being asked to retry. */
const START_WAIT_MS = 35_000;

function lineViews(story: ReadyStory): StoryLineView[] {
  return story.content.lines.map((line, index) => ({
    index,
    speaker: line.speaker,
    text: line.text,
    romanization: line.romanization,
    translation: line.translation,
    voice: voiceForSpeaker(story.content.speakers[line.speaker].gender),
  }));
}

export type StartStoryOutcome = { status: "ready"; response: StartStoryResponse; story: ReadyStory } | { status: "preparing" };

/**
 * Opens a unit's story for a learner who has passed the unit's lesson: the story (written now if
 * needed, waiting for one being written), a new attempt with its own option order, and the support the
 * learner's level gets.
 */
export async function startStory(params: { userId: string; language: string; unitId: string; deps?: StoryDeps; waitMs?: number }): Promise<StoryServiceResult<StartStoryOutcome>> {
  const { userId, language, unitId } = params;
  const unit = getUnitById(unitId);
  if (!unit) return fail(404, "unit_not_found", "That unit doesn't exist.");
  const progress = await getProgress(userId, language);
  if (!progress) return fail(409, "language_not_setup", "Add this language to your account first.");
  const { completedUnitIds } = await getUnitProgress(userId, language);
  if (!completedUnitIds.includes(unit.id)) return fail(403, "unit_locked", "Pass this unit's lesson first to unlock its story.");

  const ensured = await ensureUnitStory({ language, unitId, userId, waitMs: params.waitMs ?? START_WAIT_MS, force: true, deps: params.deps });
  if (ensured.status === "pending") return { ok: true, data: { status: "preparing" } };
  if (ensured.status === "quota") return fail(429, "ai_quota_exceeded", "You've reached today's limit for new stories. It resets at midnight UTC.");
  if (ensured.status === "unavailable") return fail(503, "story_unavailable", "Stories for this unit aren't available right now.");
  if (ensured.status !== "ready") return fail(503, "story_failed", "We couldn't write this story just now. Please try again in a few minutes.");

  const story = ensured.story;
  const policyLevel = Math.max(clampLevel(progress.level), story.content.level);
  const seed = randomSeed();
  const attempt = await createStoryAttempt({ userId, story, state: { v: 1, seed, answers: {}, transcriptRevealed: false, policyLevel } });
  const best = await getStoryResult(userId, story.id);
  const content = story.content;
  return {
    ok: true,
    data: {
      status: "ready",
      story,
      response: {
        status: "ready",
        attemptId: attempt.id,
        storyId: story.id,
        language,
        unit: { id: unit.id, title: unit.title, emoji: unit.emoji, level: unit.level },
        title: content.title,
        setting: content.setting,
        speakers: [0, 1].map((index) => ({ ...content.speakers[index], voice: voiceForSpeaker(content.speakers[index].gender) })) as StartStoryResponse["speakers"],
        lines: lineViews(story),
        questions: buildStoryQuestionItems(content, seed).map(toPublicQuestion),
        policy: transcriptPolicy(policyLevel),
        policyLevel,
        best: best ? { correct: best.bestCorrect, total: best.bestTotal } : null,
        completions: best?.completions ?? 0,
      },
    },
  };
}

async function loadAttempt(userId: string, attemptId: string) {
  if (typeof attemptId !== "string" || attemptId.length === 0 || attemptId.length > 64) return null;
  const attempt = await getStoryAttempt(userId, attemptId);
  if (!attempt) return null;
  const story = toReady(await getStoryById(attempt.storyId));
  return story ? { attempt, story, items: buildStoryQuestionItems(story.content, attempt.state.seed) } : null;
}

/**
 * Grades one answer and says which line answers the question. The first answer to a question is the
 * one that counts; asking again returns that one.
 */
export async function answerStoryQuestion(params: { userId: string; attemptId: string; questionId: unknown; optionId: unknown }): Promise<StoryServiceResult<AnswerStoryResponse>> {
  const loaded = await loadAttempt(params.userId, params.attemptId);
  if (!loaded) return fail(404, "attempt_not_found", "This story session has ended. Open the story again.");
  const item = loaded.items.find((candidate) => candidate.id === params.questionId);
  if (!item || typeof params.optionId !== "string" || !item.options.some((option) => option.id === params.optionId)) {
    return fail(400, "invalid_request", "Unknown question or option.");
  }
  if (loaded.attempt.status !== "in_progress") return fail(409, "attempt_completed", "This story session is already finished.");

  const standing = (await recordStoryAnswer({ userId: params.userId, attemptId: params.attemptId, questionId: item.id, optionId: params.optionId })) ?? params.optionId;
  return {
    ok: true,
    data: {
      questionId: item.id,
      optionId: standing,
      correct: standing === item.correctOptionId,
      correctOptionId: item.correctOptionId,
      evidence: item.evidence,
      alreadyAnswered: standing !== params.optionId || Boolean(loaded.attempt.state.answers[item.id]),
    },
  };
}

export async function revealStoryTranscript(params: { userId: string; attemptId: string }): Promise<StoryServiceResult<{ saved: true }>> {
  const loaded = await loadAttempt(params.userId, params.attemptId);
  if (!loaded) return fail(404, "attempt_not_found", "This story session has ended.");
  await markTranscriptRevealed(params.userId, params.attemptId);
  return { ok: true, data: { saved: true } };
}

/**
 * Context evidence (the weakest kind) for the meaning-carrying words of the lines that answer each
 * question answered correctly; once per word per completion, and only for words the learner already has.
 */
export function storyEvidence(story: Pick<ReadyStory, "language" | "content">, correctEvidenceLines: number[]): EvidenceDraft[] {
  const drafts: EvidenceDraft[] = [];
  const seen = new Set<string>();
  for (const index of Array.from(new Set(correctEvidenceLines))) {
    const line = story.content.lines[index];
    if (!line) continue;
    const { words, untracked } = sentenceWords({ text: line.text, words: line.words, tags: line.tags, language: story.language, vocabulary: [] });
    for (const word of words) {
      const key = `l:${word.lemma}`;
      if (seen.has(key)) continue;
      seen.add(key);
      drafts.push({ target: { by: "lemma", lemma: word.lemma, gloss: word.gloss, romanization: word.romanization, partOfSpeech: word.partOfSpeech, create: false }, tier: "context", correct: true });
    }
    for (const token of untracked) {
      const key = `t:${token}`;
      if (seen.has(key)) continue;
      seen.add(key);
      drafts.push({ target: { by: "token", token }, tier: "context", correct: true });
    }
  }
  return drafts;
}

/**
 * Grades the attempt from the answers the server recorded, settles XP once (a replay pays only what an
 * improved best adds), keeps the best score, records the day's activity and credits context evidence.
 */
export async function completeStory(params: { userId: string; attemptId: string; localDate?: unknown; now?: Date }): Promise<StoryServiceResult<CompleteStoryResponse>> {
  const { userId, attemptId } = params;
  const now = params.now ?? new Date();
  const loaded = await loadAttempt(userId, attemptId);
  if (!loaded) return fail(404, "attempt_not_found", "This story session has ended. Open the story again.");
  const { attempt, story, items } = loaded;

  if (attempt.status === "completed") {
    const stored = attempt.result as CompleteStoryResponse | null;
    if (stored) return { ok: true, data: { ...stored, alreadyCompleted: true, activity: null } };
  }

  const grade = gradeStoryAnswers(items, attempt.state.answers);
  if (!grade.complete && attempt.status === "in_progress") return fail(400, "incomplete", "Answer every question first.");

  const worth = storyXpWorth(grade.correct, grade.total);
  const settled = await completeStoryAttempt({ userId, attemptId, correct: grade.correct, total: grade.total, worth, transcriptRevealed: attempt.state.transcriptRevealed, now });
  if (!settled) {
    // Completed concurrently: answer with what that completion stored.
    const again = await getStoryAttempt(userId, attemptId);
    const stored = again?.result as CompleteStoryResponse | null;
    if (stored) return { ok: true, data: { ...stored, alreadyCompleted: true, activity: null } };
    return fail(409, "attempt_completed", "This story session is already finished.");
  }

  const activity = await recordActivity({
    userId,
    language: story.language,
    kind: "story",
    xp: settled.xpAwarded,
    localDate: typeof params.localDate === "string" ? params.localDate : null,
    evaluateLevelUp: false,
    now,
  });

  let knowledge = EMPTY_KNOWLEDGE_SUMMARY;
  try {
    const lines = grade.results.filter((result) => result.correct).flatMap((result) => result.evidence);
    // Stories only credit words the learner already has, so nothing here is "new" (the summary's
    // in-context count means words met for the first time).
    knowledge = { ...summarizeChanges(await recordEvidence({ userId, language: story.language, source: "journey", drafts: storyEvidence(story, lines), now })), seenInContext: 0 };
  } catch (error) {
    console.error("[STORY_EVIDENCE]", error);
  }

  const previous = settled.previous;
  const data: CompleteStoryResponse = {
    alreadyCompleted: false,
    storyId: story.id,
    unitId: story.unitId,
    correctCount: grade.correct,
    totalCount: grade.total,
    accuracy: computeAccuracy(grade.correct, grade.total),
    xpAwarded: settled.xpAwarded,
    firstCompletion: previous === null,
    improved: previous !== null && grade.correct * Math.max(1, previous.bestTotal) > previous.bestCorrect * Math.max(1, grade.total),
    best: { correct: settled.result.bestCorrect, total: settled.result.bestTotal },
    transcriptRevealed: attempt.state.transcriptRevealed,
    results: grade.results.map((result) => ({ questionId: result.questionId, correct: result.correct })),
    activity,
    knowledge,
  };
  await saveStoryAttemptResult(userId, attemptId, { ...data, activity: null }).catch((error) => console.error("[STORY_RESULT]", error));
  return { ok: true, data };
}

/**
 * Story status for a level's units on the path: offered once the unit's lesson is passed, when a story
 * exists or can be written. Null for units not passed yet.
 */
export async function listUnitStoryStatuses(params: { userId: string; language: string; unitIds: string[]; passedUnitIds: Iterable<string> }): Promise<Record<string, UnitStoryStatus | null>> {
  const passed = new Set(params.passedUnitIds);
  const [ready, results] = await Promise.all([listReadyStoryUnits(params.language, params.unitIds), listStoryResults(params.userId, params.language)]);
  const generatable = isOpenAIConfigured();
  const statuses: Record<string, UnitStoryStatus | null> = {};
  for (const unitId of params.unitIds) {
    if (!passed.has(unitId)) {
      statuses[unitId] = null;
      continue;
    }
    const isReady = ready.has(unitId) || Boolean(starterStoryContent(params.language, unitId));
    const result = results.get(unitId);
    statuses[unitId] = {
      available: isReady || generatable,
      ready: isReady,
      completed: Boolean(result && result.completions > 0),
      bestCorrect: result?.bestCorrect ?? null,
      bestTotal: result?.bestTotal ?? null,
    };
  }
  return statuses;
}

/** Passed units of a level whose story is not written yet (for background preparation). */
export function unitsNeedingStories(statuses: Record<string, UnitStoryStatus | null>, level: number): string[] {
  return getUnitsForLevel(level)
    .map((unit) => unit.id)
    .filter((unitId) => statuses[unitId] && !statuses[unitId]?.ready && statuses[unitId]?.available);
}
