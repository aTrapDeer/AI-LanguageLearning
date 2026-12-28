import { NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/api-auth";
import { getVocabularyItem, listWordEvents, setWordFocus } from "@/lib/database";
import { toVocabularyListItem } from "@/lib/review/mappers";
import { deleteVocabularyItem } from "@/lib/review/store";
import type { WordDetailResponse } from "@/lib/review/types";

export const dynamic = "force-dynamic";

const validId = (id: string | undefined): id is string => Boolean(id) && id!.length <= 64;

/** GET /api/vocabulary/:id → WordDetailResponse: one of the learner's words with everything tracked about it. */
export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!validId(id)) return jsonError(400, "Invalid word id");
    const item = await getVocabularyItem(auth.userId, id);
    if (!item) return jsonError(404, "Word not found");

    const { evidence } = item;
    const body: WordDetailResponse = {
      word: toVocabularyListItem(item),
      exampleTranslation: item.exampleTranslation,
      addedAt: item.createdAt,
      lastSeenAt: evidence.lastSeenAt,
      recognition: { correct: evidence.recognitionCorrect, wrong: evidence.recognitionWrong },
      recall: { correct: evidence.recallCorrect, wrong: evidence.recallWrong },
      inSentences: evidence.contextCorrect,
      strongDays: evidence.strongDays,
      history: await listWordEvents(auth.userId, id),
    };
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[VOCABULARY_DETAIL]", error);
    return jsonError(500, "Failed to load this word");
  }
}

/** PATCH /api/vocabulary/:id { focused } → { item }: stars or unstars a word. */
export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!validId(id)) return jsonError(400, "Invalid word id");
    const body = (await req.json().catch(() => null)) as { focused?: unknown } | null;
    if (typeof body?.focused !== "boolean") return jsonError(400, "focused must be true or false");

    const item = await setWordFocus({ userId: auth.userId, wordId: id, focused: body.focused });
    if (!item) return jsonError(404, "Word not found");
    return NextResponse.json({ item: toVocabularyListItem(item) });
  } catch (error) {
    console.error("[VOCABULARY_FOCUS]", error);
    return jsonError(500, "Failed to update this word");
  }
}

/** DELETE /api/vocabulary/:id — removes one of the learner's own words. */
export async function DELETE(_req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!validId(id)) return jsonError(400, "Invalid word id");

    const deleted = await deleteVocabularyItem(auth.userId, id);
    if (!deleted) {
      return jsonError(404, "Word not found");
    }

    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error("[VOCABULARY_DELETE]", error);
    return jsonError(500, "Failed to remove this word");
  }
}
