import { NextResponse } from "next/server";
import { z } from "zod";
import { enforceAiQuota, jsonError, requireUser } from "@/lib/api-auth";
import { listDistractorVocabulary, listDueVocabulary, listPracticeCandidates, toCheckWord, type VocabularyItem } from "@/lib/database";
import { quickCheckStep } from "@/lib/lesson/builder";
import { createRng, randomSeed } from "@/lib/lesson/rng";
import type { ReviewCardData } from "@/lib/review/types";
import { SUPPORTED_LANGUAGE_CODES } from "@/lib/language-config";
import { isPicturablePartOfSpeech } from "@/lib/images/concept";
import { findPictureUrls } from "@/lib/images/service";
import { isOpenAIConfigured } from "@/lib/openai";
import { generateReviewWords } from "@/lib/review/generate-words";
import { toReviewCard } from "@/lib/review/mappers";
import { canGenerateMore, planSession, topUpCount } from "@/lib/review/plan";
import { countGeneratedWordsSince, countVocabulary, createReviewSession, getNextDueAt, type StoredCheck } from "@/lib/review/store";
import type { StartSessionResponse } from "@/lib/review/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const StartSchema = z.object({
  language: z.enum(SUPPORTED_LANGUAGE_CODES),
  /** "due": due cards, topped up when thin. "new": the learner asked for new words. */
  mode: z.enum(["due", "new"]).optional(),
});

const DAY_MS = 24 * 60 * 60 * 1000;
/** Quick checks mixed into a review session, one after every few cards. */
const MAX_REVIEW_CHECKS = 3;
const CHECK_EVERY = 4;

/**
 * Multiple-choice quick checks on the learner's unverified and shaky words that are not in this session
 * already. Never throws: a session without checks is still a session.
 */
async function quickChecks(userId: string, language: string, planned: VocabularyItem[]) {
  try {
    const plannedIds = planned.map((card) => card.id);
    const [candidates, distractors] = await Promise.all([
      listPracticeCandidates({ userId, language, limit: MAX_REVIEW_CHECKS * 2, excludeIds: plannedIds }),
      listDistractorVocabulary(userId, language, 60),
    ]);
    const pool = [...candidates, ...distractors].map(toCheckWord);
    const rng = createRng(randomSeed());
    const checks: Array<{ item: VocabularyItem; card: ReviewCardData; stored: StoredCheck }> = [];
    for (const item of candidates) {
      if (checks.length >= MAX_REVIEW_CHECKS) break;
      const step = quickCheckStep({ word: toCheckWord(item), pool, language, rng, allowTyping: false });
      if (!step || step.kind !== "choice") continue;
      checks.push({
        item,
        stored: { direction: step.direction, answerId: step.answerId, optionIds: step.options.map((option) => option.id) },
        card: {
          ...toReviewCard(item),
          check: { direction: step.direction, prompt: step.prompt, options: step.options, answerId: step.answerId },
        },
      });
    }
    return checks;
  } catch (error) {
    console.error("[REVIEW_SESSION_CHECKS]", error);
    return [];
  }
}

/**
 * POST /api/review/session { language, mode? } → StartSessionResponse.
 * Starts a server-tracked review session: only the cards returned here can be graded in it.
 */
export async function POST(req: Request) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;

    const parsed = StartSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid request");
    }

    const { language } = parsed.data;
    const mode = parsed.data.mode ?? "due";
    const userId = auth.userId;
    const now = new Date();

    const [due, deckSize, generatedLast24h] = await Promise.all([
      listDueVocabulary({ userId, language, limit: 200, now }),
      countVocabulary(userId, language),
      countGeneratedWordsSince(userId, language, new Date(now.getTime() - DAY_MS)),
    ]);

    const aiAvailable = isOpenAIConfigured();
    let cards: VocabularyItem[] = planSession(due);
    let newWordsAdded = 0;
    let generationFailed = false;

    const wanted = topUpCount({
      plannedCards: cards.length,
      deckSize,
      generatedLast24h,
      aiAvailable,
      requested: mode === "new",
    });

    if (wanted > 0 && !(await enforceAiQuota(userId, "text"))) {
      try {
        const generated = await generateReviewWords({ userId, language, count: wanted });
        const plannedIds = new Set(cards.map((card) => card.id));
        const added = generated.filter((item) => !plannedIds.has(item.id) && item.maturity === "new");
        newWordsAdded = added.length;
        cards = [...cards, ...added];
      } catch (error) {
        generationFailed = true;
        console.error("[REVIEW_SESSION_GENERATE]", error);
      }
    }

    let body: StartSessionResponse;
    if (cards.length > 0) {
      const checks = await quickChecks(userId, language, cards);
      const pictures = await findPictureUrls(cards.map((card) => card.imageKey));
      const pictureFor = (card: (typeof cards)[number]) =>
        // Words that cannot be drawn (time words, pronouns…) never show a picture, even a stored one.
        card.imageKey && (card.partOfSpeech === null || isPicturablePartOfSpeech(card.partOfSpeech)) ? pictures.get(card.imageKey) ?? null : null;
      const served: ReviewCardData[] = cards.map((card) => toReviewCard(card, pictureFor(card)));
      checks.forEach((check, index) => served.splice(Math.min(served.length, (index + 1) * CHECK_EVERY + index), 0, check.card));
      const sessionId = await createReviewSession({
        userId,
        language,
        itemIds: served.map((card) => card.id),
        directions: Object.fromEntries(served.filter((card) => !card.check).map((card) => [card.id, card.direction])),
        checks: Object.fromEntries(checks.map((check) => [check.item.id, check.stored])),
        now,
      });
      body = { status: "ready", session: { sessionId, language, cards: served, newWordsAdded } };
    } else {
      const canAddNewWords = canGenerateMore(generatedLast24h + newWordsAdded, aiAvailable) && !generationFailed;
      if (deckSize > 0) {
        body = { status: "caught_up", nextDueAt: await getNextDueAt(userId, language, now), deckSize, canAddNewWords };
      } else {
        body = {
          status: "empty",
          canAddNewWords,
          message: generationFailed ? "We couldn't fetch new words just now. Please try again in a moment." : null,
        };
      }
    }

    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[REVIEW_SESSION]", error);
    return jsonError(500, "Failed to start a review session");
  }
}
