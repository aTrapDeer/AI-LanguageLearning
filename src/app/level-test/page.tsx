import type { Metadata } from "next";
import { LevelTestView } from "@/components/level-test/level-test-view";
import { firstParam, requireLearner, resolveLearnerLanguage } from "@/lib/tutor/page-auth";

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export const metadata: Metadata = {
  title: "Level test · Laingfy",
  description: "Test out of your level: pass and move up, a level at a time.",
};

/** /level-test?lang=<code>: test out of the current level (and the ones after it, one at a time). */
export default async function LevelTestPage({ searchParams }: PageProps) {
  const query = await searchParams;
  const selfUrl = (code: string) => `/level-test?${new URLSearchParams({ lang: code }).toString()}`;
  const user = await requireLearner(selfUrl(firstParam(query.lang) ?? ""));
  const language = resolveLearnerLanguage(user, firstParam(query.lang), selfUrl);
  return <LevelTestView key={language} language={language} />;
}
