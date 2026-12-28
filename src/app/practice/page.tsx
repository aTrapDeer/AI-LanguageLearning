"use client";

import { Loader2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo } from "react";
import { useRequireAccount } from "@/components/dashboard/use-require-account";
import { BrandBackground } from "@/components/learn";
import { PracticePlayer } from "@/components/practice/practice-player";
import { useLanguage } from "@/contexts/language-context";
import { isSupportedLanguageCode } from "@/lib/language-config";
import type { StartPracticeRequest } from "@/lib/practice/types";

function Loading() {
  return (
    <div className="relative isolate flex min-h-[100dvh] items-center justify-center text-white">
      <BrandBackground className="-z-10 fixed" />
      <Loader2 aria-label="Loading" className="h-8 w-8 animate-spin" />
    </div>
  );
}

function PracticePageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { selectedLanguage } = useLanguage();
  const ready = useRequireAccount("/practice");
  const langParam = searchParams.get("lang");
  const language = isSupportedLanguageCode(langParam) ? langParam : null;
  const fallback = selectedLanguage?.code ?? null;
  const mode = searchParams.get("mode");
  const words = searchParams.get("words");
  const checkpoint = searchParams.get("checkpoint");
  const request = useMemo<StartPracticeRequest | null>(() => {
    if (!language) return null;
    if (mode === "words") return { language, mode, wordIds: words ? words.split(",").filter(Boolean) : [] };
    if (mode === "checkpoint" && checkpoint) return { language, mode, checkpointId: checkpoint };
    return { language };
  }, [checkpoint, language, mode, words]);

  useEffect(() => {
    if (!language && fallback) router.replace(`/practice?lang=${encodeURIComponent(fallback)}`);
  }, [language, fallback, router]);

  if (!ready || !request) return <Loading />;
  return <PracticePlayer key={JSON.stringify(request)} request={request} />;
}

/**
 * /practice?lang=<code> — Smart practice.
 *   &mode=words[&words=<id>,<id>] — a word workout on those words, or on starred and weak ones.
 *   &mode=checkpoint&checkpoint=<id> — a checkpoint.
 */
export default function PracticePage() {
  return (
    <Suspense fallback={<Loading />}>
      <PracticePageContent />
    </Suspense>
  );
}
