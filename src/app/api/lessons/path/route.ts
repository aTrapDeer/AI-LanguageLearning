import { NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/api-auth";
import { toPathCheckpoints } from "@/lib/checkpoints";
import { getCheckpointBests, getUnitProgress } from "@/lib/database";
import { isSupportedLanguageCode } from "@/lib/language-config";
import { deadlineFor, runAfterResponse } from "@/lib/lesson/prepare";
import { getPath } from "@/lib/lesson/service";
import type { StoryPathResponse } from "@/lib/story/api-types";
import { listMissionSummaries } from "@/lib/mission/path";
import { isOpenAIConfigured } from "@/lib/openai";
import { listUnitStoryStatuses, prepareUnitStory, unitsNeedingStories } from "@/lib/story/service";
import { serverError } from "../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// A passed unit whose story is not written yet gets it in the background, within this limit.
export const maxDuration = 60;

/**
 * GET /api/lessons/path?language=de&level=2 — units of a level with stars, locks and unfinished attempts,
 * for each passed unit its listening story's status, for each unit the mission passing it unlocks, and the
 * level's checkpoints.
 */
export async function GET(req: Request) {
  const startedAt = Date.now();
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(req.url);
    const language = searchParams.get("language");
    if (!isSupportedLanguageCode(language)) {
      return jsonError(400, "A supported language is required", { code: "invalid_request" });
    }
    const levelParam = searchParams.get("level");
    const level = levelParam ? Number.parseInt(levelParam, 10) : null;

    const path = await getPath({ userId: auth.userId, language, level: Number.isFinite(level) ? level : null });
    let response: StoryPathResponse = path;
    try {
      const { completedUnitIds } = await getUnitProgress(auth.userId, language);
      const statuses = await listUnitStoryStatuses({ userId: auth.userId, language, unitIds: path.units.map((unit) => unit.id), passedUnitIds: completedUnitIds });
      response = { ...path, units: path.units.map((unit) => ({ ...unit, story: statuses[unit.id] ?? null })) };
      // One missing story at a time (the latest passed unit's), so it is usually ready by the time it is tapped.
      const missing = unitsNeedingStories(statuses, path.level).at(-1);
      if (missing) {
        const deadline = deadlineFor(startedAt, maxDuration);
        runAfterResponse(() => prepareUnitStory({ userId: auth.userId, language, unitId: missing, deadline }));
      }
    } catch (error) {
      // Stories are an extra: the path still loads without them.
      console.error("[LESSON_PATH_STORIES]", error);
    }
    try {
      const [{ completedUnitIds }, bests] = await Promise.all([getUnitProgress(auth.userId, language), getCheckpointBests(auth.userId, language)]);
      response = { ...response, checkpoints: toPathCheckpoints(path.level, completedUnitIds, bests) };
    } catch (error) {
      console.error("[LESSON_PATH_CHECKPOINTS]", error);
    }
    if (isOpenAIConfigured()) {
      try {
        // Missions need the text model to play, so without one they are not offered here.
        const missions = await listMissionSummaries(auth.userId, language);
        const byUnit = new Map(missions.filter((mission) => mission.unlockUnit).map((mission) => [mission.unlockUnit!.id, mission]));
        response = {
          ...response,
          units: response.units.map((unit) => {
            const mission = byUnit.get(unit.id);
            return {
              ...unit,
              mission: mission
                ? { id: mission.id, title: mission.title, emoji: mission.emoji, unlocked: mission.unlocked, passed: mission.passed, bestStars: mission.bestStars, lockReason: mission.lockReason, href: mission.href }
                : null,
            };
          }),
        };
      } catch (error) {
        console.error("[LESSON_PATH_MISSIONS]", error);
      }
    }
    return NextResponse.json(response, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return serverError("[LESSON_PATH]", error);
  }
}
