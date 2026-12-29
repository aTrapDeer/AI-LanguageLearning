import type { TutorSuggestion } from "@/lib/tutor/schema";

interface SuggestionChipsProps {
  suggestions: TutorSuggestion[];
  rtl: boolean;
  onPick: (text: string) => void;
}

/**
 * Ideas for what to say next, always with their meaning (the beginner's lifeline). Tapping one fills
 * the input so the learner can adapt it before sending.
 */
export function SuggestionChips({ suggestions, rtl, onPick }: SuggestionChipsProps) {
  if (suggestions.length === 0) return null;

  return (
    <div className="-mx-[18px] flex gap-2 overflow-x-auto px-[18px] py-1 sm:-mx-1 sm:px-1 [scrollbar-width:none]" aria-label="Suggested replies">
      {suggestions.map((suggestion) => (
        <button
          key={suggestion.text}
          type="button"
          onClick={() => onPick(suggestion.text)}
          title={suggestion.translation}
          className="flex max-w-[78%] shrink-0 flex-col items-start rounded-2xl bg-white px-4 py-2 text-left shadow-[inset_0_0_0_2px_#dedbe1] hover:bg-lilac-50 sm:max-w-[45%]"
        >
          <span dir={rtl ? "rtl" : undefined} className="w-full truncate text-base font-bold leading-snug">
            {suggestion.text}
          </span>
          <span className="w-full truncate text-sm leading-snug text-quiet">
            {[suggestion.romanization, suggestion.translation].filter(Boolean).join(" · ")}
          </span>
        </button>
      ))}
    </div>
  );
}
