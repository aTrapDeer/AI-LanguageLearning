import { requireUser } from "@/lib/api-auth";
import { completeStory } from "@/lib/story/service";
import { invalid, readJson, respond, serverError } from "../respond";

export const dynamic = "force-dynamic";

/**
 * POST /api/stories/complete { attemptId, localDate? }
 * Finishes a listen-through: grades the answers the server recorded, pays XP once (a replay pays only
 * what an improved best adds), keeps the best score and credits the words of correctly answered lines.
 * Repeating it returns the stored result without paying again.
 */
export async function POST(req: Request) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const body = await readJson(req);
    if (typeof body?.attemptId !== "string") return invalid("An attempt is required");
    return respond(await completeStory({ userId: auth.userId, attemptId: body.attemptId, localDate: body.localDate }));
  } catch (error) {
    return serverError("[STORY_COMPLETE]", error);
  }
}
