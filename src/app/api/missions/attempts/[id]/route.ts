import { requireUser } from "@/lib/api-auth";
import { getMissionAttempt } from "@/lib/mission/service";
import { respond, serverError } from "../../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/missions/attempts/:id — the attempt's conversation, objectives and (once over) its result. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const { id } = await params;
    return respond(await getMissionAttempt({ userId: auth.userId, attemptId: id }));
  } catch (error) {
    return serverError("[MISSION_ATTEMPT_GET]", error);
  }
}
