import brand from "@/components/brand/brand.module.css";
import Link from "next/link";
import { BookOpen, Layers, MoonStar } from "lucide-react";

/** Friendly state when no AI provider is configured (or it is down): point to what still works. */
export function TutorUnavailable({ language, compact = false }: { language: string; compact?: boolean }) {
  const links = (
    <div className="mt-5 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
      <Link
        href={`/learn/journey?lang=${language}`}
        className={brand.cta}
      >
        <BookOpen aria-hidden />
        Continue your lessons
      </Link>
      <Link
        href={`/flashcards?lang=${language}`}
        className={brand.ghost}
      >
        <Layers aria-hidden />
        Review your words
      </Link>
    </div>
  );

  if (compact) {
    return (
      <div role="status" className="rounded-[20px] bg-lilac-100 p-4 text-base">
        <p className="text-lg font-extrabold">Your tutor is taking a break.</p>
        <p className="mt-1">You can read this conversation, but new messages can&apos;t be answered right now.</p>
        {links}
      </div>
    );
  }

  return (
    <div role="status" className="m-auto max-w-lg py-6 text-center">
      <MoonStar aria-hidden className="mx-auto h-12 w-12 text-ink-500" />
      <h1 className="mt-4 text-balance text-[32px] font-extrabold leading-[1.1]">Your tutor is taking a break</h1>
      <p className="mt-3 text-pretty text-[17px] text-quiet">
        Conversation practice isn&apos;t available right now. Your lessons and review deck still work, so keep your streak going there.
      </p>
      <div className="flex justify-center">{links}</div>
    </div>
  );
}
