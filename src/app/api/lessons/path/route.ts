import { NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/api-auth";
import { getUnitProgress } from "@/lib/database";
import { isSupportedLanguageCode } from "@/lib/language-config";
import { deadlineFor, runAfterResponse } from "@/lib/lesson/prepare";
import { getPath } from "@/lib/lesson/service";
import type { StoryPathResponse } from "@/lib/story/api-types";
import { listUnitStoryStatuses, prepareUnitStory, unitsNeedingStories } from "@/lib/story/service";
import { serverError } from "../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// A passed unit whose story is not written yet gets it in the background, within this limit.
export const maxDuration = 60;

/**
 * GET /api/lessons/path?language=de&level=2 — units of a level with stars, locks and unfinished attempts,
 * and for each passed unit its listening story's status.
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
    return NextResponse.json(response, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return serverError("[LESSON_PATH]", error);
  }
}
