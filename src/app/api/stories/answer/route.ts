import { requireUser } from "@/lib/api-auth";
import { answerStoryQuestion } from "@/lib/story/service";
import { invalid, readJson, respond, serverError } from "../respond";

export const dynamic = "force-dynamic";

/**
 * POST /api/stories/answer { attemptId, questionId, optionId }
 * Grades one answer against the stored story and says which line(s) answer the question. Only the first
 * answer to a question counts.
 */
export async function POST(req: Request) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const body = await readJson(req);
    if (typeof body?.attemptId !== "string") return invalid("An attempt is required");
    return respond(await answerStoryQuestion({ userId: auth.userId, attemptId: body.attemptId, questionId: body.questionId, optionId: body.optionId }));
  } catch (error) {
    return serverError("[STORY_ANSWER]", error);
  }
}
