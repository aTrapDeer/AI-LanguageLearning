import { jsonError, requireUser } from "@/lib/api-auth";
import { resolveLanguageCode } from "@/lib/language-config";
import { startSitting } from "@/lib/level-test/service";
import { readJson, respond, serverError } from "../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/level-test/sittings { language, localDate } — starts this week's sitting at the learner's
 * level (or returns the one already running). Uses the weekly attempt only when a sitting is created.
 */
export async function POST(req: Request) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const body = await readJson(req);
    const language = resolveLanguageCode(body?.language);
    if (!language) return jsonError(400, "A supported language is required", { code: "invalid_request" });
    return respond(await startSitting({ userId: auth.userId, language, localDate: body?.localDate }));
  } catch (error) {
    return serverError("[LEVEL_TEST_START]", error);
  }
}
