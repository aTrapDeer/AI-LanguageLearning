import { requireUser } from "@/lib/api-auth";
import { getSittingView } from "@/lib/level-test/service";
import { respond, serverError } from "../../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/level-test/sittings/:id — the sitting where it stands (the same item after a reload). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const { id } = await params;
    return respond(await getSittingView({ userId: auth.userId, sittingId: id }));
  } catch (error) {
    return serverError("[LEVEL_TEST_GET]", error);
  }
}
