import { requireUser } from "@/lib/api-auth";
import { takeMissionTurn } from "@/lib/mission/service";
import { readJson, respond, serverError } from "../../../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/missions/attempts/:id/turn { message, localDate }
 * One learner line: one model call, then the server decides which objectives it met. A failed call
 * saves nothing, so the turn isn't used up.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const { id } = await params;
    const body = await readJson(req);
    return respond(await takeMissionTurn({ userId: auth.userId, attemptId: id, message: body?.message, localDate: body?.localDate }));
  } catch (error) {
    return serverError("[MISSION_TURN]", error);
  }
}
