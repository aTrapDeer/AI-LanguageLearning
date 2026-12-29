"use client";

import { useSession } from "next-auth/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { isCurriculumUnitId } from "@/lib/curriculum";
import { resolveLanguageCode } from "@/lib/language-config";
import { StoryPlayer } from "./story-player";

function Loading() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center" role="status" aria-live="polite">
      <div className="h-10 w-10 animate-spin rounded-full border-4 border-lilac-300 border-t-ink-500" />
      <span className="sr-only">Loading…</span>
    </div>
  );
}

/** /learn/story?lang=<code>&unit=<unitId>: a unit's listening story. A bad link goes back to the path. */
export function StoryRoute() {
  const { status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const language = resolveLanguageCode(searchParams.get("lang"));
  const unit = searchParams.get("unit");
  const valid = Boolean(language && isCurriculumUnitId(unit));

  useEffect(() => {
    if (status === "unauthenticated") {
      const query = searchParams.toString();
      router.replace(`/login?callbackUrl=${encodeURIComponent(`${pathname}${query ? `?${query}` : ""}`)}`);
    } else if (status === "authenticated" && !valid) {
      router.replace(language ? `/learn/journey?lang=${encodeURIComponent(language)}` : "/learn/journey");
    }
  }, [language, pathname, router, searchParams, status, valid]);

  if (status !== "authenticated" || !valid || !language || !unit) return <Loading />;
  return <StoryPlayer key={`${language}:${unit}`} language={language} unitId={unit} />;
}
