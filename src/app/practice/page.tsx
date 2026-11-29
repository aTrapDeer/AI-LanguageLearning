"use client";

import { Loader2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { useRequireAccount } from "@/components/dashboard/use-require-account";
import { BrandBackground } from "@/components/learn";
import { PracticePlayer } from "@/components/practice/practice-player";
import { useLanguage } from "@/contexts/language-context";
import { isSupportedLanguageCode } from "@/lib/language-config";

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

  useEffect(() => {
    if (!language && fallback) router.replace(`/practice?lang=${encodeURIComponent(fallback)}`);
  }, [language, fallback, router]);

  if (!ready || !language) return <Loading />;
  return <PracticePlayer key={language} language={language} />;
}

/** /practice?lang=<code> — Smart practice. */
export default function PracticePage() {
  return (
    <Suspense fallback={<Loading />}>
      <PracticePageContent />
    </Suspense>
  );
}
