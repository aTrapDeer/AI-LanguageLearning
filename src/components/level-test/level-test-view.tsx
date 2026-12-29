"use client";

import { ArrowRight, CalendarClock, CheckCircle2, Clock, Headphones, Keyboard, Loader2, Lock, Mountain, ShieldCheck, Target } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import brand from "@/components/brand/brand.module.css";
import { LessonShell } from "@/components/learn";
import { notifyLearnSummaryChanged } from "@/hooks/use-learn-summary";
import { getSupportedLanguageName } from "@/lib/language-config";
import type { ContentStatus, LevelTestStatus, SittingView, TestAnswer } from "@/lib/level-test/types";
import { getLevelInfo } from "@/lib/levels";
import { cn } from "@/lib/utils";
import { formatTestDate, LevelTestError, levelTestApi } from "./level-test-api";
import { TestItemView } from "./test-item";
import { TestResults } from "./test-results";

const PREPARE_ATTEMPTS = 6;
const PREPARE_PAUSE_MS = 3000;

type Screen = { kind: "loading" } | { kind: "status"; status: LevelTestStatus } | { kind: "sitting"; view: SittingView } | { kind: "error"; message: string };

function unavailableMessage(reason: Extract<ContentStatus, { status: "unavailable" }>["reason"]): string {
  if (reason === "quota") return "You've reached today's limit for preparing new material. Try again tomorrow.";
  if (reason === "no_model") return "This level's test can't be prepared right now.";
  return "We couldn't prepare this level's test just now. Please try again in a few minutes.";
}

function Rule({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3.5">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-lilac-200 text-ink-500">{icon}</span>
      <span className="pt-1.5 text-pretty text-[17px] leading-snug">{children}</span>
    </li>
  );
}

function PrimaryButton({ onClick, disabled, busy, children }: { onClick: () => void; disabled?: boolean; busy?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      className={cn(brand.cta, "w-full")}
    >
      {busy && <Loader2 aria-hidden className="animate-spin" />}
      {children}
    </button>
  );
}

function Footer({ children }: { children: ReactNode }) {
  return <div className="space-y-3 px-[18px] pb-5 pt-3 sm:px-8 sm:pb-8">{children}</div>;
}

/** Intro, waiting and unavailable states: the rules up front, and the one action that fits. */
function StatusScreen({
  status,
  pathHref,
  preparing,
  unavailable,
  starting,
  error,
  onStart,
  onRetryPrepare,
}: {
  status: LevelTestStatus;
  pathHref: string;
  preparing: boolean;
  unavailable: string | null;
  starting: boolean;
  error: string | null;
  onStart: () => void;
  onRetryPrepare: () => void;
}) {
  const level = getLevelInfo(status.learnerLevel);
  const passPercent = Math.round(status.passMark * 100);
  const languageName = getSupportedLanguageName(status.language).replace(/ \(.*\)$/, "");
  const ready = status.state === "available" && status.content?.status === "ready" && !preparing;

  let footer: ReactNode = null;
  if (status.state === "available") {
    footer = (
      <Footer>
        {error && (
          <p role="alert" className="rounded-2xl bg-coral-200 px-4 py-2.5 text-base font-semibold leading-snug text-coral-800">
            {error}
          </p>
        )}
        {unavailable ? (
          <PrimaryButton onClick={onRetryPrepare}>Try again</PrimaryButton>
        ) : (
          <PrimaryButton onClick={onStart} disabled={!ready} busy={starting || preparing}>
            {preparing ? "Preparing your test…" : `Start the Level ${level.level} test`}
          </PrimaryButton>
        )}
        <p className="text-center text-[15px] leading-snug text-quiet">Starting uses this week&apos;s test. Preparing it doesn&apos;t.</p>
      </Footer>
    );
  }

  let body: ReactNode;
  if (status.state === "max_level") {
    body = (
      <div className="text-center">
        <Mountain aria-hidden strokeWidth={1.8} className="mx-auto h-16 w-16 text-ink-500" />
        <h1 className="mt-4 text-balance text-[34px] font-extrabold leading-[1.1]">You&apos;re at the top</h1>
        <p className="mt-3 text-pretty text-[17px] leading-snug text-quiet sm:text-lg">Level 10 is the highest level, so there&apos;s nothing to test into. Keep going with your path and missions.</p>
      </div>
    );
  } else if (status.state === "no_progress") {
    body = (
      <div className="text-center">
        <h1 className="text-balance text-[34px] font-extrabold leading-[1.1]">Add {languageName} first</h1>
        <p className="mt-3 text-pretty text-[17px] leading-snug text-quiet sm:text-lg">Set up {languageName} on your account, then you can test your level.</p>
      </div>
    );
  } else if (status.state === "cooldown") {
    body = (
      <div className="text-center">
        <CalendarClock aria-hidden className="mx-auto h-14 w-14 text-ink-500" />
        <h1 className="mt-4 text-balance text-[34px] font-extrabold leading-[1.1]">Next test: {formatTestDate(status.nextAvailableAt)}</h1>
        <p className="mt-3 text-pretty text-[17px] leading-snug text-quiet sm:text-lg">The level test can be taken once a week per language, so a result always means something.</p>
        {status.last && (
          <p className="mt-5 text-balance rounded-2xl bg-lilac-100 px-4 py-3 text-[17px] leading-snug">
            Last time you{" "}
            {status.last.finalLevel > status.last.startLevel
              ? `moved from Level ${status.last.startLevel} to Level ${status.last.finalLevel}`
              : `stayed at Level ${status.last.startLevel}`}
            .
          </p>
        )}
      </div>
    );
  } else {
    body = (
      <div>
        <p className="text-[17px] font-semibold text-quiet">{languageName}, {level.cefr}</p>
        <h1 className="mt-1 text-balance text-[34px] font-extrabold leading-[1.08] sm:text-[48px]">
          Test out of Level {level.level}
        </h1>
        <p className="mt-3 text-pretty text-[17px] leading-snug text-quiet sm:text-lg">
          Learned more since you were placed? Show it here. Pass and you move up, one level at a time, for as long as you keep passing.
        </p>
        <ul className="mt-6 grid gap-4" aria-label="How the test works">
          <Rule icon={<Target aria-hidden className="h-5 w-5" />}>
            Each level has about 16 questions from across its units. Score <strong>{passPercent}%</strong> or more to pass.
          </Rule>
          <Rule icon={<Keyboard aria-hidden className="h-5 w-5" />}>
            Type words, build sentences, pick meanings, then answer questions about a short conversation.
          </Rule>
          <Rule icon={<Headphones aria-hidden className="h-5 w-5" />}>Some questions are listening: have your sound on.</Rule>
          <Rule icon={<ShieldCheck aria-hidden className="h-5 w-5" />}>
            No right or wrong until the end, no going back. If you don&apos;t know, skip it (it counts as wrong). Guessing won&apos;t get you through.
          </Rule>
          <Rule icon={<Clock aria-hidden className="h-5 w-5" />}>
            About {status.minutesPerStage} minutes per level, 30 minutes at most.
            {status.cooldownDays === 7 ? " One test a week." : status.cooldownDays > 0 ? ` One test every ${status.cooldownDays} days.` : ""}
          </Rule>
          <Rule icon={<Lock aria-hidden className="h-5 w-5" />}>Your level only ever goes up here, never down.</Rule>
        </ul>
        {preparing && (
          <p role="status" className="mt-6 flex items-center gap-3 rounded-2xl bg-lilac-100 px-4 py-3 text-base leading-snug">
            <Loader2 aria-hidden className="h-5 w-5 shrink-0 animate-spin text-ink-500" />
            Preparing your test… This takes a moment the first time anyone tests this level.
          </p>
        )}
        {unavailable && (
          <p role="alert" className="mt-6 rounded-2xl bg-ember-50 px-4 py-2.5 text-base font-semibold leading-snug">
            {unavailable} Your weekly test hasn&apos;t been used.
          </p>
        )}
      </div>
    );
  }

  return (
    <LessonShell language={status.language} exitHref={pathHref} exitLabel="Back to your path" topBarCenter={<span className="text-lg font-extrabold">Level test</span>} footer={footer}>
      <div className="flex flex-1 flex-col justify-center py-2">{body}</div>
    </LessonShell>
  );
}

function minutesLeft(expiresAt: string | undefined, now: number): number | null {
  if (!expiresAt) return null;
  const ms = Date.parse(expiresAt) - now;
  return Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / 60_000)) : null;
}

/** One item at a time: answer or skip, and on to the next. Nothing says right or wrong. */
function Runner({ view, language, pathHref, onView }: { view: SittingView; language: string; pathHref: string; onView: (view: SittingView) => void }) {
  const [draft, setDraft] = useState<TestAnswer | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const item = view.item;
  const stage = view.stage;

  useEffect(() => {
    setDraft(null);
    setError(null);
  }, [item?.id]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const send = useCallback(
    async (answer: TestAnswer) => {
      if (!item || sending) return;
      setSending(true);
      setError(null);
      try {
        onView(await levelTestApi.answer(view.id, item.id, answer));
      } catch (caught) {
        if (caught instanceof LevelTestError && caught.view) onView(caught.view);
        else setError(caught instanceof Error ? caught.message : "Something went wrong.");
      } finally {
        setSending(false);
      }
    },
    [item, onView, sending, view.id]
  );

  // Enter submits a finished answer (the typed-word input included).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Enter" && draft && !sending) {
        event.preventDefault();
        void send(draft);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [draft, send, sending]);

  const left = minutesLeft(stage?.expiresAt, now);
  const expired = left === 0;
  useEffect(() => {
    if (!expired) return;
    levelTestApi.get(view.id).then(onView, () => undefined);
  }, [expired, onView, view.id]);

  if (!item || !stage) return null;

  return (
    <LessonShell
      language={language}
      exitHref={pathHref}
      exitLabel="Leave the test (it stays open until it times out)"
      progress={stage.itemCount ? stage.position / stage.itemCount : 0}
      progressLabel={`Question ${stage.position + 1} of ${stage.itemCount}`}
      topBarEnd={
        <span className="text-base font-bold tabular-nums">
          {stage.position + 1}/{stage.itemCount}
        </span>
      }
      footer={
        <Footer>
          {error && (
            <p role="alert" className="rounded-2xl bg-coral-200 px-4 py-2.5 text-base font-semibold leading-snug text-coral-800">
              {error}
            </p>
          )}
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => void send(null)}
              disabled={sending}
              className={cn(brand.ghost, "shrink-0 !px-4 sm:!px-6")}
            >
              I don&apos;t know
            </button>
            <button
              type="button"
              onClick={() => draft && void send(draft)}
              disabled={!draft || sending}
              data-waiting={!sending || undefined}
              className={cn(brand.cta, "flex-1")}
            >
              {sending ? <Loader2 aria-hidden className="animate-spin" /> : null}
              Next
              {!sending && <ArrowRight aria-hidden />}
            </button>
          </div>
          <p className="text-center text-[15px] text-quiet">{left !== null ? `${left} min left · ` : ""}Answers are checked at the end</p>
        </Footer>
      }
    >
      <div className="flex flex-1 flex-col gap-3">
        <p className="text-center text-base font-semibold text-quiet">
          Level {stage.level}
          {view.itemUnit && item.format !== "story" ? `: ${view.itemUnit.title}` : ""}
        </p>
        <TestItemView
          key={item.id}
          item={item}
          story={view.story}
          sittingId={view.id}
          language={language}
          showRomanization={view.showRomanization}
          onDraft={setDraft}
        />
      </div>
    </LessonShell>
  );
}

/** After a passed stage: the learner is placed already; they choose whether to try the next level. */
function BetweenStages({
  view,
  language,
  pathHref,
  busy,
  message,
  onContinue,
  onFinish,
}: {
  view: SittingView;
  language: string;
  pathHref: string;
  busy: "continue" | "finish" | null;
  message: string | null;
  onContinue: () => void;
  onFinish: () => void;
}) {
  const last = view.finishedStages.at(-1);
  const next = view.next ? getLevelInfo(view.next.level) : null;
  if (!last || !next) return null;
  return (
    <LessonShell
      language={language}
      exitHref={pathHref}
      exitLabel="Back to your path"
      topBarCenter={<span className="text-lg font-extrabold">Level test</span>}
      footer={
        <Footer>
          {message && (
            <p role="status" className="rounded-2xl bg-ember-50 px-4 py-2.5 text-base font-semibold leading-snug">
              {message}
            </p>
          )}
          <PrimaryButton onClick={onContinue} busy={busy === "continue"} disabled={busy !== null}>
            Go on to Level {next.level}
          </PrimaryButton>
          <button
            type="button"
            onClick={onFinish}
            disabled={busy !== null}
            className={cn(brand.ghost, "w-full")}
          >
            {busy === "finish" && <Loader2 aria-hidden className="animate-spin" />}
            Finish here and see my results
          </button>
        </Footer>
      }
    >
      <div className="flex flex-1 flex-col justify-center gap-5 py-4 text-center">
        <CheckCircle2 aria-hidden className="mx-auto h-16 w-16 text-[#1f8a5b]" />
        <div>
          <h1 className="text-balance text-[34px] font-extrabold leading-[1.1]">Level {last.level} passed</h1>
          <p className="mt-3 text-pretty text-xl leading-snug">
            {last.correct} of {last.total} right. You&apos;re now <strong>Level {next.level}</strong> ({next.cefr} {next.label}).
          </p>
        </div>
        <div className="mx-auto max-w-md rounded-[20px] bg-lilac-100 px-5 py-4 text-pretty text-[17px] leading-snug">
          <p>
            Want to see if you can go higher? Level {next.level}&apos;s part works the same way: about 16 questions, {Math.round(view.passMark * 100)}% to pass.
          </p>
          <p className="mt-2 text-quiet">If you stop now you keep Level {next.level}. The offer lapses after 30 minutes.</p>
        </div>
      </div>
    </LessonShell>
  );
}

export function LevelTestView({ language }: { language: string }) {
  const [screen, setScreen] = useState<Screen>({ kind: "loading" });
  const [preparing, setPreparing] = useState(false);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"continue" | "finish" | null>(null);
  const [betweenMessage, setBetweenMessage] = useState<string | null>(null);
  const preparingRef = useRef(false);
  const pathHref = `/learn/journey?lang=${encodeURIComponent(language)}`;

  const showView = useCallback((view: SittingView) => {
    setScreen({ kind: "sitting", view });
    if (view.status === "completed" || view.status === "expired" || view.status === "awaiting_continue") notifyLearnSummaryChanged();
  }, []);

  /** Prepares the learner's current level until it is ready or can't be; never uses the weekly test. */
  const prepare = useCallback(async (): Promise<ContentStatus> => {
    preparingRef.current = true;
    setPreparing(true);
    setUnavailable(null);
    try {
      for (let attempt = 0; attempt < PREPARE_ATTEMPTS; attempt += 1) {
        const result = await levelTestApi.prepare(language);
        if (result.status === "ready") return result;
        if (result.status === "unavailable") {
          setUnavailable(unavailableMessage(result.reason));
          return result;
        }
        await new Promise((resolve) => setTimeout(resolve, PREPARE_PAUSE_MS));
      }
      const message = "Your test is taking longer than usual to prepare. Please try again in a minute.";
      setUnavailable(message);
      return { status: "unavailable", reason: "failed" };
    } catch (caught) {
      setUnavailable(caught instanceof Error ? caught.message : "We couldn't prepare your test.");
      return { status: "unavailable", reason: "failed" };
    } finally {
      preparingRef.current = false;
      setPreparing(false);
    }
  }, [language]);

  const load = useCallback(async () => {
    try {
      const status = await levelTestApi.status(language);
      if (status.state === "in_progress" && status.sittingId) {
        showView(await levelTestApi.get(status.sittingId));
        return;
      }
      setScreen({ kind: "status", status });
      if (status.state === "available" && status.content && status.content.status !== "ready" && !preparingRef.current) {
        const prepared = await prepare();
        if (prepared.status === "ready")
          setScreen({
            kind: "status",
            status: await levelTestApi.status(language),
          });
      }
    } catch (caught) {
      setScreen({
        kind: "error",
        message: caught instanceof Error ? caught.message : "Couldn't load the level test.",
      });
    }
  }, [language, prepare, showView]);

  useEffect(() => {
    void load();
  }, [load]);

  const start = async () => {
    setStarting(true);
    setStartError(null);
    try {
      showView(await levelTestApi.start(language));
    } catch (caught) {
      if (caught instanceof LevelTestError && caught.code === "content_preparing") {
        await load();
      } else if (caught instanceof LevelTestError && caught.code === "cooldown") {
        await load();
      } else {
        setStartError(caught instanceof Error ? caught.message : "The test couldn't be started.");
      }
    } finally {
      setStarting(false);
    }
  };

  const goOn = async (view: SittingView) => {
    setBusy("continue");
    setBetweenMessage(null);
    try {
      // The learner is already placed at the next level, so preparing "their level" prepares that stage.
      const prepared = await prepare();
      if (prepared.status !== "ready") {
        setBetweenMessage(`${unavailableMessage(prepared.status === "unavailable" ? prepared.reason : "failed")} You keep your new level.`);
        return;
      }
      showView(await levelTestApi.continue(view.id));
    } catch (caught) {
      if (caught instanceof LevelTestError && caught.view) showView(caught.view);
      else setBetweenMessage(caught instanceof Error ? caught.message : "The next level couldn't be started.");
    } finally {
      setBusy(null);
    }
  };

  const finish = async (view: SittingView) => {
    setBusy("finish");
    try {
      showView(await levelTestApi.finish(view.id));
    } catch (caught) {
      setBetweenMessage(caught instanceof Error ? caught.message : "Couldn't finish the test.");
    } finally {
      setBusy(null);
    }
  };

  if (screen.kind === "loading") {
    return (
      <LessonShell language={language} exitHref={pathHref} exitLabel="Back to your path" topBarCenter={<span className="text-lg font-extrabold">Level test</span>}>
        <div className="flex flex-1 items-center justify-center" role="status" aria-live="polite">
          <Loader2 aria-hidden className="h-10 w-10 animate-spin text-ink-500" />
          <span className="sr-only">Loading…</span>
        </div>
      </LessonShell>
    );
  }
  if (screen.kind === "error") {
    return (
      <LessonShell language={language} exitHref={pathHref} exitLabel="Back to your path" topBarCenter={<span className="text-lg font-extrabold">Level test</span>}>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center" role="alert">
          <p className="max-w-sm text-balance text-2xl font-extrabold leading-tight">{screen.message}</p>
          <button type="button" onClick={() => void load()} className={brand.cta}>
            Try again
          </button>
        </div>
      </LessonShell>
    );
  }
  if (screen.kind === "status") {
    return (
      <StatusScreen
        status={screen.status}
        pathHref={pathHref}
        preparing={preparing}
        unavailable={unavailable}
        starting={starting}
        error={startError}
        onStart={() => void start()}
        onRetryPrepare={() => void load()}
      />
    );
  }

  const view = screen.view;
  if (view.status === "awaiting_continue") {
    return (
      <BetweenStages
        view={view}
        language={language}
        pathHref={pathHref}
        busy={busy}
        message={betweenMessage}
        onContinue={() => void goOn(view)}
        onFinish={() => void finish(view)}
      />
    );
  }
  if ((view.status === "completed" || view.status === "expired") && view.result) {
    return (
      <LessonShell language={language} exitHref={pathHref} exitLabel="Back to your path" topBarCenter={<span className="text-lg font-extrabold">Level test results</span>}>
        <TestResults result={view.result} language={language} pathHref={pathHref} />
      </LessonShell>
    );
  }
  return <Runner view={view} language={language} pathHref={pathHref} onView={showView} />;
}
