import type { Metadata } from "next";
import { MissionList } from "@/components/mission/mission-list";
import { MissionPlayer } from "@/components/mission/mission-player";
import { getMission } from "@/lib/mission/catalogue";
import { firstParam, requireLearner, resolveLearnerLanguage } from "@/lib/tutor/page-auth";

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export const metadata: Metadata = {
  title: "Missions · Laingfy",
  description: "Goal-directed role-play conversations, graded at the end.",
};

/** /mission?lang=<code> lists the missions; /mission?lang=<code>&id=<mission> plays one. */
export default async function MissionPage({ searchParams }: PageProps) {
  const query = await searchParams;
  const requestedId = firstParam(query.id);
  const mission = getMission(requestedId);
  const selfUrl = (code: string) => `/mission?${new URLSearchParams({ lang: code, ...(mission ? { id: mission.id } : {}) }).toString()}`;
  const user = await requireLearner(selfUrl(firstParam(query.lang) ?? ""));
  const language = resolveLearnerLanguage(user, firstParam(query.lang), selfUrl);

  return mission ? (
    <MissionPlayer key={`${language}:${mission.id}`} language={language} missionId={mission.id} />
  ) : (
    <MissionList key={language} language={language} />
  );
}
