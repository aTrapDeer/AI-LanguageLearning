import { getUnitById, getUnitsForLevel } from "@/lib/curriculum";
import { recordActivity } from "@/lib/db/activity";
import { createId } from "@/lib/db/client";
import { recordEvidence } from "@/lib/db/knowledge";
import { getProgress } from "@/lib/db/progress";
import { summarizeChanges, type KnowledgeSessionSummary } from "@/lib/knowledge/evidence";
import { randomSeed } from "@/lib/lesson/rng";
import { clampLevel, isMaxLevel } from "@/lib/levels";
import { resolveLocalDate } from "@/lib/local-date";
import { resolveClipRequest, type ResolvedClipRequest } from "@/lib/speech/service";
import { transcriptPolicy } from "@/lib/story/policy";
import { composeStage } from "./compose";
import { levelContentStatus, loadLevelMaterial, pickStageStory, prepareLevelContent, wordClipChecker, type LevelTestDeps } from "./content";
import { stageEvidence } from "./evidence";
import { answerFits, gradeStage, stagePosition, stageReport, toPublicItem, toPublicStory } from "./grading";
import {
  canStartSitting,
  CONTINUE_TIME_LIMIT_MS,
  cooldownCutoff,
  cooldownDaysFromEnv,
  hasNextStage,
  landingLevel,
  nextSittingAt,
  passMarkFromEnv,
  STAGE_TIME_LIMIT_MS,
  xpForSitting,
} from "./rules";
import {
  claimAndInsertSitting,
  getActiveSitting,
  getLastFinishedSitting,
  getLastStartedAt,
  getSitting,
  raiseLearnerLevel,
  recordPlacement,
  saveSittingResult,
  updateSitting,
  type StoredSitting,
} from "./store";
import type { ContentStatus, LevelTestErrorCode, LevelTestStatus, SittingState, SittingView, StagePlan, TestResult } from "./types";

/** The level test for the /api/level-test routes. Server-only. */

export type LevelTestResult<T> = { ok: true; data: T } | { ok: false; status: number; code: LevelTestErrorCode; error: string; view?: SittingView; nextAvailableAt?: string | null };

const fail = <T>(status: number, code: LevelTestErrorCode, error: string, extra: { view?: SittingView; nextAvailableAt?: string | null } = {}): LevelTestResult<T> => ({ ok: false, status, code, error, ...extra });

/** About how long one stage takes (16 short items and a story). */
export const MINUTES_PER_STAGE = 8;

function currentStage(sitting: StoredSitting): StagePlan | null {
  return sitting.state.stages.at(-1) ?? null;
}

function stageDeadline(stage: StagePlan): number {
  return Date.parse(stage.startedAt) + STAGE_TIME_LIMIT_MS;
}

function continueDeadline(stage: StagePlan): number {
  return Date.parse(stage.result?.completedAt ?? stage.startedAt) + CONTINUE_TIME_LIMIT_MS;
}

async function nextAvailableFor(userId: string, language: string): Promise<string | null> {
  const next = nextSittingAt(await getLastStartedAt(userId, language), cooldownDaysFromEnv());
  return next ? next.toISOString() : null;
}

function toView(sitting: StoredSitting): SittingView {
  const stage = currentStage(sitting);
  const finishedStages = sitting.state.stages
    .filter((candidate) => candidate.result)
    .map((candidate) => ({ level: candidate.level, correct: candidate.result!.correct, total: candidate.result!.total, passed: candidate.result!.passed }));
  const active = sitting.status === "in_progress" && stage && !stage.result;
  const position = stage ? stagePosition(stage) : 0;
  const item = active && stage ? stage.items[position] : null;
  const publicItem = item && stage ? toPublicItem(item, stage, sitting.id) : null;
  const unit = item ? getUnitById(item.unitId) : null;
  return {
    id: sitting.id,
    language: sitting.language,
    status: sitting.status,
    startLevel: sitting.startLevel,
    passMark: passMarkFromEnv(),
    stage: stage
      ? { level: stage.level, number: sitting.state.stages.length, itemCount: stage.items.length, position, expiresAt: new Date(stageDeadline(stage)).toISOString() }
      : null,
    item: publicItem,
    itemUnit: publicItem && unit ? { title: unit.title, emoji: unit.emoji } : null,
    story: publicItem?.format === "story" && stage ? toPublicStory(stage, sitting.id) : null,
    showRomanization: stage ? transcriptPolicy(stage.level).romanization : true,
    finishedStages,
    next: sitting.status === "awaiting_continue" && stage ? { level: stage.level + 1, expiresAt: new Date(continueDeadline(stage)).toISOString() } : null,
    result: sitting.result,
  };
}

/**
 * Ends a sitting: grades a stage left unfinished (unanswered items wrong), lands the learner (never
 * down), pays the sitting's XP once (only the request whose compare-and-set closes the sitting does),
 * and credits the answers to the learner's words.
 */
async function closeSitting(params: {
  sitting: StoredSitting;
  status: "completed" | "expired";
  endedBy: TestResult["endedBy"];
  localDate?: string | null;
  now: Date;
}): Promise<StoredSitting> {
  const { sitting, now } = params;
  const passMark = passMarkFromEnv();
  const stages = sitting.state.stages.map((stage) =>
    stage.result ? stage : { ...stage, result: gradeStage(stage, sitting.language, passMark, { timedOut: params.status === "expired", now }) }
  );
  const graded = stages.map((stage) => ({ level: stage.level, passed: Boolean(stage.result?.passed) }));
  const finalLevel = landingLevel(sitting.startLevel, graded);
  const passedLevels = graded.filter((stage, index) => stage.passed && graded.slice(0, index).every((before) => before.passed)).map((stage) => stage.level);
  const xp = xpForSitting(passedLevels.length);
  const state: SittingState = { ...sitting.state, stages };
  const result: TestResult = {
    startLevel: sitting.startLevel,
    finalLevel,
    levelChanged: finalLevel > sitting.startLevel,
    passMark,
    stages: stages.map((stage) => stageReport(stage, stage.result!)),
    testedOutLevels: passedLevels,
    xpAwarded: xp,
    activity: null,
    knowledge: null,
    nextAvailableAt: await nextAvailableFor(sitting.userId, sitting.language),
    endedBy: params.endedBy,
  };

  const closed = await updateSitting({ sitting, status: params.status, stageLevel: stages.at(-1)?.level ?? sitting.stageLevel, state, result, finalLevel, xpAwarded: xp, now });
  const fresh = await getSitting(sitting.userId, sitting.id);
  if (!closed || !fresh) return fresh ?? sitting;

  // Passed stages already moved the learner; this repeats it in case that write was interrupted.
  if (finalLevel > sitting.startLevel) {
    await raiseLearnerLevel(sitting.userId, sitting.language, finalLevel, now);
    for (const level of passedLevels) await recordPlacement({ userId: sitting.userId, language: sitting.language, level, sittingId: sitting.id, now });
  }

  const activity = await recordActivity({
    userId: sitting.userId,
    language: sitting.language,
    kind: "placement",
    xp,
    localDate: params.localDate ?? state.localDate,
    evaluateLevelUp: false,
    now,
  }).catch((error) => {
    console.error("[LEVEL_TEST_ACTIVITY]", error);
    return null;
  });

  let knowledge: KnowledgeSessionSummary | null = null;
  try {
    const drafts = stages.flatMap((stage) => stageEvidence(stage, stage.result!, sitting.language));
    knowledge = summarizeChanges(await recordEvidence({ userId: sitting.userId, language: sitting.language, source: "placement", drafts, now }));
  } catch (error) {
    console.error("[LEVEL_TEST_EVIDENCE]", error);
  }

  const withEffects: TestResult = { ...result, knowledge };
  await saveSittingResult(sitting.userId, sitting.id, withEffects).catch((error) => console.error("[LEVEL_TEST_RESULT]", error));
  return { ...fresh, result: { ...withEffects, activity } };
}

/** Closes a sitting whose stage (or offer to continue) has lapsed. Returns the sitting as it stands. */
async function settleExpiry(sitting: StoredSitting, now: Date): Promise<StoredSitting> {
  const stage = currentStage(sitting);
  if (!stage) return sitting;
  if (sitting.status === "in_progress" && !stage.result && now.getTime() > stageDeadline(stage)) {
    return closeSitting({ sitting, status: "expired", endedBy: "expired", now });
  }
  if (sitting.status === "awaiting_continue" && now.getTime() > continueDeadline(stage)) {
    return closeSitting({ sitting, status: "completed", endedBy: "finished", now });
  }
  return sitting;
}

async function activeSitting(userId: string, language: string, now: Date): Promise<StoredSitting | null> {
  const sitting = await getActiveSitting(userId, language);
  if (!sitting) return null;
  const settled = await settleExpiry(sitting, now);
  return settled.status === "in_progress" || settled.status === "awaiting_continue" ? settled : null;
}

export async function getLevelTestStatus(params: { userId: string; language: string; now?: Date }): Promise<LevelTestStatus> {
  const { userId, language } = params;
  const now = params.now ?? new Date();
  const progress = await getProgress(userId, language);
  const cooldownDays = cooldownDaysFromEnv();
  const base = {
    language,
    hasProgress: Boolean(progress),
    learnerLevel: progress?.level ?? 1,
    passMark: passMarkFromEnv(),
    cooldownDays,
    minutesPerStage: MINUTES_PER_STAGE,
    sittingId: null,
    nextAvailableAt: null,
    stageLevel: null,
    content: null,
    last: null,
  };
  if (!progress) return { ...base, state: "no_progress" };

  const active = await activeSitting(userId, language, now);
  const lastFinished = await getLastFinishedSitting(userId, language);
  const last = lastFinished?.result
    ? { finishedAt: lastFinished.completedAt ?? lastFinished.updatedAt, startLevel: lastFinished.result.startLevel, finalLevel: lastFinished.result.finalLevel }
    : null;
  if (active) return { ...base, last, state: "in_progress", sittingId: active.id };
  if (isMaxLevel(progress.level)) return { ...base, last, state: "max_level" };

  const lastStartedAt = await getLastStartedAt(userId, language);
  if (!canStartSitting(lastStartedAt, now, cooldownDays)) {
    return { ...base, last, state: "cooldown", nextAvailableAt: nextSittingAt(lastStartedAt, cooldownDays)?.toISOString() ?? null };
  }
  return { ...base, last, state: "available", stageLevel: progress.level, content: await levelContentStatus(language, progress.level, now) };
}

/** Gets the learner's next stage level ready (their current level). Uses no weekly attempt. */
export async function prepareLevelTest(params: { userId: string; language: string; deadline: number; deps?: LevelTestDeps }): Promise<LevelTestResult<ContentStatus>> {
  const progress = await getProgress(params.userId, params.language);
  if (!progress) return fail(409, "language_not_setup", "Add this language to your account first.");
  if (isMaxLevel(progress.level)) return fail(409, "max_level", "You're at the top level already.");
  return { ok: true, data: await prepareLevelContent({ ...params, level: progress.level }) };
}

async function buildStage(params: { language: string; level: number; now: Date }): Promise<StagePlan | ContentStatus> {
  const material = await loadLevelMaterial(params.language, params.level);
  if (material.missingUnits.length > 0 || material.stories.length === 0) return levelContentStatus(params.language, params.level, params.now);
  const seed = randomSeed();
  const [story, hasWordClip] = await Promise.all([pickStageStory(material.stories, seed), wordClipChecker(params.language, material.units)]);
  const stage = composeStage({ language: params.language, level: params.level, seed, units: material.units, story, hasWordClip }, params.now.toISOString());
  return stage ?? { status: "unavailable", reason: "failed" };
}

function isStage(value: StagePlan | ContentStatus): value is StagePlan {
  return "items" in value;
}

function contentError<T>(status: ContentStatus): LevelTestResult<T> {
  return status.status === "preparing" || status.status === "missing"
    ? fail(409, "content_preparing", "Your test is still being prepared.")
    : fail(503, "content_unavailable", "The test can't be prepared right now. Your weekly attempt hasn't been used.");
}

/**
 * Starts a sitting at the learner's level: the stage is built first (nothing is used up if it can't
 * be), then the weekly slot is claimed and the sitting stored in one transaction. A second start while
 * a sitting is running returns that sitting.
 */
export async function startSitting(params: { userId: string; language: string; localDate?: unknown; now?: Date }): Promise<LevelTestResult<SittingView>> {
  const { userId, language } = params;
  const now = params.now ?? new Date();
  const progress = await getProgress(userId, language);
  if (!progress) return fail(409, "language_not_setup", "Add this language to your account first.");

  const running = await activeSitting(userId, language, now);
  if (running) return { ok: true, data: toView(running) };
  if (isMaxLevel(progress.level)) return fail(409, "max_level", "You're at the top level already.");

  const cooldownDays = cooldownDaysFromEnv();
  const lastStartedAt = await getLastStartedAt(userId, language);
  if (!canStartSitting(lastStartedAt, now, cooldownDays)) {
    const next = nextSittingAt(lastStartedAt, cooldownDays)?.toISOString() ?? null;
    return fail(429, "cooldown", "You've already taken the test this week.", { nextAvailableAt: next });
  }

  const startLevel = clampLevel(progress.level);
  const stage = await buildStage({ language, level: startLevel, now });
  if (!isStage(stage)) return contentError(stage);

  const id = createId();
  const localDate = typeof params.localDate === "string" ? resolveLocalDate(params.localDate, now) : null;
  const claimed = await claimAndInsertSitting({ id, userId, language, startLevel, state: { v: 1, stages: [stage], localDate }, cutoff: cooldownCutoff(now, cooldownDays), now });
  if (!claimed) {
    const other = await activeSitting(userId, language, now);
    if (other) return { ok: true, data: toView(other) };
    return fail(429, "cooldown", "You've already taken the test this week.", { nextAvailableAt: await nextAvailableFor(userId, language) });
  }
  const sitting = await getSitting(userId, id);
  return sitting ? { ok: true, data: toView(sitting) } : fail(500, "sitting_not_found", "The test couldn't be started.");
}

async function loadOwned(userId: string, sittingId: string, now: Date): Promise<StoredSitting | null> {
  const sitting = await getSitting(userId, sittingId);
  return sitting ? settleExpiry(sitting, now) : null;
}

export async function getSittingView(params: { userId: string; sittingId: string; now?: Date }): Promise<LevelTestResult<SittingView>> {
  const sitting = await loadOwned(params.userId, params.sittingId, params.now ?? new Date());
  return sitting ? { ok: true, data: toView(sitting) } : fail(404, "sitting_not_found", "This test doesn't exist.");
}

/**
 * Records the answer to the item being shown (only that one: no going back, no second answer) and moves
 * on. The last answer of a stage grades it: a pass raises the learner's level at once and offers the
 * next stage; anything else ends the sitting. Nothing about correctness is returned before the end.
 */
export async function answerItem(params: { userId: string; sittingId: string; itemId: unknown; answer: unknown; localDate?: unknown; now?: Date }): Promise<LevelTestResult<SittingView>> {
  const now = params.now ?? new Date();
  const sitting = await loadOwned(params.userId, params.sittingId, now);
  if (!sitting) return fail(404, "sitting_not_found", "This test doesn't exist.");
  const stage = currentStage(sitting);
  if (sitting.status !== "in_progress" || !stage || stage.result) {
    return fail(409, "sitting_closed", "This part of the test is over.", { view: toView(sitting) });
  }
  const position = stagePosition(stage);
  const item = stage.items[position];
  if (!item || params.itemId !== item.id) return fail(409, "out_of_order", "That question has already been answered.", { view: toView(sitting) });
  if (!answerFits(item, params.answer)) return fail(400, "invalid_request", "That answer doesn't fit the question.");

  const localDate = typeof params.localDate === "string" ? resolveLocalDate(params.localDate, now) : sitting.state.localDate;
  const answered: StagePlan = { ...stage, answers: { ...stage.answers, [item.id]: params.answer } };
  const stages = [...sitting.state.stages.slice(0, -1), answered];
  const finishesStage = position + 1 >= stage.items.length;
  if (!finishesStage) {
    const saved = await updateSitting({ sitting, status: "in_progress", stageLevel: stage.level, state: { ...sitting.state, stages, localDate }, now });
    const fresh = await getSitting(params.userId, sitting.id);
    if (!saved) return fail(409, "out_of_order", "That question has already been answered.", fresh ? { view: toView(fresh) } : {});
    return { ok: true, data: toView(fresh ?? sitting) };
  }

  const result = gradeStage(answered, sitting.language, passMarkFromEnv(), { now });
  const gradedStages = [...stages.slice(0, -1), { ...answered, result }];
  const state: SittingState = { ...sitting.state, stages: gradedStages, localDate };
  const continues = result.passed && hasNextStage(stage.level);
  const saved = await updateSitting({ sitting, status: continues ? "awaiting_continue" : "in_progress", stageLevel: stage.level, state, now });
  const graded = await getSitting(params.userId, sitting.id);
  if (!saved || !graded) return fail(409, "out_of_order", "That question has already been answered.", graded ? { view: toView(graded) } : {});

  if (result.passed) {
    // Passing a stage places the learner at once, even if they stop here.
    await raiseLearnerLevel(params.userId, sitting.language, stage.level + 1, now);
    await recordPlacement({ userId: params.userId, language: sitting.language, level: stage.level, sittingId: sitting.id, now });
  }
  if (continues) return { ok: true, data: toView(graded) };
  const closed = await closeSitting({ sitting: graded, status: "completed", endedBy: result.passed ? "top" : "failed", localDate, now });
  return { ok: true, data: toView(closed) };
}

/** Starts the next level's stage after a pass, if its content is ready (else says so; nothing changes). */
export async function continueSitting(params: { userId: string; sittingId: string; now?: Date }): Promise<LevelTestResult<SittingView>> {
  const now = params.now ?? new Date();
  const sitting = await loadOwned(params.userId, params.sittingId, now);
  if (!sitting) return fail(404, "sitting_not_found", "This test doesn't exist.");
  const stage = currentStage(sitting);
  if (sitting.status !== "awaiting_continue" || !stage?.result?.passed) return fail(409, "sitting_closed", "There's no next part to start.", { view: toView(sitting) });

  const next = await buildStage({ language: sitting.language, level: stage.level + 1, now });
  if (!isStage(next)) return contentError(next);
  const saved = await updateSitting({ sitting, status: "in_progress", stageLevel: next.level, state: { ...sitting.state, stages: [...sitting.state.stages, next] }, now });
  const fresh = await getSitting(params.userId, sitting.id);
  if (!saved || !fresh) return fail(409, "out_of_order", "The test changed in another tab.", fresh ? { view: toView(fresh) } : {});
  return { ok: true, data: toView(fresh) };
}

/** Stops after a passed stage instead of taking the next one. */
export async function finishSitting(params: { userId: string; sittingId: string; localDate?: unknown; now?: Date }): Promise<LevelTestResult<SittingView>> {
  const now = params.now ?? new Date();
  const sitting = await loadOwned(params.userId, params.sittingId, now);
  if (!sitting) return fail(404, "sitting_not_found", "This test doesn't exist.");
  if (sitting.status === "completed" || sitting.status === "expired") return { ok: true, data: toView(sitting) };
  if (sitting.status !== "awaiting_continue") return fail(409, "sitting_closed", "Finish the questions of this part first.", { view: toView(sitting) });
  const localDate = typeof params.localDate === "string" ? resolveLocalDate(params.localDate, now) : null;
  const closed = await closeSitting({ sitting, status: "completed", endedBy: "finished", localDate, now });
  return { ok: true, data: toView(closed) };
}

/**
 * The clip behind one of a sitting's audio URLs: a listening item's word or a story line, looked up in
 * the stored plan (the client never sees the text of what it hears).
 */
export async function resolveSittingAudio(params: { userId: string; sittingId: string; item?: string | null; line?: string | null }): Promise<ResolvedClipRequest | null> {
  const sitting = await getSitting(params.userId, params.sittingId);
  if (!sitting) return null;
  for (const stage of [...sitting.state.stages].reverse()) {
    if (params.item) {
      const item = stage.items.find((candidate) => candidate.id === params.item && candidate.format === "listen");
      if (item?.audio) return resolveClipRequest({ language: sitting.language, text: item.audio.text, romanization: item.audio.romanization });
      continue;
    }
    const index = params.line !== null && params.line !== undefined && /^\d{1,2}$/.test(params.line) ? Number(params.line) : -1;
    const line = stage.story?.lines[index];
    // Only the current stage's story is asked for by URL; earlier stages' stories are not served.
    if (line) return resolveClipRequest({ language: sitting.language, text: line.text, romanization: line.romanization, voice: line.voice });
    return null;
  }
  return null;
}

/** Units on the path that the learner moved past by test (for "tested out" marks). */
export function testedOutUnitIds(levels: Iterable<number>): Set<string> {
  return new Set(Array.from(levels).flatMap((level) => getUnitsForLevel(level).map((unit) => unit.id)));
}
