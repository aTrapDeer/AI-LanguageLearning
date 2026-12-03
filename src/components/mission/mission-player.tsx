"use client";

import { AlertCircle, Flag, Lightbulb, Loader2, RotateCcw } from "lucide-react";
import { useSession } from "next-auth/react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Composer } from "@/components/chat/composer";
import { TypingIndicator } from "@/components/chat/typing-indicator";
import { useRecorder } from "@/components/chat/use-recorder";
import { useTutorAudio } from "@/components/chat/use-tutor-audio";
import { LessonShell } from "@/components/learn";
import { notifyLearnSummaryChanged } from "@/hooks/use-learn-summary";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { getLanguageConfig, type SupportedLanguageCode } from "@/lib/language-config";
import { MAX_MISSION_MESSAGE_LENGTH } from "@/lib/mission/schema";
import type { MissionAttemptDto, MissionDetailResponse } from "@/lib/mission/types";
import { cn } from "@/lib/utils";
import { MissionBriefing, MissionLocked, MissionUnavailable } from "./mission-briefing";
import { CharacterBubble, HintBubble, LearnerTurn, type BubbleAudio } from "./mission-messages";
import {
  endMissionAttempt,
  fetchMissionDetail,
  MissionRequestError,
  requestMissionHint,
  sendMissionTurn,
  startMissionAttempt,
} from "./mission-api";
import { MissionResult } from "./mission-result";
import { ObjectiveChecklist } from "./objective-checklist";

function listHref(language: string) {
  return `/mission?lang=${encodeURIComponent(language)}`;
}

function missionHref(language: string, id: string) {
  return `/mission?${new URLSearchParams({ lang: language, id }).toString()}`;
}

/** Briefing → conversation → result for one mission. Resumes a running attempt after a reload. */
export function MissionPlayer({ language: languageCode, missionId }: { language: SupportedLanguageCode; missionId: string }) {
  const language = getLanguageConfig(languageCode)!;
  const { data: authSession } = useSession();
  const userId = authSession?.user?.id ?? null;
  const reduceMotion = usePrefersReducedMotion();

  const [detail, setDetail] = useState<MissionDetailResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [attempt, setAttempt] = useState<MissionAttemptDto | null>(null);
  const [nextMissionId, setNextMissionId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [busy, setBusy] = useState<"send" | "hint" | "end" | null>(null);
  const [actionError, setActionError] = useState<{ text: string; retry: boolean } | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  // After the line that ends the mission, stay on the conversation so the closing reply can be read and heard.
  const [reviewing, setReviewing] = useState(false);

  const audio = useTutorAudio(languageCode, "normal");
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const anchorRef = useRef<HTMLDivElement>(null);

  const recorder = useRecorder(languageCode, (text) => {
    setDraft((current) => (current.trim() ? `${current.trim()} ${text}` : text).slice(0, MAX_MISSION_MESSAGE_LENGTH));
    inputRef.current?.focus();
  });

  // Keyed on the user id: NextAuth hands out a new session object on every window focus.
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    setLoadError(null);
    fetchMissionDetail(languageCode, missionId, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setDetail(next);
        setAttempt(next.attempt);
        setUnavailable(!next.available);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : "Couldn't load this mission.");
      });
    return () => controller.abort();
  }, [languageCode, missionId, reloadKey, userId]);

  const view: "loading" | "briefing" | "play" | "result" = !detail
    ? "loading"
    : attempt?.status === "active" || (reviewing && attempt?.result)
      ? "play"
      : attempt?.result
        ? "result"
        : "briefing";

  useEffect(() => {
    if (view !== "play" && view !== "result") return;
    const frame = window.requestAnimationFrame(() => {
      const scroller = anchorRef.current?.closest(".overflow-y-auto");
      if (view === "result") scroller?.scrollTo({ top: 0 });
      else scroller?.scrollTo({ top: scroller.scrollHeight, behavior: reduceMotion ? "auto" : "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [attempt?.messages.length, pending, busy, reduceMotion, view]);

  const handleError = useCallback((error: unknown, fallback: string, retry = false) => {
    if (error instanceof MissionRequestError) {
      if (error.code === "mission_unavailable") {
        setUnavailable(true);
        return;
      }
      if (error.code === "mission_conflict" || error.code === "mission_over") {
        setReloadKey((key) => key + 1);
      }
      setActionError({ text: error.message, retry: retry && (error.status === 0 || error.status >= 500) });
      return;
    }
    setActionError({ text: fallback, retry });
  }, []);

  const start = useCallback(
    async (restart: boolean) => {
      setStarting(true);
      setStartError(null);
      setActionError(null);
      audio.stop();
      try {
        const next = await startMissionAttempt(languageCode, missionId, restart);
        setAttempt(next);
        setNextMissionId(null);
        setReviewing(false);
        setDraft("");
        setDetail((current) => (current ? { ...current, attemptsToday: current.attemptsToday + 1 } : current));
      } catch (error) {
        if (error instanceof MissionRequestError && error.code === "mission_unavailable") setUnavailable(true);
        else setStartError(error instanceof Error ? error.message : "Couldn't start the mission.");
      } finally {
        setStarting(false);
      }
    },
    [audio, languageCode, missionId]
  );

  const finish = useCallback((next: MissionAttemptDto) => {
    if (next.status !== "active" && next.result) {
      if (next.result.xpAwarded > 0 || next.result.activity) notifyLearnSummaryChanged();
    }
  }, []);

  const send = useCallback(async () => {
    const text = draft.trim();
    if (!text || !attempt || busy) return;
    const comparable = (value: string) => value.toLocaleLowerCase().replace(/[\p{P}\p{S}\s]+/gu, " ").trim();
    const lastLine = [...attempt.messages].reverse().find((message) => message.role === "learner")?.text;
    if (lastLine && comparable(lastLine) === comparable(text)) {
      setActionError({ text: "You just said that. Try saying something new.", retry: false });
      return;
    }
    setBusy("send");
    setActionError(null);
    setPending(text);
    setDraft("");
    audio.stop();
    try {
      const result = await sendMissionTurn(attempt.id, text);
      setAttempt(result.attempt);
      setNextMissionId(result.nextMissionId);
      if (result.attempt.status !== "active") setReviewing(true);
      finish(result.attempt);
    } catch (error) {
      setDraft((current) => current || text);
      handleError(error, "Your line didn't send.", true);
    } finally {
      setPending(null);
      setBusy(null);
    }
  }, [attempt, audio, busy, draft, finish, handleError]);

  const hint = useCallback(async () => {
    if (!attempt || busy) return;
    setBusy("hint");
    setActionError(null);
    try {
      const result = await requestMissionHint(attempt.id);
      setAttempt(result.attempt);
    } catch (error) {
      handleError(error, "Couldn't get a hint.");
    } finally {
      setBusy(null);
    }
  }, [attempt, busy, handleError]);

  const end = useCallback(async () => {
    if (!attempt || busy) return;
    setBusy("end");
    setActionError(null);
    setConfirmEnd(false);
    audio.stop();
    try {
      const result = await endMissionAttempt(attempt.id);
      setAttempt(result.attempt);
      setNextMissionId(result.nextMissionId);
      finish(result.attempt);
    } catch (error) {
      handleError(error, "Couldn't end the mission.");
    } finally {
      setBusy(null);
    }
  }, [attempt, audio, busy, finish, handleError]);

  const labels = useMemo(() => new Map((attempt?.objectives ?? []).map((objective) => [objective.id, objective.label])), [attempt?.objectives]);
  const nextObjective = attempt?.objectives.find((objective) => objective.id === attempt.nextObjectiveId) ?? null;
  const hintShown = Boolean(nextObjective?.hintUsed);
  const firstCharacterId = attempt?.messages.find((message) => message.role === "character")?.id ?? null;
  const mission = detail?.mission ?? null;
  const capReached = Boolean(detail && detail.dailyLimit !== null && detail.attemptsToday >= detail.dailyLimit);

  const audioFor = (id: string, text: string, romanization: string | null): BubbleAudio => ({
    playing: audio.playingId === id,
    loading: audio.loadingId === id,
    onToggle: () => audio.toggle(id, text, romanization),
  });

  const topBarCenter = (
    <div className="min-w-0">
      <p className="truncate text-base font-bold leading-tight">
        {mission ? (
          <>
            <span aria-hidden>{mission.emoji} </span>
            {mission.title}
          </>
        ) : (
          "Mission"
        )}
      </p>
      <p className="truncate text-xs text-indigo-100/80">
        <span aria-hidden>{language.flag} </span>
        {mission && view === "play" ? `with ${mission.characterName}` : `${language.name} mission`}
      </p>
    </div>
  );

  const topBarEnd =
    view === "play" && attempt?.status === "active" && !unavailable ? (
      <button
        type="button"
        onClick={() => setConfirmEnd(true)}
        disabled={busy !== null}
        className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-white/85 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-50"
      >
        <Flag aria-hidden className="h-4 w-4" />
        End
      </button>
    ) : undefined;

  let footer: ReactNode = undefined;
  if (view === "briefing" && detail) {
    footer = (
      <div className="mx-auto w-full max-w-2xl space-y-2 px-4 pb-4 pt-2 sm:px-6">
        {!detail.summary.unlocked ? (
          <MissionLocked reason={detail.summary.lockReason ?? "Keep going on your path to unlock this mission."} language={languageCode} />
        ) : unavailable ? (
          <MissionUnavailable language={languageCode} />
        ) : (
          <>
            {startError && (
              <p role="alert" className="rounded-xl bg-rose-500/15 px-3 py-2 text-sm text-rose-50 ring-1 ring-rose-300/40">
                {startError}
              </p>
            )}
            <button
              type="button"
              onClick={() => void start(false)}
              disabled={starting || capReached}
              aria-busy={starting}
              className="inline-flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-300 to-orange-400 text-lg font-extrabold text-slate-900 shadow-lg transition hover:brightness-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-200 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {starting && <Loader2 aria-hidden className="h-5 w-5 animate-spin" />}
              {starting ? "Setting the scene…" : detail.lastResult ? "Try again" : "Start mission"}
            </button>
            {detail.dailyLimit !== null && (
              <p className="text-center text-xs text-indigo-100/80">
                {capReached
                  ? "You've played today's missions. Come back tomorrow — lessons and the tutor are still open."
                  : `${detail.dailyLimit - detail.attemptsToday} of ${detail.dailyLimit} missions left today`}
              </p>
            )}
          </>
        )}
      </div>
    );
  } else if (view === "play" && attempt?.result) {
    const result = attempt.result;
    footer = (
      <div className="mx-auto w-full max-w-2xl px-3 pb-4 pt-2 sm:px-6">
        <div role="status" className="flex items-center gap-3 rounded-2xl bg-white p-3 text-slate-900 shadow-lg">
          <span aria-hidden className="text-2xl">
            {result.passed ? "🎉" : "⏱️"}
          </span>
          <p className="min-w-0 flex-1 text-sm font-semibold leading-snug">
            {result.passed ? "You reached the goal!" : result.endReason === "turns" ? "That was your last turn." : "Mission over."}
          </p>
          <button
            type="button"
            onClick={() => setReviewing(false)}
            autoFocus
            className="h-11 shrink-0 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-4 text-sm font-bold text-white shadow-md hover:from-indigo-500 hover:to-purple-500 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-indigo-300"
          >
            See your result
          </button>
        </div>
      </div>
    );
  } else if (view === "play" && attempt) {
    footer = (
      <div className="mx-auto w-full max-w-2xl space-y-2 px-3 pb-3 pt-2 sm:px-6">
        {unavailable ? (
          <MissionUnavailable language={languageCode} compact />
        ) : (
          <>
            {confirmEnd && (
              <div role="alertdialog" aria-labelledby="end-title" className="rounded-2xl bg-white p-3 text-slate-900 shadow-lg">
                <p id="end-title" className="text-sm font-semibold">
                  End the mission now? You&apos;ll be graded on what you&apos;ve done so far.
                </p>
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={() => void end()} className="h-10 flex-1 rounded-xl bg-rose-600 text-sm font-bold text-white hover:bg-rose-500">
                    End mission
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmEnd(false)}
                    autoFocus
                    className="h-10 flex-1 rounded-xl border-2 border-slate-200 text-sm font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Keep going
                  </button>
                </div>
              </div>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void hint()}
                disabled={busy !== null || !nextObjective || hintShown}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200",
                  hintShown ? "bg-white/5 text-indigo-100/60" : "bg-amber-300/20 text-amber-100 ring-1 ring-amber-200/40 hover:bg-amber-300/30",
                  "disabled:cursor-not-allowed"
                )}
              >
                {busy === "hint" ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <Lightbulb aria-hidden className="h-4 w-4" />}
                {hintShown ? "Hint shown" : "Hint"}
              </button>
              <p className="min-w-0 truncate text-xs text-indigo-100/70">Speak or type in {language.name}</p>
            </div>
            {(actionError || recorder.error || audio.error) && (
              <div role="alert" className="flex items-start gap-2 rounded-xl bg-rose-500/15 px-3 py-2 text-sm text-rose-50 ring-1 ring-rose-300/40">
                <AlertCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-rose-200" />
                <span className="min-w-0 flex-1">{actionError?.text ?? recorder.error ?? audio.error}</span>
                {actionError?.retry && draft.trim() && (
                  <button type="button" onClick={() => void send()} className="inline-flex shrink-0 items-center gap-1 font-semibold text-white underline-offset-2 hover:underline">
                    <RotateCcw aria-hidden className="h-3.5 w-3.5" />
                    Retry
                  </button>
                )}
              </div>
            )}
            <Composer
              value={draft}
              onChange={(value) => {
                setDraft(value);
                if (actionError) setActionError(null);
                if (recorder.error) recorder.clearError();
              }}
              onSend={() => void send()}
              sending={busy === "send"}
              placeholder={`Reply in ${language.name}…`}
              recorder={recorder}
              maxLength={MAX_MISSION_MESSAGE_LENGTH}
              inputRef={(element) => {
                inputRef.current = element;
              }}
            />
          </>
        )}
      </div>
    );
  }

  return (
    <LessonShell exitHref={listHref(languageCode)} exitLabel="Back to missions" topBarCenter={topBarCenter} topBarEnd={topBarEnd} footer={footer}>
      <div ref={anchorRef} aria-hidden className="h-0" />
      {view === "loading" && !loadError && (
        <div className="flex flex-1 items-center justify-center" role="status">
          <TypingIndicator label="Loading the mission" />
        </div>
      )}

      {loadError && (
        <div role="alert" className="mx-auto mt-10 max-w-sm rounded-2xl bg-white/10 p-5 text-center text-sm ring-1 ring-white/15">
          <p>{loadError}</p>
          <button type="button" onClick={() => setReloadKey((key) => key + 1)} className="mt-3 rounded-full bg-white px-4 py-2 font-semibold text-indigo-700">
            Try again
          </button>
        </div>
      )}

      {view === "briefing" && detail && <MissionBriefing detail={detail} language={language} />}

      {view === "play" && attempt && mission && (
        <>
          <ObjectiveChecklist objectives={attempt.objectives} nextId={attempt.nextObjectiveId} turnsLeft={attempt.turnsLeft} />
          <div className="flex flex-col gap-3 pb-2" aria-live="polite" aria-relevant="additions">
            {attempt.messages.map((message) => {
              if (message.role === "learner") return <LearnerTurn key={message.id} message={message} language={language} labels={labels} />;
              if (message.role === "hint") {
                return (
                  <HintBubble
                    key={message.id}
                    message={message}
                    language={language}
                    goalLabel={labels.get(message.objectiveId) ?? "Next goal"}
                    audio={message.text ? audioFor(message.id, message.text, message.romanization) : null}
                  />
                );
              }
              return (
                <CharacterBubble
                  key={message.id}
                  message={message}
                  language={language}
                  speaker={message.id === firstCharacterId ? `${mission.characterName} · ${mission.characterRole}` : null}
                  audio={audioFor(message.id, message.text, message.romanization)}
                />
              );
            })}
            {pending && <LearnerTurn message={{ id: "pending", role: "pending", text: pending }} language={language} labels={labels} />}
            {busy === "send" && <TypingIndicator className="self-start" label={`${mission.characterName} is replying`} />}
          </div>
        </>
      )}

      {view === "result" && attempt?.result && (
        <MissionResult
          attempt={attempt}
          result={attempt.result}
          language={language}
          unitId={detail?.mission.unlockUnit?.id ?? null}
          nextHref={nextMissionId ? missionHref(languageCode, nextMissionId) : null}
          listHref={listHref(languageCode)}
          onRetry={() => void start(true)}
        />
      )}
      {view === "result" && startError && (
        <p role="alert" className="mx-auto mb-4 max-w-md rounded-xl bg-rose-500/15 px-3 py-2 text-sm text-rose-50 ring-1 ring-rose-300/40">
          {startError}
        </p>
      )}
    </LessonShell>
  );
}
