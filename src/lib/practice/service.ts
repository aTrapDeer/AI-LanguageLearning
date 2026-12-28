import {
  claimPracticeCompletion,
  claimPracticeGenerations,
  consumeAiQuota,
  createPracticeSession,
  findPracticeSentences,
  finishPracticeGenerations,
  getCheckpointBests,
  getLessonById,
  getOpenPracticeSession,
  getPracticeSession,
  getProgress,
  getUnitProgress,
  insertPracticeSentences,
  listDistractorVocabulary,
  listFocusWords,
  listKnownVocabulary,
  listPracticeCandidates,
  listUnindexedLessonIds,
  listVocabularyByLemmaKeys,
  listWordsByIds,
  listWordsForUnits,
  pendingPracticeGenerations,
  recordActivity,
  recordEvidence,
  savePracticeResult,
  savePracticeState,
  countKnowledge,
  toCheckWord,
  type PracticeMode,
  type PracticeSentence,
  type PracticeSentenceInput,
  type VocabularyItem,
} from "@/lib/database";
import { CHECKPOINT_PASS_PERCENT, getCheckpointById, type Checkpoint } from "@/lib/checkpoints";
import { computeAccuracy, xpForPractice } from "@/lib/gamification";
import { findPictureUrls } from "@/lib/images/service";
import { attributeSession } from "@/lib/knowledge/attribution";
import { EMPTY_KNOWLEDGE_SUMMARY, summarizeChanges } from "@/lib/knowledge/evidence";
import { lemmaKey } from "@/lib/knowledge/lemma";
import { wordStrength } from "@/lib/knowledge/strength";
import { validateStoredContent } from "@/lib/lesson/content";
import { gradeStep } from "@/lib/lesson/grader";
import { runAfterResponse } from "@/lib/lesson/prepare";
import { randomSeed } from "@/lib/lesson/rng";
import { sanitizeProgress, type LessonProgress } from "@/lib/lesson/session";
import { isGradedStep, type GradedStep, type LessonPlan } from "@/lib/lesson/types";
import { clampLevel } from "@/lib/levels";
import { generateJson, isOpenAIConfigured } from "@/lib/openai";
import { lessonAudioPrepareEnabled, prepareClips } from "@/lib/speech/service";
import { buildPracticePrompt, practiceSentencesSchema, validatePracticeSentences } from "./generate";
import {
  buildCheckpointPlan,
  buildPracticePlan,
  buildWorkoutPlan,
  CHECKPOINT_MIN_WORDS,
  CHECKPOINT_SENTENCES,
  MAX_CHECK_ONLY_TARGETS,
  MAX_TARGETS,
  MAX_WORKOUT_WORDS,
  pickCheckpointWords,
  scoreSentences,
  selectSentences,
  uncoveredTargets,
  WORKOUT_WORDS,
  type PracticeTarget,
} from "./plan";
import { indexLessonSentences } from "./pool";
import type {
  CheckpointResult,
  CompletePracticeRequest,
  CompletePracticeResponse,
  PracticeErrorCode,
  PracticeTargetInfo,
  PracticeWordScore,
  StartPracticeRequest,
  StartPracticeResponse,
} from "./types";

/**
 * Practice orchestration for /api/practice/*: Smart practice, word workouts and checkpoints share one kind
 * of session (stored plan, server-side grading, resumable). Only Smart practice may use the text model.
 * Server-only.
 */

export interface PracticeState {
  v: 1;
  plan: LessonPlan;
  progress: LessonProgress | null;
  targets: PracticeTargetInfo[];
  notice: string | null;
}

export interface PracticeDeps {
  /** Replaces the text model (tests and the local stub use the real one through OPENAI_BASE_URL). */
  generate?: (prompt: { system: string; user: string }) => Promise<unknown>;
  defer?: (task: () => Promise<unknown>) => void;
  /** How long a start waits for another learner's generation of the same words. */
  waitMs?: number;
  pollMs?: number;
}

export type PracticeResult<T> = { ok: true; data: T } | { ok: false; status: number; code: PracticeErrorCode; error: string };

const fail = (status: number, code: PracticeErrorCode, error: string) => ({ ok: false as const, status, code, error });
/** Words written per start at most; the rest of a session is checks and stored sentences. */
const MAX_GENERATED_TARGETS = 4;
const MIN_MS_PER_EXERCISE = 1000;
const DEFAULT_WAIT_MS = 20_000;

/** Lessons pooled before practice existed join the sentence pool the first time someone practises. */
async function indexOlderLessons(language: string) {
  for (const id of await listUnindexedLessonIds(language, 20)) {
    const lesson = await getLessonById(id);
    const content = lesson ? validateStoredContent(lesson.content, language) : null;
    if (lesson && content) await indexLessonSentences(lesson, content);
  }
}

function toTarget(item: VocabularyItem, now: Date = new Date()): PracticeTarget {
  return {
    ...toCheckWord(item),
    lemmaKey: item.lemmaKey ?? lemmaKey(item.word, item.language),
    status: item.knowledge,
    strength: wordStrength(item.evidence, now, item.intervalDays),
    example: item.exampleSentence,
    exampleTranslation: item.exampleTranslation,
  };
}

async function chooseSentences(params: { language: string; level: number; userId: string; targets: PracticeTarget[]; max?: number }) {
  const keys = params.targets.map((target) => target.lemmaKey);
  const pool = await findPracticeSentences({ language: params.language, keys, maxLevel: params.level });
  const learnerWords = await listVocabularyByLemmaKeys(params.userId, params.language, pool.flatMap((sentence) => sentence.lemmaKeys));
  const statusByKey = new Map(learnerWords.map((item) => [item.lemmaKey ?? "", item.knowledge]));
  const chosen = selectSentences(scoreSentences({ sentences: pool, targetKeys: keys, statusByKey, language: params.language }), params.max);
  return { chosen, uncovered: uncoveredTargets(keys, chosen) };
}

/**
 * Writes sentences for words no stored sentence covers, once per word across all learners: words someone
 * else is writing right now are waited for instead. Charged to the learner's `text` quota.
 */
async function generateMissing(params: {
  userId: string;
  language: string;
  level: number;
  targets: PracticeTarget[];
  deps: PracticeDeps;
}): Promise<{ generated: PracticeSentenceInput[]; failed: boolean }> {
  const { userId, language, deps } = params;
  const keys = params.targets.map((target) => target.lemmaKey);
  const claimed = await claimPracticeGenerations({ language, keys });
  const generated: PracticeSentenceInput[] = [];
  let failed = false;
  if (claimed.length > 0) {
    const targets = params.targets.filter((target) => claimed.includes(target.lemmaKey));
    try {
      const quota = await consumeAiQuota({ userId, kind: "text" }).catch(() => ({ allowed: true }));
      if (!quota.allowed) {
        await finishPracticeGenerations({ language, keys: claimed, error: "quota" });
        return { generated, failed: true };
      }
      const known = (await listKnownVocabulary(userId, language, 30)).map((item) => item.word);
      const vocabulary = targets.map((target) => ({ word: target.word, translation: target.translation, romanization: target.romanization, partOfSpeech: target.partOfSpeech }));
      const prompt = buildPracticePrompt({ language, level: params.level, targets: vocabulary, knownWords: known });
      const raw = await (deps.generate ?? ((value) => generateJson({ schema: practiceSentencesSchema, schemaName: "practice_sentences", ...value, temperature: 0.7, maxTokens: 4000 })))(prompt);
      const { sentences } = validatePracticeSentences({ raw, language, level: params.level, targets: vocabulary, createdBy: userId });
      await insertPracticeSentences(sentences);
      generated.push(...sentences);
      await finishPracticeGenerations({ language, keys: claimed });
    } catch (error) {
      failed = true;
      console.error("[PRACTICE_GENERATE]", language, error instanceof Error ? error.message : error);
      await finishPracticeGenerations({ language, keys: claimed, error: error instanceof Error ? error.message : String(error) }).catch(() => undefined);
    }
  }

  const waiting = keys.filter((key) => !claimed.includes(key));
  const deadline = Date.now() + (deps.waitMs ?? DEFAULT_WAIT_MS);
  while (waiting.length > 0 && Date.now() < deadline && (await pendingPracticeGenerations(language, waiting)).length > 0) {
    await new Promise((resolve) => setTimeout(resolve, deps.pollMs ?? 1000));
  }
  return { generated, failed };
}

function publicTargets(targets: PracticeTarget[]) {
  return targets.map((target) => ({ id: target.id, strength: target.strength, word: target.word, translation: target.translation, romanization: target.romanization, status: target.status }));
}

const empty = (message: string): PracticeResult<StartPracticeResponse> => ({ ok: true, data: { status: "empty", message } });

async function resumeOpen(params: { userId: string; language: string; mode: PracticeMode; checkpointId?: string; now?: Date }): Promise<PracticeResult<StartPracticeResponse> | null> {
  const open = await getOpenPracticeSession<PracticeState>(params.userId, params.language, params.now, params);
  if (open?.state?.v !== 1 || !open.state.plan) return null;
  const saved = sanitizeProgress(open.state.plan, open.state.progress);
  return {
    ok: true,
    data: {
      status: "ready",
      sessionId: open.id,
      mode: open.mode,
      title: open.state.plan.title,
      resumed: Boolean(saved && saved.done > 0),
      plan: open.state.plan,
      progress: saved,
      targets: open.state.targets,
      notice: open.state.notice,
    },
  };
}

/** Stores a built plan as a new session and answers with it. */
async function openSession(params: {
  userId: string;
  language: string;
  mode: PracticeMode;
  checkpointId?: string;
  plan: LessonPlan;
  targets: PracticeTarget[];
  notice?: string | null;
  now?: Date;
}): Promise<PracticeResult<StartPracticeResponse>> {
  const { userId, language, mode } = params;
  const notice = params.notice ?? null;
  const state: PracticeState = { v: 1, plan: params.plan, progress: null, targets: publicTargets(params.targets), notice };
  const sessionId = await createPracticeSession({
    userId,
    language,
    mode,
    checkpointId: params.checkpointId ?? null,
    state,
    totalCount: params.plan.steps.filter(isGradedStep).length,
    now: params.now,
  });
  const plan = { ...params.plan, lessonId: sessionId };
  await savePracticeState({ userId, sessionId, state: { ...state, plan } });
  return { ok: true, data: { status: "ready", sessionId, mode, title: plan.title, resumed: false, plan, progress: null, targets: state.targets, notice } };
}

export async function startPractice(
  params: { userId: string; deps?: PracticeDeps; now?: Date } & StartPracticeRequest
): Promise<PracticeResult<StartPracticeResponse>> {
  const progress = await getProgress(params.userId, params.language);
  if (!progress) return fail(409, "language_not_setup", "Add this language to your account first.");
  const level = clampLevel(progress.level);
  if (params.mode === "words") return startWorkout(params);
  if (params.mode === "checkpoint") {
    const checkpoint = getCheckpointById(params.checkpointId ?? "");
    return checkpoint ? startCheckpoint({ ...params, checkpoint }) : fail(400, "invalid_request", "Unknown checkpoint.");
  }
  return startSmartPractice({ ...params, level });
}

/** The words of a workout nobody picked: starred ones first (weakest, then longest unseen), then the learner's weakest. */
async function chooseWorkoutWords(userId: string, language: string, now: Date): Promise<VocabularyItem[]> {
  const starred = (await listFocusWords(userId, language))
    .map((item) => ({ item, strength: wordStrength(item.evidence, now, item.intervalDays) }))
    .sort((a, b) => a.strength - b.strength || (a.item.evidence.lastSeenAt ?? "").localeCompare(b.item.evidence.lastSeenAt ?? ""))
    .slice(0, WORKOUT_WORDS)
    .map((entry) => entry.item);
  if (starred.length >= WORKOUT_WORDS) return starred;
  const weakest = await listPracticeCandidates({ userId, language, limit: WORKOUT_WORDS - starred.length, excludeIds: starred.map((item) => item.id), now });
  return [...starred, ...weakest];
}

/** A word workout on chosen words, or on the learner's starred and weakest words. */
async function startWorkout(params: { userId: string; language: string; wordIds?: string[]; now?: Date }): Promise<PracticeResult<StartPracticeResponse>> {
  const { userId, language } = params;
  const now = params.now ?? new Date();
  const picked = (params.wordIds ?? []).slice(0, MAX_WORKOUT_WORDS);
  const resumed = await resumeOpen({ userId, language, mode: "words", now: params.now });
  if (resumed?.ok && resumed.data.status === "ready") {
    // Chosen words only resume a workout on exactly those words (a reload); otherwise they start their own.
    const open = resumed.data.targets.map((target) => target.id);
    if (picked.length === 0 || (picked.length === open.length && picked.every((id) => open.includes(id)))) return resumed;
  }
  const items = (picked.length > 0 ? await listWordsByIds(userId, language, picked) : await chooseWorkoutWords(userId, language, now)).filter((item) => item.translation.trim());
  if (items.length === 0) return empty("There are no words to train yet. Finish a lesson, or add a word you want to remember.");

  const [urls, others] = await Promise.all([findPictureUrls(items.map((item) => item.imageKey)), listDistractorVocabulary(userId, language, 120)]);
  const targets = items.map((item) => ({
    ...toTarget(item, now),
    picture: item.imageKey && urls.has(item.imageKey) ? { key: item.imageKey, url: urls.get(item.imageKey)! } : null,
  }));
  const plan = buildWorkoutPlan({ sessionId: "pending", language, targets, pool: others.map(toCheckWord), seed: randomSeed() });
  if (!plan.steps.some(isGradedStep)) return empty("You need a few more words before a workout. Finish another lesson first.");
  return openSession({ userId, language, mode: "words", plan, targets, now: params.now });
}

/** A checkpoint on the words its units taught. Uses stored sentences only, so it never costs a model request. */
async function startCheckpoint(params: { userId: string; language: string; checkpoint: Checkpoint; now?: Date }): Promise<PracticeResult<StartPracticeResponse>> {
  const { userId, language, checkpoint } = params;
  const { completedUnitIds } = await getUnitProgress(userId, language);
  const left = checkpoint.units.filter((unit) => !completedUnitIds.includes(unit.id)).length;
  if (left > 0) return fail(403, "checkpoint_locked", `Pass ${left} more ${left === 1 ? "unit" : "units"} to unlock this checkpoint.`);

  const resumed = await resumeOpen({ userId, language, mode: "checkpoint", checkpointId: checkpoint.id, now: params.now });
  if (resumed) return resumed;

  const words = await listWordsForUnits(userId, language, checkpoint.units.map((unit) => unit.id));
  if (words.length < CHECKPOINT_MIN_WORDS) return empty("There aren't enough saved words from these units for a checkpoint. Replay one of them for new words.");
  const seed = randomSeed();
  const targets = pickCheckpointWords(words, seed).map((item) => toTarget(item, params.now));
  const { chosen } = await chooseSentences({ language, level: checkpoint.level, userId, targets, max: CHECKPOINT_SENTENCES });
  const plan = buildCheckpointPlan({
    sessionId: "pending",
    language,
    title: `Level ${checkpoint.level} · ${checkpoint.title}`,
    targets,
    sentences: chosen.map((entry) => entry.sentence),
    pool: words.map(toCheckWord),
    seed,
  });
  if (plan.steps.length < CHECKPOINT_MIN_WORDS) return empty("There aren't enough saved words from these units for a checkpoint. Replay one of them for new words.");
  return openSession({ userId, language, mode: "checkpoint", checkpointId: checkpoint.id, plan, targets, now: params.now });
}

async function startSmartPractice(params: { userId: string; language: string; level: number; deps?: PracticeDeps; now?: Date }): Promise<PracticeResult<StartPracticeResponse>> {
  const { userId, language, level } = params;
  const deps = params.deps ?? {};
  const resumed = await resumeOpen({ userId, language, mode: "smart", now: params.now });
  if (resumed) return resumed;

  await indexOlderLessons(language).catch((error) => console.error("[PRACTICE_INDEX]", error));
  const candidates = await listPracticeCandidates({ userId, language, limit: 20, now: params.now });
  if (candidates.length === 0) {
    return empty("Nothing needs practice right now — every word you've met is known or on track. Learn some new ones on your path.");
  }

  let targets = candidates.slice(0, MAX_TARGETS).map((item) => toTarget(item, params.now));
  let { chosen, uncovered } = await chooseSentences({ language, level, userId, targets });
  let notice: string | null = null;
  let generatedTexts: string[] = [];

  if (uncovered.length > 0) {
    if (isOpenAIConfigured() || deps.generate) {
      const missing = targets.filter((target) => uncovered.includes(target.lemmaKey)).slice(0, MAX_GENERATED_TARGETS);
      const result = await generateMissing({ userId, language, level, targets: missing, deps });
      generatedTexts = result.generated.map((sentence) => sentence.text);
      ({ chosen, uncovered } = await chooseSentences({ language, level, userId, targets }));
      if (chosen.length === 0 && result.failed) notice = "We couldn't write practice sentences just now, so this round is quick checks.";
    } else if (chosen.length === 0) {
      notice = "Sentence practice isn't available right now, so this round is quick checks on your words.";
    }
  }

  if (chosen.length === 0) targets = candidates.slice(0, MAX_CHECK_ONLY_TARGETS).map((item) => toTarget(item, params.now));
  const pool = (await listDistractorVocabulary(userId, language, 80)).map(toCheckWord);
  const sentences: PracticeSentence[] = chosen.map((entry) => entry.sentence);
  const draftPlan = buildPracticePlan({ sessionId: "pending", language, targets, sentences, pool, seed: randomSeed() });
  if (draftPlan.steps.length === 0) {
    return empty("There isn't enough to build a practice round yet — finish another lesson first.");
  }
  const started = await openSession({ userId, language, mode: "smart", plan: draftPlan, targets, notice, now: params.now });

  // New sentences get their read-aloud clips ahead of the learner tapping them.
  if (generatedTexts.length > 0 && lessonAudioPrepareEnabled() && isOpenAIConfigured()) {
    const requests = sentences.filter((sentence) => generatedTexts.includes(sentence.text)).map((sentence) => ({ language, text: sentence.text, romanization: sentence.romanization }));
    (deps.defer ?? runAfterResponse)(() => prepareClips({ userId, requests, deadline: Date.now() + 40_000 }));
  }

  return started;
}

/** Per-word results over the questions a word was the answer to (alone, or the blank of a sentence), weakest first. */
async function scoreWords(params: {
  userId: string;
  language: string;
  outcomes: Array<{ step: GradedStep; result: { correct: boolean } }>;
  targets: PracticeTargetInfo[];
  now: Date;
}): Promise<PracticeWordScore[]> {
  const tally = new Map<string, { correct: number; total: number }>();
  for (const { step, result } of params.outcomes) {
    const id = step.ref.kind === "check" ? step.ref.vocabId : step.kind === "fill" ? step.blankWord?.vocabId : undefined;
    if (!id) continue;
    const entry = tally.get(id) ?? { correct: 0, total: 0 };
    tally.set(id, { correct: entry.correct + (result.correct ? 1 : 0), total: entry.total + 1 });
  }
  const before = new Map(params.targets.map((target) => [target.id, target.strength]));
  const items = await listWordsByIds(params.userId, params.language, Array.from(tally.keys()));
  return items
    .map((item) => {
      const strengthAfter = wordStrength(item.evidence, params.now, item.intervalDays);
      return {
        id: item.id,
        word: item.word,
        translation: item.translation,
        romanization: item.romanization,
        ...tally.get(item.id)!,
        strengthBefore: before.get(item.id) ?? strengthAfter,
        strengthAfter,
      };
    })
    .sort((a, b) => a.correct / a.total - b.correct / b.total);
}

function checkpointResult(checkpointId: string | null, previousBest: number | null, correct: number, total: number): CheckpointResult | null {
  const checkpoint = checkpointId ? getCheckpointById(checkpointId) : null;
  if (!checkpoint || total === 0) return null;
  const percent = Math.floor((correct * 100) / total);
  const passed = percent >= CHECKPOINT_PASS_PERCENT;
  return {
    id: checkpoint.id,
    level: checkpoint.level,
    title: checkpoint.title,
    percent,
    bestPercent: Math.max(percent, previousBest ?? 0),
    passPercent: CHECKPOINT_PASS_PERCENT,
    passed,
    firstPass: passed && (previousBest ?? 0) < CHECKPOINT_PASS_PERCENT,
  };
}

export async function savePracticeProgress(params: { userId: string; sessionId: string; progress: unknown }): Promise<PracticeResult<{ saved: true }>> {
  const session = await getPracticeSession<PracticeState>(params.userId, params.sessionId);
  if (!session || session.status !== "in_progress" || session.state?.v !== 1) return fail(404, "session_not_found", "This practice is no longer in progress.");
  const progress = sanitizeProgress(session.state.plan, params.progress);
  if (!progress) return fail(400, "invalid_request", "Invalid progress.");
  const correct = Object.values(progress.results).filter((result) => result.correct).length;
  const saved = await savePracticeState({ userId: params.userId, sessionId: params.sessionId, state: { ...session.state, progress }, correctCount: correct });
  return saved ? { ok: true, data: { saved: true } } : fail(404, "session_not_found", "This practice is no longer in progress.");
}

/**
 * Re-grades every answer against the stored plan, pays XP once (only the first completion of a session
 * changes anything) and credits each answer to its words.
 */
export async function completePractice(params: {
  userId: string;
  sessionId: string;
  body: CompletePracticeRequest;
  now?: Date;
}): Promise<PracticeResult<CompletePracticeResponse>> {
  const { userId, sessionId } = params;
  const now = params.now ?? new Date();
  const session = await getPracticeSession<PracticeState>(userId, sessionId);
  if (!session || session.state?.v !== 1) return fail(404, "session_not_found", "Practice session not found.");
  const language = session.language;
  if (session.status === "completed") {
    const stored = session.result as CompletePracticeResponse | null;
    return {
      ok: true,
      data: stored
        ? { ...stored, mode: session.mode, words: stored.words ?? [], checkpoint: stored.checkpoint ?? null, alreadyCompleted: true, activity: null }
        : { mode: session.mode, words: [], checkpoint: checkpointResult(session.checkpointId, null, session.correctCount, session.totalCount), alreadyCompleted: true, correctCount: session.correctCount, totalCount: session.totalCount, accuracy: computeAccuracy(session.correctCount, session.totalCount), xpAwarded: session.xpAwarded, activity: null, knowledge: EMPTY_KNOWLEDGE_SUMMARY, remaining: 0 },
    };
  }

  const plan = session.state.plan;
  const graded = plan.steps.filter(isGradedStep);
  const results = Array.isArray(params.body.results) ? params.body.results : [];
  const answers = new Map<string, CompletePracticeRequest["results"][number]["answer"]>();
  for (const result of results) {
    const id = typeof result?.stepId === "string" ? result.stepId : "";
    if (!graded.some((step) => step.id === id) || answers.has(id) || JSON.stringify(result.answer ?? null).length > 4000) {
      return fail(400, "invalid_request", "Unknown or repeated exercise result.");
    }
    answers.set(id, result.answer);
  }
  if (answers.size !== graded.length) return fail(400, "incomplete", "Finish every exercise first.");
  if (now.getTime() - new Date(session.createdAt).getTime() < graded.length * MIN_MS_PER_EXERCISE) {
    return fail(400, "too_fast", "That was quicker than humanly possible — take your time.");
  }

  const outcomes = graded.map((step) => ({ step, answer: answers.get(step.id), result: gradeStep(step, answers.get(step.id), language) }));
  const correctCount = outcomes.filter((outcome) => outcome.result.correct).length;
  const xpAwarded = xpForPractice({ total: graded.length, correct: correctCount });
  const previousBest = session.checkpointId ? ((await getCheckpointBests(userId, language)).get(session.checkpointId) ?? null) : null;
  const claimed = await claimPracticeCompletion({ userId, sessionId, correctCount, totalCount: graded.length, xpAwarded, state: session.state, now });
  if (!claimed) return completePractice({ ...params, body: { results: [] } });

  const activity = await recordActivity({ userId, language, kind: "practice", xp: xpAwarded, localDate: params.body.localDate, now });
  let knowledge = EMPTY_KNOWLEDGE_SUMMARY;
  try {
    knowledge = summarizeChanges(await recordEvidence({ userId, language, source: "practice", drafts: attributeSession({ plan, outcomes }), now }));
  } catch (error) {
    console.error("[PRACTICE_EVIDENCE]", error);
  }
  const words = await scoreWords({ userId, language, outcomes, targets: session.state.targets, now }).catch((error) => {
    console.error("[PRACTICE_WORD_SCORES]", error);
    return [];
  });
  const remaining = (await countKnowledge(userId, language, now)).needsWork;
  const data: CompletePracticeResponse = {
    alreadyCompleted: false,
    correctCount,
    totalCount: graded.length,
    accuracy: computeAccuracy(correctCount, graded.length),
    xpAwarded,
    activity,
    knowledge,
    remaining,
    mode: session.mode,
    words,
    checkpoint: checkpointResult(session.checkpointId, previousBest, correctCount, graded.length),
  };
  await savePracticeResult(userId, sessionId, { ...data, activity: null }).catch((error) => console.error("[PRACTICE_RESULT]", error));
  return { ok: true, data };
}
