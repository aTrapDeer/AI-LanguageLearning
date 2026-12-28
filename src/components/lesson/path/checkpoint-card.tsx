import { ArrowRight, Flag, Lock, Trophy } from "lucide-react";
import Link from "next/link";
import type { PathCheckpoint } from "@/lib/checkpoints";
import { checkpointHref } from "@/lib/practice/links";
import { cn } from "@/lib/utils";

/** A checkpoint on the path: a scored quiz on the six units above it. Optional, so it never blocks the next unit. */
export function CheckpointCard({ checkpoint, language }: { checkpoint: PathCheckpoint; language: string }) {
  const { unlocked, passed, bestPercent, unitsLeft, passPercent } = checkpoint;
  const Icon = !unlocked ? Lock : passed ? Trophy : Flag;
  const detail = !unlocked
    ? `Pass ${unitsLeft} more ${unitsLeft === 1 ? "unit" : "units"} to unlock`
    : passed
      ? `Passed with ${bestPercent}%`
      : bestPercent !== null
        ? `Best so far ${bestPercent}%. ${passPercent}% to pass`
        : "See which words stuck from these units";

  const body = (
    <>
      <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", passed ? "bg-amber-300 text-amber-950" : unlocked ? "bg-white text-indigo-700" : "bg-white/10 text-white/60")}>
        <Icon aria-hidden className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-extrabold">{checkpoint.title}</span>
        <span className={cn("block text-sm", unlocked ? "text-white/80" : "text-white/60")}>{detail}</span>
      </span>
      {unlocked && <ArrowRight aria-hidden className="h-4 w-4 shrink-0 text-white/80" />}
    </>
  );
  const className = "flex w-72 items-center gap-3 rounded-2xl border p-3 text-left";
  return unlocked ? (
    <Link
      href={checkpointHref(language, checkpoint.id)}
      className={cn(className, "border-white/40 bg-white/15 transition hover:bg-white/20 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/80")}
    >
      {body}
    </Link>
  ) : (
    <div className={cn(className, "border-white/15 bg-white/5")}>{body}</div>
  );
}
