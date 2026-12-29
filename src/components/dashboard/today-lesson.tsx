"use client";

import { ArrowRight, ChevronRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import brand from "@/components/brand/brand.module.css";
import type { LearnerSummary } from "@/hooks/use-learn-summary";
import { usePrepareLesson } from "@/hooks/use-prepare-lesson";
import { sceneForUnit, sceneUrl, type SceneName } from "@/lib/unit-scenes";
import { cn } from "@/lib/utils";
import styles from "./home.module.css";
import { openLearnerSheet } from "./learner-sheets";

interface HeroCardProps {
  eyebrow: ReactNode;
  title: string;
  text: string;
  scene: SceneName;
  action: { href: string; label: string };
  children?: ReactNode;
}

/** The one big card on the home page. On phones its button follows along once it has scrolled away. */
export function HeroCard({ eyebrow, title, text, scene, action, children }: HeroCardProps) {
  const start = useRef<HTMLAnchorElement>(null);
  const [dock, setDock] = useState(false);

  useEffect(() => {
    const button = start.current;
    if (!button) return;
    const observer = new IntersectionObserver(([entry]) => setDock(!entry.isIntersecting && entry.boundingClientRect.bottom < 80), { rootMargin: "-60px 0px 0px" });
    observer.observe(button);
    return () => observer.disconnect();
  }, []);

  return (
    <section className={cn(brand.field, styles.today)} aria-labelledby="today-title">
      <div className={styles.info}>
        {eyebrow}
        <h2 id="today-title" className={cn(title.length > 18 && styles.long)}>
          {title}
        </h2>
        <p className={styles.goal}>{text}</p>
      </div>
      <Image src={sceneUrl(scene)} alt="" width={540} height={350} priority unoptimized className={styles.scene} />
      <div className={styles.actions}>
        <Link ref={start} href={action.href} className={cn(brand.cta, styles.start)}>
          {action.label}
          <ArrowRight aria-hidden />
        </Link>
        {children}
      </div>
      {dock && (
        <div className={styles.dock}>
          <Link href={action.href} className={cn(brand.cta, styles.start)} tabIndex={-1} aria-hidden>
            {action.label}
          </Link>
        </div>
      )}
    </section>
  );
}

/** Today's lesson, or what comes after the last one of a level. */
export function TodayLesson({ summary, isNewLearner }: { summary: LearnerSummary; isNewLearner: boolean }) {
  const lang = encodeURIComponent(summary.language);
  const pathHref = `/learn/journey?lang=${lang}`;
  const unit = summary.nextUnit;
  usePrepareLesson(summary.language, unit?.id);

  const eyebrow = (
    <Link href={pathHref} className={cn(brand.textlink, styles.unit)}>
      {unit ? `Unit ${unit.order}` : `Level ${summary.level}`} <span aria-hidden>·</span> {summary.cefr} {summary.levelLabel}
      <ChevronRight aria-hidden />
    </Link>
  );

  if (!unit) {
    return (
      <HeroCard
        eyebrow={eyebrow}
        title={summary.isMaxLevel ? "Every unit, done." : `Level ${summary.level} complete.`}
        text={summary.isMaxLevel ? "Keep your words fresh with reviews, and keep talking with your tutor." : "Open your path to move up, or replay a unit for more stars."}
        scene="cafe"
        action={{ href: pathHref, label: "Open your path" }}
      />
    );
  }

  return (
    <HeroCard
      eyebrow={eyebrow}
      title={unit.title}
      text={unit.goal}
      scene={sceneForUnit(unit)}
      action={{ href: `${pathHref}&unit=${encodeURIComponent(unit.id)}`, label: isNewLearner ? "Start your first lesson" : "Start lesson" }}
    >
      {isNewLearner && (
        <button type="button" onClick={() => openLearnerSheet("level")} className={cn(brand.textlink, styles.easier)}>
          Not a beginner? Change your level
        </button>
      )}
    </HeroCard>
  );
}
