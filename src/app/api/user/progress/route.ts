import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireUser } from "@/lib/api-auth";
import { ensureProgress, getAllUserProgress, getProgress, lowerLearnerLevel } from "@/lib/database";
import { SUPPORTED_LANGUAGE_CODES } from "@/lib/language-config";
import { clampLevel, MAX_LEVEL, MIN_LEVEL } from "@/lib/levels";
import { manualLevelChange } from "@/lib/level-test/rules";

export async function GET() {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;

    return NextResponse.json(await getAllUserProgress(auth.userId));
  } catch (error) {
    console.error("[PROGRESS_GET]", error);
    return jsonError(500, "Internal Error");
  }
}

const EnsureProgressSchema = z.object({
  language: z.enum(SUPPORTED_LANGUAGE_CODES),
  level: z.number().int().min(MIN_LEVEL).max(MAX_LEVEL).optional(),
});

/**
 * Creates the progress row for a language if it is missing. Never changes an existing row, and never
 * accepts XP from the client (XP is only awarded server-side through recordActivity).
 */
export async function POST(req: Request) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;

    const parsed = EnsureProgressSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid request");
    }

    const progress = await ensureProgress(auth.userId, parsed.data.language, clampLevel(parsed.data.level ?? 1));
    return NextResponse.json(progress, { status: 201 });
  } catch (error) {
    console.error("[PROGRESS_POST]", error);
    return jsonError(500, "Internal Error");
  }
}

const SetLevelSchema = z.object({
  language: z.enum(SUPPORTED_LANGUAGE_CODES),
  level: z.number().int().min(MIN_LEVEL).max(MAX_LEVEL),
});

/**
 * Lets a learner move their own level down (or confirm it) for a language they already study. Moving
 * up is refused with `level_test_required`: a higher level is reached by finishing its units or by
 * passing the level test, which raises it on the server.
 */
export async function PATCH(req: Request) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;

    const parsed = SetLevelSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid request");
    }

    const current = await getProgress(auth.userId, parsed.data.language);
    if (!current) {
      return jsonError(404, "This language has not been set up for your account");
    }
    if (manualLevelChange(current.level, parsed.data.level) === "needs_test") {
      return jsonError(403, "To move up a level, pass the level test.", { code: "level_test_required", level: current.level });
    }

    const progress = await lowerLearnerLevel(auth.userId, parsed.data.language, parsed.data.level);
    if (!progress) {
      // The level went up in the meantime (a lesson or a test): moving down from there needs a new request.
      return jsonError(409, "Your level changed. Please try again.", { code: "level_changed" });
    }

    return NextResponse.json(progress);
  } catch (error) {
    console.error("[PROGRESS_PATCH]", error);
    return jsonError(500, "Internal Error");
  }
}
