import { cn } from "@/lib/utils";

/** Three bouncing dots while the tutor is "typing". */
export function TypingIndicator({ className, label = "Your tutor is typing" }: { className?: string; label?: string }) {
  return (
    <div role="status" aria-label={label} className={cn("inline-flex w-fit items-center gap-1.5 rounded-[22px] rounded-bl-[5px] bg-lilac-200 px-5 py-4", className)}>
      {[0, 150, 300].map((delay) => (
        <span
          key={delay}
          aria-hidden
          className="h-2 w-2 rounded-full bg-ink-400 motion-safe:animate-bounce"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </div>
  );
}
