"use client";

import { ChevronRight, Loader2, PlusCircle, Target } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import brand from "@/components/brand/brand.module.css";
import { DumbbellSpot } from "@/components/brand/spots";
import { workoutHref } from "@/lib/practice/links";
import { formatDueIn } from "@/lib/review/intervals";
import { SESSION_MAX_CARDS } from "@/lib/review/plan";
import type { ReviewStatusResponse } from "@/lib/review/types";
import { sceneUrl, type SceneName } from "@/lib/unit-scenes";
import { cn } from "@/lib/utils";

export interface ReviewLobbyProps {
  language: string;
  languageName: string;
  status: ReviewStatusResponse | null;
  error: string | null;
  starting: "due" | "new" | null;
  /** Message from the last start attempt (e.g. generation failed). */
  notice: string | null;
  onStart: (mode: "due" | "new") => void;
  onAddWords: () => void;
}

/** The one big card of the review page, like today's lesson on the home page. */
function Hero({ title, text, scene, children }: { title: string; text: ReactNode; scene: SceneName; children: ReactNode }) {
  return (
    <section className="rounded-[24px] bg-field px-[18px] pb-6 pt-6 text-center sm:grid sm:grid-cols-[1.15fr_1fr] sm:items-center sm:gap-6 sm:rounded-[30px] sm:p-10 sm:text-left">
      <div>
        <h2 className="text-balance text-[34px] font-extrabold leading-[1.05] sm:text-[48px]">{title}</h2>
        <p className="mx-auto mt-2.5 max-w-[34ch] text-pretty text-[17px] leading-snug sm:mx-0 sm:mt-4 sm:text-[19px]">{text}</p>
      </div>
      <Image src={sceneUrl(scene)} alt="" width={586} height={344} unoptimized className="mx-auto my-5 h-auto w-[72%] max-w-[250px] sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:my-0 sm:w-full sm:max-w-none" />
      <div className="grid gap-3 sm:justify-items-start">{children}</div>
    </section>
  );
}

function StartButton({ children, onClick, busy, disabled }: { children: ReactNode; onClick: () => void; busy?: boolean; disabled?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled || busy} className={cn(brand.cta, "w-full sm:w-auto sm:min-w-[220px]")}>
      {busy && <Loader2 aria-hidden className="animate-spin" />}
      {children}
    </button>
  );
}

const ROW = "group flex min-h-[76px] w-full items-center gap-4 border-b border-line py-3 text-left hover:text-ink-500";

function RowBody({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <>
      <span className="flex w-12 shrink-0 justify-center">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-extrabold leading-tight sm:text-xl">{title}</span>
        <span className="mt-0.5 block text-pretty text-base leading-snug text-quiet">{text}</span>
      </span>
      <ChevronRight aria-hidden className="h-6 w-6 shrink-0" />
    </>
  );
}

const ICON = "h-7 w-7 text-ink-500";

/** The ways into practice from the review page. */
function PracticeLinks({ language, onAddWords }: { language: string; onAddWords: () => void }) {
  return (
    <section className="mt-9 sm:mt-12" aria-labelledby="more-practice">
      <h2 id="more-practice" className="border-b border-line pb-2.5 text-[26px] font-extrabold leading-tight sm:text-[32px]">
        More practice
      </h2>
      <Link href={workoutHref(language)} className={ROW}>
        <RowBody icon={<DumbbellSpot className="h-auto w-12" />} title="Word workout" text="Your weakest words, until you can type them" />
      </Link>
      <Link href={`/practice?lang=${encodeURIComponent(language)}`} className={ROW}>
        <RowBody icon={<Target aria-hidden className={ICON} />} title="Smart practice" text="Fresh sentences for words you keep missing" />
      </Link>
      <button type="button" onClick={onAddWords} className={ROW}>
        <RowBody icon={<PlusCircle aria-hidden className={ICON} />} title="Add your own word" text="Any word you want to remember" />
      </button>
    </section>
  );
}

export function ReviewLobby({ language, languageName, status, error, starting, notice, onStart, onAddWords }: ReviewLobbyProps) {
  const lang = encodeURIComponent(language);

  if (error && !status) {
    return (
      <div className="py-10 text-center" role="alert">
        <p className="text-xl font-bold">We couldn&apos;t load your review deck.</p>
        <p className="mt-1 text-base text-quiet">{error}</p>
      </div>
    );
  }

  if (!status) {
    return <div className="h-[340px] rounded-[24px] bg-paper-deep motion-safe:animate-pulse sm:rounded-[30px]" aria-busy="true" aria-label="Loading your deck" />;
  }

  const noticeBanner = notice ? (
    <p role="status" className="mb-4 rounded-2xl bg-lilac-200 px-4 py-2.5 text-base font-bold">
      {notice}
    </p>
  ) : null;

  if (status.deckSize === 0) {
    return (
      <>
        {noticeBanner}
        <Hero title="No words yet" text={`Words from your ${languageName} lessons land here, and come back just before you'd forget them.`} scene="books">
          <Link href={`/learn/journey?lang=${lang}`} className={cn(brand.cta, "w-full sm:w-auto sm:min-w-[220px]")}>
            Start a lesson
          </Link>
          {status.canAddNewWords && (
            <button type="button" onClick={() => onStart("new")} disabled={starting !== null} className={brand.textlink}>
              {starting === "new" && <Loader2 aria-hidden className="animate-spin" />}
              {starting === "new" ? "Writing your starter words…" : "Or get 10 starter words"}
            </button>
          )}
        </Hero>
        <PracticeLinks language={language} onAddWords={onAddWords} />
      </>
    );
  }

  if (status.dueCount === 0) {
    const nextDue = formatDueIn(status.nextDueAt, new Date());
    return (
      <>
        {noticeBanner}
        <Hero title="All caught up" text={nextDue ? `Your next words are due ${nextDue}. Good moment to learn something new.` : "Nothing is due right now. Good moment to learn something new."} scene="cafe">
          <Link href={`/learn/journey?lang=${lang}`} className={cn(brand.cta, "w-full sm:w-auto sm:min-w-[220px]")}>
            Continue your path
          </Link>
          {status.canAddNewWords && (
            <button type="button" onClick={() => onStart("new")} disabled={starting !== null} className={brand.textlink}>
              {starting === "new" && <Loader2 aria-hidden className="animate-spin" />}
              {starting === "new" ? "Writing new words…" : "Learn 10 new words"}
            </button>
          )}
        </Hero>
        <PracticeLinks language={language} onAddWords={onAddWords} />
      </>
    );
  }

  const sessionSize = Math.min(status.dueCount, SESSION_MAX_CARDS);
  const minutes = Math.max(1, Math.round((sessionSize * 8) / 60));

  return (
    <>
      {noticeBanner}
      <Hero
        title={`${status.dueCount} ${status.dueCount === 1 ? "word" : "words"} to review`}
        text={
          <>
            {status.dueCount > SESSION_MAX_CARDS ? `We'll start with the ${sessionSize} that are most overdue. ` : ""}
            About {minutes} {minutes === 1 ? "minute" : "minutes"}.
          </>
        }
        scene="books"
      >
        <StartButton onClick={() => onStart("due")} busy={starting === "due"} disabled={starting !== null}>
          {starting === "due" ? "Shuffling your cards…" : "Start review"}
        </StartButton>
      </Hero>
      <PracticeLinks language={language} onAddWords={onAddWords} />
    </>
  );
}
