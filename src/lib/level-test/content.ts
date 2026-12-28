import { getUnitsForLevel, type CurriculumUnit } from "@/lib/curriculum";
import { getRows } from "@/lib/db/client";
import { getLessonGeneration, STALE_GENERATION_MS } from "@/lib/db/lesson-generations";
import { getAiDailyLimit, getAiUsage } from "@/lib/db/quota";
import { findSpeechClips } from "@/lib/db/speech-clips";
import { insertLesson } from "@/lib/db/lessons";
import { LESSON_CONTENT_VERSION, MIN_PLAYABLE_CONTENT_VERSION, validateLessonContent, validateStoredContent, type LessonContent } from "@/lib/lesson/content";
import { getStarterContent } from "@/lib/lesson/starter-content";
import { indexLessonSentences } from "@/lib/practice/pool";
import { generatePooledLesson, waitForGeneration, type PrepareDeps } from "@/lib/lesson/prepare";
import { createRng, shuffle } from "@/lib/lesson/rng";
import { isOpenAIConfigured } from "@/lib/openai";
import { lessonAudioPrepareEnabled, prepareClips, resolveClipRequest, type SpeechDeps } from "@/lib/speech/service";
import type { SpeechClipRequest } from "@/lib/speech/text";
import { ensureUnitStory, findUnitStory, storySpeechRequests, type ReadyStory, type StoryDeps } from "@/lib/story/service";
import { findStoryRow, STALE_STORY_CLAIM_MS } from "@/lib/story/store";
import type { StoryMaterial, UnitMaterial } from "./compose";
import type { ContentStatus } from "./types";

/**
 * A level's test material from the shared pools: up to three pooled lessons per unit and the level's
 * stories. Server-only.
 *
 * Minimum to run a stage: a valid pooled lesson for MIN_TEST_UNITS of the level's units and one ready
 * story for any of its units. Every unit that has a pooled lesson is drawn from, so a stage covers more of
 * the level as its pool fills up, without a test ever having to write all twelve units first. Anything
 * missing is written once (lessons as text only: the test needs no pictures; with a model, also a story's
 * line clips and two words' clips per unit that has none, for listening) and then shared with every
 * other learner, like any pooled lesson or story.
 */

/** Units a stage needs material from: two word and sentence items each for its twelve. */
export const MIN_TEST_UNITS = 6;
/** Pooled lessons read per unit: more variety between sittings, bounded work. */
const LESSONS_PER_UNIT = 3;
/** A story needs this much of the time budget left to be worth starting. */
const STORY_BUDGET_MS = 20_000;
/** A lesson generation needs this much. */
const LESSON_BUDGET_MS = 25_000;
/** Words per unit given a clip when none of the unit's words has one (so a stage can have listening items). */
const LISTENING_WORDS_PER_UNIT = 2;

export interface LevelTestDeps {
  lesson?: PrepareDeps;
  story?: StoryDeps;
  speech?: SpeechDeps;
}

export interface LevelMaterial {
  units: UnitMaterial[];
  /** Units still to be written before a stage can run (none once MIN_TEST_UNITS have a lesson). */
  missingUnits: CurriculumUnit[];
  stories: ReadyStory[];
}

async function unitLessons(language: string, unitId: string): Promise<LessonContent[]> {
  const rows = await getRows(
    `SELECT content FROM lessons WHERE language = ? AND unit_id = ? AND content_version >= ?
      ORDER BY content_version DESC, created_at DESC LIMIT ?`,
    [language, unitId, MIN_PLAYABLE_CONTENT_VERSION, LESSONS_PER_UNIT]
  );
  return rows
    .map((row) => {
      try {
        return validateStoredContent(JSON.parse(String(row.content)), language);
      } catch {
        return null;
      }
    })
    .filter((content): content is LessonContent => Boolean(content));
}

export async function loadLevelMaterial(language: string, level: number): Promise<LevelMaterial> {
  const units = getUnitsForLevel(level);
  const [lessons, stories] = await Promise.all([
    Promise.all(units.map((unit) => unitLessons(language, unit.id))),
    Promise.all(units.map((unit) => findUnitStory(language, unit.id).catch(() => null))),
  ]);
  return {
    units: units.flatMap((unit, index) => (lessons[index].length > 0 ? [{ unit: { id: unit.id, title: unit.title }, lessons: lessons[index] }] : [])),
    missingUnits: units.filter((_, index) => lessons[index].length === 0).slice(0, Math.max(0, MIN_TEST_UNITS - lessons.filter((found) => found.length > 0).length)),
    stories: stories.filter((story): story is ReadyStory => Boolean(story)),
  };
}

function isFresh(claimedAt: string | null, staleMs: number, now: Date): boolean {
  const at = claimedAt ? Date.parse(claimedAt) : Number.NaN;
  return Number.isFinite(at) && now.getTime() - at < staleMs;
}

/** Whether the level's test can run now, is being prepared by someone, or still needs preparing. */
export async function levelContentStatus(language: string, level: number, now: Date = new Date()): Promise<ContentStatus> {
  const material = await loadLevelMaterial(language, level);
  if (material.missingUnits.length === 0 && material.stories.length > 0) return { status: "ready" };
  const units = getUnitsForLevel(level);
  const [generations, storyRows] = await Promise.all([
    Promise.all(material.missingUnits.map((unit) => getLessonGeneration(language, unit.id))),
    material.stories.length === 0 ? Promise.all(units.map((unit) => findStoryRow(language, unit.id))) : Promise.resolve([]),
  ]);
  const lessonRunning = generations.some((row) => row?.status === "pending" && isFresh(row.claimedAt, STALE_GENERATION_MS, now));
  const storyRunning = storyRows.some((row) => row?.status === "pending" && isFresh(row.claimedAt, STALE_STORY_CLAIM_MS, now));
  if (lessonRunning || storyRunning) return { status: "preparing" };
  return { status: "missing", lessons: material.missingUnits.length, story: material.stories.length === 0 };
}

/** Per line of a story, whether its clip is stored. */
export async function storyClipStatus(story: ReadyStory): Promise<boolean[]> {
  const keys = storySpeechRequests(story).map((request) => resolveClipRequest(request)?.clipKey ?? "");
  const found = await findSpeechClips(keys);
  return keys.map((key) => found.get(key)?.status === "ready");
}

/** The story a stage uses: one whose clips are all stored if there is one (needed above level 4), by seed. */
export async function pickStageStory(stories: ReadyStory[], seed: number): Promise<StoryMaterial | null> {
  if (stories.length === 0) return null;
  const withClips = await Promise.all(stories.map(async (story) => ({ story, clips: await storyClipStatus(story) })));
  const complete = withClips.filter((entry) => entry.clips.every(Boolean));
  const [chosen] = shuffle(complete.length > 0 ? complete : withClips, createRng(seed ^ 0x5bd1e995));
  return { storyId: chosen.story.id, unitId: chosen.story.unitId, content: chosen.story.content, clips: chosen.clips };
}

/** Which of the level's words have a stored read-aloud clip (for listening items). */
export async function wordClipChecker(language: string, units: UnitMaterial[]): Promise<(word: { text: string; romanization: string | null }) => boolean> {
  const keyOf = (word: { text: string; romanization: string | null }) => resolveClipRequest({ language, text: word.text, romanization: word.romanization })?.clipKey ?? "";
  const words = units.flatMap((unit) => unit.lessons.flatMap((lesson) => lesson.vocabulary.map((item) => ({ text: item.word, romanization: item.romanization }))));
  const found = await findSpeechClips(words.map(keyOf));
  return (word) => found.get(keyOf(word))?.status === "ready";
}

function canGenerate(deps: LevelTestDeps): boolean {
  return isOpenAIConfigured() || Boolean(deps.lesson?.generateContent);
}

/**
 * Writes whatever the level's test is missing, within `deadline`: the missing units' lessons in
 * parallel, then a story if the level has none, then (with a model) the clips of a story that has none,
 * so higher levels can be heard. Claim-guarded like lesson preparation (a second learner arriving while
 * this runs shares it), charged to the learner's `text` quota, and checked against what is left of it
 * first so a test is never half-prepared on quota. Never throws.
 */
export async function prepareLevelContent(params: { userId: string; language: string; level: number; deadline: number; deps?: LevelTestDeps }): Promise<ContentStatus> {
  const { userId, language, level, deadline } = params;
  const deps = params.deps ?? {};
  try {
    let material = await loadLevelMaterial(language, level);
    if (material.missingUnits.some((unit) => getStarterContent(language, unit.id))) {
      // Hand-written content costs nothing: pool it like a first lesson start would.
      for (const unit of material.missingUnits) {
        const starter = getStarterContent(language, unit.id);
        const validation = starter ? validateLessonContent(starter, language) : null;
        if (!validation?.ok) continue;
        const lesson = await insertLesson({ language, unitId: unit.id, content: validation.content, contentVersion: LESSON_CONTENT_VERSION, createdBy: null });
        await indexLessonSentences(lesson, validation.content);
      }
      material = await loadLevelMaterial(language, level);
    }
    const missingStory = material.stories.length === 0;
    if (material.missingUnits.length > 0 || missingStory) {
      if (!canGenerate(deps)) return { status: "unavailable", reason: "no_model" };
      const limit = getAiDailyLimit("text");
      const needed = material.missingUnits.length + (missingStory ? 1 : 0);
      if (limit !== null && (await getAiUsage(userId, "text")) + needed > limit) return { status: "unavailable", reason: "quota" };

      if (material.missingUnits.length > 0) {
        if (deadline - Date.now() < LESSON_BUDGET_MS) return { status: "preparing" };
        const outcomes = await Promise.all(
          material.missingUnits.map(async (unit) => {
            const result = await generatePooledLesson({ userId, language, unit, force: true, deps: deps.lesson });
            if (result.status === "in_flight") {
              const shared = await waitForGeneration({ userId, language, unitId: unit.id, timeoutMs: Math.max(0, deadline - Date.now() - 5_000), deps: deps.lesson });
              return shared ? "ok" : "pending";
            }
            if (result.status === "generated" || result.status === "pool") return "ok";
            if (result.status === "skipped" && result.reason === "quota") return "quota";
            return "failed";
          })
        );
        if (outcomes.includes("quota")) return { status: "unavailable", reason: "quota" };
        if (outcomes.includes("failed")) return { status: "unavailable", reason: "failed" };
        if (outcomes.includes("pending")) return { status: "preparing" };
        material = await loadLevelMaterial(language, level);
      }

      if (material.stories.length === 0) {
        if (deadline - Date.now() < STORY_BUDGET_MS) return { status: "preparing" };
        const [unit] = shuffle(material.units, createRng(Date.now() >>> 0));
        if (!unit) return { status: "unavailable", reason: "failed" };
        const ensured = await ensureUnitStory({ language, unitId: unit.unit.id, userId, waitMs: Math.max(0, deadline - Date.now() - 5_000), force: true, deps: deps.story });
        if (ensured.status === "quota") return { status: "unavailable", reason: "quota" };
        if (ensured.status === "pending") return { status: "preparing" };
        if (ensured.status !== "ready") return { status: "unavailable", reason: ensured.status === "unavailable" ? "no_model" : "failed" };
        material = await loadLevelMaterial(language, level);
      }
    }

    // Audio is a bonus here: without a story's clips it is read instead of heard, and words without a
    // clip are asked as reading questions instead of listening ones.
    const speech = deps.speech ?? deps.story?.speech;
    if (lessonAudioPrepareEnabled() && (isOpenAIConfigured() || speech?.synthesize) && deadline - Date.now() > 5_000) {
      const requests: SpeechClipRequest[] = [];
      const statuses = await Promise.all(material.stories.map(async (story) => ({ story, clips: await storyClipStatus(story) })));
      const target = statuses.some((entry) => entry.clips.every(Boolean)) ? null : statuses[0]?.story;
      if (target) requests.push(...storySpeechRequests(target));
      const hasClip = await wordClipChecker(language, material.units);
      for (const unit of material.units) {
        const words = unit.lessons.flatMap((lesson) => lesson.vocabulary.map((item) => ({ text: item.word, romanization: item.romanization })));
        if (words.some(hasClip)) continue;
        requests.push(...words.slice(0, LISTENING_WORDS_PER_UNIT).map((word) => ({ language, text: word.text, romanization: word.romanization })));
      }
      if (requests.length > 0) await prepareClips({ userId, requests, deadline, deps: speech });
    }
    return material.missingUnits.length === 0 && material.stories.length > 0 ? { status: "ready" } : { status: "preparing" };
  } catch (error) {
    console.error("[LEVEL_TEST_PREPARE]", language, level, error);
    return { status: "unavailable", reason: "failed" };
  }
}
