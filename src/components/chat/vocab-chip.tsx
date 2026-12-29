import { BookmarkCheck, BookmarkPlus, Loader2 } from "lucide-react";
import type { TutorVocabulary } from "@/lib/tutor/schema";
import { cn } from "@/lib/utils";

export type SaveState = "idle" | "saving" | "saved" | "error";

interface VocabChipProps {
  item: TutorVocabulary;
  state: SaveState;
  rtl: boolean;
  onSave: () => void;
}

/** A word from the tutor's reply; tap to add it to the review deck. */
export function VocabChip({ item, state, rtl, onSave }: VocabChipProps) {
  const saved = state === "saved";
  const label = saved ? `${item.word} is in your review deck` : `Save ${item.word} (${item.translation}) to your review deck`;

  return (
    <button
      type="button"
      onClick={onSave}
      disabled={saved || state === "saving"}
      aria-label={label}
      title={saved ? "Saved to your review deck" : "Save to your review deck"}
      className={cn(
        "inline-flex max-w-full items-center min-h-9 gap-1.5 rounded-full px-3 py-1 text-left text-[15px] leading-tight",
        saved
          ? "bg-mint-100 text-mint-800"
          : state === "error"
            ? "bg-coral-200 text-coral-800"
            : "bg-white shadow-[inset_0_0_0_2px_#dedbe1] hover:bg-lilac-50"
      )}
    >
      {state === "saving" ? (
        <Loader2 aria-hidden className="h-4 w-4 shrink-0 animate-spin" />
      ) : saved ? (
        <BookmarkCheck aria-hidden className="h-4 w-4 shrink-0" />
      ) : (
        <BookmarkPlus aria-hidden className="h-4 w-4 shrink-0" />
      )}
      <span className="min-w-0 truncate">
        <span dir={rtl ? "rtl" : undefined} className="font-bold">
          {item.word}
        </span>
        {item.romanization && <span className="opacity-75"> {item.romanization}</span>}
        <span className="opacity-75"> · {item.translation}</span>
      </span>
      {saved && <span className="sr-only">Saved</span>}
    </button>
  );
}
