"use client";

import { useSession } from "next-auth/react";
import Link from "next/link";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import brand from "@/components/brand/brand.module.css";
import { BrandBar } from "@/components/brand/brand-bar";
import { CafeScene } from "@/components/brand/cafe-scene";
import { Flag } from "@/components/brand/flag";
import { TargetText } from "@/components/brand/target-text";
import { LogoMark } from "@/components/ui/logo-mark";
import { getLanguageConfig, plainLanguageName, type SupportedLanguageCode } from "@/lib/language-config";
import { STARTER_LANGUAGES, STARTER_LESSONS, STARTER_ORDER_STEP, starterSetupPath } from "@/lib/starter-lesson";
import { cn } from "@/lib/utils";
import styles from "./landing.module.css";
import { SiteFooter } from "./site-footer";
import { BigWord, lessonTitle, Reading, SkipLesson, Speaker, StarterLesson } from "./starter-lesson";
import { startLesson, starterReducer } from "./starter-machine";
import { useStarterAudio } from "./use-starter-audio";

const FREE_NOTE = "Free to start. No card needed.";

/** `*word*` in a correction marks target-language text. */
function Marked({ language, text }: { language: SupportedLanguageCode; text: string }) {
  return text.split("*").map((part, index) => (index % 2 === 1 ? <TargetText key={index} language={language}>{part}</TargetText> : part));
}

/** The landing page is the first lesson: pick a language, order a coffee in it, then sign up to keep the words. */
export function LandingPage() {
  const { status } = useSession();
  const [state, dispatch] = useReducer(starterReducer, "de", startLesson);
  /** Only a language someone actually chose or practised follows them into sign-up. */
  const [chosen, setChosen] = useState(false);
  const [showMeaning, setShowMeaning] = useState(false);
  const [dock, setDock] = useState(false);
  const { playing, play, stop } = useStarterAudio();
  const board = useRef<HTMLDivElement>(null);
  const finish = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLElement>(null);
  const { language, learned, end } = state;
  const lesson = STARTER_LESSONS[language];
  const reviewIndex = learned.find((index) => index !== STARTER_ORDER_STEP) ?? 0;

  const signedIn = status === "authenticated";
  const words = [...learned].sort((a, b) => a - b);
  const setupPath = chosen || words.length > 0 ? starterSetupPath({ language, words }) : null;
  const save = signedIn
    ? { href: words.length > 0 && setupPath ? setupPath : "/dashboard", label: words.length > 0 ? "Save my words" : "Go to your lessons", note: null }
    : {
        href: setupPath ? `/register?callbackUrl=${encodeURIComponent(setupPath)}` : "/register",
        label: words.length > 0 ? "Save my words and keep going" : "Start learning",
        note: FREE_NOTE,
      };

  const start = useCallback(
    (next: SupportedLanguageCode) => {
      stop();
      setShowMeaning(false);
      dispatch({ type: "start", language: next });
    },
    [stop]
  );

  // Phones colour the status bar to match the top of the page, which changes with the language.
  useEffect(() => {
    const color = field.current && getComputedStyle(field.current).getPropertyValue("--field").trim();
    if (color) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", color);
  }, [language]);

  // On phones the button follows along once the lesson has scrolled away, and leaves when the last one shows.
  useEffect(() => {
    const update = () => {
      const lessonBottom = board.current?.getBoundingClientRect().bottom ?? 0;
      const finishTop = finish.current?.getBoundingClientRect().top ?? 0;
      setDock(lessonBottom < window.innerHeight * 0.18 && finishTop > window.innerHeight - 48);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  // The result is taller than a question: bring its top back into view when it opens.
  useEffect(() => {
    const box = end ? board.current?.getBoundingClientRect() : null;
    if (box && (box.top < 0 || box.bottom > window.innerHeight)) board.current?.scrollIntoView({ block: "start" });
  }, [end]);

  return (
    <div className={cn(brand.page, styles.page)} data-field={language}>
      <section className={brand.field} ref={field}>
        <header>
          <BrandBar>
            <Link href={signedIn ? "/dashboard" : "/login"} className={brand.textlink}>
              {signedIn ? "Your lessons" : "Sign in"}
            </Link>
          </BrandBar>
        </header>

        <div className={cn(brand.wrap, styles.stage)} data-complete={end ? "" : undefined}>
          <div className={styles.intro}>
            {end ? (
              <p className={styles.headline}>{lessonTitle(state)}</p>
            ) : (
              <h1 className={styles.headline}>
                Start with <span>hello.</span>
              </h1>
            )}
            {!end && (
              <p className={styles.lead}>
                Learn a language with Flucent.
                <br />
                Six to choose from, free to start.
              </p>
            )}
            <CafeScene fill={learned.length} served={Boolean(end)} pours={end ? 0 : learned.length} className={styles.cafe} />
          </div>

          <div className={styles.choose} role="group" aria-label="Choose a language">
            {STARTER_LANGUAGES.map((code) => (
              <button
                key={code}
                type="button"
                className={styles.pick}
                aria-pressed={code === language}
                onClick={(event) => {
                  setChosen(true);
                  if (code !== language) start(code);
                  event.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
                }}
              >
                <Flag language={code} className={styles.pickFlag} />
                {plainLanguageName(getLanguageConfig(code)?.name ?? "")}
              </button>
            ))}
          </div>

          <div className={styles.game}>
            <div className={styles.board} ref={board}>
              <StarterLesson state={state} dispatch={dispatch} save={save} playing={playing} onPlay={play} />
            </div>
            {!end && <SkipLesson onSkip={() => dispatch({ type: "skip" })} />}
          </div>
        </div>
      </section>

      <section className={cn(brand.wrap, styles.more)}>
        <h2>Remember it. Use it.</h2>
        <div className={styles.pieces}>
          <article className={styles.deck}>
            <h3>
              Review <span>Due today</span>
            </h3>
            <div className={styles.example}>
              <BigWord language={language} word={lesson.words[reviewIndex]} />
              <Speaker language={language} index={reviewIndex} playing={playing} onPlay={play} />
            </div>
            <button type="button" className={cn(brand.textlink, styles.reveal)} aria-expanded={showMeaning} onClick={() => setShowMeaning((value) => !value)}>
              {showMeaning ? "Hide meaning" : "Show meaning"}
            </button>
            {showMeaning && <p className={styles.translation}>{lesson.words[reviewIndex].meaning}</p>}
          </article>
          <article className={styles.chat}>
            <h3>
              <LogoMark />
              Flucent Tutor
            </h3>
            <p className={styles.sent}>
              You wrote{" "}
              <b>
                <TargetText language={language}>{lesson.correction.attempt}</TargetText>
              </b>
            </p>
            <div className={styles.bubble}>
              <p>
                It should be{" "}
                <b>
                  <TargetText language={language}>{lesson.correction.fixed}</TargetText>
                </b>
              </p>
              <p>
                <Marked language={language} text={lesson.correction.reason} />
              </p>
            </div>
          </article>
        </div>
      </section>

      <section className={cn(brand.field, styles.finish)}>
        <div className={cn(brand.wrap, styles.finishRow)}>
          <div>
            <div className={styles.example}>
              <strong>
                <TargetText language={language}>{lesson.words[STARTER_ORDER_STEP].text}</TargetText>
                <Reading language={language} word={lesson.words[STARTER_ORDER_STEP]} />
              </strong>
              <Speaker language={language} index={STARTER_ORDER_STEP} playing={playing} onPlay={play} />
            </div>
            <p>{lesson.words[STARTER_ORDER_STEP].meaning}</p>
          </div>
          <div className={styles.finishAction} ref={finish}>
            <Link href={save.href} className={cn(brand.cta, styles.save)}>
              {save.label}
            </Link>
            {save.note && <small className={styles.note}>{save.note}</small>}
          </div>
        </div>
      </section>

      <SiteFooter signedIn={signedIn} />

      {dock && (
        <div className={styles.dock}>
          <Link href={save.href} className={cn(brand.cta, styles.save)}>
            {save.label}
          </Link>
        </div>
      )}
    </div>
  );
}
