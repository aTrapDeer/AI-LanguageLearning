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
      <span className={cn(base, "bg-mint-200 text-mint-800")}>
        <Check aria-hidden className="h-4 w-4" strokeWidth={3} />
      </span>
    );
  }
  if (status === "hinted") {
    return (
      <span className={cn(base, "bg-ember-200 text-ember-900")}>
        <Lightbulb aria-hidden className="h-3.5 w-3.5" strokeWidth={2.5} />
      </span>
    );
  }
  if (status === "missed") {
    return (
      <span className={cn(base, "bg-coral-200 text-coral-800")}>
        <X aria-hidden className="h-4 w-4" strokeWidth={3} />
      </span>
    );
  }
  return (
    <span className={cn(base, next ? "text-ink-500" : "text-[#9d98ad]")}>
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
    <section aria-label="Mission goals" className="sticky top-0 z-10 -mx-1 mb-5 rounded-[20px] bg-white px-4 py-3 shadow-[inset_0_0_0_2px_#dedbe1,0_8px_0_#fcfaf5]">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          aria-controls="mission-goal-list"
          className="-ml-1 inline-flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 text-left"
        >
          <span className="text-lg font-extrabold">Goals</span>
          <span className="flex items-center gap-1" aria-hidden>
            {objectives.map((objective) => (
              <span
                key={objective.id}
                className={cn(
                  "h-2.5 w-5 rounded-full transition-colors duration-300 motion-reduce:transition-none",
                  objective.status === "met" ? "bg-[#1f8a5b]" : objective.status === "hinted" ? "bg-ember-400" : objective.status === "missed" ? "bg-coral-400" : "bg-line"
                )}
              />
            ))}
          </span>
          <span className="text-base font-bold tabular-nums">
            {done}/{objectives.length}
            <span className="sr-only"> done</span>
          </span>
          <ChevronDown aria-hidden className={cn("ml-auto h-5 w-5 shrink-0 transition-transform motion-reduce:transition-none", expanded && "rotate-180")} />
        </button>
        <span
          className={cn(
            "shrink-0 rounded-full px-3 py-1.5 text-[15px] font-bold leading-none tabular-nums",
            turnsLeft <= 2 ? "bg-ember-200" : "bg-lilac-100"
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
              <li key={objective.id} className={cn("flex items-start gap-3 rounded-xl px-2 py-1", isNext && "bg-lilac-100")}>
                <ObjectiveIcon status={objective.status} next={isNext} />
                <span
                  className={cn(
                    "pt-px text-base leading-snug",
                    objective.status === "open" ? (isNext ? "font-bold" : "text-quiet") : "text-quiet line-through decoration-[#b4afc2]"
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
          <p className="mt-0.5 flex items-start gap-2 text-base leading-snug">
            <span className="font-extrabold text-ink-500">Next</span>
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
