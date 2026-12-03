import { requireUser } from "@/lib/api-auth";
import { answerItem } from "@/lib/level-test/service";
import { readJson, respond, serverError } from "../../../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/level-test/sittings/:id/answer { itemId, answer, localDate } — answers the item on screen
 * (`answer: null` is "I don't know") and returns the next one. No right/wrong until the end.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const { id } = await params;
    const body = await readJson(req);
    return respond(await answerItem({ userId: auth.userId, sittingId: id, itemId: body?.itemId, answer: body?.answer, localDate: body?.localDate }));
  } catch (error) {
    return serverError("[LEVEL_TEST_ANSWER]", error);
  }
}
