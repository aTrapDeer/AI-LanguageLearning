import type { ActivityResult } from "@/lib/db/activity";
import type { PracticeMode } from "@/lib/db/practice";
import type { KnowledgeSessionSummary } from "@/lib/knowledge/evidence";
import type { KnowledgeStatus } from "@/lib/knowledge/rules";
import type { WordStrength } from "@/lib/knowledge/strength";
import type { LessonProgress } from "@/lib/lesson/session";
import type { LessonAnswer, LessonPlan } from "@/lib/lesson/types";

/** Request/response shapes of /api/practice/*, shared by the routes and the practice player. Client-safe. */

export interface PracticeTargetInfo {
  /** `learning.id` (absent in sessions started before word scores). */
  id?: string;
  /** 0–5 when the session was built (absent in older sessions). */
  strength?: WordStrength;
  word: string;
  translation: string;
  romanization: string | null;
  status: KnowledgeStatus;
}

export type StartPracticeResponse =
  | {
      status: "ready";
      sessionId: string;
      mode: PracticeMode;
      /** "Smart practice", "Word workout" or the checkpoint's title. */
      title: string;
      resumed: boolean;
      plan: LessonPlan;
      progress: LessonProgress | null;
      targets: PracticeTargetInfo[];
      /** Set when the session could only be quick checks (no stored sentence fits and none can be written now). */
      notice: string | null;
    }
  /** Nothing needs practice yet. */
  | { status: "empty"; message: string };

/** POST /api/practice/session. `mode` defaults to "smart". */
export interface StartPracticeRequest {
  language: string;
  mode?: PracticeMode;
  /** Word workout: the words to train (at most ten). Without them, starred words first, then the weakest. */
  wordIds?: string[];
  /** Checkpoint: which one, e.g. "l1-checkpoint-1". */
  checkpointId?: string;
}

/** How one word did in a session, over the questions that were about it alone. */
export interface PracticeWordScore {
  id: string;
  word: string;
  translation: string;
  romanization: string | null;
  correct: number;
  total: number;
  /** 0–5, see src/lib/knowledge/strength.ts. */
  strengthBefore: WordStrength;
  strengthAfter: WordStrength;
}

export interface CheckpointResult {
  id: string;
  level: number;
  title: string;
  /** This try, whole percent. */
  percent: number;
  bestPercent: number;
  passPercent: number;
  passed: boolean;
  /** Passed now for the first time. */
  firstPass: boolean;
}

export interface CompletePracticeRequest {
  results: Array<{ stepId: string; answer: LessonAnswer }>;
  localDate?: string | null;
}

export interface CompletePracticeResponse {
  alreadyCompleted: boolean;
  correctCount: number;
  totalCount: number;
  accuracy: number;
  xpAwarded: number;
  activity: ActivityResult | null;
  knowledge: KnowledgeSessionSummary;
  /** Words still needing work after this session. */
  remaining: number;
  mode: PracticeMode;
  words: PracticeWordScore[];
  /** Checkpoints only. */
  checkpoint: CheckpointResult | null;
}

export type PracticeErrorCode = "invalid_request" | "checkpoint_locked" | "language_not_setup" | "session_not_found" | "incomplete" | "too_fast" | "server_error";
