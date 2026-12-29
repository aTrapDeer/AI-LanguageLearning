"use client";

import { useCallback, useEffect, useState } from "react";
import brand from "@/components/brand/brand.module.css";
import { notifyLearnSummaryChanged } from "@/hooks/use-learn-summary";
import type { KnowledgeStatus } from "@/lib/knowledge/rules";
import { getLanguageConfig } from "@/lib/language-config";
import type { ReviewSessionData, ReviewStatusResponse } from "@/lib/review/types";
import { cn } from "@/lib/utils";
import { fetchReviewStatus, startReviewSession } from "./api";
import { MyWords } from "./my-words";
import { ReviewLobby } from "./review-lobby";
import { ReviewSession, type SessionOutcome } from "./review-session";
import { ReviewSummary } from "./review-summary";

export type ReviewTab = "review" | "words";

export interface ReviewExperienceProps {
  language: string;
  initialTab?: ReviewTab;
  /** My words filter to start with. */
  initialStatus?: KnowledgeStatus | null;
}

type Phase =
  | { kind: "lobby" }
  | { kind: "session"; session: ReviewSessionData }
  | { kind: "summary"; outcome: SessionOutcome };

export function ReviewExperience({ language, initialTab = "review", initialStatus = null }: ReviewExperienceProps) {
  const config = getLanguageConfig(language);
  const languageName = config?.name ?? language;
  const [tab, setTab] = useState<ReviewTab>(initialTab);
  const [phase, setPhase] = useState<Phase>({ kind: "lobby" });
  const [status, setStatus] = useState<ReviewStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [starting, setStarting] = useState<"due" | "new" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [addingFromEmpty, setAddingFromEmpty] = useState(false);

  const loadStatus = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const next = await fetchReviewStatus(language, signal);
        setStatus(next);
        setStatusError(null);
      } catch (caught) {
        if (!signal?.aborted) {
          setStatusError(caught instanceof Error ? caught.message : "Couldn't load your deck");
        }
      }
    },
    [language]
  );

  useEffect(() => {
    const controller = new AbortController();
    setStatus(null);
    setPhase({ kind: "lobby" });
    void loadStatus(controller.signal);
    return () => controller.abort();
  }, [loadStatus]);

  const start = useCallback(
    async (mode: "due" | "new") => {
      setStarting(mode);
      setNotice(null);
      try {
        const response = await startReviewSession(language, mode);
        if (response.status === "ready") {
          setPhase({ kind: "session", session: response.session });
          if (response.session.newWordsAdded > 0) notifyLearnSummaryChanged();
        } else {
          setNotice(
            response.status === "empty"
              ? response.message ?? "There are no words to review yet."
              : "Nothing is due right now. Nice work!"
          );
          setPhase({ kind: "lobby" });
          await loadStatus();
        }
      } catch (caught) {
        setNotice(caught instanceof Error ? caught.message : "Couldn't start a review session");
        setPhase({ kind: "lobby" });
      } finally {
        setStarting(null);
      }
    },
    [language, loadStatus]
  );

  const handleFinish = useCallback((outcome: SessionOutcome) => {
    setPhase({ kind: "summary", outcome });
    notifyLearnSummaryChanged();
  }, []);

  const backToLobby = useCallback(() => {
    setPhase({ kind: "lobby" });
    void loadStatus();
  }, [loadStatus]);

  if (phase.kind === "session") {
    return <ReviewSession session={phase.session} onFinish={handleFinish} onAbandon={backToLobby} />;
  }

  if (phase.kind === "summary") {
    return <ReviewSummary outcome={phase.outcome} language={language} onReviewMore={() => void start("due")} />;
  }

  const tabClass = (active: boolean) =>
    cn(
      "-mb-px inline-flex h-12 items-center gap-2 border-b-[3px] px-1 text-lg font-bold",
      active ? "border-ink-500 text-ink-900" : "border-transparent text-quiet hover:text-ink-900"
    );

  return (
    <div className={brand.page} data-field={language}>
      <div className={cn(brand.wrap, "min-h-[100dvh] max-w-[860px] pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-[5rem] md:pt-[6.5rem] lg:pb-16")}>
        <h1 className="sr-only">{languageName} review</h1>

        <div role="tablist" aria-label="Review sections" className="mb-5 flex gap-6 border-b border-line sm:mb-7">
          <button type="button" role="tab" aria-selected={tab === "review"} onClick={() => setTab("review")} className={tabClass(tab === "review")}>
            Review
            {status && status.dueCount > 0 && (
              <span className="min-w-6 rounded-full bg-ember-400 px-1.5 text-center text-sm font-bold leading-6 tabular-nums text-ink-900">{status.dueCount}</span>
            )}
          </button>
          <button type="button" role="tab" aria-selected={tab === "words"} onClick={() => setTab("words")} className={tabClass(tab === "words")}>
            My words
          </button>
        </div>

        {tab === "review" ? (
          <ReviewLobby
            language={language}
            languageName={languageName}
            status={status}
            error={statusError}
            starting={starting}
            notice={notice}
            onStart={(mode) => void start(mode)}
            onAddWords={() => {
              setAddingFromEmpty(true);
              setTab("words");
            }}
          />
        ) : (
          <MyWords language={language} startAdding={addingFromEmpty} initialStatus={initialStatus} onDeckChanged={() => void loadStatus()} />
        )}
      </div>
    </div>
  );
}
