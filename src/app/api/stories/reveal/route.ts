import { requireUser } from "@/lib/api-auth";
import { revealStoryTranscript } from "@/lib/story/service";
import { invalid, readJson, respond, serverError } from "../respond";

export const dynamic = "force-dynamic";

/** POST /api/stories/reveal { attemptId } — notes that the learner showed the hidden transcript (no penalty). */
export async function POST(req: Request) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const body = await readJson(req);
    if (typeof body?.attemptId !== "string") return invalid("An attempt is required");
    return respond(await revealStoryTranscript({ userId: auth.userId, attemptId: body.attemptId }));
  } catch (error) {
    return serverError("[STORY_REVEAL]", error);
  }
}
