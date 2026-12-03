import { requireUser } from "@/lib/api-auth";
import { revealMissionHint } from "@/lib/mission/service";
import { respond, serverError } from "../../../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/missions/attempts/:id/hint — reveals a line for the next objective (no model call; lowers its credit). */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const { id } = await params;
    return respond(await revealMissionHint({ userId: auth.userId, attemptId: id }));
  } catch (error) {
    return serverError("[MISSION_HINT]", error);
  }
}
