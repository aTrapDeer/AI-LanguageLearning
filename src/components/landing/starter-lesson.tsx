"use client";

import { ArrowRight, Check, RotateCcw, Volume2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import brand from "@/components/brand/brand.module.css";
import { CafeScene } from "@/components/brand/cafe-scene";
import { Flag } from "@/components/brand/flag";
import { TargetText } from "@/components/brand/target-text";
import { getLanguageConfig, plainLanguageName, type SupportedLanguageCode } from "@/lib/language-config";
import { joinStarterParts, STARTER_LESSONS, STARTER_ORDER_STEP, STARTER_WORD_COUNT, type StarterWord } from "@/lib/starter-lesson";
import { cn } from "@/lib/utils";
import styles from "./landing.module.css";
import { currentWord, isRetry, type StarterAction, type StarterState } from "./starter-machine";

const OPTIONS = [
  [2, 0, 1],
  [1, 2, 0],
  [1, 0, 2],
];
const PRAISE = ["That’s right", "You’ve got it", "Exactly"];
const CORRECT_PAUSE_MS = 850;
const MISS_PAUSE_MS = 1850;

function languageLabel(language: SupportedLanguageCode): string {
  return plainLanguageName(getLanguageConfig(language)?.name ?? "");
}

export interface SpeakerProps {
  language: SupportedLanguageCode;
  index: number;
  playing: string | null;
  onPlay: (language: SupportedLanguageCode, index: number) => void;
}

export function Speaker({ language, index, playing, onPlay }: SpeakerProps) {
  const word = STARTER_LESSONS[language].words[index];
  return (
    <button
      type="button"
      className={brand.speak}
      data-playing={playing === `${language}-${index}` || undefined}
      onClick={() => onPlay(language, index)}
      aria-label={`Hear “${word.meaning}” in ${languageLabel(language)}`}
    >
      <Volume2 aria-hidden />
    </button>
  );
}

/** The reading aid or usage note under a word. */
export function Reading({ language, word }: { language: SupportedLanguageCode; word: StarterWord }) {
  if (word.romanization) {
    return (
      <span className={styles.reading} lang={`${language}-Latn`} dir="ltr">
        {word.romanization}
      </span>
    );
  }
  return word.note ? <span className={styles.reading}>{word.note}</span> : null;
}

/** Long words step down in size instead of breaking. */
export function BigWord({ language, word, id }: { language: SupportedLanguageCode; word: StarterWord; id?: string }) {
  return (
    <strong id={id} className={cn(styles.bigWord, word.text.length > 6 && styles.long)}>
      <TargetText language={language}>{word.text}</TargetText>
      <Reading language={language} word={word} />
    </strong>
  );
}

export function lessonTitle(state: StarterState): string {
  const name = languageLabel(state.language);
  if (state.end === "skipped") return "Your first four words.";
  return state.learned.includes(STARTER_ORDER_STEP) ? `You ordered a coffee in ${name}.` : `Your first words in ${name}.`;
}

export interface StarterLessonProps extends Pick<SpeakerProps, "playing" | "onPlay"> {
  state: StarterState;
  dispatch: (action: StarterAction) => void;
  save: { href: string; label: string; note: string | null };
}

/** The lesson card: one question at a time, then everything learned with the way to keep it. */
export function StarterLesson({ state, dispatch, save, playing, onPlay }: StarterLessonProps) {
  const { language, position, correct, end } = state;
  const exercise = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);
  const lesson = STARTER_LESSONS[language];
  const word = currentWord(state);

  // Moves on by itself after the answer has been seen.
  useEffect(() => {
    if (correct === null) return;
    const timer = window.setTimeout(() => {
      refocus.current = Boolean(exercise.current?.contains(document.activeElement));
      dispatch({ type: "next" });
    }, correct ? CORRECT_PAUSE_MS : MISS_PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [correct, dispatch, position]);

  // Keyboard and screen-reader users stay in the lesson when a question is replaced by the next one.
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    exercise.current?.querySelector<HTMLElement>("[data-first]")?.focus({ preventScroll: true });
  }, [position, end]);

  useEffect(() => {
    if (end || word === undefined || word === STARTER_ORDER_STEP) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      const option = OPTIONS[word][Number(event.key) - 1];
      if (option === undefined || (exercise.current?.getBoundingClientRect().bottom ?? 0) <= 0) return;
      dispatch({ type: "answer", option });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [dispatch, end, word]);

  if (end || word === undefined) {
    return (
      <div ref={exercise}>
        <div className={cn(styles.progress, styles.progressDone)}>
          <span>
            {end === "skipped" ? <Flag language={language} /> : <Check aria-hidden />}
            {end === "skipped" ? languageLabel(language) : "Lesson complete"}
          </span>
          <button type="button" className={brand.textlink} aria-label="Restart lesson" onClick={() => dispatch({ type: "start", language })}>
            <RotateCcw aria-hidden />
            Replay
          </button>
        </div>
        <div className={styles.result}>
          <CafeScene served fill={3} className={styles.resultCafe} />
          <h2 tabIndex={-1} data-first>
            {lessonTitle(state)}
          </h2>
          {lesson.words.map((entry, index) => (
            <div key={index} className={styles.pair}>
              <Speaker language={language} index={index} playing={playing} onPlay={onPlay} />
              <span>
                <b>
                  <TargetText language={language}>{entry.text}</TargetText>
                </b>
                <Reading language={language} word={entry} />
                {lesson.alternative?.of === index && (
                  <>
                    <b>
                      <TargetText language={language}>{lesson.alternative.text}</TargetText>
                    </b>
                    <Reading language={language} word={lesson.alternative} />
                  </>
                )}
              </span>
              <span>{entry.meaning}</span>
            </div>
          ))}
          <Link href={save.href} className={cn(brand.cta, styles.save)}>
            {save.label}
          </Link>
          {save.note && <small className={styles.note}>{save.note}</small>}
        </div>
      </div>
    );
  }

  const retry = isRetry(state);
  const entry = lesson.words[word];
  const isOrder = word === STARTER_ORDER_STEP;
  let prompt = isOrder ? "Tap the words in order" : "What does this mean?";
  if (correct) prompt = isOrder ? "That’s the whole sentence." : PRAISE[word];
  else if (correct === false) {
    prompt = isOrder
      ? retry ? "Here’s the full order." : "Nearly. Let’s try that again."
      : `It’s “${entry.meaning}”. ${retry ? "Keep practising." : "We’ll try again."}`;
  }

  return (
    <div ref={exercise}>
      <div className={styles.progress}>
        <span>{retry ? "Retry" : `${position + 1} of ${STARTER_WORD_COUNT}`}</span>
        <div className={styles.track} aria-hidden>
          {lesson.words.map((_, index) => (
            <i key={index} data-active={index <= position || undefined} />
          ))}
        </div>
      </div>

      <div key={`${language}-${position}`} className={cn(styles.exercise, isOrder && styles.order)}>
        <p role="status" className={styles.prompt} data-result={correct === null ? undefined : correct ? "right" : "wrong"}>
          {prompt}
        </p>
        {isOrder ? (
          <>
            <div className={styles.orderMeaning}>
              <b>{entry.meaning}</b>
              <Speaker language={language} index={word} playing={playing} onPlay={onPlay} />
            </div>
            <div className={styles.slots} aria-live="polite">
              {(correct !== null || state.placed.length > 0) && (
                <b>
                  <TargetText language={language}>
                    {correct === null ? joinStarterParts(language, state.placed.map((part) => lesson.parts[part])) : entry.text}
                  </TargetText>
                </b>
              )}
            </div>
            <div className={styles.tiles} dir={getLanguageConfig(language)?.rtl ? "rtl" : "ltr"}>
              {(lesson.parts.length === 3 ? [2, 0, 1] : [2, 0, 3, 1]).map((part, index) => {
                const used = state.placed.includes(part);
                const missed = correct === false;
                return (
                  <button
                    key={part}
                    type="button"
                    data-first={index === 0 || undefined}
                    aria-disabled={used || correct !== null}
                    data-state={used ? "used" : missed && part === state.picked ? "no" : missed && part === state.placed.length ? "yes" : undefined}
                    className={styles.chip}
                    onClick={() => dispatch({ type: "place", part })}
                  >
                    <TargetText language={language}>{lesson.parts[part]}</TargetText>
                  </button>
                );
              })}
            </div>
            <Reading language={language} word={entry} />
          </>
        ) : (
          <>
            <div className={styles.word}>
              <BigWord language={language} word={entry} id="starter-word" />
              <Speaker language={language} index={word} playing={playing} onPlay={onPlay} />
            </div>
            <div className={styles.choices}>
              {OPTIONS[word].map((option, index) => {
                const result = correct === null ? undefined : option === word ? "yes" : option === state.picked ? "no" : undefined;
                return (
                  <button
                    key={option}
                    type="button"
                    data-first={index === 0 || undefined}
                    aria-describedby="starter-word"
                    aria-disabled={correct !== null}
                    data-state={result}
                    className={styles.choice}
                    onClick={() => dispatch({ type: "answer", option })}
                  >
                    <span className={styles.key} aria-hidden>
                      {index + 1}
                    </span>
                    {lesson.words[option].meaning}
                    {result === "yes" && <Check aria-hidden />}
                    {result === "no" && <X aria-hidden />}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function SkipLesson({ onSkip }: { onSkip: () => void }) {
  return (
    <button type="button" className={cn(brand.textlink, styles.skip)} onClick={onSkip}>
      Skip the lesson
      <ArrowRight aria-hidden />
    </button>
  );
}
