"use client";

import { ArrowUp, Loader2, Mic, Square, X } from "lucide-react";
import { useEffect, type FormEvent, type KeyboardEvent } from "react";
import { useAutoResizeTextarea } from "@/components/hooks/use-auto-resize-textarea";
import { MAX_LEARNER_MESSAGE_LENGTH } from "@/lib/tutor/prompt";
import { cn } from "@/lib/utils";
import type { RecorderState } from "./use-recorder";

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  placeholder: string;
  recorder: { state: RecorderState; start: () => void; stop: () => void; cancel: () => void };
  inputRef?: (element: HTMLTextAreaElement | null) => void;
  /** Character limit; defaults to the tutor's. */
  maxLength?: number;
}

/** Text input with auto-grow, Enter to send (Shift+Enter for a new line) and a mic for speech input. */
export function Composer({ value, onChange, onSend, sending, placeholder, recorder, inputRef, maxLength = MAX_LEARNER_MESSAGE_LENGTH }: ComposerProps) {
  const { textareaRef, adjustHeight } = useAutoResizeTextarea({ minHeight: 48, maxHeight: 140 });
  const recording = recorder.state === "recording";
  const transcribing = recorder.state === "transcribing";
  const canSend = value.trim().length > 0 && !sending && !recording && !transcribing;

  useEffect(() => {
    adjustHeight(value === "");
  }, [adjustHeight, value]);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (canSend) onSend();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <form onSubmit={submit} className="flex items-end gap-2">
      <div className="relative min-w-0 flex-1">
        <label htmlFor="tutor-input" className="sr-only">
          Your message
        </label>
        <textarea
          id="tutor-input"
          ref={(element) => {
            textareaRef.current = element;
            inputRef?.(element);
          }}
          value={recording ? "" : value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          maxLength={maxLength}
          rows={1}
          dir="auto"
          placeholder={recording ? "Listening…" : transcribing ? "Transcribing…" : placeholder}
          disabled={recording || transcribing}
          className="block w-full resize-none rounded-[26px] border-2 border-[#c9c6d8] bg-white px-5 py-[11px] text-[17px] leading-[26px] text-ink-900 outline-none placeholder:text-[#757185] focus:border-ink-500 disabled:bg-lilac-50"
        />
      </div>

      {recording && (
        <button
          type="button"
          onClick={recorder.cancel}
          aria-label="Cancel recording"
          className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-lilac-200 text-[#503e9d] hover:bg-[#d9ceff]"
        >
          <X aria-hidden className="h-5 w-5" />
        </button>
      )}

      {canSend ? (
        <button
          type="submit"
          aria-label="Send"
          className="flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full bg-ink-500 text-white hover:bg-[#52439f]"
        >
          <ArrowUp aria-hidden className="h-6 w-6" strokeWidth={2.5} />
        </button>
      ) : (
        <button
          type="button"
          onClick={recording ? recorder.stop : recorder.start}
          disabled={sending || transcribing}
          aria-label={recording ? "Stop recording" : "Speak your message"}
          className={cn(
            "flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full disabled:opacity-60",
            recording
              ? "bg-[#c23f1f] text-white motion-safe:animate-pulse"
              : "bg-ink-500 text-white hover:bg-[#52439f]"
          )}
        >
          {transcribing || sending ? (
            <Loader2 aria-hidden className="h-5 w-5 animate-spin" />
          ) : recording ? (
            <Square aria-hidden className="h-5 w-5 fill-current" />
          ) : (
            <Mic aria-hidden className="h-6 w-6" />
          )}
        </button>
      )}
    </form>
  );
}
