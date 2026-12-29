"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import type { VoiceLine } from "./use-realtime-voice";

/** Live captions of the call, newest at the bottom. */
export function VoiceTranscript({ lines, rtl, speechLocale }: { lines: VoiceLine[]; rtl: boolean; speechLocale: string }) {
  const endRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [lines]);

  if (lines.length === 0) {
    return <p className="text-center text-[17px] text-quiet">Your conversation will appear here as you talk.</p>;
  }

  return (
    <ol className="flex flex-col gap-3" aria-label="Conversation transcript">
      {lines.map((line) => (
        <li
          key={line.id}
          lang={line.role === "assistant" ? speechLocale : undefined}
          dir={line.role === "assistant" && rtl ? "rtl" : "auto"}
          className={cn(
            "w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-[22px] px-[18px] py-3 text-[18px] font-semibold leading-snug",
            line.role === "user" ? "ml-auto rounded-br-[5px] bg-ink-500 text-white" : "rounded-bl-[5px] bg-lilac-200",
            !line.final && "opacity-70"
          )}
        >
          {line.text || (line.role === "user" ? "…" : "")}
        </li>
      ))}
      <li ref={endRef} aria-hidden className="h-0" />
    </ol>
  );
}
