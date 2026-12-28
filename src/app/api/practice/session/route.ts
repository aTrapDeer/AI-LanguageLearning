import { requireUser } from "@/lib/api-auth";
import { PRACTICE_MODES, type PracticeMode } from "@/lib/database";
import { isSupportedLanguageCode } from "@/lib/language-config";
import { startPractice } from "@/lib/practice/service";
import { readJson, respond, serverError } from "../../lessons/respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// A start may write practice sentences (one text request) and wait for another learner's.
export const maxDuration = 60;

/**
 * POST /api/practice/session { language, mode?, wordIds?, checkpointId? } → StartPracticeResponse.
 *   - smart (default): the learner's unverified and weakest words, alone and in sentences. Stored sentences
 *     first; new ones are written (and pooled for everyone) only when none fit.
 *   - words: a workout on `wordIds`, or on starred words and then the weakest.
 *   - checkpoint: a scored quiz on the words of six passed units.
 * An unfinished session of the same kind is resumed, except that chosen words always start a new workout.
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
    const mode = body?.mode ?? "smart";
    const wordIds = body?.wordIds ?? [];
    if (!(PRACTICE_MODES as readonly unknown[]).includes(mode) || !Array.isArray(wordIds) || wordIds.length > 100 || !wordIds.every((id) => typeof id === "string" && id.length <= 64)) {
      return respond({ ok: false, status: 400, code: "invalid_request", error: "Unknown kind of practice" });
    }
    const checkpointId = typeof body?.checkpointId === "string" ? body.checkpointId.slice(0, 64) : undefined;
    return respond(await startPractice({ userId: auth.userId, language, mode: mode as PracticeMode, wordIds: wordIds as string[], checkpointId }));
  } catch (error) {
    return serverError("[PRACTICE_START]", error);
  }
}
