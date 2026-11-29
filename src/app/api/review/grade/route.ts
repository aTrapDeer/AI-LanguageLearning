import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireUser } from "@/lib/api-auth";
import { applyReviewGrade, getVocabularyItem, recordEvidence } from "@/lib/database";
import { claimGrade, closeSessionItem, getSessionCheck } from "@/lib/review/store";
import type { GradeResponse } from "@/lib/review/types";
import { REVIEW_GRADES, type ReviewGrade } from "@/lib/srs";

export const dynamic = "force-dynamic";

const GradeSchema = z.object({
  sessionId: z.string().min(1).max(64),
  itemId: z.string().min(1).max(64),
  grade: z.enum(REVIEW_GRADES as unknown as [ReviewGrade, ...ReviewGrade[]]).optional(),
  /** Quick checks: the option chosen (the server grades it). */
  optionId: z.string().min(1).max(8).optional(),
});

/**
 * POST /api/review/grade { sessionId, itemId, grade } → GradeResponse; for a quick check
 * { sessionId, itemId, optionId }, graded here. The card must have been served in this open session and
 * not already be finished in it. Every grade is also credited to the word's knowledge: a "produce" card
 * or a check that asked for the word as recall, a "recognize" card or a meaning check as recognition.
 */
export async function POST(req: Request) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;

    const parsed = GradeSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid request");
    }

    const { sessionId, itemId, optionId } = parsed.data;
    const userId = auth.userId;
    const now = new Date();
    const check = await getSessionCheck({ userId, sessionId, itemId });
    if (check ? !optionId || !check.optionIds.includes(optionId) : !parsed.data.grade) {
      return jsonError(400, check ? "Choose one of the answers" : "A grade is required");
    }
    const correct = check ? optionId === check.answerId : parsed.data.grade !== "again";
    const grade: ReviewGrade = check ? (correct ? "good" : "again") : parsed.data.grade!;

    const claim = await claimGrade({ userId, sessionId, itemId, grade, now });
    if (!claim.ok) {
      return jsonError(409, "This card can't be graded in this session", { code: "grade_not_allowed" });
    }

    let item;
    if (claim.check) {
      // The check moves the review schedule itself (and brings a word met only in sentences into the deck).
      await recordEvidence({
        userId,
        language: (await getVocabularyItem(userId, itemId))?.language ?? "",
        source: "flashcards",
        drafts: [{ target: { by: "id", vocabId: itemId }, tier: claim.check.direction === "toTarget" ? "recall" : "recognition", correct, scheduled: true }],
        now,
      });
      item = await getVocabularyItem(userId, itemId);
    } else {
      item = await applyReviewGrade({ userId, itemId, grade, now });
      if (item) {
        await recordEvidence({
          userId,
          language: item.language,
          source: "flashcards",
          drafts: [{ target: { by: "id", vocabId: itemId }, tier: claim.direction === "produce" ? "recall" : "recognition", correct }],
          now,
        }).catch((error) => console.error("[REVIEW_GRADE_EVIDENCE]", error));
      }
    }
    if (!item) {
      await closeSessionItem(sessionId, itemId);
      return jsonError(404, "This word is no longer in your deck", { code: "item_missing" });
    }

    const body: GradeResponse = {
      itemId,
      grade,
      ...(check ? { correct } : {}),
      requeue: claim.requeue,
      srs: { intervalDays: item.intervalDays, ease: item.ease, repetitions: item.repetitions, lapses: item.lapses },
      maturity: item.maturity,
      nextReview: item.nextReview,
    };
    return NextResponse.json(body);
  } catch (error) {
    console.error("[REVIEW_GRADE]", error);
    return jsonError(500, "Failed to save this grade");
  }
}
