import { MAX_STRENGTH, STRENGTH_LABELS, type WordStrength } from "@/lib/knowledge/strength";
import { cn } from "@/lib/utils";

const TONES: Record<WordStrength, { bar: string; text: string }> = {
  0: { bar: "bg-slate-300", text: "text-slate-500" },
  1: { bar: "bg-rose-500", text: "text-rose-700" },
  2: { bar: "bg-amber-400", text: "text-amber-800" },
  3: { bar: "bg-sky-500", text: "text-sky-800" },
  4: { bar: "bg-emerald-500", text: "text-emerald-800" },
  5: { bar: "bg-emerald-600", text: "text-emerald-800" },
};

/** How firmly a word is held: five bars and its name ("Shaky", "Recalled", …). */
export function StrengthMeter({ strength, showLabel = true, className }: { strength: WordStrength; showLabel?: boolean; className?: string }) {
  const tone = TONES[strength];
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)} role="img" aria-label={`Strength: ${STRENGTH_LABELS[strength]}, ${strength} of ${MAX_STRENGTH}`}>
      <span aria-hidden className="flex items-end gap-0.5">
        {Array.from({ length: MAX_STRENGTH }, (_, index) => (
          <span key={index} className={cn("w-1 rounded-full", index < strength ? tone.bar : "bg-slate-200")} style={{ height: 6 + index * 2 }} />
        ))}
      </span>
      {showLabel && (
        <span aria-hidden className={cn("text-[11px] font-bold", tone.text)}>
          {STRENGTH_LABELS[strength]}
        </span>
      )}
    </span>
  );
}
