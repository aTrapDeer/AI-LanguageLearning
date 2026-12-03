import { clampLevel, MAX_LEVEL } from "@/lib/levels";

/**
 * The level test's rules: pass mark, landing, the weekly limit, time limits, XP and the chance of
 * passing by guessing. Pure and client-safe.
 *
 * A sitting runs level by level from the learner's current level. Each level is a stage; passing level
 * N's stage (at least the pass mark, 85% by default) places the learner at N + 1 and offers level N + 1's
 * stage. The learner lands one level above the last stage passed in a row, and never below where they
 * started.
 */

export const DEFAULT_PASS_MARK = 0.85;
export const DEFAULT_COOLDOWN_DAYS = 7;
/** A stage must be finished within this long of its first item being shown. */
export const STAGE_TIME_LIMIT_MS = 30 * 60 * 1000;
/** Between stages, the offer to go on lapses after this long (the sitting then ends where it stands). */
export const CONTINUE_TIME_LIMIT_MS = 30 * 60 * 1000;
/** The highest level a stage tests (passing it lands on MAX_LEVEL). */
export const HIGHEST_STAGE_LEVEL = MAX_LEVEL - 1;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * `LEVEL_TEST_PASS_MARK`: a fraction (0.85) or a percentage (85). Anything outside 50–100% is ignored,
 * so a typo can't make the test trivial.
 */
export function passMarkFromEnv(env: Record<string, string | undefined> = process.env): number {
  const raw = env.LEVEL_TEST_PASS_MARK?.trim();
  if (!raw) return DEFAULT_PASS_MARK;
  const value = Number(raw);
  if (!Number.isFinite(value)) return DEFAULT_PASS_MARK;
  const fraction = value > 1 ? value / 100 : value;
  return fraction >= 0.5 && fraction <= 1 ? fraction : DEFAULT_PASS_MARK;
}

/** `LEVEL_TEST_COOLDOWN_DAYS`: days between sittings per language (0 allows a new sitting once one ends). */
export function cooldownDaysFromEnv(env: Record<string, string | undefined> = process.env): number {
  const raw = env.LEVEL_TEST_COOLDOWN_DAYS?.trim();
  if (!raw) return DEFAULT_COOLDOWN_DAYS;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 365 ? value : DEFAULT_COOLDOWN_DAYS;
}

/** Correct answers needed out of `total` (rounded up, so 85% of 16 needs 14). */
export function requiredCorrect(total: number, passMark: number = DEFAULT_PASS_MARK): number {
  if (!Number.isFinite(total) || total <= 0) return 1;
  // The epsilon keeps 0.85 × 20 = 17.000000000000004 from asking for 18.
  return Math.min(total, Math.max(1, Math.ceil(passMark * total - 1e-9)));
}

/** A stage with nothing to grade never passes. */
export function stagePassed(correct: number, total: number, passMark: number = DEFAULT_PASS_MARK): boolean {
  return total > 0 && correct >= requiredCorrect(total, passMark);
}

/** The levels a sitting can test, starting at `startLevel` (empty at the top level). */
export function stageLevels(startLevel: number): number[] {
  const start = clampLevel(startLevel);
  const levels: number[] = [];
  for (let level = start; level <= HIGHEST_STAGE_LEVEL; level += 1) levels.push(level);
  return levels;
}

export function hasNextStage(stageLevel: number): boolean {
  return clampLevel(stageLevel) < HIGHEST_STAGE_LEVEL;
}

/**
 * Where a sitting lands: one level above each stage passed in a row from the start (the stages must be
 * consecutive levels from `startLevel`), stopping at the first stage not passed. Never below the start,
 * never above MAX_LEVEL.
 */
export function landingLevel(startLevel: number, stages: ReadonlyArray<{ level: number; passed: boolean }>): number {
  let level = clampLevel(startLevel);
  for (const stage of stages) {
    if (stage.level !== level || !stage.passed) break;
    level = Math.min(MAX_LEVEL, level + 1);
  }
  return level;
}

/** When the next sitting may start, given when the last one started (null: never tested). */
export function nextSittingAt(lastStartedAt: string | null, cooldownDays: number = DEFAULT_COOLDOWN_DAYS): Date | null {
  if (!lastStartedAt) return null;
  const started = Date.parse(lastStartedAt);
  if (Number.isNaN(started)) return null;
  return new Date(started + Math.max(0, cooldownDays) * DAY_MS);
}

export function canStartSitting(lastStartedAt: string | null, now: Date, cooldownDays: number = DEFAULT_COOLDOWN_DAYS): boolean {
  const next = nextSittingAt(lastStartedAt, cooldownDays);
  return next === null || now.getTime() >= next.getTime();
}

/** The latest start time that no longer blocks a new sitting (ISO), for the atomic claim. */
export function cooldownCutoff(now: Date, cooldownDays: number = DEFAULT_COOLDOWN_DAYS): string {
  return new Date(now.getTime() - Math.max(0, cooldownDays) * DAY_MS).toISOString();
}

export const PLACEMENT_XP = {
  /** For finishing a sitting at all. */
  base: 10,
  perStagePassed: 10,
  max: 40,
} as const;

/** XP for one sitting, paid once when it ends. Bounded, and sittings are weekly, so it can't be farmed. */
export function xpForSitting(stagesPassed: number): number {
  const passed = Math.max(0, Math.floor(Number.isFinite(stagesPassed) ? stagesPassed : 0));
  return Math.min(PLACEMENT_XP.max, PLACEMENT_XP.base + PLACEMENT_XP.perStagePassed * passed);
}

/**
 * Probability that answering every item at random gets at least `needed` right, where item i is right
 * by chance with probability p[i] (a Poisson-binomial tail, computed exactly by dynamic programming).
 */
export function chanceOfAtLeast(probabilities: readonly number[], needed: number): number {
  if (needed <= 0) return 1;
  if (needed > probabilities.length) return 0;
  // dist[k] = P(exactly k right so far)
  let dist = [1];
  for (const raw of probabilities) {
    const p = Math.min(1, Math.max(0, raw));
    const next = new Array<number>(dist.length + 1).fill(0);
    for (let k = 0; k < dist.length; k += 1) {
      next[k] += dist[k] * (1 - p);
      next[k + 1] += dist[k] * p;
    }
    dist = next;
  }
  return dist.slice(needed).reduce((sum, value) => sum + value, 0);
}

/** Ordered arrangements of `k` tiles out of `n`: n! / (n - k)!. */
export function arrangements(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let result = 1;
  for (let index = 0; index < k; index += 1) result *= n - index;
  return result;
}

/**
 * Upper bound on guessing a sentence build: the accepted orders over the ways to lay down that many
 * tiles, generously assuming the guesser knows how many tiles to use, and multiplied by the
 * interchangeable orders of tiles that read the same.
 */
export function buildGuessChance(params: { tiles: string[]; solutionLength: number; solutions: number }): number {
  const counts = new Map<string, number>();
  for (const tile of params.tiles) counts.set(tile, (counts.get(tile) ?? 0) + 1);
  let duplicates = 1;
  for (const count of counts.values()) duplicates *= arrangements(count, count);
  const ways = arrangements(params.tiles.length, params.solutionLength);
  return ways > 0 ? Math.min(1, (Math.max(1, params.solutions) * duplicates) / ways) : 1;
}

/**
 * The manual level change (dashboard "Change level"): moving down or staying is free; moving up only
 * happens by passing the level test, never by asking.
 */
export function manualLevelChange(currentLevel: number, requestedLevel: number): "lower" | "same" | "needs_test" {
  const current = clampLevel(currentLevel);
  const requested = clampLevel(requestedLevel);
  if (requested < current) return "lower";
  return requested === current ? "same" : "needs_test";
}
