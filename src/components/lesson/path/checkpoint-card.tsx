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
      <span className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-full", passed ? "bg-ember-200 text-ember-900" : unlocked ? "bg-lilac-200 text-ink-500" : "bg-[#e7e1d5] text-ink-600")}>
        <Icon aria-hidden className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-extrabold leading-tight">{checkpoint.title}</span>
        <span className={"mt-0.5 block text-[15px] leading-snug text-quiet"}>{detail}</span>
      </span>
      {unlocked && <ArrowRight aria-hidden className="h-5 w-5 shrink-0" />}
    </>
  );
  const className = "flex w-[19rem] items-center gap-3.5 rounded-[20px] p-3.5 text-left";
  return unlocked ? (
    <Link
      href={checkpointHref(language, checkpoint.id)}
      className={cn(className, "bg-white shadow-[inset_0_0_0_2px_#dedbe1,0_3px_#dedbe1] hover:bg-lilac-50")}
    >
      {body}
    </Link>
  ) : (
    <div className={cn(className, "bg-[#f4f0e8]")}>{body}</div>
  );
}
