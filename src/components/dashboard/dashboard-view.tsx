"use client";

import { Flame, Trophy } from "lucide-react";
import { useSession } from "next-auth/react";
import brand from "@/components/brand/brand.module.css";
import { useLanguage } from "@/contexts/language-context";
import { useLearnSummary, type LearnerSummary } from "@/hooks/use-learn-summary";
import { plainLanguageName } from "@/lib/language-config";
import { streakMilestone } from "@/lib/review/scoring";
import { cn } from "@/lib/utils";
import { HomeFrame, HomeSkeleton } from "./home-frame";
import styles from "./home.module.css";
import { openLearnerSheet } from "./learner-sheets";
import { HeroCard, TodayLesson } from "./today-lesson";
import { TodayTasks } from "./today-tasks";

function Stats({ summary }: { summary: LearnerSummary }) {
  const { streak, today } = summary;
  const days = streak.current;
  return (
    <div className={styles.stats}>
      <button
        type="button"
        onClick={() => openLearnerSheet("streak")}
        aria-label={days === 0 ? "No streak yet" : `${days}-day streak, ${streak.todayDone ? "today done" : "today still to do"}`}
      >
        <svg viewBox="0 0 32 38" aria-hidden opacity={days > 0 ? 1 : 0.45}>
          <path d="M13 2c2 12-11 14-11 22a14 13 0 0 0 28-1q0-6-6-13 1 6-3 6Q22 7 13 2Z" fill="#f98212" />
          <path fill="#ffda58" d="M15 18c1 6-5 6-5 10 0 7 12 7 12 0q0-4-7-10Z" />
        </svg>
        {days} {days === 1 ? "day" : "days"}
      </button>
      <button type="button" onClick={() => openLearnerSheet("goal")} aria-label={`Daily goal: ${today.xp} of ${today.goal} XP. Change it`}>
        <svg viewBox="0 0 36 36" fill="none" strokeWidth="6" aria-hidden>
          <circle cx="18" cy="18" r="14" stroke="#e2def1" />
          {today.ratio > 0 && (
            <circle
              cx="18"
              cy="18"
              r="14"
              pathLength="100"
              stroke={today.goalReached ? "#17866d" : "#6754c0"}
              strokeLinecap="round"
              transform="rotate(-90 18 18)"
              strokeDasharray={`${Math.min(1, today.ratio) * 100} 100`}
              className={styles.ring}
            />
          )}
        </svg>
        {today.xp}/{today.goal} XP
      </button>
    </div>
  );
}

/** One line when today brought a streak milestone or the daily goal. */
function Cheer({ summary }: { summary: LearnerSummary }) {
  const milestone = summary.streak.todayDone ? streakMilestone(summary.streak.current) : null;
  if (!milestone && !summary.today.goalReached) return null;
  return (
    <p role="status" className={styles.cheer}>
      {milestone ? <Flame aria-hidden className="fill-ember-500 text-ember-500" /> : <Trophy aria-hidden className="text-ink-500" />}
      {milestone ? `${milestone} days in a row. Well done.` : "Daily goal done. Nice work."}
    </p>
  );
}

/** The learner's home: one lesson to start, and two small things to keep up. */
export function DashboardView() {
  const { data: session } = useSession();
  const { selectedLanguage } = useLanguage();
  const language = selectedLanguage?.code ?? null;
  const { summary, error, refresh } = useLearnSummary(language, { enabled: Boolean(language), refreshOnFocus: true });
  const firstName = session?.user?.name?.trim().split(/\s+/)[0];
  const greeting = firstName ? `Hi, ${firstName}` : "Hi there";
  const isNewLearner = Boolean(summary && summary.totalXp === 0 && summary.levelProgress.completed === 0 && summary.streak.longest === 0);

  return (
    <HomeFrame language={language}>
      <div className={cn(styles.between, styles.greeting)}>
        <h1 className={cn(greeting.length > 11 && styles.long)}>{greeting}</h1>
        {summary?.hasProgress && <Stats summary={summary} />}
      </div>

      {error && !summary && (
        <div role="alert" className="rounded-3xl bg-[#ffe3da] p-6 text-center text-[17px] font-semibold text-[#8e2d1a]">
          <p>We couldn&apos;t load your progress.</p>
          <button type="button" onClick={() => void refresh()} className={cn(brand.cta, "mt-4")}>
            Try again
          </button>
        </div>
      )}

      {!summary && !error && <HomeSkeleton heading={false} />}

      {summary && !summary.hasProgress && (
        <HeroCard
          eyebrow={<p className={styles.unitPlain}>New language</p>}
          title={`Start ${plainLanguageName(summary.languageName)}`}
          text="Tell us how much you know and we'll find the right first lesson. Your other languages keep their progress."
          scene="travel"
          action={{ href: `/account-setup?mode=add-language&lang=${encodeURIComponent(summary.language)}&redirect=/dashboard`, label: "Choose your level" }}
        />
      )}

      {summary?.hasProgress && (
        <>
          <Cheer summary={summary} />
          <TodayLesson summary={summary} isNewLearner={isNewLearner} />
          <TodayTasks summary={summary} isNewLearner={isNewLearner} />
        </>
      )}
    </HomeFrame>
  );
}
