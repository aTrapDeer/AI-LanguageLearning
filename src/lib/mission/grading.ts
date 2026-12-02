import { objectiveOutcome, type MissionState, type ObjectiveOutcome } from "./engine";

/**
 * Mission grade. Pure.
 *
 *   score = 100 × (0.6 × goal + 0.3 × language + 0.1 × pace), rounded
 *
 * - goal: mean objective credit — met 1, met after a hint 0.6, missed 0. Getting to the end is most of
 *   it, and passing requires it (below).
 * - language: mean over learner turns — understood and needed no correction 1, understood but corrected
 *   0.5, not understood (English, gibberish) 0.
 * - pace: 1 when the learner needed no more turns than there are objectives, falling linearly to 0 when
 *   the whole turn budget was used.
 *
 * Passing means reaching the final point: every objective met (hints allowed). Stars only come with a
 * pass: ★ any pass, ★★ score ≥ 75, ★★★ score ≥ 90 with no hints.
 */

export const GRADE_WEIGHTS = { goal: 0.6, language: 0.3, pace: 0.1 } as const;
export const OBJECTIVE_CREDIT: Readonly<Record<ObjectiveOutcome, number>> = { met: 1, hinted: 0.6, missed: 0 };
export const TWO_STAR_SCORE = 75;
export const THREE_STAR_SCORE = 90;

export interface MissionGrade {
  /** 0–100 */
  score: number;
  stars: 0 | 1 | 2 | 3;
  passed: boolean;
  /** Each part 0..1. */
  goal: number;
  language: number;
  pace: number;
  objectives: Array<{ id: string; outcome: ObjectiveOutcome }>;
  hintsUsed: number;
  objectivesDone: number;
}

const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

export function gradeMission(state: MissionState): MissionGrade {
  const objectives = state.objectives.map((objective) => ({ id: objective.id, outcome: objectiveOutcome(objective) }));
  const total = Math.max(1, objectives.length);
  const goal = clamp01(objectives.reduce((sum, objective) => sum + OBJECTIVE_CREDIT[objective.outcome], 0) / total);

  const turns = state.turns;
  const language = turns.length === 0 ? 0 : clamp01(turns.reduce((sum, turn) => sum + (turn.understood ? (turn.corrected ? 0.5 : 1) : 0), 0) / turns.length);

  const minimum = objectives.length;
  const spare = state.turnBudget - minimum;
  const pace = turns.length === 0 ? 0 : state.turnsUsed <= minimum || spare <= 0 ? 1 : clamp01((state.turnBudget - state.turnsUsed) / spare);

  const score = Math.round(100 * (GRADE_WEIGHTS.goal * goal + GRADE_WEIGHTS.language * language + GRADE_WEIGHTS.pace * pace));
  const objectivesDone = objectives.filter((objective) => objective.outcome !== "missed").length;
  const hintsUsed = objectives.filter((objective) => objective.outcome === "hinted").length;
  const passed = objectives.length > 0 && objectivesDone === objectives.length;

  let stars: MissionGrade["stars"] = 0;
  if (passed) {
    stars = score >= THREE_STAR_SCORE && hintsUsed === 0 ? 3 : score >= TWO_STAR_SCORE ? 2 : 1;
  }

  return { score, stars, passed, goal, language, pace, objectives, hintsUsed, objectivesDone };
}
