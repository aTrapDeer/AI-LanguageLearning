"use client";

import Link from "next/link";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import brand from "@/components/brand/brand.module.css";
import { cn } from "@/lib/utils";
import { ProgressBar } from "./progress-bar";

export interface LessonShellProps {
  children: ReactNode;
  /** The language being learned: its colour fills the screen behind the sheet. */
  language?: string;
  /** Exit control: a link target, or a handler (e.g. to confirm before leaving). One is required. */
  exitHref?: string;
  onExit?: () => void;
  exitLabel?: string;
  /** 0..1. Omit to hide the progress bar. */
  progress?: number;
  progressLabel?: string;
  /** Content to the right of the progress bar (StreakBadge, a menu…). */
  topBarEnd?: ReactNode;
  /** Replaces the progress bar area (e.g. a title for non-linear screens). */
  topBarCenter?: ReactNode;
  /** Pinned to the bottom, above the safe area (FeedbackBanner, primary action). */
  footer?: ReactNode;
  /**
   * "sheet" (default): one white sheet on the language's colour, for one task at a time.
   * "field": the colour alone, for a card that moves on it.
   * "page": plain paper, for conversations and lists that bring their own cards.
   */
  layout?: "sheet" | "field" | "page";
  contentClassName?: string;
}

const EXIT = "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-900 hover:bg-ink-900/10";

/**
 * Full-height frame for lessons, reviews and tutor sessions: top bar, scrollable body, pinned footer.
 * Covers the whole viewport including the site header, for a focused, distraction-free session.
 */
export function LessonShell({
  children,
  language,
  exitHref,
  onExit,
  exitLabel = "Exit",
  progress,
  progressLabel = "Session progress",
  topBarEnd,
  topBarCenter,
  footer,
  layout = "sheet",
  contentClassName,
}: LessonShellProps) {
  const sheet = layout === "sheet";

  const exitControl = onExit ? (
    <button type="button" onClick={onExit} aria-label={exitLabel} className={EXIT}>
      <X className="h-6 w-6" strokeWidth={2.4} aria-hidden />
    </button>
  ) : exitHref ? (
    <Link href={exitHref} aria-label={exitLabel} className={EXIT}>
      <X className="h-6 w-6" strokeWidth={2.4} aria-hidden />
    </Link>
  ) : null;

  return (
    <div data-field={language} className={cn(brand.page, layout !== "page" && brand.field, "fixed inset-0 isolate z-40 flex h-[100dvh] flex-col overflow-hidden")}>
      <header
        className={cn(
          "mx-auto flex w-full max-w-2xl shrink-0 items-center gap-2 px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:gap-3 sm:pb-3 sm:pt-[max(1rem,env(safe-area-inset-top))]",
          layout === "page" ? "sm:px-4" : "sm:px-0"
        )}
      >
        {exitControl}
        <div className="min-w-0 flex-1">
          {topBarCenter ?? (progress !== undefined ? <ProgressBar value={progress} label={progressLabel} size="lg" onField={layout !== "page"} /> : null)}
        </div>
        {topBarEnd && <div className="flex shrink-0 items-center gap-2 pr-2 sm:pr-0">{topBarEnd}</div>}
      </header>

      <div
        className={cn(
          "mx-auto flex min-h-0 w-full flex-1 flex-col overflow-hidden",
          sheet && "max-w-2xl rounded-t-[26px] bg-white sm:mb-8 sm:max-h-[780px] sm:rounded-[30px]"
        )}
      >
        {/* A div, not <main>: the root layout already provides the page's main landmark. */}
        <div className={cn("mx-auto flex w-full max-w-2xl flex-1 flex-col overflow-y-auto px-[18px] py-5 sm:px-8", sheet && "sm:py-8", contentClassName)}>
          {children}
        </div>

        {footer && <div className="shrink-0 pb-[env(safe-area-inset-bottom)]">{footer}</div>}
      </div>
    </div>
  );
}
