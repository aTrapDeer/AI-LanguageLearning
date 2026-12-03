import { clampLevel } from "@/lib/levels";

/**
 * How a story looks and how much help the learner gets, as a function of level. Pure and client-safe.
 *
 * Support fades as the learner advances: early on the transcript is the main way in (listen and read),
 * later it is a safety net, and from level 7 the ear has to do the work until the questions are done.
 */

export type TranscriptVisibility =
  /** The dialogue's text is on screen while it plays. */
  | "visible"
  /** Hidden by default; one tap shows it (noted in the result, no penalty). */
  | "revealable"
  /** Hidden until every question is answered. */
  | "after_questions";

export type TranslationAccess =
  /** Tap a line for its English at any time. */
  | "tap"
  /** English appears once the questions are answered (and for the line that answers each question). */
  | "after_questions";

export interface TranscriptPolicy {
  transcript: TranscriptVisibility;
  translations: TranslationAccess;
  /** Show the reading aid (Pinyin etc.) under visible lines. */
  romanization: boolean;
  /** One line for the learner about the support they get at this level. */
  hint: string;
}

/**
 * The policy for a learner at `level` (the higher of the learner's level and the story's, so a story
 * replayed later is heard with the support that fits where the learner is now).
 *   1–2  transcript shown, tap any line for English
 *   3–4  transcript shown, English after the questions
 *   5–6  transcript hidden but one tap away
 *   7+   no transcript until the questions are answered
 */
export function transcriptPolicy(level: number): TranscriptPolicy {
  const value = clampLevel(level);
  if (value <= 2) {
    return { transcript: "visible", translations: "tap", romanization: true, hint: "Read along as you listen. Tap a line to see it in English." };
  }
  if (value <= 4) {
    return { transcript: "visible", translations: "after_questions", romanization: true, hint: "Read along as you listen. English comes after the questions." };
  }
  if (value <= 6) {
    return { transcript: "revealable", translations: "after_questions", romanization: false, hint: "Listen first. You can show the transcript if you need it." };
  }
  return { transcript: "after_questions", translations: "after_questions", romanization: false, hint: "Listen closely: the transcript appears after the questions." };
}

export type QuestionLanguage = "en" | "target";

export interface StoryShape {
  /** Dialogue lines the prompt asks for. */
  minLines: number;
  maxLines: number;
  /** Characters per line the prompt asks for (validation allows some slack). */
  lineChars: number;
  /** Questions the prompt asks for; a story keeps at most this many. */
  questions: number;
  questionLanguage: QuestionLanguage;
  /** Questions may ask what a line implies, not only what it says. */
  inference: boolean;
}

/**
 * Story size per level. Short at the start (six to eight brief lines), growing slowly, and capped at
 * twelve lines so a story's audio stays well under a minute (one stored clip per line).
 */
export function storyShape(level: number): StoryShape {
  const value = clampLevel(level);
  if (value <= 2) return { minLines: 6, maxLines: 8, lineChars: value === 1 ? 60 : 70, questions: 4, questionLanguage: "en", inference: false };
  if (value <= 4) return { minLines: 7, maxLines: 9, lineChars: 90, questions: value === 3 ? 4 : 5, questionLanguage: "en", inference: false };
  if (value <= 6) return { minLines: 8, maxLines: 10, lineChars: 120, questions: 5, questionLanguage: "target", inference: value === 6 };
  return { minLines: 9, maxLines: 12, lineChars: 150, questions: 5, questionLanguage: "target", inference: true };
}

/** Hard limits whatever the level: more lines than this is never accepted (audio cost). */
export const MAX_STORY_LINES = 12;
export const MIN_STORY_LINES = 4;
export const MIN_STORY_QUESTIONS = 3;
export const MAX_STORY_QUESTIONS = 5;
