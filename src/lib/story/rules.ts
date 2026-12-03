/**
 * XP for stories. Pure and client-safe.
 *
 * A story is worth a fixed amount at a given best score: a completion bonus plus a little per right
 * answer. The first completion pays what that score is worth; a replay pays only what an improved best
 * adds, so no story can ever pay more than a perfect first run (replaying for XP earns nothing).
 */

export const STORY_XP = {
  completion: 5,
  perCorrect: 3,
} as const;

/** Total XP a story is worth to a learner whose best is `correct` of `total`. */
export function storyXpWorth(correct: number, total: number): number {
  const questions = Math.max(0, Math.floor(Number.isFinite(total) ? total : 0));
  const right = Math.min(questions, Math.max(0, Math.floor(Number.isFinite(correct) ? correct : 0)));
  return STORY_XP.completion + right * STORY_XP.perCorrect;
}

/** XP this completion earns, given the XP the learner already earned from the same story. */
export function xpForStoryCompletion(params: { correct: number; total: number; alreadyEarned: number }): number {
  const earned = Math.max(0, Math.floor(Number.isFinite(params.alreadyEarned) ? params.alreadyEarned : 0));
  return Math.max(0, storyXpWorth(params.correct, params.total) - earned);
}
