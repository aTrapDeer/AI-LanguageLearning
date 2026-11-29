import type { ActivityResult } from "@/lib/db/activity";
import type { KnowledgeSessionSummary } from "@/lib/knowledge/evidence";
import type { KnowledgeStatus } from "@/lib/knowledge/rules";
import type { LessonProgress } from "@/lib/lesson/session";
import type { LessonAnswer, LessonPlan } from "@/lib/lesson/types";

/** Request/response shapes of /api/practice/*, shared by the routes and the practice player. Client-safe. */

export interface PracticeTargetInfo {
  word: string;
  translation: string;
  romanization: string | null;
  status: KnowledgeStatus;
}

export type StartPracticeResponse =
  | {
      status: "ready";
      sessionId: string;
      resumed: boolean;
      plan: LessonPlan;
      progress: LessonProgress | null;
      targets: PracticeTargetInfo[];
      /** Set when the session could only be quick checks (no stored sentence fits and none can be written now). */
      notice: string | null;
    }
  /** Nothing needs practice yet. */
  | { status: "empty"; message: string };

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
}

export type PracticeErrorCode = "invalid_request" | "language_not_setup" | "session_not_found" | "incomplete" | "too_fast" | "server_error";
