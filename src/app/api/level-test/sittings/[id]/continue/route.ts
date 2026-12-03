import { requireUser } from "@/lib/api-auth";
import { continueSitting } from "@/lib/level-test/service";
import { respond, serverError } from "../../../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/level-test/sittings/:id/continue — after a pass, starts the next level's part. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const { id } = await params;
    return respond(await continueSitting({ userId: auth.userId, sittingId: id }));
  } catch (error) {
    return serverError("[LEVEL_TEST_CONTINUE]", error);
  }
}
