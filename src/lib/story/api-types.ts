import type { PathCheckpoint } from "@/lib/checkpoints";
import type { ActivityResult } from "@/lib/db/activity";
import type { KnowledgeSessionSummary } from "@/lib/knowledge/evidence";
import type { PathResponse, PathUnit } from "@/lib/lesson/api-types";
import type { SpeakerGender } from "./content";
import type { TranscriptPolicy } from "./policy";
import type { PublicStoryQuestion } from "./questions";

/** Request/response shapes of /api/stories/*, shared by the routes and the player. Client-safe. */

export type StoryErrorCode =
  | "invalid_request"
  | "language_not_setup"
  | "unit_not_found"
  | "unit_locked"
  | "story_unavailable"
  | "story_failed"
  | "ai_quota_exceeded"
  | "attempt_not_found"
  | "attempt_completed"
  | "incomplete"
  | "server_error";

export interface StorySpeakerView {
  name: string;
  romanization: string | null;
  gender: SpeakerGender;
  /** The built-in voice that reads this speaker's lines (part of each line's clip URL). */
  voice: string;
}

export interface StoryLineView {
  index: number;
  speaker: 0 | 1;
  text: string;
  romanization: string | null;
  translation: string;
  voice: string;
}

export interface StartStoryResponse {
  status: "ready";
  attemptId: string;
  storyId: string;
  language: string;
  unit: { id: string; title: string; emoji: string; level: number };
  title: string;
  setting: string;
  speakers: [StorySpeakerView, StorySpeakerView];
  lines: StoryLineView[];
  questions: PublicStoryQuestion[];
  policy: TranscriptPolicy;
  /** The level the policy was chosen for (the higher of the learner's and the story's). */
  policyLevel: number;
  best: { correct: number; total: number } | null;
  completions: number;
}

/** The story is still being written by another request: ask again shortly. */
export interface StoryPreparingResponse {
  status: "preparing";
}

export interface AnswerStoryRequest {
  attemptId: string;
  questionId: string;
  optionId: string;
}

export interface AnswerStoryResponse {
  questionId: string;
  /** The answer that counts (the first one given). */
  optionId: string;
  correct: boolean;
  correctOptionId: string;
  /** 0-based indices of the lines that answer the question. */
  evidence: number[];
  /** The question had been answered before; this is the earlier answer's result. */
  alreadyAnswered: boolean;
}

export interface CompleteStoryRequest {
  attemptId: string;
  localDate?: string | null;
}

export interface CompleteStoryResponse {
  alreadyCompleted: boolean;
  storyId: string;
  unitId: string;
  correctCount: number;
  totalCount: number;
  accuracy: number;
  xpAwarded: number;
  firstCompletion: boolean;
  /** A replay that beat the previous best. */
  improved: boolean;
  best: { correct: number; total: number };
  transcriptRevealed: boolean;
  results: Array<{ questionId: string; correct: boolean }>;
  /** Null when the attempt had already been completed. */
  activity: ActivityResult | null;
  knowledge: KnowledgeSessionSummary;
}

/** A unit's story on the path: present once the unit's lesson is passed. */
export interface UnitStoryStatus {
  /** A story exists or can be written now. */
  available: boolean;
  ready: boolean;
  completed: boolean;
  bestCorrect: number | null;
  bestTotal: number | null;
}

/** The role-play mission that passing a unit unlocks, as the path shows it. */
export interface UnitMissionLink {
  id: string;
  title: string;
  emoji: string;
  unlocked: boolean;
  passed: boolean;
  bestStars: number;
  lockReason: string | null;
  href: string;
}

export type StoryPathUnit = PathUnit & { story?: UnitStoryStatus | null; mission?: UnitMissionLink | null };
export type StoryPathResponse = Omit<PathResponse, "units"> & { units: StoryPathUnit[]; checkpoints?: PathCheckpoint[] };
