/**
 * Server-only mission flow: list, start (or resume), take a turn, reveal a hint, end early. Every rule
 * that decides an outcome runs here or in the pure engine/grading modules; the client only sends the
 * learner's text.
 */

import { getUnitById } from "@/lib/curriculum";
import { recordActivity, type ActivityResult } from "@/lib/db/activity";
import { recordMistakes } from "@/lib/db/mistakes";
import { getProgress } from "@/lib/db/progress";
import { consumeAiQuota } from "@/lib/db/quota";
import { getUnitProgress } from "@/lib/db/unit-progress";
import { getLanguageConfig, type LanguageConfig, type SupportedLanguageCode } from "@/lib/language-config";
import { getUtcDateString, resolveLocalDate } from "@/lib/local-date";
import { isOpenAIConfigured, StructuredOutputError } from "@/lib/openai";
import {
  describeUnlock,
  getMission,
  getTurnBudget,
  isMissionUnlocked,
  localizeMission,
  MISSIONS,
  type LocalizedMission,
  type MissionDefinition,
} from "./catalogue";
import {
  applyTurn,
  checkLearnerMessage,
  createInitialState,
  endEarly,
  nextOpenObjective,
  objectiveOutcome,
  readState,
  revealHint,
  turnsLeft,
  type MissionState,
} from "./engine";
import { generateMissionOpening, generateMissionTurn } from "./generate";
import { gradeMission, type MissionGrade } from "./grading";
import type { MissionHistoryEntry } from "./prompt";
import { readOpening, type MissionCorrection, type MissionOpeningOutput } from "./schema";
import {
  countAttemptsOnDay,
  createAttempt,
  getActiveAttempt,
  getAttempt,
  getLatestCompletedAttempt,
  getPooledOpening,
  listAttemptMessages,
  listMissionStats,
  saveAttemptState,
  savePooledOpening,
  type MissionAttemptRow,
  type MissionStatsRow,
  type NewMessage,
  type StoredMessage,
} from "./store";
import type {
  MissionActivityDto,
  MissionAttemptDto,
  MissionBriefingDto,
  MissionDetailResponse,
  MissionEndResponse,
  MissionHintResponse,
  MissionListResponse,
  MissionMessageDto,
  MissionResultDto,
  MissionSummaryDto,
  MissionTurnResponse,
} from "./types";
import { missionXpValue } from "./xp";

export type ServiceResult<T> = { ok: true; data: T } | { ok: false; status: number; code: string; error: string };

export interface MissionServiceDeps {
  generateOpening?: typeof generateMissionOpening;
  generateTurn?: typeof generateMissionTurn;
  isConfigured?: () => boolean;
  now?: () => Date;
}

export const DEFAULT_MISSION_DAILY_ATTEMPTS = 10;

/** Mission attempts a learner may start per UTC day (`MISSION_DAILY_ATTEMPTS`; 0 or less removes the cap). */
export function getMissionDailyLimit(env: Record<string, string | undefined> = process.env): number | null {
  const raw = env.MISSION_DAILY_ATTEMPTS?.trim();
  if (raw) {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed)) return parsed <= 0 ? null : parsed;
  }
  return DEFAULT_MISSION_DAILY_ATTEMPTS;
}

const fail = (status: number, code: string, error: string): ServiceResult<never> => ({ ok: false, status, code, error });
const UNAVAILABLE = () => fail(503, "mission_unavailable", "Missions aren't available right now. Lessons and reviews still work.");

export function missionHref(language: string, missionId?: string): string {
  const params = new URLSearchParams({ lang: language });
  if (missionId) params.set("id", missionId);
  return `/mission?${params.toString()}`;
}

async function loadLearner(userId: string, language: string): Promise<{ level: number; passed: Set<string> }> {
  const [progress, units] = await Promise.all([getProgress(userId, language), getUnitProgress(userId, language)]);
  return { level: progress?.level ?? 1, passed: new Set(units.completedUnitIds) };
}

function unitRef(unitId: string) {
  const unit = getUnitById(unitId);
  return unit ? { id: unit.id, title: unit.title, emoji: unit.emoji } : null;
}

function toSummary(
  mission: MissionDefinition,
  language: SupportedLanguageCode,
  learner: { level: number; passed: Set<string> },
  stats: MissionStatsRow | undefined
): MissionSummaryDto {
  const localized = localizeMission(mission, language);
  const unlocked = isMissionUnlocked(mission, learner.level, learner.passed);
  return {
    id: mission.id,
    level: mission.level,
    title: localized.title,
    emoji: mission.emoji,
    goal: localized.goal,
    characterName: localized.characterName,
    unlockUnit: unitRef(mission.unlockUnitId),
    unlocked,
    lockReason: unlocked ? null : describeUnlock(mission),
    passed: stats?.passed ?? false,
    bestStars: stats?.bestStars ?? 0,
    bestScore: stats?.bestScore ?? null,
    activeAttemptId: unlocked ? (stats?.activeAttemptId ?? null) : null,
    objectiveCount: mission.objectives.length,
    turnBudget: getTurnBudget(mission),
    href: missionHref(language, mission.id),
  };
}

/** In progress first, then the first unlocked mission not passed yet (after `afterId` when given). */
function pickNext(summaries: MissionSummaryDto[], afterId?: string): string | null {
  const active = summaries.find((summary) => summary.activeAttemptId && summary.id !== afterId);
  if (active && !afterId) return active.id;
  const open = summaries.filter((summary) => summary.unlocked && !summary.passed && summary.id !== afterId);
  if (afterId) {
    const index = summaries.findIndex((summary) => summary.id === afterId);
    const later = open.find((summary) => summaries.indexOf(summary) > index);
    return (later ?? open[0])?.id ?? null;
  }
  return open[0]?.id ?? null;
}

/** Every mission with its lock state and the learner's best result. Also for the learning path. */
export async function listMissionSummaries(userId: string, language: SupportedLanguageCode): Promise<MissionSummaryDto[]> {
  const [learner, stats] = await Promise.all([loadLearner(userId, language), listMissionStats(userId, language)]);
  return MISSIONS.map((mission) => toSummary(mission, language, learner, stats.get(mission.id)));
}

export async function listMissions(params: { userId: string; language: SupportedLanguageCode; deps?: MissionServiceDeps }): Promise<MissionListResponse> {
  const now = params.deps?.now?.() ?? new Date();
  const [learner, missions, attemptsToday] = await Promise.all([
    loadLearner(params.userId, params.language),
    listMissionSummaries(params.userId, params.language),
    countAttemptsOnDay(params.userId, getUtcDateString(now)),
  ]);
  return {
    available: (params.deps?.isConfigured ?? isOpenAIConfigured)(),
    language: params.language,
    learnerLevel: learner.level,
    dailyLimit: getMissionDailyLimit(),
    attemptsToday,
    missions,
    nextMissionId: pickNext(missions),
  };
}

function toBriefing(mission: MissionDefinition, localized: LocalizedMission): MissionBriefingDto {
  return {
    id: mission.id,
    level: mission.level,
    title: localized.title,
    emoji: mission.emoji,
    characterName: localized.characterName,
    characterRole: localized.characterRole,
    setting: localized.setting,
    goal: localized.goal,
    details: localized.details,
    objectives: localized.objectives.map((objective) => ({ id: objective.id, label: objective.label })),
    turnBudget: localized.turnBudget,
    unlockUnit: unitRef(mission.unlockUnitId),
  };
}

function toMessageDto(message: StoredMessage): MissionMessageDto | null {
  const payload = message.payload;
  if (message.role === "user") {
    const learner = payload?.kind === "learner" ? payload : null;
    return {
      id: message.id,
      role: "learner",
      text: message.content,
      understood: learner?.understood ?? true,
      credited: Array.isArray(learner?.credited) ? learner!.credited.map(String) : [],
      correction: (learner?.correction as MissionCorrection | null) ?? null,
    };
  }
  if (payload?.kind === "review") return null;
  if (payload?.kind === "hint") {
    return {
      id: message.id,
      role: "hint",
      objectiveId: payload.objectiveId,
      text: message.content,
      romanization: payload.romanization,
      translation: payload.translation,
    };
  }
  const character = payload?.kind === "character" ? payload : null;
  return { id: message.id, role: "character", text: message.content, romanization: character?.romanization ?? null, translation: character?.translation ?? null };
}

function dedupeCorrections(corrections: MissionCorrection[]): MissionCorrection[] {
  const seen = new Set<string>();
  const unique: MissionCorrection[] = [];
  for (const correction of [...corrections].reverse()) {
    const key = `${correction.original.toLocaleLowerCase()}→${correction.corrected.toLocaleLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push({ original: correction.original, corrected: correction.corrected, explanation: correction.explanation, kind: correction.kind });
  }
  return unique.reverse().slice(-5);
}

function toResult(state: MissionState, localized: LocalizedMission, row: MissionAttemptRow, activity: MissionActivityDto | null): MissionResultDto {
  const grade = gradeMission(state);
  const labels = new Map(localized.objectives.map((objective) => [objective.id, objective.label]));
  return {
    score: grade.score,
    stars: grade.stars,
    passed: grade.passed,
    endReason: state.endReason ?? "ended",
    goal: grade.goal,
    language: grade.language,
    pace: grade.pace,
    objectives: grade.objectives.map((objective) => {
      const phrase = state.phrases[objective.id];
      return {
        id: objective.id,
        label: labels.get(objective.id) ?? objective.id,
        outcome: objective.outcome,
        phrase: phrase ? { text: phrase.text, romanization: phrase.romanization, translation: phrase.translation } : null,
      };
    }),
    corrections: dedupeCorrections(state.corrections),
    xpAwarded: row.xpAwarded,
    activity,
    completedAt: row.completedAt,
  };
}

function toAttemptDto(
  row: MissionAttemptRow,
  state: MissionState,
  localized: LocalizedMission,
  messages: StoredMessage[],
  activity: MissionActivityDto | null = null
): MissionAttemptDto {
  const finished = row.status === "completed";
  const labels = new Map(localized.objectives.map((objective) => [objective.id, objective.label]));
  return {
    id: row.id,
    missionId: row.missionId,
    status: row.status,
    turnsUsed: state.turnsUsed,
    turnBudget: state.turnBudget,
    turnsLeft: turnsLeft(state),
    nextObjectiveId: state.done ? null : nextOpenObjective(state, localized),
    objectives: state.objectives.map((objective) => ({
      id: objective.id,
      label: labels.get(objective.id) ?? objective.id,
      status: objective.met || finished || state.done ? objectiveOutcome(objective) : "open",
      hintUsed: objective.hintUsed,
    })),
    messages: messages.map(toMessageDto).filter((message): message is MissionMessageDto => message !== null),
    result: finished ? toResult(state, localized, row, activity) : null,
  };
}

interface LoadedAttempt {
  row: MissionAttemptRow;
  mission: MissionDefinition;
  language: LanguageConfig;
  localized: LocalizedMission;
  state: MissionState;
}

async function loadAttempt(userId: string, attemptId: string): Promise<ServiceResult<LoadedAttempt>> {
  const row = await getAttempt(userId, attemptId);
  const mission = row ? getMission(row.missionId) : null;
  const language = row ? getLanguageConfig(row.language) : null;
  const state = row && mission ? readState(row.state, mission) : null;
  if (!row || !mission || !language || !state) return fail(404, "mission_not_found", "That mission attempt doesn't exist.");
  return { ok: true, data: { row, mission, language, localized: localizeMission(mission, language.code), state } };
}

async function attemptDto(userId: string, attemptId: string, activity: MissionActivityDto | null = null): Promise<MissionAttemptDto | null> {
  const loaded = await loadAttempt(userId, attemptId);
  if (!loaded.ok) return null;
  const messages = await listAttemptMessages(userId, loaded.data.row.sessionId);
  return toAttemptDto(loaded.data.row, loaded.data.state, loaded.data.localized, messages, activity);
}

export async function getMissionAttempt(params: { userId: string; attemptId: string }): Promise<ServiceResult<MissionAttemptDto>> {
  const dto = await attemptDto(params.userId, params.attemptId);
  return dto ? { ok: true, data: dto } : fail(404, "mission_not_found", "That mission attempt doesn't exist.");
}

export async function getMissionDetail(params: {
  userId: string;
  language: SupportedLanguageCode;
  missionId: string;
  deps?: MissionServiceDeps;
}): Promise<ServiceResult<MissionDetailResponse>> {
  const mission = getMission(params.missionId);
  if (!mission) return fail(404, "mission_not_found", "That mission doesn't exist.");
  const now = params.deps?.now?.() ?? new Date();
  const localized = localizeMission(mission, params.language);
  const [learner, stats, active, last, attemptsToday] = await Promise.all([
    loadLearner(params.userId, params.language),
    listMissionStats(params.userId, params.language),
    getActiveAttempt(params.userId, params.language, mission.id),
    getLatestCompletedAttempt(params.userId, params.language, mission.id),
    countAttemptsOnDay(params.userId, getUtcDateString(now)),
  ]);
  const summary = toSummary(mission, params.language, learner, stats.get(mission.id));
  const attempt = active && summary.unlocked ? await attemptDto(params.userId, active.id) : null;

  return {
    ok: true,
    data: {
      available: (params.deps?.isConfigured ?? isOpenAIConfigured)(),
      language: params.language,
      mission: toBriefing(mission, localized),
      summary,
      attempt,
      lastResult: last ? { score: last.score ?? 0, stars: last.stars ?? 0, passed: last.passed, completedAt: last.completedAt } : null,
      dailyLimit: getMissionDailyLimit(),
      attemptsToday,
    },
  };
}

/** A failed quota store must not take missions down with it (same rule as `enforceAiQuota`). */
async function reserveTextQuota(userId: string): Promise<boolean> {
  try {
    return (await consumeAiQuota({ userId, kind: "text" })).allowed;
  } catch (error) {
    console.error("[MISSION_QUOTA]", error);
    return true;
  }
}

const QUOTA_REACHED = () => fail(429, "ai_quota_exceeded", "You've reached today's limit for this feature. It resets at midnight UTC.");

function generationFailure(scope: string, error: unknown): ServiceResult<never> {
  if (error instanceof StructuredOutputError) {
    if (error.kind === "config") return UNAVAILABLE();
    console.error(`[${scope}] ${error.kind} after ${error.attempts} attempt(s)`, error.issues, error.cause ?? "");
  } else {
    console.error(`[${scope}]`, error);
  }
  return fail(502, "mission_failed", "The conversation stalled for a moment. Your turn wasn't used — please try again.");
}

async function ensureOpening(
  userId: string,
  language: LanguageConfig,
  mission: MissionDefinition,
  localized: LocalizedMission,
  deps?: MissionServiceDeps
): Promise<ServiceResult<MissionOpeningOutput>> {
  const pooled = readOpening(await getPooledOpening(language.code, mission.id));
  if (pooled) return { ok: true, data: pooled };

  if (!(await reserveTextQuota(userId))) return QUOTA_REACHED();
  try {
    const generated = await (deps?.generateOpening ?? generateMissionOpening)({ mission: localized, language });
    await savePooledOpening(language.code, mission.id, generated);
    // Another learner may have pooled theirs first; everyone uses the same opening.
    return { ok: true, data: readOpening(await getPooledOpening(language.code, mission.id)) ?? generated };
  } catch (error) {
    return generationFailure("MISSION_OPENING", error);
  }
}

export async function startMission(params: {
  userId: string;
  language: SupportedLanguageCode;
  missionId: string;
  /** Abandon the running attempt and start over. */
  restart?: boolean;
  deps?: MissionServiceDeps;
}): Promise<ServiceResult<MissionAttemptDto>> {
  const { userId, deps } = params;
  const mission = getMission(params.missionId);
  const language = getLanguageConfig(params.language);
  if (!mission || !language) return fail(404, "mission_not_found", "That mission doesn't exist.");

  const learner = await loadLearner(userId, language.code);
  if (!isMissionUnlocked(mission, learner.level, learner.passed)) return fail(403, "mission_locked", describeUnlock(mission));
  if (!(deps?.isConfigured ?? isOpenAIConfigured)()) return UNAVAILABLE();

  const active = await getActiveAttempt(userId, language.code, mission.id);
  if (active && !params.restart) {
    const dto = await attemptDto(userId, active.id);
    if (dto) return { ok: true, data: dto };
  }

  const now = deps?.now?.() ?? new Date();
  const usageDate = getUtcDateString(now);
  const dailyLimit = getMissionDailyLimit();
  const capReached = () =>
    fail(429, "mission_cap", `You've started ${dailyLimit} missions today — that's today's limit. More tomorrow!`);
  if (dailyLimit !== null && (await countAttemptsOnDay(userId, usageDate)) >= dailyLimit) return capReached();

  const localized = localizeMission(mission, language.code);
  const opening = await ensureOpening(userId, language, mission, localized, deps);
  if (!opening.ok) return opening;

  const state = createInitialState(mission, getTurnBudget(mission), opening.data);
  const attemptId = await createAttempt({
    userId,
    language: language.code,
    missionId: mission.id,
    title: `${mission.emoji} ${localized.title}`,
    state,
    opening: {
      role: "assistant",
      content: opening.data.reply,
      payload: { kind: "character", romanization: opening.data.romanization, translation: opening.data.translation },
    },
    usageDate,
    dailyLimit,
    now,
  });
  if (!attemptId) return capReached();

  const dto = await attemptDto(userId, attemptId);
  return dto ? { ok: true, data: dto } : fail(500, "mission_failed", "Couldn't start the mission.");
}

function toHistory(messages: StoredMessage[]): MissionHistoryEntry[] {
  return messages
    .filter((message) => message.role === "user" || !message.payload || message.payload.kind === "character")
    .map((message) => ({ role: message.role, content: message.content }));
}

/** The result-screen lines for missed or hinted objectives, stored so their audio can be generated. */
function reviewMessage(state: MissionState): NewMessage | null {
  const lines = state.objectives
    .filter((objective) => objectiveOutcome(objective) !== "met")
    .map((objective) => state.phrases[objective.id]?.text)
    .filter((text): text is string => Boolean(text));
  return lines.length > 0 ? { role: "assistant", content: lines.join("\n"), payload: { kind: "review" } } : null;
}

function completionFor(state: MissionState): { grade: MissionGrade; completion: { score: number; stars: number; passed: boolean; xpValue: number; result: unknown } } {
  const grade = gradeMission(state);
  return {
    grade,
    completion: { score: grade.score, stars: grade.stars, passed: grade.passed, xpValue: missionXpValue(grade), result: { grade, endReason: state.endReason } },
  };
}

function toActivityDto(activity: ActivityResult): MissionActivityDto {
  return {
    xpGained: activity.xpGained,
    dailyXp: activity.dailyXp,
    dailyGoal: activity.dailyGoal,
    goalJustReached: activity.goalJustReached,
    streak: activity.streak.current,
  };
}

/**
 * Pays the claimed XP and counts the mission for today's streak. Ending without one understood line
 * counts for nothing, so opening and closing a mission can't keep a streak alive.
 */
async function recordFinish(params: {
  userId: string;
  language: string;
  state: MissionState;
  xpAwarded: number;
  localDate: unknown;
  now: Date;
}): Promise<MissionActivityDto | null> {
  if (params.xpAwarded <= 0 && !params.state.turns.some((turn) => turn.understood)) return null;
  try {
    const result = await recordActivity({
      userId: params.userId,
      language: params.language,
      kind: "scenario",
      xp: params.xpAwarded,
      localDate: resolveLocalDate(params.localDate, params.now),
      count: 1,
      now: params.now,
    });
    return toActivityDto(result);
  } catch (error) {
    // The result is saved; losing the XP write is better than failing the mission.
    console.error("[MISSION_FINISH] recordActivity", error);
    return null;
  }
}

async function nextAfter(userId: string, language: SupportedLanguageCode, missionId: string): Promise<string | null> {
  return pickNext(await listMissionSummaries(userId, language), missionId);
}

const CONFLICT = () => fail(409, "mission_conflict", "This mission moved on in another tab. Reload to continue.");

export async function takeMissionTurn(params: {
  userId: string;
  attemptId: string;
  message: unknown;
  localDate?: unknown;
  deps?: MissionServiceDeps;
}): Promise<ServiceResult<MissionTurnResponse>> {
  const { userId, deps } = params;
  const loaded = await loadAttempt(userId, params.attemptId);
  if (!loaded.ok) return loaded;
  const { row, mission, language, localized, state } = loaded.data;
  if (row.status !== "active") return fail(409, "mission_over", "This mission is already over.");

  const check = checkLearnerMessage(params.message, state);
  if (!check.ok) {
    const status = check.code === "too_long" ? 413 : check.code === "repeat" || check.code === "mission_over" ? 409 : 400;
    return fail(status, check.code, check.error);
  }
  if (!(deps?.isConfigured ?? isOpenAIConfigured)()) return UNAVAILABLE();
  if (!(await reserveTextQuota(userId))) return QUOTA_REACHED();

  const stored = await listAttemptMessages(userId, row.sessionId);
  let output;
  try {
    output = await (deps?.generateTurn ?? generateMissionTurn)({
      mission: localized,
      language,
      state,
      history: [...toHistory(stored), { role: "user", content: check.text }],
    });
  } catch (error) {
    // Nothing was saved: the turn budget is untouched and the learner can simply send again.
    return generationFailure("MISSION_TURN", error);
  }

  const turn = applyTurn({ state, mission, language: language.code, message: check.text, output });
  const finishing = turn.state.done ? completionFor(turn.state) : null;
  const messages: NewMessage[] = [
    {
      role: "user",
      content: check.text,
      payload: { kind: "learner", understood: turn.understood, credited: turn.credited, correction: turn.correction },
    },
    {
      role: "assistant",
      content: output.reply,
      payload: { kind: "character", romanization: output.romanization, translation: output.translation },
    },
  ];
  const review = finishing ? reviewMessage(turn.state) : null;
  if (review) messages.push(review);

  const now = deps?.now?.() ?? new Date();
  const saved = await saveAttemptState({
    userId,
    attemptId: row.id,
    sessionId: row.sessionId,
    expectedRev: row.rev,
    state: turn.state,
    messages,
    completion: finishing?.completion ?? null,
    now,
  });
  if (!saved) return CONFLICT();

  if (turn.correction) {
    await recordMistakes({
      userId,
      language: language.code,
      source: "chat",
      mistakes: [
        {
          kind: turn.correction.kind,
          incorrect: turn.correction.original,
          correction: turn.correction.corrected,
          explanation: turn.correction.explanation,
          context: check.text,
        },
      ],
    }).catch((error) => console.error("[MISSION_TURN] recordMistakes", error));
  }

  const activity = finishing
    ? await recordFinish({ userId, language: language.code, state: turn.state, xpAwarded: saved.xpAwarded, localDate: params.localDate, now })
    : null;
  const attempt = await attemptDto(userId, row.id, activity);
  if (!attempt) return fail(500, "mission_failed", "Couldn't load the mission.");

  return {
    ok: true,
    data: {
      attempt,
      turn: { credited: turn.credited, understood: turn.understood },
      nextMissionId: finishing ? await nextAfter(userId, language.code, mission.id) : null,
    },
  };
}

export async function revealMissionHint(params: { userId: string; attemptId: string; deps?: MissionServiceDeps }): Promise<ServiceResult<MissionHintResponse>> {
  const loaded = await loadAttempt(params.userId, params.attemptId);
  if (!loaded.ok) return loaded;
  const { row, mission, state } = loaded.data;
  if (row.status !== "active") return fail(409, "mission_over", "This mission is already over.");

  const hint = revealHint(state, mission);
  if (!hint) return fail(409, "no_open_objective", "There's nothing left to hint at.");

  if (!hint.alreadyUsed) {
    const saved = await saveAttemptState({
      userId: params.userId,
      attemptId: row.id,
      sessionId: row.sessionId,
      expectedRev: row.rev,
      state: hint.state,
      messages: [
        {
          role: "assistant",
          // An empty line means "no phrase for this one": the screen then shows the objective itself.
          content: hint.phrase?.text ?? "",
          payload: { kind: "hint", objectiveId: hint.objectiveId, romanization: hint.phrase?.romanization ?? null, translation: hint.phrase?.translation ?? null },
        },
      ],
      now: params.deps?.now?.(),
    });
    if (!saved) return CONFLICT();
  }

  const attempt = await attemptDto(params.userId, row.id);
  return attempt ? { ok: true, data: { attempt } } : fail(500, "mission_failed", "Couldn't load the mission.");
}

export async function endMission(params: {
  userId: string;
  attemptId: string;
  localDate?: unknown;
  deps?: MissionServiceDeps;
}): Promise<ServiceResult<MissionEndResponse>> {
  const loaded = await loadAttempt(params.userId, params.attemptId);
  if (!loaded.ok) return loaded;
  const { row, mission, language, state } = loaded.data;
  if (row.status !== "active") return fail(409, "mission_over", "This mission is already over.");

  const ended = endEarly(state);
  const { completion } = completionFor(ended);
  const review = reviewMessage(ended);
  const now = params.deps?.now?.() ?? new Date();
  const saved = await saveAttemptState({
    userId: params.userId,
    attemptId: row.id,
    sessionId: row.sessionId,
    expectedRev: row.rev,
    state: ended,
    messages: review ? [review] : [],
    completion,
    now,
  });
  if (!saved) return CONFLICT();

  const activity = await recordFinish({ userId: params.userId, language: language.code, state: ended, xpAwarded: saved.xpAwarded, localDate: params.localDate, now });
  const attempt = await attemptDto(params.userId, row.id, activity);
  if (!attempt) return fail(500, "mission_failed", "Couldn't load the mission.");
  return { ok: true, data: { attempt, nextMissionId: await nextAfter(params.userId, language.code, mission.id) } };
}
