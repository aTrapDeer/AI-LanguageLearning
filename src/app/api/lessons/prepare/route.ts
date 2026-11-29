import { NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/api-auth";
import { isSupportedLanguageCode } from "@/lib/language-config";
import { scheduleLessonPreparation } from "@/lib/lesson/service";
import { readJson, serverError } from "../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// The preparation runs after the response, within this limit.
export const maxDuration = 60;

/**
 * POST /api/lessons/prepare { language, unitId? }
 * Gets the learner's next lesson (or the given unit's) ready in the background: a pooled lesson they
 * have not finished, generated if needed, with its pictures and audio. Answers at once with 202.
 * Called when the dashboard or path shows "Continue"; safe to call repeatedly.
 */
export async function POST(req: Request) {
  const startedAt = Date.now();
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;

    const body = await readJson(req);
    const language = body?.language;
    const unitId = body?.unitId;
    if (!isSupportedLanguageCode(language)) {
      return jsonError(400, "A supported language is required", { code: "invalid_request" });
    }
    if (unitId !== undefined && unitId !== null && typeof unitId !== "string") {
      return jsonError(400, "Invalid unit", { code: "invalid_request" });
    }

    const unit = await scheduleLessonPreparation({ userId: auth.userId, language, unitId, startedAt });
    return NextResponse.json({ scheduled: Boolean(unit), unitId: unit?.id ?? null }, { status: unit ? 202 : 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return serverError("[LESSON_PREPARE]", error);
  }
}
