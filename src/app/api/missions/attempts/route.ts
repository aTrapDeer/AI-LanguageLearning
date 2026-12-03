import { jsonError, requireUser } from "@/lib/api-auth";
import { startMission } from "@/lib/mission/service";
import { parseLanguage, readJson, respond, serverError } from "../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/missions/attempts { language, missionId, restart? }
 * Resumes the running attempt of that mission, or starts a new one (`restart: true` abandons the running
 * one). The character's opening line is pooled per language and mission, so most starts cost nothing.
 */
export async function POST(req: Request) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;

    const body = await readJson(req);
    const language = parseLanguage(body?.language);
    if (!language || typeof body?.missionId !== "string") return jsonError(400, "Invalid request");

    const result = await startMission({ userId: auth.userId, language, missionId: body.missionId, restart: body.restart === true });
    return respond(result, 201);
  } catch (error) {
    return serverError("[MISSION_START]", error);
  }
}
