import Link from "next/link";
import { ArrowRight, Target } from "lucide-react";
import type { LearnerSummary } from "@/hooks/use-learn-summary";
import { cn } from "@/lib/utils";
import { workoutHref } from "@/lib/practice/links";
import { Eyebrow, Panel } from "./panel";

/**
 * Words the learner can actually use: known (proved on their own on separate days), learning, and
 * unverified (only met inside sentences), with the way into Smart practice for the ones that need work.
 */
export function WordsPanel({ summary, className }: { summary: LearnerSummary; className?: string }) {
  const { known, learning, unverified, needsWork, total } = summary.knowledge;
  const lang = encodeURIComponent(summary.language);
  const segments = [
    { label: "Known", value: known, className: "bg-emerald-500" },
    { label: "Learning", value: learning, className: "bg-ink-500" },
    { label: "Unverified", value: unverified, className: "bg-ember-300" },
  ];

  return (
    <Panel labelledBy="words-title" className={className}>
      <Eyebrow as="h2" id="words-title">
        Words you know
      </Eyebrow>
      <div className="mt-2 flex items-baseline gap-2">
        <span className="font-display text-5xl font-extrabold tabular-nums tracking-tight text-ink-950">{known}</span>
        <span className="text-sm text-ink-600">{total > 0 ? `of ${total} words met` : "no words yet"}</span>
      </div>
      <p className="mt-1 text-sm leading-snug text-ink-600">
        {known > 0
          ? "Recalled on their own, on different days — words you can actually use."
          : total > 0
            ? "A word counts once you've recalled it on its own on two different days."
            : "Every word from your lessons is tracked here, from first sight to known."}
      </p>
      {total > 0 && (
        <div className="mt-4">
          <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-ink-50" aria-hidden>
            {segments.map((segment) => (segment.value > 0 ? <span key={segment.label} className={segment.className} style={{ flexGrow: segment.value }} /> : null))}
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-600">
            {segments.map((segment) => (
              <li key={segment.label}>
                <Link href={`/flashcards?lang=${lang}&tab=words&status=${segment.label.toLowerCase()}`} className="flex items-center gap-1.5 hover:underline">
                  <span aria-hidden className={cn("h-2 w-2 rounded-full", segment.className)} />
                  <span className="font-semibold tabular-nums text-ink-900">{segment.value}</span> {segment.label.toLowerCase()}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {total > 0 && (
        <Link
          href={`/practice?lang=${lang}`}
          className={cn(
            "group mt-5 flex items-center gap-3 rounded-2xl p-3 transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ink-300",
            needsWork > 0 ? "bg-ink-900 text-white hover:bg-ink-800" : "border border-ink-900/15 text-ink-900 hover:bg-ink-50"
          )}
        >
          <span className={cn("inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", needsWork > 0 ? "bg-ember-400 text-ink-950" : "bg-ink-50 text-ink-700")}>
            <Target aria-hidden className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-bold">Smart practice</span>
            <span className={cn("block text-sm", needsWork > 0 ? "text-white/75" : "text-ink-600")}>
              {needsWork > 0 ? `${needsWork} ${needsWork === 1 ? "word needs" : "words need"} work · about 5 minutes` : "Strengthen the words you're learning"}
            </span>
          </span>
          <ArrowRight aria-hidden className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-0.5" />
        </Link>
      )}
      {total > 0 && (
        <p className="mt-3 text-sm text-ink-600">
          Want to drill words only?{" "}
          <Link href={workoutHref(summary.language)} className="font-semibold text-ink-900 underline underline-offset-2">
            Start a word workout
          </Link>
        </p>
      )}
    </Panel>
  );
}
