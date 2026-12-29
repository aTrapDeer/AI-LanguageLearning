import { MAX_STRENGTH, STRENGTH_LABELS, type WordStrength } from "@/lib/knowledge/strength";
import { cn } from "@/lib/utils";

const TONES: Record<WordStrength, { bar: string; text: string }> = {
  0: { bar: "bg-lilac-300", text: "text-quiet" },
  1: { bar: "bg-[#e2694c]", text: "text-coral-700" },
  2: { bar: "bg-ember-400", text: "text-ember-800" },
  3: { bar: "bg-ink-400", text: "text-ink-500" },
  4: { bar: "bg-[#2fae77]", text: "text-mint-700" },
  5: { bar: "bg-mint-700", text: "text-mint-700" },
};

/** How firmly a word is held: five bars and its name ("Shaky", "Recalled", …). */
export function StrengthMeter({ strength, showLabel = true, className }: { strength: WordStrength; showLabel?: boolean; className?: string }) {
  const tone = TONES[strength];
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)} role="img" aria-label={`Strength: ${STRENGTH_LABELS[strength]}, ${strength} of ${MAX_STRENGTH}`}>
      <span aria-hidden className="flex items-end gap-0.5">
        {Array.from({ length: MAX_STRENGTH }, (_, index) => (
          <span key={index} className={cn("w-1 rounded-full", index < strength ? tone.bar : "bg-[#e6e1f2]")} style={{ height: 6 + index * 2 }} />
        ))}
      </span>
      {showLabel && (
        <span aria-hidden className={cn("text-[13px] font-bold", tone.text)}>
          {STRENGTH_LABELS[strength]}
        </span>
      )}
    </span>
  );
}
