import { requireUser } from "@/lib/api-auth";
import { finishSitting } from "@/lib/level-test/service";
import { readJson, respond, serverError } from "../../../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/level-test/sittings/:id/finish { localDate } — stop after a passed part and see the results. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const { id } = await params;
    const body = await readJson(req);
    return respond(await finishSitting({ userId: auth.userId, sittingId: id, localDate: body?.localDate }));
  } catch (error) {
    return serverError("[LEVEL_TEST_FINISH]", error);
  }
}
