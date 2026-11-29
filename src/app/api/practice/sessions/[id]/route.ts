import { requireUser } from "@/lib/api-auth";
import { savePracticeProgress } from "@/lib/practice/service";
import { readJson, respond, serverError } from "../../../lessons/respond";

export const dynamic = "force-dynamic";

/** PATCH /api/practice/sessions/:id { progress } — saves where the learner is, for resuming. */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const { id } = await params;
    const body = await readJson(req);
    return respond(await savePracticeProgress({ userId: auth.userId, sessionId: id, progress: body?.progress }));
  } catch (error) {
    return serverError("[PRACTICE_SAVE]", error);
  }
}
