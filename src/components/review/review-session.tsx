"use client";

import { AnimatePresence } from "framer-motion";
import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import brand from "@/components/brand/brand.module.css";
import { LessonShell } from "@/components/learn";
import {
  createQueue,
  currentCardId,
  dropCard,
  gradeCurrent,
  isQueueFinished,
  queueProgress,
  queueStats,
  type QueueStats,
} from "@/lib/review/queue";
import type { CompleteResponse, ReviewCardData, ReviewSessionData } from "@/lib/review/types";
import { scheduleReview, type ReviewGrade } from "@/lib/srs";
import { ApiError, beaconCompleteReviewSession, completeReviewSession, postCheck, postGrade } from "./api";
import { GradeButtons } from "./grade-buttons";
import { ReviewCard } from "./review-card";
import { checkStep, gradeCheck, ReviewCheck, ReviewCheckFeedback } from "./review-check";
import type { GradeResult } from "@/lib/lesson/types";
import { cn } from "@/lib/utils";

export interface SessionOutcome {
  result: CompleteResponse | null;
  error: string | null;
  stats: QueueStats;
  cards: Record<string, ReviewCardData>;
  failedSaves: number;
}

export interface ReviewSessionProps {
  session: ReviewSessionData;
  onFinish: (outcome: SessionOutcome) => void;
  /** Leaving before any card was graded. */
  onAbandon: () => void;
}

async function withRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    // Client errors (409 not allowed, 404 deleted) are final; retry network blips and 5xx once.
    if (error instanceof ApiError && error.status < 500) throw error;
    await new Promise((resolve) => setTimeout(resolve, 600));
    return run();
  }
}

function isTypingTarget(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

export function ReviewSession({ session, onFinish, onAbandon }: ReviewSessionProps) {
  const [queue, setQueue] = useState(() => createQueue(session.cards.map((card) => card.id)));
  const [cards, setCards] = useState<Record<string, ReviewCardData>>(() =>
    Object.fromEntries(session.cards.map((card) => [card.id, card]))
  );
  const [revealed, setRevealed] = useState(false);
  const [checkDraft, setCheckDraft] = useState<string | null>(null);
  const [checkResult, setCheckResult] = useState<GradeResult | null>(null);
  const [failedSaves, setFailedSaves] = useState(0);
  const [finishing, setFinishing] = useState(false);

  const chainRef = useRef<Promise<void>>(Promise.resolve());
  const gradedAnyRef = useRef(false);
  const completedRef = useRef(false);
  const failedRef = useRef(0);
  const latest = useRef({ queue, cards });
  latest.current = { queue, cards };

  const currentId = currentCardId(queue);
  const card = currentId ? cards[currentId] : null;
  const check = card ? checkStep(card) : null;
  const attempt = currentId ? queue.grades[currentId]?.length ?? 0 : 0;

  const finish = useCallback(async () => {
    if (completedRef.current) return;
    completedRef.current = true;
    setFinishing(true);
    await chainRef.current;

    const { queue: finalQueue, cards: finalCards } = latest.current;
    const stats = queueStats(finalQueue);
    let result: CompleteResponse | null = null;
    let error: string | null = null;
    try {
      result = await withRetry(() => completeReviewSession(session.sessionId));
    } catch (caught) {
      error = caught instanceof Error ? caught.message : "Couldn't save this session";
    }

    onFinish({ result, error, stats, cards: finalCards, failedSaves: failedRef.current });
  }, [onFinish, session.sessionId]);

  const grade = useCallback(
    (value: ReviewGrade) => {
      if (!revealed || finishing || !currentId) return;
      const id = currentId;
      const local = scheduleReview(cards[id].srs, value, new Date());

      setCards((current) => ({
        ...current,
        [id]: {
          ...current[id],
          srs: { intervalDays: local.intervalDays, ease: local.ease, repetitions: local.repetitions, lapses: local.lapses },
        },
      }));
      setQueue((current) => gradeCurrent(current, value));
      setRevealed(false);
      gradedAnyRef.current = true;

      chainRef.current = chainRef.current.then(async () => {
        try {
          const saved = await withRetry(() => postGrade(session.sessionId, id, value));
          setCards((current) => ({ ...current, [id]: { ...current[id], srs: saved.srs } }));
          if (value === "again" && !saved.requeue) {
            setQueue((current) => dropCard(current, id));
          }
        } catch {
          failedRef.current += 1;
          setFailedSaves(failedRef.current);
          setQueue((current) => dropCard(current, id));
        }
      });
    },
    [cards, currentId, finishing, revealed, session.sessionId]
  );

  /** Quick checks are graded by the server from the option chosen; they never come back in the session. */
  const submitCheck = useCallback(() => {
    if (!check || !checkDraft || checkResult || !currentId) return;
    const id = currentId;
    const optionId = checkDraft;
    setCheckResult(gradeCheck(check, optionId));
    gradedAnyRef.current = true;
    chainRef.current = chainRef.current.then(async () => {
      try {
        await withRetry(() => postCheck(session.sessionId, id, optionId));
      } catch {
        failedRef.current += 1;
        setFailedSaves(failedRef.current);
      }
    });
  }, [check, checkDraft, checkResult, currentId, session.sessionId]);

  const continueAfterCheck = useCallback(() => {
    if (!checkResult) return;
    setQueue((current) => gradeCurrent(current, checkResult.correct ? "good" : "again", { requeue: false }));
    setCheckDraft(null);
    setCheckResult(null);
  }, [checkResult]);

  useEffect(() => {
    if (isQueueFinished(queue)) {
      void finish();
    }
  }, [queue, finish]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target)) return;
      if (check) {
        if (event.key === "Enter" && !checkResult && checkDraft) {
          event.preventDefault();
          submitCheck();
        }
        return;
      }

      if (!revealed && (event.key === " " || event.key === "Enter")) {
        event.preventDefault();
        setRevealed(true);
        return;
      }

      const index = ["1", "2", "3", "4"].indexOf(event.key);
      if (revealed && index >= 0) {
        event.preventDefault();
        grade((["again", "hard", "good", "easy"] as const)[index]);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [check, checkDraft, checkResult, grade, revealed, submitCheck]);

  useEffect(() => {
    const onPageHide = () => {
      if (gradedAnyRef.current && !completedRef.current) {
        completedRef.current = true;
        beaconCompleteReviewSession(session.sessionId);
      }
    };

    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [session.sessionId]);

  const handleExit = () => {
    if (gradedAnyRef.current) {
      void finish();
    } else {
      onAbandon();
    }
  };

  const remaining = queue.order.length;

  const footer = finishing ? null : check ? (
    checkResult ? (
      <ReviewCheckFeedback step={check} language={session.language} result={checkResult} onContinue={continueAfterCheck} />
    ) : (
      <div className="px-[18px] pb-5 pt-3 sm:px-8 sm:pb-8">
        <button
          type="button"
          onClick={submitCheck}
          disabled={!checkDraft}
          data-waiting
          className={cn(brand.cta, "w-full")}
        >
          Check
        </button>
      </div>
    )
  ) : (
    <div className="mx-auto w-full max-w-2xl px-[18px] pb-5 pt-2 sm:px-0 sm:pb-10">
      {revealed && card ? (
        <>
          <GradeButtons srs={card.srs} onGrade={grade} />
          <p className="mt-4 text-center text-[15px] sm:hidden">Or swipe the card: left for Again, right for Good</p>
        </>
      ) : (
        <button
          type="button"
          onClick={() => setRevealed(true)}
          disabled={!card}
          className={cn(brand.cta, "w-full")}
        >
          Show answer
          <kbd aria-hidden className="hidden rounded-md bg-white/20 px-2 font-sans text-sm font-bold leading-6 sm:inline">
            Space
          </kbd>
        </button>
      )}
    </div>
  );

  return (
    <LessonShell
      language={session.language}
      layout={finishing || check ? "sheet" : "field"}
      onExit={handleExit}
      exitLabel={gradedAnyRef.current ? "Finish session" : "Leave review"}
      progress={queueProgress(queue)}
      progressLabel="Review progress"
      topBarEnd={
        <span className="text-base font-bold tabular-nums" aria-label={`${remaining} cards left`}>
          {remaining} left
        </span>
      }
      footer={footer}
      contentClassName={cn("[justify-content:safe_center]", !finishing && !check && "sm:!px-0")}
    >
      {finishing ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4" role="status">
          <Loader2 aria-hidden className="h-10 w-10 animate-spin text-ink-500" />
          <p className="text-xl font-bold">Saving your progress…</p>
        </div>
      ) : (
        <>
          {failedSaves > 0 && (
            <p role="alert" className="mb-4 rounded-2xl bg-coral-200 px-4 py-2.5 text-center text-base font-semibold text-coral-800">
              {failedSaves === 1 ? "One grade" : `${failedSaves} grades`} couldn&apos;t be saved. Check your connection.
            </p>
          )}
          <div className={check ? "flex flex-1 flex-col" : "relative isolate"}>
            {/* The cards still to come, peeking out behind the current one. */}
            {!check && remaining > 2 && <span aria-hidden className="absolute inset-x-[11%] -top-[18px] bottom-10 -z-10 rounded-[26px] bg-[#9985eb]" />}
            {!check && remaining > 1 && <span aria-hidden className="absolute inset-x-[6%] -top-[9px] bottom-10 -z-10 rounded-[26px] bg-[#d4caff]" />}
            <AnimatePresence mode="wait" initial={false}>
              {card && check ? (
                <ReviewCheck key={`${card.id}-check`} step={check} language={session.language} result={checkResult} onDraft={setCheckDraft} />
              ) : card && (
                <ReviewCard
                  key={`${card.id}-${attempt}`}
                  card={card}
                  language={session.language}
                  revealed={revealed}
                  onReveal={() => setRevealed(true)}
                  onSwipe={(direction) => grade(direction === "left" ? "again" : "good")}
                />
              )}
            </AnimatePresence>
          </div>
        </>
      )}
    </LessonShell>
  );
}
