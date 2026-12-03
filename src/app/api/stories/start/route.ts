import { requireUser } from "@/lib/api-auth";
import { isCurriculumUnitId } from "@/lib/curriculum";
import { isSupportedLanguageCode } from "@/lib/language-config";
import { deadlineFor, runAfterResponse } from "@/lib/lesson/prepare";
import { prepareStoryClips, startStory } from "@/lib/story/service";
import { invalid, readJson, respond, serverError } from "../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// A story that does not exist yet is written while the learner waits; its clips follow in the background.
export const maxDuration = 60;

/**
 * POST /api/stories/start { language, unitId }
 * Opens a unit's listening story for a learner who passed the unit's lesson: the dialogue (each line
 * with its speaker's voice), the questions without their answers and the transcript support for the
 * learner's level, under a new attempt. 202 `{ status: "preparing" }` while another request is still
 * writing the story: ask again in a few seconds.
 */
export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;

    const body = await readJson(req);
    if (!isSupportedLanguageCode(body?.language)) return invalid("A supported language is required");
    if (!isCurriculumUnitId(body?.unitId)) return invalid("A unit is required");

    const result = await startStory({ userId: auth.userId, language: body.language, unitId: body.unitId });
    if (!result.ok) return respond(result);
    if (result.data.status === "preparing") return respond({ ok: true, data: { status: "preparing" as const } }, 202);

    // Lines whose clips are missing get them now, while the learner reads the set-up; a tap on a line
    // that is still missing waits for the same generation instead of paying twice.
    const { story } = result.data;
    const deadline = deadlineFor(startedAt, maxDuration);
    runAfterResponse(() => prepareStoryClips({ userId: auth.userId, story, deadline }));
    return respond({ ok: true, data: result.data.response });
  } catch (error) {
    return serverError("[STORY_START]", error);
  }
}
