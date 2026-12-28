/** JSON shapes exchanged between the review API routes and the review UI. Client-safe. */

import type { KnowledgeCounts } from "../db/knowledge";
import type { WordEvent } from "../db/words";
import type { KnowledgeStatus } from "../knowledge/rules";
import type { WordStrength } from "../knowledge/strength";
import type { ChoiceOption, TargetText } from "../lesson/types";
import type { Maturity, ReviewGrade, SrsState } from "../srs";

/** recognize: show the target word, recall the meaning. produce: show the meaning, recall the word. */
export type CardDirection = "recognize" | "produce";

export interface ReviewCardData {
  id: string;
  word: string;
  translation: string;
  romanization: string | null;
  exampleSentence: string | null;
  exampleTranslation: string | null;
  /** The word's picture, shown with the answer; null when it has none. */
  imageUrl: string | null;
  maturity: Maturity;
  direction: CardDirection;
  srs: SrsState;
  /** Set for quick checks: a multiple-choice question graded by the server instead of a self-graded card. */
  check?: ReviewCheck | null;
}

export interface ReviewCheck {
  /** toEnglish: pick the meaning of the word. toTarget: pick the word for the meaning. */
  direction: "toEnglish" | "toTarget";
  prompt: TargetText;
  options: ChoiceOption[];
  answerId: string;
}

export interface ReviewSessionData {
  sessionId: string;
  language: string;
  cards: ReviewCardData[];
  /** Words generated for this session because the deck was thin. */
  newWordsAdded: number;
}

export type StartSessionResponse =
  | { status: "ready"; session: ReviewSessionData }
  /** The deck has words but none are due. */
  | { status: "caught_up"; nextDueAt: string | null; deckSize: number; canAddNewWords: boolean }
  /** No words in the deck and none could be generated. */
  | { status: "empty"; canAddNewWords: boolean; message: string | null };

export interface GradeResponse {
  itemId: string;
  grade: ReviewGrade;
  /** Quick checks only: whether the chosen option was right. */
  correct?: boolean;
  /** The server keeps the card in this session (it was graded "again" and has tries left). */
  requeue: boolean;
  srs: SrsState;
  maturity: Maturity;
  nextReview: string;
}

export interface CompleteResponse {
  reviewed: number;
  correct: number;
  /** 0..1 */
  accuracy: number;
  xpGained: number;
  totalXp: number | null;
  streak: { current: number; longest: number; todayDone: boolean } | null;
  /** Today's activity was the one that extended the streak. */
  streakExtended: boolean;
  dailyXp: number | null;
  dailyGoal: number | null;
  goalJustReached: boolean;
  /** Cards due right now after this session. */
  dueCount: number;
  /** Earliest upcoming review (ISO), or null when the deck is empty. */
  nextDueAt: string | null;
}

export interface ReviewStatusResponse {
  language: string;
  dueCount: number;
  nextDueAt: string | null;
  deckSize: number;
  /** New words can be generated right now (AI configured and today's cap not reached). */
  canAddNewWords: boolean;
}

export interface VocabularyListItem {
  id: string;
  word: string;
  translation: string;
  romanization: string | null;
  exampleSentence: string | null;
  maturity: Maturity;
  source: string;
  nextReview: string;
  lapses: number;
  status: KnowledgeStatus;
  inDeck: boolean;
  /** Starred by the learner to focus on. */
  focused: boolean;
  /** 0 (new) – 5 (solid); see src/lib/knowledge/strength.ts. */
  strength: WordStrength;
}

/** GET /api/vocabulary/:id — one word with everything tracked about it. */
export interface WordDetailResponse {
  word: VocabularyListItem;
  exampleTranslation: string | null;
  addedAt: string;
  lastSeenAt: string | null;
  recognition: { correct: number; wrong: number };
  recall: { correct: number; wrong: number };
  /** Times it was used correctly inside a sentence. */
  inSentences: number;
  /** Separate days it was recalled on (two make it known). */
  strongDays: number;
  /** Its latest answers on its own, newest first. Empty for words last answered before history was kept. */
  history: WordEvent[];
}

export interface VocabularyListResponse {
  /** Starred words in this language. */
  focusCount: number;
  counts: { total: number; new: number; learning: number; young: number; mature: number };
  /** Every tracked word (including ones met only in sentences) by what the learner can be said to know. */
  knowledge: KnowledgeCounts;
  weakest: VocabularyListItem[];
  items: VocabularyListItem[];
  hasMore: boolean;
}

export interface DailyHistoryEntry {
  date: string;
  xp: number;
  goalMet: boolean;
}

export interface GoalResponse {
  goal: number;
  options: number[];
  /** Oldest first, ending today. */
  history: DailyHistoryEntry[];
}
