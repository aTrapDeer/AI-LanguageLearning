import { CURRICULUM_LEVELS, getUnitsForLevel, type CurriculumUnit } from "./curriculum";

/**
 * Checkpoints: a scored quiz after every six units, on the words those units taught. Client-safe.
 * They are for finding out what stuck — passing one is never required to move on.
 */

export const CHECKPOINT_UNITS = 6;
export const CHECKPOINT_PASS_PERCENT = 80;

export interface Checkpoint {
  /** Stable id, e.g. "l1-checkpoint-2". Stored with practice sessions. */
  id: string;
  level: number;
  /** 1-based position within the level. */
  number: number;
  title: string;
  units: CurriculumUnit[];
}

const CHECKPOINTS: readonly Checkpoint[] = CURRICULUM_LEVELS.flatMap((level) => {
  const units = getUnitsForLevel(level);
  return Array.from({ length: Math.floor(units.length / CHECKPOINT_UNITS) }, (_, index) => ({
    id: `l${level}-checkpoint-${index + 1}`,
    level,
    number: index + 1,
    title: `Checkpoint ${index + 1}`,
    units: units.slice(index * CHECKPOINT_UNITS, (index + 1) * CHECKPOINT_UNITS),
  }));
});

export function getCheckpointsForLevel(level: number): Checkpoint[] {
  return CHECKPOINTS.filter((checkpoint) => checkpoint.level === level);
}

export function getCheckpointById(id: string): Checkpoint | null {
  return CHECKPOINTS.find((checkpoint) => checkpoint.id === id) ?? null;
}

/** A checkpoint as the path shows it. */
export interface PathCheckpoint {
  id: string;
  number: number;
  title: string;
  /** The unit it comes after. */
  afterUnitId: string;
  unlocked: boolean;
  /** Units of it still to pass. */
  unitsLeft: number;
  passed: boolean;
  /** Best score so far, or null when never finished. */
  bestPercent: number | null;
  passPercent: number;
}

export function toPathCheckpoints(level: number, passedUnitIds: Iterable<string>, bestPercents: ReadonlyMap<string, number>): PathCheckpoint[] {
  const passed = new Set(passedUnitIds);
  return getCheckpointsForLevel(level).map((checkpoint) => {
    const unitsLeft = checkpoint.units.filter((unit) => !passed.has(unit.id)).length;
    const bestPercent = bestPercents.get(checkpoint.id) ?? null;
    return {
      id: checkpoint.id,
      number: checkpoint.number,
      title: checkpoint.title,
      afterUnitId: checkpoint.units[checkpoint.units.length - 1].id,
      unlocked: unitsLeft === 0,
      unitsLeft,
      passed: bestPercent !== null && bestPercent >= CHECKPOINT_PASS_PERCENT,
      bestPercent,
      passPercent: CHECKPOINT_PASS_PERCENT,
    };
  });
}
