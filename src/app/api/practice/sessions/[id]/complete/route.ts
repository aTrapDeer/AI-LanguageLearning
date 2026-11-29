import { requireUser } from "@/lib/api-auth";
import { completePractice } from "@/lib/practice/service";
import type { CompletePracticeRequest } from "@/lib/practice/types";
import { readJson, respond, serverError } from "../../../../lessons/respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/practice/sessions/:id/complete { results: [{ stepId, answer }], localDate }
 * Re-grades the first-try answers against the stored session, awards XP once and credits every answer
 * to its words.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const { id } = await params;
    const body = await readJson(req);
    const request: CompletePracticeRequest = {
      results: Array.isArray(body?.results) ? (body.results as CompletePracticeRequest["results"]) : [],
      localDate: typeof body?.localDate === "string" ? body.localDate : null,
    };
    return respond(await completePractice({ userId: auth.userId, sessionId: id, body: request }));
  } catch (error) {
    return serverError("[PRACTICE_COMPLETE]", error);
  }
}
