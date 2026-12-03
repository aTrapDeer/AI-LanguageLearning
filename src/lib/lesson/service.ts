import { getFollowingUnit, getNextUnit, getUnitById, getUnitsForLevel, isUnitUnlocked, type CurriculumUnit } from "@/lib/curriculum";
import {
  applyReviewGrade,
  completeLessonAttempt,
  findReusableLesson,
  getActiveLessonAttempt,
  getLessonAttempt,
  getLessonById,
  getProgress,
  getUnitProgress,
  insertLesson,
  listDistractorVocabulary,
  listDueVocabulary,
  listPracticeCandidates,
  recordEvidence,
  recordMistakes,
  saveLessonAttemptState,
  startLessonAttempt,
  upsertVocabulary,
  type LessonAttempt,
  type MistakeInput,
  toCheckWord,
  type StoredLesson,
} from "@/lib/database";
import { clampLevel } from "@/lib/levels";
import { isOpenAIConfigured } from "@/lib/openai";
import { normalizeVocabularyKey } from "@/lib/exercise-text";
import { attributeSession } from "@/lib/knowledge/attribution";
import { EMPTY_KNOWLEDGE_SUMMARY, summarizeChanges, type KnowledgeSessionSummary } from "@/lib/knowledge/evidence";
import { gradeFromOutcome } from "@/lib/srs";
import type {
  CompleteLessonRequest,
  CompleteLessonResponse,
  LessonErrorCode,
  LessonSource,
  LessonWordResult,
  PathResponse,
  StartLessonResponse,
} from "./api-types";
import { buildLessonPlan, countGradedSteps } from "./builder";
import {
  LESSON_CONTENT_VERSION,
  MIN_PLAYABLE_CONTENT_VERSION,
  validateLessonContent,
  validateStoredContent,
  type LessonContent,
} from "./content";
import { gradeStep } from "./grader";
import { preparePlanPictures } from "./pictures";
import { deadlineFor, generatePooledLesson, prepareLesson, prepareLessonMedia, runAfterResponse, waitForGeneration, type PrepareDeps } from "./prepare";
import { randomSeed } from "./rng";
import { sanitizeProgress, type LessonProgress } from "./session";
import { indexLessonSentences } from "@/lib/practice/pool";
import { getStarterContent } from "./starter-content";
import { findAnyLessonForUnit, listInProgressUnits, saveFinalOutcome } from "./store";
import { listTestedOutLevels } from "@/lib/level-test/store";
import { findUnitStory } from "@/lib/story/service";
import { isGradedStep, type GradedStep, type LessonPlan, type MatchStep, type PlanWord } from "./types";

/** Lesson orchestration for the /api/lessons routes. Server-only. */

export interface AttemptState {
  v: 1;
  plan: LessonPlan;
  progress: LessonProgress | null;
  outcome?: { words: LessonWordResult[]; reviewedCount: number; knowledge?: KnowledgeSessionSummary } | null;
}

export type ServiceResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string; code: LessonErrorCode };

function fail(status: number, code: LessonErrorCode, error: string): { ok: false; status: number; error: string; code: LessonErrorCode } {
  return { ok: false, status, error, code };
}

/** One second per exercise is faster than anyone can read and answer; stops scripted XP farming. */
const MIN_MS_PER_EXERCISE = 1000;

/** How long a start waits for a generation of the same unit that is already running elsewhere. */
const SHARED_GENERATION_WAIT_MS = 40_000;

/** `maxDuration` of the routes that start, complete or prepare lessons (their background work fits inside). */
export const LESSON_ROUTE_MAX_DURATION = 60;

export interface LessonServiceDeps extends PrepareDeps {
  /** Replaces `after()`; tests run or collect the background work themselves. */
  defer?: (task: () => Promise<unknown>) => void;
}

function isPlayable(unit: CurriculumUnit, learnerLevel: number, completedUnitIds: string[]) {
  if (unit.level < learnerLevel) return true;
  if (unit.level > learnerLevel) return false;
  return isUnitUnlocked(unit.id, completedUnitIds);
}

function isAttemptState(value: unknown): value is AttemptState {
  const state = value as AttemptState | null;
  return Boolean(state && state.v === 1 && state.plan && Array.isArray(state.plan.steps) && state.plan.steps.length > 0);
}

async function loadValidLesson(lesson: StoredLesson | null, language: string): Promise<{ lesson: StoredLesson; content: LessonContent } | null> {
  if (!lesson) return null;
  const content = validateStoredContent(lesson.content, language);
  return content ? { lesson, content } : null;
}

async function chooseLesson(params: {
  userId: string;
  language: string;
  unit: CurriculumUnit;
  deps?: PrepareDeps;
}): Promise<ServiceResult<{ lesson: StoredLesson; content: LessonContent; source: LessonSource }>> {
  const { userId, language, unit, deps } = params;

  const reusable = await loadValidLesson(
    await findReusableLesson({ userId, language, unitId: unit.id, minContentVersion: MIN_PLAYABLE_CONTENT_VERSION }),
    language
  );
  if (reusable) {
    return { ok: true, data: { ...reusable, source: "pool" } };
  }

  // Nothing new in the pool: generate a fresh lesson when we can.
  let failure: { status: number; code: LessonErrorCode; error: string } = {
    status: 503,
    code: "generation_unavailable",
    error: "New lessons for this unit can't be prepared right now.",
  };

  if (isOpenAIConfigured() || deps?.generateContent) {
    const generated = await generatePooledLesson({ userId, language, unit, force: true, deps });
    if (generated.status === "generated" || generated.status === "pool") {
      return { ok: true, data: { lesson: generated.lesson, content: generated.content, source: generated.status } };
    }
    if (generated.status === "in_flight") {
      // A background preparation (or another learner) is already generating this unit: share it. If it
      // fails, generating again right away would most likely fail the same way, so fall through.
      const shared = await waitForGeneration({ userId, language, unitId: unit.id, timeoutMs: SHARED_GENERATION_WAIT_MS, deps });
      if (shared) return { ok: true, data: { ...shared, source: "generated" } };
      failure = { status: 502, code: "generation_failed", error: "We couldn't prepare this lesson. Please try again." };
    } else if (generated.status === "skipped" && generated.reason === "quota") {
      failure = { status: 429, code: "ai_quota_exceeded", error: "You've reached today's limit for new lessons. It resets at midnight UTC." };
    } else if (generated.status === "failed") {
      failure = { status: 502, code: "generation_failed", error: "We couldn't prepare this lesson. Please try again." };
    }
  }

  // Replays may reuse a lesson the learner has seen before rather than fail.
  const any = await loadValidLesson(
    await findAnyLessonForUnit({ language, unitId: unit.id, minContentVersion: MIN_PLAYABLE_CONTENT_VERSION }),
    language
  );
  if (any) {
    return { ok: true, data: { ...any, source: "pool" } };
  }

  const starter = getStarterContent(language, unit.id);
  if (starter) {
    const validation = validateLessonContent(starter, language);
    if (validation.ok) {
      const lesson = await insertLesson({
        language,
        unitId: unit.id,
        content: validation.content,
        contentVersion: LESSON_CONTENT_VERSION,
        createdBy: null,
      });
      await indexLessonSentences(lesson, validation.content);
      return { ok: true, data: { lesson, content: validation.content, source: "starter" } };
    }
  }

  return { ok: false, ...failure };
}

async function planFor(params: { userId: string; language: string; lesson: StoredLesson; content: LessonContent }): Promise<LessonPlan> {
  const [due, checks, distractors] = await Promise.all([
    listDueVocabulary({ userId: params.userId, language: params.language, limit: 12 }),
    // Quick checks are a bonus: a failure to pick them never blocks the lesson.
    listPracticeCandidates({ userId: params.userId, language: params.language, limit: 6 }).catch(() => []),
    listDistractorVocabulary(params.userId, params.language, 60).catch(() => []),
  ]);
  const dueIds = new Set(due.map((item) => item.id));
  return buildLessonPlan(params.content, {
    checkWords: checks.filter((item) => !dueIds.has(item.id)).map(toCheckWord),
    distractorWords: distractors.map(toCheckWord),
    language: params.language,
    lessonId: params.lesson.id,
    unitId: params.lesson.unitId,
    seed: randomSeed(),
    reviewWords: due.map((item) => ({
      id: item.id,
      word: item.word,
      translation: item.translation,
      romanization: item.romanization,
      imageKey: item.imageKey,
    })),
  });
}

async function resume(userId: string, attempt: LessonAttempt<unknown>, unit: CurriculumUnit, deps?: LessonServiceDeps): Promise<StartLessonResponse | null> {
  if (isAttemptState(attempt.state)) {
    const progress = sanitizeProgress(attempt.state.plan, attempt.state.progress);
    const plan = await preparePlanPictures({ userId, plan: attempt.state.plan, freshlyGenerated: false, deps: deps?.pictures });
    return { attemptId: attempt.id, resumed: progress !== null && progress.done > 0, source: "pool", unit, plan, progress };
  }

  // An attempt without a plan (e.g. created elsewhere): give it one.
  const loaded = await loadValidLesson(await getLessonById(attempt.lessonId), attempt.language);
  if (!loaded) return null;
  const plan = await planFor({ userId, language: attempt.language, ...loaded });
  const state: AttemptState = { v: 1, plan, progress: null };
  const saved = await saveLessonAttemptState({ userId, attemptId: attempt.id, state });
  if (!saved) return null;
  const withPictures = await preparePlanPictures({ userId, plan, freshlyGenerated: false, deps: deps?.pictures });
  return { attemptId: attempt.id, resumed: false, source: "pool", unit, plan: withPictures, progress: null };
}

/**
 * After a start: the started lesson's clips, so its speakers answer at once, and the unit after it, so the
 * next lesson is ready. Runs after the response within the route's time limit.
 */
function scheduleAfterStart(params: {
  userId: string;
  language: string;
  unit: CurriculumUnit;
  lessonId: string;
  completedUnitIds: string[];
  startedAt: number;
  deps?: LessonServiceDeps;
}) {
  const { userId, language, unit, lessonId, deps } = params;
  const deadline = deadlineFor(params.startedAt, LESSON_ROUTE_MAX_DURATION);
  const following = getFollowingUnit(unit.id);
  const defer = deps?.defer ?? runAfterResponse;
  defer(async () => {
    await Promise.all([
      (async () => {
        const loaded = await loadValidLesson(await getLessonById(lessonId), language);
        if (loaded) await prepareLessonMedia({ userId, ...loaded, deadline, pictures: false, deps });
      })(),
      following && !params.completedUnitIds.includes(following.id)
        ? prepareLesson({ userId, language, unitId: following.id, deadline, deps })
        : null,
    ]);
  });
}

/**
 * Schedules the preparation of the unit the learner would start next in `language` (or `unitId`, when
 * it is one they can play) to run after the response. Resolves with that unit, or null when there is
 * nothing to prepare (language not set up, unknown or locked unit).
 */
export async function scheduleLessonPreparation(params: {
  userId: string;
  language: string;
  unitId?: string | null;
  startedAt: number;
  deps?: LessonServiceDeps;
}): Promise<CurriculumUnit | null> {
  const { userId, language, deps } = params;
  const progress = await getProgress(userId, language);
  if (!progress) return null;
  const { completedUnitIds } = await getUnitProgress(userId, language);
  const unit = params.unitId
    ? getUnitById(params.unitId)
    : (getNextUnit(progress.level, completedUnitIds) ?? getUnitsForLevel(progress.level)[0] ?? null);
  if (!unit || !isPlayable(unit, progress.level, completedUnitIds)) return null;

  const deadline = deadlineFor(params.startedAt, LESSON_ROUTE_MAX_DURATION);
  (deps?.defer ?? runAfterResponse)(() => prepareLesson({ userId, language, unitId: unit.id, deadline, deps }));
  return unit;
}

export async function startLesson(params: {
  userId: string;
  language: string;
  unitId?: string | null;
  deps?: LessonServiceDeps;
  startedAt?: number;
}): Promise<ServiceResult<StartLessonResponse>> {
  const { userId, language, deps } = params;
  const startedAt = params.startedAt ?? Date.now();
  const progress = await getProgress(userId, language);
  if (!progress) {
    return fail(409, "language_not_setup", "Add this language to your account first.");
  }

  const { completedUnitIds } = await getUnitProgress(userId, language);
  const unit = params.unitId
    ? getUnitById(params.unitId)
    : (getNextUnit(progress.level, completedUnitIds) ?? getUnitsForLevel(progress.level)[0]);
  if (!unit) {
    return fail(404, "unit_not_found", "That unit doesn't exist.");
  }
  if (!isPlayable(unit, progress.level, completedUnitIds)) {
    return fail(
      403,
      "unit_locked",
      unit.level > progress.level ? `Reach level ${unit.level} to unlock this unit.` : "Finish the earlier units first to unlock this one."
    );
  }

  const active = await getActiveLessonAttempt({ userId, language, unitId: unit.id });
  if (active) {
    const resumed = await resume(userId, active, unit, deps);
    if (resumed) {
      scheduleAfterStart({ userId, language, unit, lessonId: active.lessonId, completedUnitIds, startedAt, deps });
      return { ok: true, data: resumed };
    }
  }

  const chosen = await chooseLesson({ userId, language, unit, deps });
  if (!chosen.ok) return chosen;

  const plan = await planFor({ userId, language, lesson: chosen.data.lesson, content: chosen.data.content });
  const initialState: AttemptState = { v: 1, plan, progress: null };
  const attempt = await startLessonAttempt<AttemptState>({ userId, lessonId: chosen.data.lesson.id, initialState });
  const state = isAttemptState(attempt.state) ? attempt.state : initialState;
  // The stored plan keeps only concept keys; picture URLs are resolved per response. Pictures never hold
  // the lesson up (LESSON_IMAGES_WAIT_MS defaults to 0): the player fills them in as they finish.
  const planWithPictures = await preparePlanPictures({
    userId,
    plan: state.plan,
    freshlyGenerated: chosen.data.source === "generated",
    deps: deps?.pictures,
  });
  scheduleAfterStart({ userId, language, unit, lessonId: chosen.data.lesson.id, completedUnitIds, startedAt, deps });

  return {
    ok: true,
    data: {
      attemptId: attempt.id,
      resumed: false,
      source: chosen.data.source,
      unit,
      plan: planWithPictures,
      progress: sanitizeProgress(state.plan, state.progress),
    },
  };
}

export async function saveProgress(params: { userId: string; attemptId: string; progress: unknown }): Promise<ServiceResult<{ saved: true }>> {
  const attempt = await getLessonAttempt(params.userId, params.attemptId);
  if (!attempt || attempt.status !== "in_progress" || !isAttemptState(attempt.state)) {
    return fail(404, "attempt_not_found", "This lesson is no longer in progress.");
  }

  const progress = sanitizeProgress(attempt.state.plan, params.progress);
  if (!progress) {
    return fail(400, "invalid_request", "Invalid progress.");
  }

  const state: AttemptState = { ...attempt.state, progress };
  const correct = Object.values(progress.results).filter((result) => result.correct).length;
  const saved = await saveLessonAttemptState({
    userId: params.userId,
    attemptId: params.attemptId,
    state,
    correctCount: correct,
    totalCount: countGradedSteps(attempt.state.plan),
  });
  return saved ? { ok: true, data: { saved: true } } : fail(404, "attempt_not_found", "This lesson is no longer in progress.");
}

function mistakeFor(step: GradedStep, expected: string, given: string): MistakeInput | null {
  if (!given.trim() || !expected.trim()) return null;
  switch (step.kind) {
    case "build":
      return { kind: "word_order", incorrect: given, correction: expected, context: step.translation, explanation: step.explanation };
    case "type":
      return { kind: "spelling", incorrect: given, correction: expected, context: step.prompt, explanation: step.explanation };
    case "fill":
      return { kind: "vocabulary", incorrect: given, correction: expected, context: step.sentence.text, explanation: step.explanation };
    case "choice":
    case "listen":
      return {
        kind: "vocabulary",
        incorrect: given,
        correction: expected,
        context: step.kind === "choice" ? step.prompt.text : step.audio.text,
        explanation: step.explanation,
      };
    default:
      return null;
  }
}

/** Matching: one vocabulary mistake per pair of words the learner mixed up, naming both right meanings. */
function matchMistakes(step: MatchStep, mixups: Array<[string, string]>, language: string): MistakeInput[] {
  const byId = new Map(step.pairs.map((pair) => [pair.id, pair]));
  return mixups.slice(0, 6).flatMap(([targetId, englishId]) => {
    const tapped = byId.get(targetId);
    const meaning = byId.get(englishId);
    if (!tapped || !meaning) return [];
    return [
      {
        kind: "vocabulary",
        incorrect: `${tapped.target.text} = ${meaning.english}`,
        correction: `${tapped.target.text} = ${tapped.english}; ${meaning.target.text} = ${meaning.english}`,
        context: `matching (${language})`,
        explanation: null,
      },
    ];
  });
}

/** PlanWord keys of the words in a matching step's mix-ups (both words of each wrong tap). */
function mixedUpKeys(step: MatchStep, mixups: Array<[string, string]>, plan: LessonPlan): string[] {
  const byId = new Map(step.pairs.map((pair) => [pair.id, pair]));
  const keyOf = (pairId: string) => {
    const pair = byId.get(pairId);
    return pair ? (pair.key ?? plan.newWords.find((word) => word.word === pair.target.text)?.key ?? null) : null;
  };
  return mixups.flatMap(([targetId, englishId]) => [keyOf(targetId), keyOf(englishId)]).filter((key): key is string => Boolean(key));
}

function wordsResult(plan: LessonPlan, missedKeys: Set<string>, newKeys: Set<string>): LessonWordResult[] {
  return plan.newWords.map((word: PlanWord) => ({
    word: word.word,
    translation: word.translation,
    romanization: word.romanization,
    missed: missedKeys.has(word.key),
    isNew: newKeys.has(normalizeVocabularyKey(word.word)),
  }));
}

async function nextUnitFor(userId: string, language: string, level: number): Promise<CompleteLessonResponse["nextUnit"]> {
  const { completedUnitIds } = await getUnitProgress(userId, language);
  const next = getNextUnit(clampLevel(level), completedUnitIds);
  return next ? { id: next.id, title: next.title, emoji: next.emoji, level: next.level } : null;
}

/** Whether to offer the unit's story after its lesson: stored or hand-written, or a model can write it. */
async function storyAvailable(language: string, unitId: string): Promise<boolean> {
  if (isOpenAIConfigured()) return true;
  return Boolean(await findUnitStory(language, unitId).catch(() => null));
}

async function alreadyCompleted(userId: string, attempt: LessonAttempt<unknown>): Promise<CompleteLessonResponse> {
  const state = isAttemptState(attempt.state) ? attempt.state : null;
  const progress = await getProgress(userId, attempt.language);
  const { bestStars } = await getUnitProgress(userId, attempt.language);
  return {
    alreadyCompleted: true,
    unitId: attempt.unitId,
    correctCount: attempt.correctCount,
    totalCount: attempt.totalCount,
    accuracy: attempt.accuracy,
    stars: attempt.stars,
    xpAwarded: attempt.xpAwarded,
    isFirstPass: false,
    bestStars: bestStars[attempt.unitId] ?? attempt.stars,
    activity: null,
    words: state?.outcome?.words ?? [],
    reviewedCount: state?.outcome?.reviewedCount ?? 0,
    knowledge: state?.outcome?.knowledge ?? EMPTY_KNOWLEDGE_SUMMARY,
    nextUnit: await nextUnitFor(userId, attempt.language, progress?.level ?? attempt.level),
    storyAvailable: await storyAvailable(attempt.language, attempt.unitId),
  };
}

export async function completeLesson(params: {
  userId: string;
  attemptId: string;
  body: CompleteLessonRequest;
  now?: Date;
  deps?: LessonServiceDeps;
}): Promise<ServiceResult<CompleteLessonResponse>> {
  const { userId, attemptId } = params;
  const now = params.now ?? new Date();
  const startedAt = Date.now();
  const attempt = await getLessonAttempt(userId, attemptId);
  if (!attempt) {
    return fail(404, "attempt_not_found", "Lesson not found.");
  }
  if (attempt.status === "completed") {
    return { ok: true, data: await alreadyCompleted(userId, attempt) };
  }
  if (!isAttemptState(attempt.state)) {
    return fail(409, "attempt_not_found", "This lesson can't be completed. Please start it again.");
  }

  const state = attempt.state;
  const plan = state.plan;
  const language = attempt.language;
  const graded = plan.steps.filter(isGradedStep);
  const results = Array.isArray(params.body.results) ? params.body.results : [];
  if (results.length > graded.length) {
    return fail(400, "invalid_request", "Too many results.");
  }

  const answers = new Map<string, CompleteLessonRequest["results"][number]["answer"]>();
  for (const result of results) {
    const id = typeof result?.stepId === "string" ? result.stepId : "";
    if (!graded.some((step) => step.id === id) || answers.has(id) || JSON.stringify(result.answer ?? null).length > 4000) {
      return fail(400, "invalid_request", "Unknown or repeated exercise result.");
    }
    answers.set(id, result.answer);
  }
  if (answers.size !== graded.length) {
    return fail(400, "lesson_incomplete", "Finish every exercise before completing the lesson.");
  }

  const elapsed = now.getTime() - new Date(attempt.startedAt).getTime();
  if (elapsed < graded.length * MIN_MS_PER_EXERCISE) {
    return fail(400, "too_fast", "That was quicker than humanly possible — take your time.");
  }

  const outcomes = graded.map((step) => ({ step, answer: answers.get(step.id), result: gradeStep(step, answers.get(step.id), language) }));
  const correctCount = outcomes.filter((outcome) => outcome.result.correct).length;

  const missedKeys = new Set<string>();
  for (const { step, result } of outcomes) {
    if (result.correct) continue;
    if (step.kind === "match") {
      // A matching miss names exactly which words were confused; its ref is just the first pair's word.
      for (const key of mixedUpKeys(step, result.mixups ?? [], plan)) missedKeys.add(key);
    } else if (step.ref.kind === "word") {
      missedKeys.add(step.ref.key);
    }
  }
  const reviewOutcomes = outcomes.filter((outcome) => outcome.step.ref.kind === "review");

  const finalProgress = sanitizeProgress(plan, state.progress);
  const completed = await completeLessonAttempt({
    userId,
    attemptId,
    correctCount,
    totalCount: graded.length,
    localDate: params.body.localDate,
    finalState: { ...state, progress: finalProgress } satisfies AttemptState,
    now,
  });

  if (!completed) {
    const fresh = await getLessonAttempt(userId, attemptId);
    return fresh ? { ok: true, data: await alreadyCompleted(userId, fresh) } : fail(404, "attempt_not_found", "Lesson not found.");
  }

  // XP is recorded; the learning side effects below should not fail the response.
  const newKeys = new Set<string>();
  let knowledge: KnowledgeSessionSummary = EMPTY_KNOWLEDGE_SUMMARY;
  const createdAt = now.toISOString();
  const collectNew = (items: Array<{ word: string; createdAt: string }>) => {
    for (const item of items) if (item.createdAt === createdAt) newKeys.add(normalizeVocabularyKey(item.word));
  };
  try {
    const missed = plan.newWords.filter((word) => missedKeys.has(word.key));
    const learned = plan.newWords.filter((word) => !missedKeys.has(word.key));
    const toInput = (word: PlanWord) => ({
      word: word.word,
      translation: word.translation,
      romanization: word.romanization,
      exampleSentence: word.example,
      exampleTranslation: word.exampleTranslation,
      unitId: plan.unitId,
      tags: [plan.unitId],
      imageKey: word.picture?.key ?? null,
      partOfSpeech: word.partOfSpeech,
    });
    if (missed.length > 0) {
      collectNew((await upsertVocabulary({ userId, language, source: "journey", items: missed.map(toInput), now })).items);
    }
    if (learned.length > 0) {
      // Words answered right first time were just practised; the first review is tomorrow.
      const result = await upsertVocabulary({
        userId,
        language,
        source: "journey",
        items: learned.map(toInput),
        now,
        firstReviewAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
      });
      collectNew(result.items);
    }

    for (const { step, result } of reviewOutcomes) {
      if (step.ref.kind === "review") {
        await applyReviewGrade({ userId, itemId: step.ref.vocabId, grade: gradeFromOutcome(result.correct), now });
      }
    }

    // Every answer is credited to its words after the lesson's own words are in the deck.
    const changes = await recordEvidence({ userId, language, source: "journey", drafts: attributeSession({ plan, outcomes }), now });
    knowledge = summarizeChanges(changes);

    const mistakes = outcomes
      .filter((outcome) => !outcome.result.correct)
      .flatMap((outcome) =>
        outcome.step.kind === "match"
          ? matchMistakes(outcome.step, outcome.result.mixups ?? [], language)
          : [mistakeFor(outcome.step, outcome.result.expected, outcome.result.given)]
      )
      .filter((mistake): mistake is MistakeInput => Boolean(mistake));
    if (mistakes.length > 0) {
      await recordMistakes({ userId, language, source: "journey", mistakes });
    }
  } catch (error) {
    console.error("[LESSON_COMPLETE_SIDE_EFFECTS]", error);
  }

  const words = wordsResult(plan, missedKeys, newKeys);
  try {
    await saveFinalOutcome(userId, attemptId, { ...state, progress: finalProgress, outcome: { words, reviewedCount: reviewOutcomes.length, knowledge } });
  } catch (error) {
    console.error("[LESSON_COMPLETE_OUTCOME]", error);
  }

  const nextUnit = await nextUnitFor(userId, language, completed.activity.level);
  if (nextUnit) {
    // Done with this one: get the next unit (the next level's first, after a level-up) ready.
    const deadline = deadlineFor(startedAt, LESSON_ROUTE_MAX_DURATION);
    (params.deps?.defer ?? runAfterResponse)(() => prepareLesson({ userId, language, unitId: nextUnit.id, deadline, deps: params.deps }));
  }

  return {
    ok: true,
    data: {
      alreadyCompleted: false,
      unitId: plan.unitId,
      correctCount,
      totalCount: graded.length,
      accuracy: completed.accuracy,
      stars: completed.stars,
      xpAwarded: completed.xpAwarded,
      isFirstPass: completed.isFirstPass,
      bestStars: completed.bestStars,
      activity: completed.activity,
      words,
      reviewedCount: reviewOutcomes.length,
      knowledge,
      nextUnit,
      storyAvailable: await storyAvailable(language, plan.unitId),
    },
  };
}

export async function getPath(params: { userId: string; language: string; level?: number | null }): Promise<PathResponse> {
  const { userId, language } = params;
  const [progress, unitProgress, inProgress, testedOutLevels] = await Promise.all([
    getProgress(userId, language),
    getUnitProgress(userId, language),
    listInProgressUnits(userId, language),
    listTestedOutLevels(userId, language),
  ]);
  const learnerLevel = progress?.level ?? 1;
  const level = clampLevel(params.level ?? learnerLevel);
  const passed = new Set(unitProgress.completedUnitIds);

  return {
    language,
    hasProgress: Boolean(progress),
    learnerLevel,
    level,
    units: getUnitsForLevel(level).map((unit) => ({
      ...unit,
      stars: unitProgress.bestStars[unit.id] ?? 0,
      completed: passed.has(unit.id),
      unlocked: isPlayable(unit, learnerLevel, unitProgress.completedUnitIds),
      inProgress: unit.id in inProgress ? inProgress[unit.id] : null,
      testedOut: !passed.has(unit.id) && unit.level < learnerLevel && testedOutLevels.has(unit.level),
    })),
  };
}
