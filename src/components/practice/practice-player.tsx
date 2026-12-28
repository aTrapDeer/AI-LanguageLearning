"use client";

import Link from "next/link";
import { motion, useAnimationControls } from "framer-motion";
import { Flag, Loader2, PartyPopper, Target } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { KnowledgeSummary, LessonShell, SessionSummary } from "@/components/learn";
import { StepView } from "@/components/lesson/exercises/step-view";
import { useEnterKey } from "@/components/lesson/hooks";
import { StepFeedback } from "@/components/lesson/player/step-feedback";
import { notifyLearnSummaryChanged } from "@/hooks/use-learn-summary";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { gradeStep } from "@/lib/lesson/grader";
import { applyStepOutcome, createInitialProgress, isFinished, isRetry, MAX_RETRIES, progressRatio, type LessonProgress } from "@/lib/lesson/session";
import type { GradeResult, LessonAnswer, LessonStep } from "@/lib/lesson/types";
import { getLocalDateString } from "@/lib/local-date";
import { workoutHref } from "@/lib/practice/links";
import type { CompletePracticeResponse, StartPracticeRequest, StartPracticeResponse } from "@/lib/practice/types";
import { WordScores } from "./word-scores";

type Ready = Extract<StartPracticeResponse, { status: "ready" }>;
type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "empty"; message: string }
  | { status: "playing"; session: Ready; progress: LessonProgress }
  | { status: "completing"; session: Ready; progress: LessonProgress; error: string | null }
  | { status: "done"; session: Ready; result: CompletePracticeResponse };

async function post<T>(url: string, body: unknown, method = "POST"): Promise<T> {
  const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: method === "PATCH" });
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !data) throw new Error(data?.error ?? "Something went wrong. Please try again.");
  return data;
}

type Mode = NonNullable<StartPracticeRequest["mode"]>;
const COPY: Record<Mode, { title: string; loading: string; detail: string }> = {
  smart: { title: "Smart practice", loading: "Picking the words you need most…", detail: "Finding sentences that use them together." },
  words: { title: "Word workout", loading: "Setting up your words…", detail: "Each one comes back a few times, a little harder each time." },
  checkpoint: { title: "Checkpoint", loading: "Setting up your checkpoint…", detail: "One question at a time, no second tries." },
};

// React re-runs effects in development; share one in-flight start per request.
const inflight = new Map<string, Promise<StartPracticeResponse>>();
function startRequest(body: StartPracticeRequest, nonce: number) {
  const key = `${JSON.stringify(body)}|${nonce}`;
  let request = inflight.get(key);
  if (!request) {
    request = post<StartPracticeResponse>("/api/practice/session", body);
    inflight.set(key, request);
    request.finally(() => inflight.delete(key)).catch(() => undefined);
  }
  return request;
}

/**
 * Plays a practice session: Smart practice (the weakest words, alone and in sentences), a word workout
 * (chosen words, from recognising them to typing them) or a checkpoint (scored, no second tries).
 */
export function PracticePlayer({ request }: { request: StartPracticeRequest }) {
  const { language } = request;
  const mode: Mode = request.mode ?? "smart";
  const copy = COPY[mode];
  const router = useRouter();
  const reduceMotion = usePrefersReducedMotion();
  const shake = useAnimationControls();
  const [state, setState] = useState<State>({ status: "loading" });
  const [nonce, setNonce] = useState(0);
  const [draft, setDraft] = useState<LessonAnswer | null>(null);
  const [answer, setAnswer] = useState<LessonAnswer | null>(null);
  const [result, setResult] = useState<GradeResult | null>(null);
  const saveChain = useRef<Promise<unknown>>(Promise.resolve());
  const reviewHref = `/flashcards?lang=${encodeURIComponent(language)}&tab=words`;
  const pathHref = `/learn/journey?lang=${encodeURIComponent(language)}`;
  const exitHref = mode === "smart" ? "/dashboard" : mode === "words" ? reviewHref : pathHref;

  const complete = useCallback(async (session: Ready, progress: LessonProgress) => {
    setState({ status: "completing", session, progress, error: null });
    try {
      await saveChain.current.catch(() => undefined);
      const done = await post<CompletePracticeResponse>(`/api/practice/sessions/${encodeURIComponent(session.sessionId)}/complete`, {
        results: Object.entries(progress.results).map(([stepId, entry]) => ({ stepId, answer: entry.answer })),
        localDate: getLocalDateString(),
      });
      setState({ status: "done", session, result: done });
      notifyLearnSummaryChanged();
    } catch (error) {
      setState({ status: "completing", session, progress, error: error instanceof Error ? error.message : "Couldn't save your practice." });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    startRequest(request, nonce)
      .then((response) => {
        if (cancelled) return;
        if (response.status === "empty") return setState({ status: "empty", message: response.message });
        const progress = response.progress ?? createInitialProgress(response.plan);
        if (isFinished(progress)) void complete(response, progress);
        else setState({ status: "playing", session: response, progress });
      })
      .catch((error: unknown) => !cancelled && setState({ status: "error", message: error instanceof Error ? error.message : "Couldn't start practice." }));
    return () => {
      cancelled = true;
    };
  }, [complete, nonce, request]);

  const playing = state.status === "playing" ? state : null;
  const steps = useMemo(() => new Map<string, LessonStep>((playing?.session.plan.steps ?? []).map((step) => [step.id, step])), [playing?.session.plan.steps]);
  const currentId = playing?.progress.queue[0] ?? null;
  const step = currentId ? (steps.get(currentId) ?? null) : null;
  const retry = playing && currentId ? (playing.progress.retries[currentId] ?? 0) : 0;
  const maxRetries = playing?.session.plan.maxRetries ?? MAX_RETRIES;
  const stepKey = `${currentId}:${retry}`;

  useEffect(() => {
    setDraft(null);
    setAnswer(null);
    setResult(null);
  }, [stepKey]);

  const submit = useCallback(
    (submitted: LessonAnswer) => {
      if (!step || !step.graded || result) return;
      const graded = gradeStep(step, submitted, language);
      setAnswer(submitted);
      setResult(graded);
      if (!graded.correct && step.kind !== "match" && !reduceMotion) void shake.start({ x: [0, -10, 10, -6, 6, 0], transition: { duration: 0.4 } });
    },
    [language, reduceMotion, result, shake, step]
  );

  const proceed = useCallback(() => {
    if (!playing || !step || !currentId) return;
    const outcome = step.graded
      ? result && answer
        ? { stepId: currentId, graded: true, correct: result.correct, answer, note: result.note, requeue: step.kind !== "match" }
        : null
      : { stepId: currentId, graded: false };
    if (!outcome) return;
    const progress = applyStepOutcome(playing.progress, outcome, { maxRetries });
    const sessionId = playing.session.sessionId;
    saveChain.current = saveChain.current
      .catch(() => undefined)
      .then(() => post(`/api/practice/sessions/${encodeURIComponent(sessionId)}`, { progress }, "PATCH"))
      .catch(() => undefined);
    if (isFinished(progress)) void complete(playing.session, progress);
    else setState({ status: "playing", session: playing.session, progress });
  }, [answer, complete, currentId, maxRetries, playing, result, step]);

  useEnterKey(() => {
    if (!step) return;
    if (!step.graded || result) proceed();
    else if (draft) submit(draft);
  }, state.status === "playing");

  if (state.status === "loading") {
    return (
      <LessonShell exitHref={exitHref} topBarCenter={<span className="font-bold">{copy.title}</span>}>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center" role="status">
          <Loader2 aria-hidden className="h-8 w-8 animate-spin" />
          <p className="text-lg font-bold">{copy.loading}</p>
          <p className="text-sm text-white/75">{copy.detail}</p>
        </div>
      </LessonShell>
    );
  }

  if (state.status === "error" || state.status === "empty") {
    return (
      <LessonShell exitHref={exitHref} topBarCenter={<span className="font-bold">{copy.title}</span>}>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
          {state.status === "empty" ? <PartyPopper aria-hidden className="h-12 w-12 text-amber-300" /> : mode === "checkpoint" ? <Flag aria-hidden className="h-12 w-12 text-white/70" /> : <Target aria-hidden className="h-12 w-12 text-white/70" />}
          <p className="text-xl font-bold">{state.status === "empty" ? (mode === "smart" ? "Nothing to practise right now" : "Not enough words yet") : "We couldn't start practice"}</p>
          <p className="max-w-sm text-white/80">{state.message}</p>
          <div className="flex flex-wrap justify-center gap-3">
            {state.status === "error" && (
              <button type="button" onClick={() => setNonce((value) => value + 1)} className="h-12 rounded-xl bg-white px-6 font-bold text-indigo-700">
                Try again
              </button>
            )}
            <Link href={pathHref} className="inline-flex h-12 items-center rounded-xl border-2 border-white/40 px-6 font-bold text-white">
              Continue your path
            </Link>
          </div>
        </div>
      </LessonShell>
    );
  }

  if (state.status === "completing") {
    return (
      <LessonShell exitHref={exitHref} progress={1} progressLabel="Practice progress">
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center" role="status" aria-live="polite">
          {state.error ? (
            <>
              <p className="text-xl font-bold">We couldn&apos;t save your practice yet.</p>
              <p className="text-white/75">{state.error}</p>
              <button type="button" onClick={() => void complete(state.session, state.progress)} className="h-12 rounded-xl bg-white px-6 font-bold text-indigo-700">
                Try again
              </button>
            </>
          ) : (
            <>
              <Loader2 aria-hidden className="h-8 w-8 animate-spin" />
              <p className="text-xl font-bold">Updating your words…</p>
            </>
          )}
        </div>
      </LessonShell>
    );
  }

  if (state.status === "done") {
    const { result: done, session } = state;
    const again = () => setNonce((value) => value + 1);
    if (done.checkpoint) {
      const { percent, bestPercent, passPercent, passed, firstPass } = done.checkpoint;
      const missed = done.words.filter((word) => word.correct < word.total);
      const trainMissed = {
        label: `Train the ${missed.length === 1 ? "word" : `${Math.min(10, missed.length)} words`} you missed`,
        href: workoutHref(language, missed.slice(0, 10).map((word) => word.id)),
      };
      const passedBefore = !passed && bestPercent >= passPercent;
      const scoreNote = passedBefore
        ? `You already passed with ${bestPercent}%, and that still counts.`
        : [passed ? "" : `You need ${passPercent}% to pass.`, bestPercent > percent ? `Your best is ${bestPercent}%.` : ""].filter(Boolean).join(" ");
      const toPath = { label: "Continue your path", href: pathHref };
      const retake = { label: "Take it again", onClick: again };
      return (
        <LessonShell exitHref={exitHref} contentClassName="py-6">
          <SessionSummary
            title={firstPass ? "Checkpoint passed!" : passed ? "Passed again" : passedBefore ? "Some words slipped" : "Not quite there yet"}
            subtitle={`${session.title}. ${scoreNote}`.trim()}
            emoji={passed ? "🏁" : "💪"}
            accuracy={percent / 100}
            xpGained={done.xpAwarded}
            streak={done.activity?.streak.current}
            goalJustReached={done.activity?.goalJustReached}
            dailyXp={done.activity?.dailyXp}
            dailyGoal={done.activity?.dailyGoal}
            primaryAction={missed.length > 0 ? trainMissed : passed ? toPath : retake}
            secondaryAction={passed ? (missed.length > 0 ? toPath : undefined) : missed.length > 0 ? retake : toPath}
          >
            <WordScores words={missed} language={language} />
          </SessionSummary>
        </LessonShell>
      );
    }
    if (done.mode === "words") {
      return (
        <LessonShell exitHref={exitHref} contentClassName="py-6">
          <SessionSummary
            title={done.accuracy >= 0.8 ? "Strong workout!" : "Good workout — repetition is how they stick"}
            subtitle={`${done.correctCount} of ${done.totalCount} right first time. A word becomes known once you recall it on two different days.`}
            accuracy={done.accuracy}
            xpGained={done.xpAwarded}
            streak={done.activity?.streak.current}
            goalJustReached={done.activity?.goalJustReached}
            dailyXp={done.activity?.dailyXp}
            dailyGoal={done.activity?.dailyGoal}
            primaryAction={request.wordIds?.length ? { label: "Train these again", onClick: again } : { label: "Next workout", onClick: again }}
            secondaryAction={{ label: "See my words", href: reviewHref }}
          >
            <WordScores words={done.words} language={language} />
          </SessionSummary>
        </LessonShell>
      );
    }
    return (
      <LessonShell exitHref={exitHref} contentClassName="py-6">
        <SessionSummary
          title={done.accuracy >= 0.8 ? "Words locked in!" : "Good practice — that's how they stick"}
          subtitle={`${done.correctCount} of ${done.totalCount} right first time.${done.remaining > 0 ? ` ${done.remaining} ${done.remaining === 1 ? "word still needs" : "words still need"} work.` : " Every word is on track."}`}
          accuracy={done.accuracy}
          xpGained={done.xpAwarded}
          streak={done.activity?.streak.current}
          goalJustReached={done.activity?.goalJustReached}
          dailyXp={done.activity?.dailyXp}
          dailyGoal={done.activity?.dailyGoal}
          primaryAction={done.remaining > 0 ? { label: "Practise more", onClick: again } : { label: "Continue your path", href: pathHref }}
          secondaryAction={{ label: "See my words", href: reviewHref }}
        >
          <KnowledgeSummary summary={done.knowledge} language={language} />
        </SessionSummary>
      </LessonShell>
    );
  }

  if (!playing || !step) return null;
  const variant = answer?.type === "choice" ? answer.variant : undefined;
  const willRepeat = Boolean(result && !result.correct && step.kind !== "match" && retry < maxRetries);
  const footer = step.graded ? (
    result ? (
      <StepFeedback step={step} result={result} language={language} showRomanization variant={variant} willRepeat={willRepeat} isRetry={isRetry(playing.progress, step.id)} onContinue={proceed} />
    ) : step.kind === "match" ? null : (
      <div className="mx-auto w-full max-w-2xl px-4 pb-4 pt-2 sm:px-6">
        <button
          type="button"
          onClick={() => draft && submit(draft)}
          disabled={!draft}
          className="h-14 w-full rounded-2xl bg-emerald-500 text-lg font-extrabold uppercase tracking-wide text-white shadow-lg shadow-emerald-900/30 transition hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-200 disabled:bg-white/15 disabled:text-white/50 disabled:shadow-none"
        >
          Check
        </button>
      </div>
    )
  ) : (
    <div className="mx-auto w-full max-w-2xl px-4 pb-4 pt-2 sm:px-6">
      <button
        type="button"
        onClick={proceed}
        autoFocus
        className="h-14 w-full rounded-2xl bg-white text-lg font-extrabold uppercase tracking-wide text-indigo-700 shadow-lg transition hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
      >
        Got it
      </button>
    </div>
  );

  return (
    <LessonShell
      onExit={() => void saveChain.current.finally(() => router.push(exitHref))}
      exitLabel="Save and exit"
      progress={progressRatio(playing.progress)}
      progressLabel="Practice progress"
      topBarEnd={<span className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold uppercase tracking-wide text-white/90">{copy.title}</span>}
      footer={footer}
    >
      {playing.session.notice && playing.progress.done === 0 && (
        <p role="status" className="mb-3 rounded-xl bg-white/10 px-3 py-2 text-sm text-white/90">
          {playing.session.notice}
        </p>
      )}
      <motion.div
        key={stepKey}
        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 40 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: reduceMotion ? 0.1 : 0.22, ease: "easeOut" }}
        className="flex flex-1 flex-col"
      >
        <motion.div animate={shake} className="flex flex-1 flex-col">
          {isRetry(playing.progress, step.id) && !result && (
            <p className="mb-3 inline-flex w-fit items-center gap-1 rounded-full bg-amber-300/20 px-3 py-1 text-xs font-bold uppercase tracking-wide text-amber-200">One more try</p>
          )}
          <StepView step={step} language={language} showRomanization revealed={result} retry={retry} onDraft={setDraft} onSubmit={submit} />
        </motion.div>
      </motion.div>
    </LessonShell>
  );
}
