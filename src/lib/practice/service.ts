import {
  claimPracticeCompletion,
  claimPracticeGenerations,
  consumeAiQuota,
  createPracticeSession,
  findPracticeSentences,
  finishPracticeGenerations,
  getLessonById,
  getOpenPracticeSession,
  getPracticeSession,
  getProgress,
  insertPracticeSentences,
  listDistractorVocabulary,
  listKnownVocabulary,
  listPracticeCandidates,
  listUnindexedLessonIds,
  listVocabularyByLemmaKeys,
  pendingPracticeGenerations,
  recordActivity,
  recordEvidence,
  savePracticeResult,
  savePracticeState,
  countKnowledge,
  toCheckWord,
  type PracticeSentence,
  type PracticeSentenceInput,
  type VocabularyItem,
} from "@/lib/database";
import { computeAccuracy, xpForPractice } from "@/lib/gamification";
import { attributeSession } from "@/lib/knowledge/attribution";
import { EMPTY_KNOWLEDGE_SUMMARY, summarizeChanges } from "@/lib/knowledge/evidence";
import { lemmaKey } from "@/lib/knowledge/lemma";
import { validateStoredContent } from "@/lib/lesson/content";
import { gradeStep } from "@/lib/lesson/grader";
import { runAfterResponse } from "@/lib/lesson/prepare";
import { randomSeed } from "@/lib/lesson/rng";
import { sanitizeProgress, type LessonProgress } from "@/lib/lesson/session";
import { isGradedStep, type LessonPlan } from "@/lib/lesson/types";
import { clampLevel } from "@/lib/levels";
import { generateJson, isOpenAIConfigured } from "@/lib/openai";
import { lessonAudioPrepareEnabled, prepareClips } from "@/lib/speech/service";
import { buildPracticePrompt, practiceSentencesSchema, validatePracticeSentences } from "./generate";
import {
  buildPracticePlan,
  MAX_CHECK_ONLY_TARGETS,
  MAX_TARGETS,
  scoreSentences,
  selectSentences,
  uncoveredTargets,
  type PracticeTarget,
} from "./plan";
import { indexLessonSentences } from "./pool";
import type { CompletePracticeRequest, CompletePracticeResponse, PracticeErrorCode, PracticeTargetInfo, StartPracticeResponse } from "./types";

/** Smart practice orchestration for /api/practice/*. Server-only. */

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

function toTarget(item: VocabularyItem): PracticeTarget {
  return { ...toCheckWord(item), lemmaKey: item.lemmaKey ?? lemmaKey(item.word, item.language), status: item.knowledge };
}

async function chooseSentences(params: { language: string; level: number; userId: string; targets: PracticeTarget[] }) {
  const keys = params.targets.map((target) => target.lemmaKey);
  const pool = await findPracticeSentences({ language: params.language, keys, maxLevel: params.level });
  const learnerWords = await listVocabularyByLemmaKeys(params.userId, params.language, pool.flatMap((sentence) => sentence.lemmaKeys));
  const statusByKey = new Map(learnerWords.map((item) => [item.lemmaKey ?? "", item.knowledge]));
  const chosen = selectSentences(scoreSentences({ sentences: pool, targetKeys: keys, statusByKey, language: params.language }));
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
  return targets.map((target) => ({ word: target.word, translation: target.translation, romanization: target.romanization, status: target.status }));
}

export async function startPractice(params: { userId: string; language: string; deps?: PracticeDeps; now?: Date }): Promise<PracticeResult<StartPracticeResponse>> {
  const { userId, language } = params;
  const deps = params.deps ?? {};
  const progress = await getProgress(userId, language);
  if (!progress) return fail(409, "language_not_setup", "Add this language to your account first.");

  const open = await getOpenPracticeSession<PracticeState>(userId, language, params.now);
  if (open?.state?.v === 1 && open.state.plan) {
    const saved = sanitizeProgress(open.state.plan, open.state.progress);
    return {
      ok: true,
      data: { status: "ready", sessionId: open.id, resumed: Boolean(saved && saved.done > 0), plan: open.state.plan, progress: saved, targets: open.state.targets, notice: open.state.notice },
    };
  }

  await indexOlderLessons(language).catch((error) => console.error("[PRACTICE_INDEX]", error));
  const candidates = await listPracticeCandidates({ userId, language, limit: 20, now: params.now });
  if (candidates.length === 0) {
    return { ok: true, data: { status: "empty", message: "Nothing needs practice right now — every word you've met is known or on track. Learn some new ones on your path." } };
  }

  const level = clampLevel(progress.level);
  let targets = candidates.slice(0, MAX_TARGETS).map(toTarget);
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

  if (chosen.length === 0) targets = candidates.slice(0, MAX_CHECK_ONLY_TARGETS).map(toTarget);
  const pool = (await listDistractorVocabulary(userId, language, 80)).map(toCheckWord);
  const sentences: PracticeSentence[] = chosen.map((entry) => entry.sentence);
  const draftPlan = buildPracticePlan({ sessionId: "pending", language, targets, sentences, pool, seed: randomSeed() });
  if (draftPlan.steps.length === 0) {
    return { ok: true, data: { status: "empty", message: "There isn't enough to build a practice round yet — finish another lesson first." } };
  }

  const state: PracticeState = { v: 1, plan: draftPlan, progress: null, targets: publicTargets(targets), notice };
  const sessionId = await createPracticeSession({ userId, language, state, totalCount: draftPlan.steps.filter(isGradedStep).length, now: params.now });
  const plan = { ...draftPlan, lessonId: sessionId };
  await savePracticeState({ userId, sessionId, state: { ...state, plan } });

  // New sentences get their read-aloud clips ahead of the learner tapping them.
  if (generatedTexts.length > 0 && lessonAudioPrepareEnabled() && isOpenAIConfigured()) {
    const requests = sentences.filter((sentence) => generatedTexts.includes(sentence.text)).map((sentence) => ({ language, text: sentence.text, romanization: sentence.romanization }));
    (deps.defer ?? runAfterResponse)(() => prepareClips({ userId, requests, deadline: Date.now() + 40_000 }));
  }

  return { ok: true, data: { status: "ready", sessionId, resumed: false, plan, progress: null, targets: state.targets, notice } };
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
        ? { ...stored, alreadyCompleted: true, activity: null }
        : { alreadyCompleted: true, correctCount: session.correctCount, totalCount: session.totalCount, accuracy: computeAccuracy(session.correctCount, session.totalCount), xpAwarded: session.xpAwarded, activity: null, knowledge: EMPTY_KNOWLEDGE_SUMMARY, remaining: 0 },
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
  const claimed = await claimPracticeCompletion({ userId, sessionId, correctCount, totalCount: graded.length, xpAwarded, state: session.state, now });
  if (!claimed) return completePractice({ ...params, body: { results: [] } });

  const activity = await recordActivity({ userId, language, kind: "practice", xp: xpAwarded, localDate: params.body.localDate, now });
  let knowledge = EMPTY_KNOWLEDGE_SUMMARY;
  try {
    knowledge = summarizeChanges(await recordEvidence({ userId, language, source: "practice", drafts: attributeSession({ plan, outcomes }), now }));
  } catch (error) {
    console.error("[PRACTICE_EVIDENCE]", error);
  }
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
  };
  await savePracticeResult(userId, sessionId, { ...data, activity: null }).catch((error) => console.error("[PRACTICE_RESULT]", error));
  return { ok: true, data };
}
