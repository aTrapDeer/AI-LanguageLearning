import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { CardsSpot, DumbbellSpot } from "@/components/brand/spots";
import type { LearnerSummary } from "@/hooks/use-learn-summary";
import { workoutHref } from "@/lib/practice/links";
import { WORKOUT_WORDS } from "@/lib/practice/plan";
import { cn } from "@/lib/utils";
import styles from "./home.module.css";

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
        spot={<CardsSpot className={styles.spot} />}
        title={due > 0 ? `Review ${due} ${due === 1 ? "word" : "words"}` : "Reviews done"}
        detail={due > 0 ? "Due today" : deck > 0 ? `${deck} ${deck === 1 ? "word" : "words"} coming back later` : "Nothing due yet"}
        done={due === 0}
      />
      {/* A new learner's few words are all "weak": reviewing them once is enough. */}
      {!isNewLearner && (
        <Task
          href={weak > 0 ? workoutHref(summary.language) : `/practice?lang=${lang}`}
          spot={<DumbbellSpot className={styles.spot} />}
          title={weak > 0 ? `Practise ${weak} weak ${weak === 1 ? "word" : "words"}` : "No weak words"}
          detail={weak > 0 ? "About 5 minutes" : `${summary.knowledge.known} ${summary.knowledge.known === 1 ? "word" : "words"} you know`}
          done={weak === 0}
        />
      )}
    </section>
  );
}
