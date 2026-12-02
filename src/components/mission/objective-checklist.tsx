"use client";

import { Check, ChevronDown, Circle, Lightbulb, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { MissionObjectiveDto } from "@/lib/mission/types";
import { cn } from "@/lib/utils";

interface ObjectiveChecklistProps {
  objectives: MissionObjectiveDto[];
  nextId: string | null;
  turnsLeft: number;
}

export function ObjectiveIcon({ status, next = false, className }: { status: MissionObjectiveDto["status"]; next?: boolean; className?: string }) {
  const base = cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full", className);
  if (status === "met") {
    return (
      <span className={cn(base, "bg-emerald-400 text-emerald-950")}>
        <Check aria-hidden className="h-4 w-4" strokeWidth={3} />
      </span>
    );
  }
  if (status === "hinted") {
    return (
      <span className={cn(base, "bg-amber-300 text-amber-950")}>
        <Lightbulb aria-hidden className="h-3.5 w-3.5" strokeWidth={2.5} />
      </span>
    );
  }
  if (status === "missed") {
    return (
      <span className={cn(base, "bg-rose-400/90 text-rose-950")}>
        <X aria-hidden className="h-4 w-4" strokeWidth={3} />
      </span>
    );
  }
  return (
    <span className={cn(base, next ? "text-amber-200" : "text-white/40")}>
      <Circle aria-hidden className="h-5 w-5" strokeWidth={next ? 2.5 : 2} />
    </span>
  );
}

const STATUS_TEXT: Record<MissionObjectiveDto["status"], string> = {
  met: "done",
  hinted: "done with a hint",
  missed: "missed",
  open: "to do",
};

/**
 * The mission's goals, pinned above the conversation. Collapsed it shows only what to do next (phones
 * need the room for the chat); a tick is announced to screen readers as it happens.
 */
export function ObjectiveChecklist({ objectives, nextId, turnsLeft }: ObjectiveChecklistProps) {
  const [expanded, setExpanded] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const previous = useRef<Map<string, string> | null>(null);
  const done = objectives.filter((objective) => objective.status === "met" || objective.status === "hinted").length;
  const next = objectives.find((objective) => objective.id === nextId) ?? null;

  // Wide screens have room for the whole list from the start.
  useEffect(() => {
    if (window.matchMedia("(min-width: 640px)").matches) setExpanded(true);
  }, []);

  useEffect(() => {
    const current = new Map(objectives.map((objective) => [objective.id, objective.status]));
    if (previous.current) {
      const ticked = objectives.filter((objective) => objective.status !== "open" && previous.current!.get(objective.id) === "open");
      if (ticked.length > 0) setAnnouncement(`Done: ${ticked.map((objective) => objective.label).join(", ")}`);
    }
    previous.current = current;
  }, [objectives]);

  return (
    <section aria-label="Mission goals" className="sticky top-0 z-10 -mx-1 mb-3 rounded-2xl bg-indigo-950/80 px-3 py-2.5 shadow-lg ring-1 ring-white/15 backdrop-blur">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          aria-controls="mission-goal-list"
          className="-ml-1 inline-flex min-h-[2.25rem] min-w-0 flex-1 items-center gap-2 rounded-lg px-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          <span className="text-xs font-bold uppercase tracking-wider text-indigo-100/80">Goals</span>
          <span className="flex items-center gap-1" aria-hidden>
            {objectives.map((objective) => (
              <span
                key={objective.id}
                className={cn(
                  "h-2 w-5 rounded-full transition-colors duration-300 motion-reduce:transition-none",
                  objective.status === "met" ? "bg-emerald-400" : objective.status === "hinted" ? "bg-amber-300" : objective.status === "missed" ? "bg-rose-400" : "bg-white/20"
                )}
              />
            ))}
          </span>
          <span className="text-sm font-semibold tabular-nums text-white">
            {done}/{objectives.length}
            <span className="sr-only"> done</span>
          </span>
          <ChevronDown aria-hidden className={cn("ml-auto h-4 w-4 shrink-0 text-indigo-100/80 transition-transform motion-reduce:transition-none", expanded && "rotate-180")} />
        </button>
        <span
          className={cn(
            "shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums",
            turnsLeft <= 2 ? "bg-amber-300 text-amber-950" : "bg-white/10 text-white"
          )}
        >
          {turnsLeft} {turnsLeft === 1 ? "turn" : "turns"} left
        </span>
      </div>

      {expanded ? (
        <ol id="mission-goal-list" className="mt-2 space-y-1.5">
          {objectives.map((objective) => {
            const isNext = objective.id === nextId;
            return (
              <li key={objective.id} className={cn("flex items-start gap-2.5 rounded-lg px-1 py-0.5", isNext && "bg-white/10")}>
                <ObjectiveIcon status={objective.status} next={isNext} />
                <span
                  className={cn(
                    "pt-0.5 text-sm leading-snug",
                    objective.status === "open" ? (isNext ? "font-semibold text-white" : "text-indigo-100/80") : "text-indigo-100/70 line-through decoration-white/30"
                  )}
                >
                  {objective.label}
                  <span className="sr-only"> ({STATUS_TEXT[objective.status]})</span>
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        next && (
          <p className="mt-1 flex items-start gap-2 text-sm leading-snug text-white">
            <span className="pt-px text-xs font-bold uppercase tracking-wide text-amber-200">Next</span>
            <span className="min-w-0">{next.label}</span>
          </p>
        )
      )}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
}
