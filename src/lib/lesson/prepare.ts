import { after } from "next/server";
import { getUnitById, type CurriculumUnit } from "@/lib/curriculum";
import {
  claimLessonGeneration,
  completeLessonGeneration,
  consumeAiQuota,
  failLessonGeneration,
  findReusableLesson,
  getLessonGeneration,
  insertLesson,
  type StoredLesson,
} from "@/lib/database";
import { ensurePictures, picturesPerLesson, type PictureDeps } from "@/lib/images/service";
import { isOpenAIConfigured } from "@/lib/openai";
import { lessonAudioPrepareEnabled, prepareClips, type PrepareClipsResult, type SpeechDeps } from "@/lib/speech/service";
import type { SpeechClipRequest } from "@/lib/speech/text";
import { prepareUnitStory, type PrepareStoryResult, type StoryDeps } from "@/lib/story/service";
import { buildLessonPlan } from "./builder";
import { LESSON_CONTENT_VERSION, MIN_PLAYABLE_CONTENT_VERSION, validateStoredContent, type LessonContent } from "./content";
import { indexLessonSentences } from "@/lib/practice/pool";
import { generateLessonContent } from "./generate";
import { planPictureRequests } from "./pictures";
import { findAnyLessonForUnit } from "./store";

/**
 * Getting a lesson ready before the learner opens it: a pooled lesson for (language, unit) that the
 * learner has not finished, generated if the pool has none, plus its pictures and read-aloud clips.
 * Idempotent and claim-guarded, so any number of triggers produce at most one generation per unit at a
 * time. Server-only; nothing here throws.
 */

export interface PrepareDeps {
  generateContent?: (params: { userId: string | null; language: string; unit: CurriculumUnit }) => Promise<LessonContent>;
  speech?: SpeechDeps;
  pictures?: PictureDeps;
  /** The unit's listening story, prepared alongside its lesson. */
  story?: StoryDeps;
  now?: () => Date;
  /** Milliseconds between checks while waiting for another generation. */
  pollMs?: number;
}

export type PrepareResult =
  | {
      status: "ready";
      lessonId: string;
      /** "pool": it already existed; "generated": made by this call. */
      source: "pool" | "generated";
      clips: PrepareClipsResult | null;
      picturesStarted: number;
      /** The unit's story (written if missing and there was time, with its clips); null when not prepared. */
      story: PrepareStoryResult | null;
    }
  /** Someone else is generating this unit right now. */
  | { status: "in_flight" }
  | { status: "skipped"; reason: "unavailable" | "quota" | "no_time" | "backoff" | "unknown_unit" }
  | { status: "failed"; error: string };

/** A generation needs this much of the time budget left to be worth starting. */
const GENERATION_BUDGET_MS = 25_000;

/** Every target-language text a lesson can read aloud: each word, its example and each sentence. */
export function lessonSpeechRequests(content: LessonContent, language: string): SpeechClipRequest[] {
  const requests: SpeechClipRequest[] = [];
  for (const item of content.vocabulary) {
    requests.push({ language, text: item.word, romanization: item.romanization });
  }
  for (const sentence of content.sentences) {
    requests.push({ language, text: sentence.text, romanization: sentence.romanization });
  }
  for (const item of content.vocabulary) {
    if (item.example) requests.push({ language, text: item.example, romanization: item.exampleRomanization });
  }
  return requests;
}

function picturesFor(lesson: StoredLesson, content: LessonContent) {
  const plan = buildLessonPlan(content, { language: lesson.language, lessonId: lesson.id, unitId: lesson.unitId, seed: 1, reviewWords: [] });
  return planPictureRequests(plan);
}

/**
 * The story deps to use, or null to leave the story alone: a caller that substitutes the lesson model
 * but not the story model (tests, scripts) must not reach a real model through the story.
 */
function storyDepsFor(deps: PrepareDeps): StoryDeps | null {
  if (deps.story) return deps.story;
  return deps.generateContent ? null : {};
}

/**
 * Pictures and clips for a lesson, and the unit's listening story (written from this lesson's words if
 * it is missing, with a clip per line), within the time left. Runs when a lesson is prepared ahead and
 * again when the learner starts it, so the story is usually ready by the time the lesson is passed.
 */
export async function prepareLessonMedia(params: {
  userId: string | null;
  lesson: StoredLesson;
  content: LessonContent;
  deadline: number;
  /** false: clips only (a foreground start already asked for the pictures). */
  pictures?: boolean;
  deps?: PrepareDeps;
}): Promise<{ clips: PrepareClipsResult | null; picturesStarted: number; story: PrepareStoryResult | null }> {
  const { userId, lesson, content, deadline } = params;
  const deps = params.deps ?? {};
  const storyDeps = storyDepsFor(deps);
  const [picturesStarted, clips, story] = await Promise.all([
    params.pictures === false
      ? Promise.resolve(0)
      : ensurePictures({
      userId,
          requests: picturesFor(lesson, content),
          limit: picturesPerLesson(),
          // Waiting keeps this serverless invocation alive until the pictures are stored.
          waitMs: Math.max(0, Math.min(30_000, deadline - Date.now())),
          deps: { ...deps.pictures, defer: deps.pictures?.defer ?? (() => undefined) },
        }),
    lessonAudioPrepareEnabled() && (isOpenAIConfigured() || deps.speech?.synthesize)
      ? prepareClips({ userId, requests: lessonSpeechRequests(content, lesson.language), deadline, deps: deps.speech })
      : Promise.resolve(null),
    storyDeps ? prepareUnitStory({ userId, language: lesson.language, unitId: lesson.unitId, deadline, unitLesson: content, deps: storyDeps }) : Promise.resolve(null),
  ]);
  return { clips, picturesStarted, story };
}

async function findPlayable(userId: string | null, language: string, unitId: string): Promise<{ lesson: StoredLesson; content: LessonContent } | null> {
  const lesson = userId
    ? await findReusableLesson({ userId, language, unitId, minContentVersion: MIN_PLAYABLE_CONTENT_VERSION })
    : await findAnyLessonForUnit({ language, unitId, minContentVersion: MIN_PLAYABLE_CONTENT_VERSION });
  if (!lesson) return null;
  const content = validateStoredContent(lesson.content, language);
  return content ? { lesson, content } : null;
}

/**
 * Claims, generates and stores a new lesson for the unit. Resolves "in_flight" when another request
 * holds the claim. `force` is for a learner who is waiting: it ignores a recent failure's back-off.
 */
export async function generatePooledLesson(params: {
  userId: string | null;
  language: string;
  unit: CurriculumUnit;
  force?: boolean;
  deps?: PrepareDeps;
}): Promise<{ status: "generated"; lesson: StoredLesson; content: LessonContent } | { status: "pool"; lesson: StoredLesson; content: LessonContent } | Exclude<PrepareResult, { status: "ready" }>> {
  const { userId, language, unit } = params;
  const deps = params.deps ?? {};
  if (!isOpenAIConfigured() && !deps.generateContent) return { status: "skipped", reason: "unavailable" };

  const claimed = await claimLessonGeneration({ language, unitId: unit.id, force: params.force, now: deps.now?.() });
  if (!claimed) {
    const row = await getLessonGeneration(language, unit.id);
    return row?.status === "pending" ? { status: "in_flight" } : { status: "skipped", reason: "backoff" };
  }

  try {
    // A generation may have finished between the caller's pool check and this claim.
    const pooled = await findPlayable(userId, language, unit.id);
    if (pooled) {
      await completeLessonGeneration({ language, unitId: unit.id, lessonId: null, now: deps.now?.() });
      return { status: "pool", ...pooled };
    }

    if (userId) {
      const quota = await consumeAiQuota({ userId, kind: "text" }).catch(() => ({ allowed: true }));
      if (!quota.allowed) {
        await completeLessonGeneration({ language, unitId: unit.id, lessonId: null, now: deps.now?.() });
        return { status: "skipped", reason: "quota" };
      }
    }

    const content = await (deps.generateContent ?? generateLessonContent)({ userId, language, unit });
    const lesson = await insertLesson({ language, unitId: unit.id, content, contentVersion: LESSON_CONTENT_VERSION, createdBy: userId });
    // Its sentences join the practice pool, for every learner's Smart practice.
    await indexLessonSentences(lesson, content);
    await completeLessonGeneration({ language, unitId: unit.id, lessonId: lesson.id, now: deps.now?.() });
    return { status: "generated", lesson, content };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[LESSON_GENERATE]", unit.id, language, message);
    await failLessonGeneration({ language, unitId: unit.id, error: message, now: deps.now?.() }).catch(() => undefined);
    return { status: "failed", error: message };
  }
}

/**
 * Waits up to `timeoutMs` for another request's generation of the unit to finish, then returns the
 * pooled lesson it made for this learner (null when it failed, or nothing new appeared in time).
 */
export async function waitForGeneration(params: {
  userId: string;
  language: string;
  unitId: string;
  timeoutMs: number;
  deps?: PrepareDeps;
}): Promise<{ lesson: StoredLesson; content: LessonContent } | null> {
  const deadline = Date.now() + params.timeoutMs;
  const pollMs = params.deps?.pollMs ?? 1000;
  while (Date.now() < deadline) {
    const row = await getLessonGeneration(params.language, params.unitId);
    if (row?.status !== "pending") {
      return findPlayable(params.userId, params.language, params.unitId);
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(pollMs, Math.max(0, deadline - Date.now()))));
  }
  return null;
}

/**
 * Makes sure (language, unit) has a lesson ready for this learner (or, with a null user, any lesson),
 * with its pictures and clips. Respects the learner's quotas and does nothing without OpenAI except
 * prepare what already exists. `deadline` (epoch ms) bounds the work to the invocation's time limit.
 */
export async function prepareLesson(params: {
  userId: string | null;
  language: string;
  unitId: string;
  deadline: number;
  media?: boolean;
  deps?: PrepareDeps;
}): Promise<PrepareResult> {
  const { userId, language, deadline } = params;
  const deps = params.deps ?? {};
  try {
    const unit = getUnitById(params.unitId);
    if (!unit) return { status: "skipped", reason: "unknown_unit" };

    let source: "pool" | "generated" = "pool";
    let ready = await findPlayable(userId, language, unit.id);
    if (!ready) {
      if (!isOpenAIConfigured() && !deps.generateContent) return { status: "skipped", reason: "unavailable" };
      if (deadline - Date.now() < GENERATION_BUDGET_MS) return { status: "skipped", reason: "no_time" };
      const generated = await generatePooledLesson({ userId, language, unit, deps });
      if (generated.status !== "generated" && generated.status !== "pool") return generated;
      ready = { lesson: generated.lesson, content: generated.content };
      source = generated.status;
    }

    const media =
      params.media === false ? { clips: null, picturesStarted: 0, story: null } : await prepareLessonMedia({ userId, ...ready, deadline, deps });
    return { status: "ready", lessonId: ready.lesson.id, source, ...media };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[LESSON_PREPARE]", params.unitId, language, message);
    return { status: "failed", error: message };
  }
}

/** Runs `task` after the response has been sent (Next's `after()`); outside a request it just runs. */
export function runAfterResponse(task: () => Promise<unknown>): void {
  const run = () => task().catch((error) => console.error("[LESSON_PREPARE]", error));
  try {
    after(run);
  } catch {
    void run();
  }
}

/** Time budget for work started by a route with `maxDuration` seconds, leaving a margin to finish. */
export function deadlineFor(startedAt: number, maxDurationSeconds: number): number {
  return startedAt + Math.max(5_000, maxDurationSeconds * 1000 - 12_000);
}
