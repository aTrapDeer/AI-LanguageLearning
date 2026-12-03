import { NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/api-auth";
import { resolveLanguageCode } from "@/lib/language-config";
import { getLevelTestStatus } from "@/lib/level-test/service";
import { serverError } from "./respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/level-test?language=de — whether a test can be taken now: no language, top level, a sitting
 * in progress, the weekly wait (with when it ends), or available (with whether its content is ready).
 */
export async function GET(req: Request) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const language = resolveLanguageCode(new URL(req.url).searchParams.get("language"));
    if (!language) return jsonError(400, "A supported language is required", { code: "invalid_request" });
    return NextResponse.json(await getLevelTestStatus({ userId: auth.userId, language }), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return serverError("[LEVEL_TEST_STATUS]", error);
  }
}
