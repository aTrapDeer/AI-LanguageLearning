import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { LearnerSummary } from "@/hooks/use-learn-summary";
import { workoutHref } from "@/lib/practice/links";
import { WORKOUT_WORDS } from "@/lib/practice/plan";
import { cn } from "@/lib/utils";
import styles from "./home.module.css";

function CardsSpot() {
  return (
    <svg className={styles.spot} viewBox="0 0 68 60" aria-hidden>
      <rect x="14" y="3" width="40" height="29" rx="6" fill="#beb0ff" />
      <rect x="8" y="11" width="52" height="30" rx="7" fill="#8f7ede" />
      <rect x="3" y="20" width="62" height="36" rx="8" fill="#5f50ad" />
      <path stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" fill="none" d="m25 38 6 6 12-13" />
    </svg>
  );
}

function DumbbellSpot() {
  return (
    <svg className={styles.spot} viewBox="0 0 68 60" strokeLinecap="round" strokeWidth="3" aria-hidden>
      <g transform="rotate(-24 34 30)">
        <rect x="3" y="25" width="62" height="10" rx="3" fill="#5f50ad" />
        <rect x="7" y="17" width="10" height="26" rx="4" fill="#d7541e" />
        <rect x="51" y="17" width="10" height="26" rx="4" fill="#d7541e" />
        <rect x="14" y="11" width="11" height="38" rx="4" fill="#ff8b24" />
        <rect x="43" y="11" width="11" height="38" rx="4" fill="#ff8b24" />
        <path d="M19 17v5m29-5v5" stroke="#fff4d8" />
      </g>
    </svg>
  );
}

function Task({ href, spot, title, detail, done }: { href: string; spot: ReactNode; title: string; detail: string; done: boolean }) {
  return (
    <Link href={href} className={cn(styles.task, done && styles.done)}>
      {spot}
      <span className={styles.copy}>
        <strong>{title}</strong>
        <span>{detail}</span>
      </span>
      <span className={styles.status}>
        {done ? <Check aria-hidden /> : <ArrowRight aria-hidden />}
        {done && <span className="sr-only">Done</span>}
      </span>
    </Link>
  );
}

/** The two small things worth doing besides today's lesson: cards that are due, and words that are slipping. */
export function TodayTasks({ summary, isNewLearner }: { summary: LearnerSummary; isNewLearner: boolean }) {
  const due = summary.review.dueCount;
  const weak = Math.min(summary.knowledge.needsWork, WORKOUT_WORDS);
  const lang = encodeURIComponent(summary.language);
  const deck = summary.vocabulary.total;
  // Before the first word there is nothing to review or practise, so the lesson stands alone.
  if (summary.knowledge.total === 0 || (isNewLearner && due === 0)) return null;

  const done = Number(due === 0) + Number(weak === 0);
  return (
    <section className={styles.tasks} aria-labelledby="tasks-title">
      <div className={cn(styles.between, styles.tasksHead)}>
        <h2 id="tasks-title">Also today</h2>
        {!isNewLearner && <span className={styles.count}>{done} of 2 done</span>}
      </div>
      <Task
        href={due > 0 ? `/flashcards?lang=${lang}` : `/flashcards?lang=${lang}&tab=words`}
        spot={<CardsSpot />}
        title={due > 0 ? `Review ${due} ${due === 1 ? "word" : "words"}` : "Reviews done"}
        detail={due > 0 ? "Due today" : deck > 0 ? `${deck} ${deck === 1 ? "word" : "words"} coming back later` : "Nothing due yet"}
        done={due === 0}
      />
      {/* A new learner's few words are all "weak": reviewing them once is enough. */}
      {!isNewLearner && (
        <Task
          href={weak > 0 ? workoutHref(summary.language) : `/practice?lang=${lang}`}
          spot={<DumbbellSpot />}
          title={weak > 0 ? `Practise ${weak} weak ${weak === 1 ? "word" : "words"}` : "No weak words"}
          detail={weak > 0 ? "About 5 minutes" : `${summary.knowledge.known} ${summary.knowledge.known === 1 ? "word" : "words"} you know`}
          done={weak === 0}
        />
      )}
    </section>
  );
}
