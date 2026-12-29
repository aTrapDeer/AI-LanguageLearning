"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { Check, RotateCcw, Trophy } from "lucide-react";
import type { ReactNode } from "react";
import brand from "@/components/brand/brand.module.css";
import { useCountUp } from "@/hooks/use-count-up";
import { getLevelInfo } from "@/lib/levels";
import { sceneUrl, type SceneName } from "@/lib/unit-scenes";
import { cn } from "@/lib/utils";
import { StarRating } from "./star-rating";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";

export interface SessionSummaryAction {
  label: string;
  /** Provide either a link target or a click handler. */
  href?: string;
  onClick?: () => void;
}

export interface SessionSummaryProps {
  /** Defaults to "Lesson complete!". */
  title?: string;
  subtitle?: ReactNode;
  /** 0..1; omit to hide the accuracy tile. */
  accuracy?: number;
  xpGained: number;
  /** 0–3; omit to hide stars. */
  stars?: number;
  /** The unit's drawing, shown at the top. Without one there is a plain mark. */
  scene?: SceneName;
  /** false swaps the celebration for "have another go", e.g. after a failed test. */
  passed?: boolean;
  /** Current streak after this session. */
  streak?: number;
  leveledUp?: boolean;
  /** New level when `leveledUp`. */
  level?: number;
  goalJustReached?: boolean;
  dailyXp?: number;
  dailyGoal?: number;
  /** Extra tiles, e.g. [{ label: "New words", value: 8 }]. */
  stats?: Array<{ label: string; value: ReactNode }>;
  primaryAction: SessionSummaryAction;
  secondaryAction?: SessionSummaryAction;
  /** Slot below the stats (e.g. words learned, mistakes to review). */
  children?: ReactNode;
  className?: string;
}

function ActionButton({ action, variant }: { action: SessionSummaryAction; variant: "primary" | "secondary" }) {
  const classes = cn(variant === "primary" ? brand.cta : brand.ghost, "w-full");

  return action.href ? (
    <Link href={action.href} onClick={action.onClick} className={classes}>
      {action.label}
    </Link>
  ) : (
    <button type="button" onClick={action.onClick} className={classes}>
      {action.label}
    </button>
  );
}

function Tile({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl bg-lilac-100 px-2 py-3 text-center">
      <dt className="order-last text-sm font-semibold text-quiet">{label}</dt>
      <dd className="text-[22px] font-extrabold leading-tight tabular-nums">{value}</dd>
    </div>
  );
}

/** End of a session, on the sheet: stars, accuracy, XP count-up, streak, and level-up / goal celebrations. */
export function SessionSummary({
  title = "Lesson complete!",
  subtitle,
  accuracy,
  xpGained,
  stars,
  scene,
  passed = true,
  streak,
  leveledUp = false,
  level,
  goalJustReached = false,
  dailyXp,
  dailyGoal,
  stats = [],
  primaryAction,
  secondaryAction,
  children,
  className,
}: SessionSummaryProps) {
  const reduceMotion = usePrefersReducedMotion();
  const xp = useCountUp(Math.max(0, Math.round(xpGained)), { delayMs: 300 });
  const levelInfo = leveledUp && level ? getLevelInfo(level) : null;

  const enter = (delay: number) => ({
    initial: { opacity: 0, y: 16 },
    animate: { opacity: 1, y: 0 },
    transition: reduceMotion ? { duration: 0 } : { delay, duration: 0.35 },
  });

  const tiles = [
    { label: "XP", value: <span aria-label={`${Math.round(xpGained)} XP gained`}>+{xp}</span> },
    ...(accuracy !== undefined ? [{ label: "Accuracy", value: `${Math.round(Math.min(1, Math.max(0, accuracy)) * 100)}%` }] : []),
    ...(streak !== undefined ? [{ label: "Streak", value: `${streak} ${streak === 1 ? "day" : "days"}` }] : []),
    ...stats,
  ];

  return (
    <section aria-labelledby="session-summary-title" className={cn("m-auto w-full max-w-md", className)}>
      <motion.div {...enter(0)} className="flex flex-col items-center text-center">
        {scene ? (
          <div className="mb-5 flex w-full justify-center rounded-[22px] bg-field px-6 py-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG */}
            <img src={sceneUrl(scene)} alt="" width={586} height={344} className="h-auto w-full max-w-[210px]" />
          </div>
        ) : (
          <motion.div
            aria-hidden
            className={cn("mb-4 flex h-[72px] w-[72px] items-center justify-center rounded-full", !passed ? "bg-lilac-200 text-ink-500" : leveledUp ? "bg-ember-100 text-ember-700" : "bg-mint-200 text-mint-800")}
            initial={reduceMotion ? false : { scale: 0.5 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 14 }}
          >
            {!passed ? <RotateCcw className="h-8 w-8" strokeWidth={2.6} /> : leveledUp ? <Trophy className="h-9 w-9" strokeWidth={2.2} /> : <Check className="h-10 w-10" strokeWidth={3} />}
          </motion.div>
        )}
        <h2 id="session-summary-title" className="text-balance text-[28px] font-extrabold leading-tight sm:text-[34px]">
          {title}
        </h2>
        {subtitle && <p className="mt-2 text-balance text-[17px] leading-snug text-quiet">{subtitle}</p>}
        {stars !== undefined && <StarRating stars={stars} size="lg" animate className="mt-4" />}
      </motion.div>

      <motion.dl {...enter(0.15)} className={cn("mt-6 grid gap-2.5", tiles.length === 3 ? "grid-cols-3" : tiles.length === 1 ? "grid-cols-1" : "grid-cols-2")}>
        {tiles.map((tile) => (
          <Tile key={tile.label} label={tile.label} value={tile.value} />
        ))}
      </motion.dl>

      {(levelInfo || goalJustReached) && (
        <motion.div {...enter(0.35)} className="mt-3 space-y-2.5" role="status">
          {levelInfo && (
            <div className="flex items-center gap-3 rounded-2xl bg-ink-900 p-4 text-white">
              <Trophy aria-hidden className="h-8 w-8 shrink-0 text-ember-300" />
              <div>
                <p className="text-[17px] font-bold">Level up! You reached level {levelInfo.level}</p>
                <p className="text-[15px] text-ink-200">
                  {levelInfo.cefr} · {levelInfo.label}
                </p>
              </div>
            </div>
          )}
          {goalJustReached && (
            <div className="flex items-center gap-3 rounded-2xl bg-mint-100 p-4 text-mint-800">
              <Check aria-hidden className="h-6 w-6 shrink-0" strokeWidth={3} />
              <p className="text-[17px] font-bold">
                Daily goal reached{dailyXp !== undefined && dailyGoal !== undefined ? `: ${dailyXp}/${dailyGoal} XP` : ""}!
              </p>
            </div>
          )}
        </motion.div>
      )}

      {children && <div className="mt-6">{children}</div>}

      <motion.div {...enter(0.5)} className="mt-7 flex flex-col gap-3.5">
        <ActionButton action={primaryAction} variant="primary" />
        {secondaryAction && <ActionButton action={secondaryAction} variant="secondary" />}
      </motion.div>
    </section>
  );
}
