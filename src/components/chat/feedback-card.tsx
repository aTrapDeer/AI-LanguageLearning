import { Lightbulb, Sparkles } from "lucide-react";
import type { TutorCorrection } from "@/lib/tutor/schema";

interface FeedbackCardProps {
  corrections: TutorCorrection[];
  praise: string | null;
  rtl: boolean;
}

/** Gentle feedback on the learner's last message: corrections, or praise when it was right. */
export function FeedbackCard({ corrections, praise, rtl }: FeedbackCardProps) {
  if (corrections.length > 0) {
    return (
      <div className="ml-auto w-full max-w-[88%] rounded-[20px] bg-ember-50 px-4 py-3.5 text-base sm:max-w-[75%]">
        <p className="mb-1.5 flex items-center gap-1.5 text-base font-extrabold">
          <Lightbulb aria-hidden className="h-[18px] w-[18px] text-ember-600" />
          {corrections.length === 1 ? "A small fix" : "Small fixes"}
        </p>
        <ul className="space-y-3">
          {corrections.map((correction, index) => (
            <li key={`${correction.original}-${index}`} className="leading-snug">
              <span className="text-ink-600">You wrote </span>
              <span dir={rtl ? "rtl" : undefined} className="rounded-md bg-coral-200 px-1.5 text-coral-800 line-through decoration-coral-400">
                {correction.original}
              </span>
              <span aria-hidden className="mx-1 text-ink-600">
                →
              </span>
              <span className="sr-only"> should be </span>
              <span dir={rtl ? "rtl" : undefined} className="rounded-md bg-mint-200 px-1.5 font-bold text-mint-800">
                {correction.corrected}
              </span>
              <span className="mt-1 block text-[15px] text-ink-600">{correction.explanation}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (praise) {
    return (
      <div className="ml-auto inline-flex max-w-[88%] items-center gap-1.5 rounded-2xl bg-mint-100 px-3.5 py-1.5 text-[15px] font-bold leading-snug text-mint-800">
        <Sparkles aria-hidden className="h-4 w-4 shrink-0" />
        {praise}
      </div>
    );
  }

  return null;
}
