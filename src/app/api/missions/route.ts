import { jsonError, requireUser } from "@/lib/api-auth";
import { getMissionDetail, listMissions } from "@/lib/mission/service";
import { parseLanguage, respond, serverError } from "./respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/missions?language=<code>            every mission with lock state and best result
 * GET /api/missions?language=<code>&id=<mission> one mission's briefing and the attempt to resume, if any
 */
export async function GET(req: Request) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(req.url);
    const language = parseLanguage(searchParams.get("language"));
    if (!language) return jsonError(400, "Unsupported language");

    const missionId = searchParams.get("id");
    if (missionId) {
      return respond(await getMissionDetail({ userId: auth.userId, language, missionId }));
    }
    return respond({ ok: true, data: await listMissions({ userId: auth.userId, language }) });
  } catch (error) {
    return serverError("[MISSIONS_GET]", error);
  }
}
