"use client";

import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, XCircle } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import brand from "@/components/brand/brand.module.css";
import { cn } from "@/lib/utils";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";

export type FeedbackStatus = "correct" | "incorrect";

export interface FeedbackBannerProps {
  /** null hides the banner. */
  status: FeedbackStatus | null;
  /** Defaults to an encouraging line for the status. */
  title?: ReactNode;
  /** Explanation, tip or translation. */
  message?: ReactNode;
  /** Shown on incorrect answers as "Correct answer: …". */
  correctAnswer?: ReactNode;
  onContinue: () => void;
  continueLabel?: string;
  /** Extra controls next to the message (e.g. a SpeakButton for the answer). */
  extra?: ReactNode;
  className?: string;
}

/** Bottom sheet that reports an answer and moves on. Focuses its button so Enter/Space continues. */
export function FeedbackBanner({
  status,
  title,
  message,
  correctAnswer,
  onContinue,
  continueLabel = "Continue",
  extra,
  className,
}: FeedbackBannerProps) {
  const reduceMotion = usePrefersReducedMotion();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const isCorrect = status === "correct";

  useEffect(() => {
    if (status) {
      buttonRef.current?.focus({ preventScroll: true });
    }
  }, [status]);

  const defaultTitle = isCorrect ? "Great job!" : "Not quite";

  return (
    <AnimatePresence>
      {status && (
        <motion.div
          key={status}
          role="status"
          aria-live="polite"
          initial={reduceMotion ? { opacity: 0 } : { y: "100%" }}
          animate={reduceMotion ? { opacity: 1 } : { y: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { y: "100%" }}
          transition={{ type: "spring", stiffness: 320, damping: 32 }}
          className={cn(
            // Runs under the home indicator, so the colour reaches the bottom edge of the phone.
            "-mb-[env(safe-area-inset-bottom)] w-full px-[18px] pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4 sm:px-8 sm:pb-7 sm:pt-6",
            isCorrect ? "bg-mint-100 text-mint-800" : "bg-coral-100 text-coral-800",
            className
          )}
        >
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              {isCorrect ? (
                <CheckCircle2 aria-hidden strokeWidth={2.4} className="mt-0.5 h-7 w-7 shrink-0" />
              ) : (
                <XCircle aria-hidden strokeWidth={2.4} className="mt-0.5 h-7 w-7 shrink-0" />
              )}
              <div className="min-w-0 space-y-1">
                <p className="text-xl font-extrabold leading-tight">{title ?? defaultTitle}</p>
                {!isCorrect && correctAnswer && (
                  <p className="text-base">
                    <span className="font-bold">Correct answer: </span>
                    <span className="break-words">{correctAnswer}</span>
                  </p>
                )}
                {message && <div className="text-[15px] leading-snug">{message}</div>}
                {extra}
              </div>
            </div>
            <button
              ref={buttonRef}
              type="button"
              onClick={onContinue}
              data-tone={isCorrect ? "right" : "wrong"}
              className={cn(brand.cta, "w-full shrink-0 sm:w-auto sm:min-w-40")}
            >
              {continueLabel}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
