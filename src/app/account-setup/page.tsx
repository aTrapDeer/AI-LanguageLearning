"use client";

import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef } from "react";
import { AccountSetup } from "@/components/auth/account-setup";
import { AuthLayout } from "@/components/auth/auth-layout";
import { isSupportedLanguageCode } from "@/lib/language-config";
import { parseStarterWords } from "@/lib/starter-lesson";

function Waiting({ language }: { language?: string }) {
  return (
    <AuthLayout language={language} wide>
      <p role="status" className="py-24 text-center text-[17px] font-bold">
        One moment…
      </p>
    </AuthLayout>
  );
}

function AccountSetupContent() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const saved = useRef(false);

  const requested = searchParams.get("lang");
  const language = isSupportedLanguageCode(requested) ? requested : null;
  const wordsParam = searchParams.get("words");
  const query = searchParams.toString();
  const setupDone = Boolean(session?.user?.accountSetup);
  const alreadyLearning = Boolean(language && session?.user?.learningLanguages?.includes(language));
  /** From the landing page into an account that already learns this language: just add the words. */
  const joinsExisting = setupDone && alreadyLearning && searchParams.get("mode") !== "add-language";

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace(`/login?callbackUrl=${encodeURIComponent(`/account-setup${query ? `?${query}` : ""}`)}`);
      return;
    }
    if (status !== "authenticated" || !setupDone || saved.current) return;
    if (!language) {
      router.replace("/dashboard");
      return;
    }
    if (!joinsExisting) return;

    saved.current = true;
    void (async () => {
      const response = await fetch("/api/user/account-setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ learningLanguages: [language], activeLanguage: language, starterWords: parseStarterWords(wordsParam) }),
      }).catch(() => null);
      if (!response?.ok) console.error("Could not add the words from the first lesson");
      // A full load, so every part of the page picks up the language.
      window.location.replace("/dashboard");
    })();
  }, [joinsExisting, language, query, router, setupDone, status, wordsParam]);

  if (status !== "authenticated" || (setupDone && !language) || joinsExisting) {
    return <Waiting language={language ?? undefined} />;
  }

  return <AccountSetup initialLanguage={language} starterWords={parseStarterWords(wordsParam)} addingLanguage={setupDone} redirectTo={searchParams.get("redirect")} />;
}

export default function AccountSetupPage() {
  return (
    <Suspense fallback={<Waiting />}>
      <AccountSetupContent />
    </Suspense>
  );
}
