"use client";

import Link from "next/link";
import { BookOpen, MessageSquarePlus, Mic, MoreVertical } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface ToggleItem {
  id: string;
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}

interface ChatMenuProps {
  language: string;
  onNewConversation: (() => void) | null;
  toggles: ToggleItem[];
}

/** Overflow menu for the chat top bar: new conversation, display/audio preferences, other modes. */
export function ChatMenu({ language, onNewConversation, toggles }: ChatMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const itemClass =
    "flex w-full items-center min-h-11 gap-3 rounded-xl px-3 py-2 text-left text-base font-semibold hover:bg-lilac-100";

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Chat options"
        className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-ink-900/10"
      >
        <MoreVertical aria-hidden className="h-6 w-6" />
      </button>

      {open && (
        <div role="menu" className="absolute right-0 top-12 z-50 w-72 rounded-[20px] bg-white p-2 shadow-[0_12px_36px_rgb(24_18_63/0.18)] ring-1 ring-line">
          {onNewConversation && (
            <button
              type="button"
              role="menuitem"
              className={itemClass}
              onClick={() => {
                setOpen(false);
                onNewConversation();
              }}
            >
              <MessageSquarePlus aria-hidden className="h-5 w-5 text-ink-500" />
              New conversation
            </button>
          )}

          {toggles.map((toggle) => (
            <label key={toggle.id} className={`${itemClass} cursor-pointer justify-between`}>
              <span>{toggle.label}</span>
              <input
                type="checkbox"
                role="menuitemcheckbox"
                aria-checked={toggle.checked}
                checked={toggle.checked}
                onChange={(event) => toggle.onChange(event.target.checked)}
                className="h-5 w-5 accent-ink-500"
              />
            </label>
          ))}

          <div className="my-1 h-px bg-line" />
          <Link role="menuitem" href={`/learn/conversation?lang=${language}`} className={itemClass}>
            <Mic aria-hidden className="h-5 w-5 text-ink-500" />
            Voice conversation
          </Link>
          <Link role="menuitem" href={`/learn/journey?lang=${language}`} className={itemClass}>
            <BookOpen aria-hidden className="h-5 w-5 text-ink-500" />
            Lesson path
          </Link>
        </div>
      )}
    </div>
  );
}
