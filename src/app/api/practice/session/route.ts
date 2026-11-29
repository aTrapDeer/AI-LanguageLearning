import { requireUser } from "@/lib/api-auth";
import { isSupportedLanguageCode } from "@/lib/language-config";
import { startPractice } from "@/lib/practice/service";
import { readJson, respond, serverError } from "../../lessons/respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// A start may write practice sentences (one text request) and wait for another learner's.
export const maxDuration = 60;

/**
 * POST /api/practice/session { language } → StartPracticeResponse.
 * Resumes the learner's open Smart practice session, or builds a new one from their unverified and
 * weakest words: stored sentences first, new ones written (and pooled for everyone) only when none fit.
 */
export async function POST(req: Request) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;

    const body = await readJson(req);
    const language = body?.language;
    if (!isSupportedLanguageCode(language)) {
      return respond({ ok: false, status: 400, code: "invalid_request", error: "A supported language is required" });
    }
    return respond(await startPractice({ userId: auth.userId, language }));
  } catch (error) {
    return serverError("[PRACTICE_START]", error);
  }
}
