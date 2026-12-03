import type { EndReason, ObjectiveOutcome } from "./engine";
import type { MissionCorrection } from "./schema";

/** JSON shapes shared by the mission routes, the mission screens and the learning path. Client-safe. */

export type MissionObjectiveStatus = "open" | ObjectiveOutcome;

export interface MissionObjectiveDto {
  id: string;
  label: string;
  /** "open" while the mission runs; "missed" only once it is over. */
  status: MissionObjectiveStatus;
  hintUsed: boolean;
}

export interface MissionUnitRef {
  id: string;
  title: string;
  emoji: string;
}

export interface MissionBriefingDto {
  id: string;
  level: number;
  title: string;
  emoji: string;
  characterName: string;
  characterRole: string;
  setting: string;
  goal: string;
  details: string[];
  objectives: Array<{ id: string; label: string }>;
  turnBudget: number;
  unlockUnit: MissionUnitRef | null;
}

export type MissionMessageDto =
  | { id: string; role: "character"; text: string; romanization: string | null; translation: string | null }
  | { id: string; role: "learner"; text: string; understood: boolean; credited: string[]; correction: MissionCorrection | null }
  | { id: string; role: "hint"; objectiveId: string; text: string; romanization: string | null; translation: string | null };

export interface MissionActivityDto {
  xpGained: number;
  dailyXp: number;
  dailyGoal: number;
  goalJustReached: boolean;
  streak: number;
}

export interface MissionResultObjectiveDto {
  id: string;
  label: string;
  outcome: ObjectiveOutcome;
  /** "What you could have said": a model line for this objective. */
  phrase: { text: string; romanization: string | null; translation: string } | null;
}

export interface MissionResultDto {
  score: number;
  stars: number;
  passed: boolean;
  endReason: EndReason;
  /** Grade parts, each 0..1. */
  goal: number;
  language: number;
  pace: number;
  objectives: MissionResultObjectiveDto[];
  corrections: MissionCorrection[];
  xpAwarded: number;
  /** Only in the response that finished the mission. */
  activity: MissionActivityDto | null;
  completedAt: string | null;
}

export interface MissionAttemptDto {
  id: string;
  missionId: string;
  status: "active" | "completed" | "abandoned";
  turnsUsed: number;
  turnBudget: number;
  turnsLeft: number;
  nextObjectiveId: string | null;
  objectives: MissionObjectiveDto[];
  messages: MissionMessageDto[];
  result: MissionResultDto | null;
}

/** One mission in a list (the missions screen, the tutor picker, the dashboard, the learning path). */
export interface MissionSummaryDto {
  id: string;
  level: number;
  title: string;
  emoji: string;
  goal: string;
  characterName: string;
  unlockUnit: MissionUnitRef | null;
  unlocked: boolean;
  /** Why it is locked, for the learner ("Pass “Getting Around” to unlock this mission."). */
  lockReason: string | null;
  passed: boolean;
  /** 0–3; 0 when never passed. */
  bestStars: number;
  /** 0–100, or null when never finished. */
  bestScore: number | null;
  activeAttemptId: string | null;
  objectiveCount: number;
  turnBudget: number;
  /** `/mission?lang=…&id=…` */
  href: string;
}

export interface MissionListResponse {
  /** False when no OpenAI key is configured. */
  available: boolean;
  language: string;
  learnerLevel: number;
  /** Mission attempts allowed per UTC day, or null when uncapped. */
  dailyLimit: number | null;
  attemptsToday: number;
  missions: MissionSummaryDto[];
  /** The mission to suggest next: in progress, else the first unlocked one not passed yet. */
  nextMissionId: string | null;
}

export interface MissionDetailResponse {
  available: boolean;
  language: string;
  mission: MissionBriefingDto;
  summary: MissionSummaryDto;
  /** The attempt to resume, if one is running. */
  attempt: MissionAttemptDto | null;
  lastResult: { score: number; stars: number; passed: boolean; completedAt: string | null } | null;
  dailyLimit: number | null;
  attemptsToday: number;
}

export interface MissionTurnResponse {
  attempt: MissionAttemptDto;
  turn: { credited: string[]; understood: boolean };
  /** Set when this turn finished the mission and there is another mission to try. */
  nextMissionId: string | null;
}

export interface MissionHintResponse {
  attempt: MissionAttemptDto;
}

export interface MissionEndResponse {
  attempt: MissionAttemptDto;
  nextMissionId: string | null;
}

export interface MissionApiError {
  error: string;
  code?: string;
}
