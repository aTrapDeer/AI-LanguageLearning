"use client";

import { AlertCircle, Eye, Headphones, Loader2, Play, RotateCcw, Snail, Square } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import brand from "@/components/brand/brand.module.css";
import { FeedbackBanner, LessonShell } from "@/components/learn";
import { OptionButton, type OptionState } from "@/components/lesson/option-button";
import { TargetText } from "@/components/lesson/target-text";
import { notifyLearnSummaryChanged } from "@/hooks/use-learn-summary";
import { getLocalDateString } from "@/lib/local-date";
import type { AnswerStoryResponse, CompleteStoryResponse, StartStoryResponse } from "@/lib/story/api-types";
import { cn } from "@/lib/utils";
import { DialogueView, SpeakerAvatar, SpeakingBars, speakerLabel, SPEAKER_TONES } from "./dialogue-view";
import { StoryComplete } from "./story-complete";
import { useStoryAudio, type StoryAudio } from "./use-story-audio";

type LoadState =
  | { state: "loading" }
  | { state: "preparing"; tries: number }
  | { state: "error"; message: string; retry: boolean }
  | { state: "ready"; story: StartStoryResponse };

const PREPARING_RETRY_MS = 4000;
const MAX_PREPARING_TRIES = 30;

async function postJson<T>(url: string, body: unknown): Promise<{ status: number; data: T | null; error: string | null }> {
  try {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
    const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
    return { status: response.status, data: response.ok ? data : null, error: response.ok ? null : (data?.error ?? "Something went wrong. Please try again.") };
  } catch {
    return { status: 0, data: null, error: "You seem to be offline. Check your connection and try again." };
  }
}

/** /learn/story: one unit's listening story, from set-up to summary. */
export function StoryPlayer({ language, unitId }: { language: string; unitId: string }) {
  const pathHref = `/learn/journey?lang=${encodeURIComponent(language)}`;
  const [load, setLoad] = useState<LoadState>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const open = async (tries: number) => {
      const result = await postJson<StartStoryResponse | { status: "preparing" }>("/api/stories/start", { language, unitId });
      if (cancelled) return;
      if (result.status === 202 || result.data?.status === "preparing") {
        if (tries >= MAX_PREPARING_TRIES) {
          setLoad({ state: "error", message: "Your story is taking longer than usual. Please try again in a minute.", retry: true });
          return;
        }
        setLoad({ state: "preparing", tries });
        timer = setTimeout(() => void open(tries + 1), PREPARING_RETRY_MS);
        return;
      }
      if (result.data && result.data.status === "ready") {
        setLoad({ state: "ready", story: result.data });
        return;
      }
      setLoad({ state: "error", message: result.error ?? "We couldn't open this story.", retry: result.status !== 403 && result.status !== 404 });
    };
    setLoad({ state: "loading" });
    void open(0);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [attempt, language, unitId]);

  if (load.state === "ready") {
    return <StorySession key={load.story.attemptId} story={load.story} pathHref={pathHref} onRestart={() => setAttempt((value) => value + 1)} />;
  }

  return (
    <LessonShell language={language} exitHref={pathHref} exitLabel="Back to your path" topBarCenter={<span className="block truncate text-lg font-extrabold">Listening</span>}>
      <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center" role="status" aria-live="polite">
        {load.state === "error" ? (
          <>
            <AlertCircle aria-hidden className="h-12 w-12 text-ink-500" />
            <p className="max-w-sm text-balance text-2xl font-extrabold leading-tight">{load.message}</p>
            <div className="flex flex-wrap justify-center gap-3">
              {load.retry && (
                <button type="button" onClick={() => setAttempt((value) => value + 1)} className={brand.cta}>
                  Try again
                </button>
              )}
              <a href={pathHref} className={brand.ghost}>
                Your path
              </a>
            </div>
          </>
        ) : (
          <>
            <Headphones aria-hidden className="h-14 w-14 text-ink-500 motion-safe:animate-pulse" />
            <p className="text-[28px] font-extrabold leading-tight">{load.state === "preparing" ? "Writing your story…" : "Opening your story…"}</p>
            {load.state === "preparing" && <p className="max-w-sm text-pretty text-[17px] leading-snug text-quiet">A new conversation for this unit is being written and voiced. This only happens once.</p>}
            <Loader2 aria-hidden className="h-7 w-7 animate-spin text-ink-500" />
          </>
        )}
      </div>
    </LessonShell>
  );
}

type Phase = "intro" | "listen" | "questions" | "finishing" | "done";

function ListenControls({ audio, compact = false }: { audio: StoryAudio; compact?: boolean }) {
  const playing = audio.activeIndex !== null;
  return (
    <div className={cn("flex items-center gap-2", compact ? "justify-start" : "justify-center")}>
      <button
        type="button"
        onClick={() => (playing && audio.sequence ? audio.stop() : audio.playAll(0))}
        className={cn(
          "inline-flex items-center justify-center gap-2 rounded-full bg-ink-500 px-5 text-base font-bold text-white hover:bg-[#52439f]",
          compact ? "h-11" : "h-12"
        )}
      >
        {playing && audio.sequence ? <Square aria-hidden className="h-4 w-4" /> : audio.heardAll ? <RotateCcw aria-hidden className="h-4 w-4" /> : <Play aria-hidden className="h-4 w-4" />}
        {playing && audio.sequence ? "Stop" : audio.heardAll ? "Replay all" : "Play all"}
      </button>
      <button
        type="button"
        onClick={() => audio.setSlow(!audio.slow)}
        aria-pressed={audio.slow}
        className={cn(
          "inline-flex items-center justify-center gap-2 rounded-full px-5 text-base font-bold",
          compact ? "h-11" : "h-12",
          audio.slow ? "bg-lilac-200 shadow-[inset_0_0_0_2px_#5f50ad]" : "bg-lilac-200 text-[#503e9d] hover:bg-[#d9ceff]"
        )}
      >
        <Snail aria-hidden className="h-5 w-5" />
        Slow
      </button>
    </div>
  );
}

/** Both speakers, the one talking now lit up: who is speaking, with or without a transcript. */
function SpeakerStage({ story, audio }: { story: StartStoryResponse; audio: StoryAudio }) {
  const speaking = audio.activeIndex !== null ? story.lines[audio.activeIndex]?.speaker ?? null : null;
  return (
    <div className="flex items-center justify-center gap-10 rounded-[22px] bg-lilac-50 py-5" aria-live="polite">
      {story.speakers.map((speaker, index) => {
        const active = speaking === index;
        return (
          <div key={index} className={cn("flex flex-col items-center gap-1.5 transition", speaking !== null && !active && "opacity-50")}>
            <SpeakerAvatar speaker={speaker} index={index as 0 | 1} speaking={active && audio.status === "playing"} size="lg" />
            <span className={cn("text-[17px] font-bold leading-tight", SPEAKER_TONES[index].label)}>{speakerLabel(speaker)}</span>
            <span className="h-4 text-ink-500">
              {active ? (
                audio.status === "loading" ? (
                  "…"
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <SpeakingBars active />
                    <span className="sr-only">{speakerLabel(speaker)} is speaking</span>
                  </span>
                )
              ) : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function StorySession({ story, pathHref, onRestart }: { story: StartStoryResponse; pathHref: string; onRestart: () => void }) {
  const { language, policy, questions } = story;
  const audio = useStoryAudio({ storyKey: story.attemptId, language, lines: story.lines, speakers: story.speakers });
  const [phase, setPhase] = useState<Phase>("intro");
  const [revealed, setRevealed] = useState(false);
  const [openTranslations, setOpenTranslations] = useState<Set<number>>(() => new Set());
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, AnswerStoryResponse>>({});
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CompleteStoryResponse | null>(null);
  const [linesOpen, setLinesOpen] = useState(false);

  const question = questions[questionIndex] ?? null;
  const answer = question ? answers[question.id] : undefined;
  const answeredCount = Object.keys(answers).length;
  const textOnly = audio.mode === "text";
  const finished = phase === "done";
  const showText = policy.transcript === "visible" || revealed || finished || textOnly;
  const translations: "tap" | "all" | "none" = finished ? "all" : policy.translations === "tap" ? "tap" : "none";
  const evidence = useMemo(() => new Set(answer?.evidence ?? []), [answer]);

  const toggleTranslation = useCallback((index: number) => {
    setOpenTranslations((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }, []);

  const reveal = () => {
    setRevealed(true);
    void postJson("/api/stories/reveal", { attemptId: story.attemptId });
  };

  const choose = async (optionId: string) => {
    if (!question || answer || submitting) return;
    setSubmitting(optionId);
    setError(null);
    const response = await postJson<AnswerStoryResponse>("/api/stories/answer", { attemptId: story.attemptId, questionId: question.id, optionId });
    setSubmitting(null);
    if (!response.data) {
      setError(response.error);
      return;
    }
    const data = response.data;
    setAnswers((current) => ({ ...current, [data.questionId]: data }));
  };

  const finish = async () => {
    audio.stop();
    setPhase("finishing");
    setError(null);
    const response = await postJson<CompleteStoryResponse>("/api/stories/complete", { attemptId: story.attemptId, localDate: getLocalDateString() });
    if (!response.data) {
      setError(response.error);
      setPhase("questions");
      return;
    }
    setResult(response.data);
    setPhase("done");
    notifyLearnSummaryChanged();
  };

  const next = () => {
    if (questionIndex + 1 < questions.length) {
      setQuestionIndex(questionIndex + 1);
      setLinesOpen(false);
    } else {
      void finish();
    }
  };

  const unitLabel = story.unit.title;
  const dialogue = (highlight?: ReadonlySet<number>) => (
    <DialogueView
      language={language}
      lines={story.lines}
      speakers={story.speakers}
      activeIndex={audio.activeIndex}
      status={audio.status}
      showText={showText}
      showRomanization={policy.romanization || finished}
      translations={translations}
      openTranslations={openTranslations}
      onToggleTranslation={toggleTranslation}
      highlight={highlight}
      onPlayLine={audio.playLine}
    />
  );

  const audioNotice = textOnly ? (
    <p role="status" className="rounded-2xl bg-ember-50 px-4 py-2.5 text-base font-semibold leading-snug">
      Audio isn&apos;t available right now, so read the conversation instead.
    </p>
  ) : audio.blocked ? (
    <p role="status" className="rounded-2xl bg-ember-50 px-4 py-2.5 text-base font-semibold leading-snug">
      Your browser paused the audio. Tap Play all to start it.
    </p>
  ) : audio.mode === "device" ? (
    <p className="text-center text-[15px] text-quiet">Using your device&apos;s voice for some lines.</p>
  ) : null;

  if (phase === "done" && result) {
    return (
      <LessonShell language={language} exitHref={pathHref} exitLabel="Back to your path" topBarCenter={<span className="block truncate text-lg font-extrabold">{unitLabel}</span>}>
        <StoryComplete story={story} result={result} pathHref={pathHref} onReplay={onRestart} transcript={dialogue()} />
      </LessonShell>
    );
  }

  if (phase === "intro") {
    return (
      <LessonShell
        language={language}
        exitHref={pathHref}
        exitLabel="Back to your path"
        topBarCenter={<span className="block truncate text-lg font-extrabold">{unitLabel}</span>}
        footer={
          <div className="px-[18px] pb-5 pt-3 sm:px-8 sm:pb-8">
            <button
              type="button"
              onClick={() => {
                audio.playAll(0);
                setPhase("listen");
              }}
              className={cn(brand.cta, "w-full")}
            >
              <Play aria-hidden />
              Play the conversation
            </button>
          </div>
        }
      >
        <div className="flex flex-1 flex-col justify-center gap-7 py-2 text-center">
          <div>
            <p className="text-[17px] font-semibold text-quiet">A story in {story.lines.length} lines</p>
            <h1 className="mt-2 text-balance text-[34px] font-extrabold leading-[1.08] sm:text-[44px]">{story.title}</h1>
            <p className="mx-auto mt-3 max-w-md text-pretty text-lg leading-snug text-ink-600 sm:text-xl">{story.setting}</p>
          </div>
          <div className="flex justify-center gap-10 rounded-[24px] bg-field px-4 py-7">
            {story.speakers.map((speaker, index) => (
              <div key={index} className="flex flex-col items-center gap-2">
                <SpeakerAvatar speaker={speaker} index={index as 0 | 1} size="lg" />
                <div className="leading-tight">
                  <p className="text-lg font-bold">{speakerLabel(speaker)}</p>
                  {speaker.romanization && <TargetText text={speaker.name} language={language} showRomanization={false} className="text-base" />}
                </div>
              </div>
            ))}
          </div>
          <div className="mx-auto max-w-md text-pretty text-[17px] leading-snug">
            <p>{policy.hint}</p>
            <p className="mt-1 text-quiet">Then answer {questions.length} questions.</p>
          </div>
          {story.best && (
            <p className="text-base font-bold text-ink-700">
              Your best: {story.best.correct}/{story.best.total}
            </p>
          )}
        </div>
      </LessonShell>
    );
  }

  if (phase === "listen") {
    const ready = audio.heardAll || textOnly;
    return (
      <LessonShell
        language={language}
        exitHref={pathHref}
        exitLabel="Back to your path"
        topBarCenter={<span className="block truncate text-lg font-extrabold">{unitLabel}</span>}
        footer={
          <div className="flex flex-col gap-4 border-t border-line px-[18px] pb-5 pt-4 sm:px-8 sm:pb-8">
            <ListenControls audio={audio} />
            <button
              type="button"
              onClick={() => {
                audio.stop();
                setPhase("questions");
              }}
              className={cn(ready ? brand.cta : brand.ghost, "w-full")}
            >
              {ready ? "Answer the questions" : "Skip to the questions"}
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-5 pb-2">
          <SpeakerStage story={story} audio={audio} />
          {audioNotice}
          {policy.transcript === "revealable" && !revealed && !textOnly && (
            <button
              type="button"
              onClick={reveal}
              className="mx-auto inline-flex h-11 items-center gap-2 rounded-full bg-lilac-100 px-5 text-base font-bold hover:bg-lilac-200"
            >
              <Eye aria-hidden className="h-5 w-5" />
              Show transcript
            </button>
          )}
          {policy.transcript === "after_questions" && !textOnly && <p className="text-center text-pretty text-base leading-snug text-quiet">The transcript appears after the questions. Replay any line as often as you like.</p>}
          {dialogue()}
        </div>
      </LessonShell>
    );
  }

  // Questions (and finishing).
  const evidenceLines = answer ? answer.evidence.map((index) => story.lines[index]).filter(Boolean) : [];
  const correctOption = answer ? question?.options.find((option) => option.id === answer.correctOptionId) : undefined;
  const optionState = (optionId: string): OptionState => {
    if (!answer) return submitting === optionId ? "selected" : "idle";
    if (optionId === answer.correctOptionId) return "correct";
    if (optionId === answer.optionId) return "wrong";
    return "dimmed";
  };

  return (
    <LessonShell
      language={language}
      exitHref={pathHref}
      exitLabel="Back to your path"
      progress={answeredCount / Math.max(1, questions.length)}
      progressLabel="Questions answered"
      footer={
        answer ? (
          <FeedbackBanner
            status={answer.correct ? "correct" : "incorrect"}
            title={answer.correct ? "Right!" : "Not quite"}
            correctAnswer={correctOption ? <TargetText text={correctOption.text} language={question?.language === "target" ? language : "en"} showRomanization={false} /> : undefined}
            continueLabel={phase === "finishing" ? "Saving…" : questionIndex + 1 < questions.length ? "Next question" : "See results"}
            onContinue={() => {
              if (phase !== "finishing") next();
            }}
            message={
              <div className="space-y-2">
                {question?.promptTranslation && <p>“{question.promptTranslation}”</p>}
                <p className="font-semibold">{evidenceLines.length > 1 ? "The answer is in these lines:" : "The answer is in this line:"}</p>
                <div className="max-h-[40dvh] space-y-2 overflow-y-auto">
                {evidenceLines.map((line) => (
                  <div key={line.index} className="flex items-start gap-2 rounded-2xl bg-white/70 p-3 text-ink-900">
                    <button
                      type="button"
                      onClick={() => audio.playLine(line.index)}
                      aria-label={`Play line ${line.index + 1}`}
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white"
                    >
                      {audio.activeIndex === line.index && audio.status === "loading" ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : <Play aria-hidden className="h-4 w-4" />}
                    </button>
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold text-ink-600">
                        {speakerLabel(story.speakers[line.speaker])} · line {line.index + 1}
                      </p>
                      <TargetText text={line.text} language={language} romanization={line.romanization} align="start" className="text-lg font-bold leading-snug" romanizationClassName="text-ink-600" />
                      <p className="text-base leading-snug">{line.translation}</p>
                    </div>
                  </div>
                ))}
                </div>
                {error && <p className="font-semibold text-coral-800">{error}</p>}
              </div>
            }
          />
        ) : undefined
      }
    >
      {question && (
        <div className="flex flex-col gap-5 pb-2">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[17px] font-semibold text-quiet">
              Question {questionIndex + 1} of {questions.length}
            </p>
            <button
              type="button"
              onClick={() => setLinesOpen(!linesOpen)}
              aria-expanded={linesOpen}
              className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-lilac-100 px-4 text-base font-bold hover:bg-lilac-200"
            >
              <Headphones aria-hidden className="h-5 w-5" />
              {linesOpen ? "Hide the conversation" : "Listen again"}
            </button>
          </div>
          <h2 className="text-balance text-[27px] font-extrabold leading-[1.15] sm:text-[36px]">
            {question.language === "target" ? <TargetText text={question.prompt} language={language} align="start" className="text-[27px] font-extrabold leading-[1.15] sm:text-[36px]" /> : question.prompt}
          </h2>
          <div className="flex flex-col gap-3" role="group" aria-label="Answers">
            {question.options.map((option, index) => (
              <OptionButton key={option.id} state={optionState(option.id)} onClick={() => void choose(option.id)} disabled={Boolean(answer) || Boolean(submitting)} hotkey={index + 1}>
                {question.language === "target" ? (
                  <span className="flex flex-col">
                    <TargetText text={option.text} language={language} align="start" showRomanization={false} />
                    {answer && option.translation && <span className="text-base font-medium opacity-80">{option.translation}</span>}
                  </span>
                ) : (
                  option.text
                )}
              </OptionButton>
            ))}
          </div>
          {submitting && <Loader2 aria-label="Checking" className="mx-auto h-6 w-6 animate-spin text-ink-500" />}
          {/* Below the answers, so the question stays at the top of a phone screen. */}
          {linesOpen && (
            <div className="flex flex-col gap-3 rounded-[22px] bg-lilac-50 p-4">
              <ListenControls audio={audio} compact />
              {audioNotice}
              {dialogue(answer ? evidence : undefined)}
            </div>
          )}
          {error && !answer && (
            <p role="alert" className="rounded-2xl bg-coral-200 px-4 py-2.5 text-base font-semibold leading-snug text-coral-800">
              {error}
            </p>
          )}
        </div>
      )}
    </LessonShell>
  );
}
