import { requireUser } from "@/lib/api-auth";
import { endMission } from "@/lib/mission/service";
import { readJson, respond, serverError } from "../../../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/missions/attempts/:id/end { localDate } — stop early and get graded on what was done. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const { id } = await params;
    const body = await readJson(req);
    return respond(await endMission({ userId: auth.userId, attemptId: id, localDate: body?.localDate }));
  } catch (error) {
    return serverError("[MISSION_END]", error);
  }
}
