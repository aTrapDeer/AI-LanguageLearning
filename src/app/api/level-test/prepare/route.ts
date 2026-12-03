import { jsonError, requireUser } from "@/lib/api-auth";
import { resolveLanguageCode } from "@/lib/language-config";
import { deadlineFor } from "@/lib/lesson/prepare";
import { prepareLevelTest } from "@/lib/level-test/service";
import { readJson, respond, serverError } from "../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Missing lessons are written in parallel while the request waits; a story may need a second call.
export const maxDuration = 60;

/**
 * POST /api/level-test/prepare { language } — writes what the learner's next stage is missing (once,
 * shared by everyone) and says whether the test is ready, still preparing (call again) or unavailable.
 * Never uses the weekly attempt.
 */
export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const language = resolveLanguageCode((await readJson(req))?.language);
    if (!language) return jsonError(400, "A supported language is required", { code: "invalid_request" });
    return respond(await prepareLevelTest({ userId: auth.userId, language, deadline: deadlineFor(startedAt, maxDuration) }));
  } catch (error) {
    return serverError("[LEVEL_TEST_PREPARE]", error);
  }
}
