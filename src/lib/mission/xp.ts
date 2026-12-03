import type { MissionGrade } from "./grading";

/**
 * Mission XP. Pure.
 *
 * An attempt is worth a "value": a pass pays 15 + 5 per star (20/25/30); an attempt that didn't pass
 * pays 2 per objective done, at most 8, for the effort. Each mission pays out at most its best value
 * ever: an attempt earns `max(0, value − best value already paid for this mission)`. So the first pass
 * pays in full, a better later grade pays only the difference, and replays or repeated failures earn
 * nothing more. The server computes the value from its own state; the client never sends a score.
 */

export const MISSION_XP = { passBase: 15, perStar: 5, effortPerObjective: 2, effortMax: 8 } as const;

export function missionXpValue(grade: Pick<MissionGrade, "passed" | "stars" | "objectivesDone">): number {
  if (grade.passed) {
    return MISSION_XP.passBase + MISSION_XP.perStar * Math.min(3, Math.max(0, Math.floor(grade.stars)));
  }
  return Math.min(MISSION_XP.effortMax, MISSION_XP.effortPerObjective * Math.max(0, Math.floor(grade.objectivesDone)));
}

export function missionPayout(value: number, bestValuePaidBefore: number): number {
  const safe = (n: number) => (Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);
  return Math.max(0, safe(value) - safe(bestValuePaidBefore));
}
