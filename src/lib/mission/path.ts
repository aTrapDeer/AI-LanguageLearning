/**
 * What the learning path needs to show missions next to units. Server-only.
 *
 *   import { getUnitMission, listMissionSummaries } from "@/lib/mission/path";
 *   import type { MissionSummaryDto } from "@/lib/mission/types";
 *
 *   const mission = await getUnitMission(userId, "de", "l3-transport"); // MissionSummaryDto | null
 *   // mission.unlocked, mission.passed, mission.bestStars, mission.href ("/mission?lang=de&id=m3-train-ticket")
 *
 * For a client screen, `GET /api/missions?language=<code>` returns the same summaries (`missions`), each
 * with `unlockUnit.id` to match against units.
 */

import { getMissionsUnlockedBy } from "./catalogue";
import { listMissionSummaries } from "./service";
import type { MissionSummaryDto } from "./types";
import type { SupportedLanguageCode } from "@/lib/language-config";

export { listMissionSummaries };
export type { MissionSummaryDto };

/** The mission that passing `unitId` unlocks, with this learner's lock state and best result; null if none. */
export async function getUnitMission(userId: string, language: SupportedLanguageCode, unitId: string): Promise<MissionSummaryDto | null> {
  const [mission] = getMissionsUnlockedBy(unitId);
  if (!mission) return null;
  const summaries = await listMissionSummaries(userId, language);
  return summaries.find((summary) => summary.id === mission.id) ?? null;
}
