import type { MissionCorrection, MissionOpeningOutput, MissionPhrase, MissionTurnOutput } from "./schema";
import { MAX_MISSION_MESSAGE_LENGTH } from "./schema";

/**
 * The mission state machine. Pure: the server loads the state, applies one learner turn (or a hint, or
 * an early end) and stores the result. The model only *reports* what it thinks the learner did; this
 * module decides what counts.
 */

export type EndReason = "goal" | "turns" | "ended";
export type ObjectiveOutcome = "met" | "hinted" | "missed";

export interface ObjectiveProgress {
  id: string;
  met: boolean;
  /** A hint for this objective was revealed while it was still open. */
  hintUsed: boolean;
  /** 1-based learner turn that met it. */
  metTurn: number | null;
}

export interface LearnerTurnRecord {
  understood: boolean;
  corrected: boolean;
  credited: string[];
}

export interface StoredCorrection extends MissionCorrection {
  /** The learner message it came from. */
  context: string;
}

export interface MissionState {
  v: 1;
  missionId: string;
  turnBudget: number;
  turnsUsed: number;
  objectives: ObjectiveProgress[];
  /** The latest model line per objective id (from the pooled opening, refreshed by turn hints). */
  phrases: Record<string, MissionPhrase>;
  turns: LearnerTurnRecord[];
  corrections: StoredCorrection[];
  lastLearnerMessage: string | null;
  done: boolean;
  endReason: EndReason | null;
}

/** The parts of a mission the engine needs (a definition or a localized mission both fit). */
export interface EngineMission {
  id: string;
  objectives: ReadonlyArray<{ id: string; requires?: readonly string[] }>;
}

const MAX_STORED_CORRECTIONS = 12;

export function createInitialState(mission: EngineMission, turnBudget: number, opening: Pick<MissionOpeningOutput, "phrases"> | null): MissionState {
  const ids = new Set(mission.objectives.map((objective) => objective.id));
  const phrases: Record<string, MissionPhrase> = {};
  for (const phrase of opening?.phrases ?? []) {
    if (ids.has(phrase.objectiveId) && !phrases[phrase.objectiveId]) phrases[phrase.objectiveId] = phrase;
  }
  return {
    v: 1,
    missionId: mission.id,
    turnBudget: Math.max(1, Math.floor(turnBudget)),
    turnsUsed: 0,
    objectives: mission.objectives.map((objective) => ({ id: objective.id, met: false, hintUsed: false, metTurn: null })),
    phrases,
    turns: [],
    corrections: [],
    lastLearnerMessage: null,
    done: false,
    endReason: null,
  };
}

/** Defensive read of a stored state; null when it is not a state this engine wrote for `mission`. */
export function readState(value: unknown, mission: EngineMission): MissionState | null {
  const state = value as MissionState | null;
  if (!state || state.v !== 1 || state.missionId !== mission.id || !Array.isArray(state.objectives) || !Array.isArray(state.turns)) return null;
  const ids = mission.objectives.map((objective) => objective.id);
  if (state.objectives.length !== ids.length || state.objectives.some((objective, index) => objective.id !== ids[index])) return null;
  return state;
}

function requirementsMet(mission: EngineMission, objectiveId: string, met: Set<string>): boolean {
  const objective = mission.objectives.find((item) => item.id === objectiveId);
  return Boolean(objective) && (objective!.requires ?? []).every((id) => met.has(id));
}

function metIds(state: MissionState): Set<string> {
  return new Set(state.objectives.filter((objective) => objective.met).map((objective) => objective.id));
}

/** The objective the character steers towards: the first open one whose prerequisites are met. */
export function nextOpenObjective(state: MissionState, mission: EngineMission): string | null {
  const met = metIds(state);
  return state.objectives.find((objective) => !objective.met && requirementsMet(mission, objective.id, met))?.id ?? null;
}

export function objectiveOutcome(objective: ObjectiveProgress): ObjectiveOutcome {
  if (!objective.met) return "missed";
  return objective.hintUsed ? "hinted" : "met";
}

export function turnsLeft(state: MissionState): number {
  return Math.max(0, state.turnBudget - state.turnsUsed);
}

const SCRIPT_CHECKS: Record<string, RegExp> = {
  zh: /\p{Script=Han}/u,
  ko: /\p{Script=Hangul}/u,
  ar: /\p{Script=Arabic}/u,
};

/**
 * For languages with their own script, a message without a single character of it (English, or a
 * romanization only) cannot be understandable target language, whatever the model says.
 */
export function hasTargetScript(text: string, language: string): boolean {
  const check = SCRIPT_CHECKS[language];
  return check ? check.test(text) : true;
}

function comparable(text: string): string {
  return text
    .toLocaleLowerCase()
    .replace(/[\p{P}\p{S}\s]+/gu, " ")
    .trim();
}

export type MessageCheck =
  | { ok: true; text: string }
  | { ok: false; code: "empty" | "too_long" | "no_letters" | "repeat" | "mission_over"; error: string };

/** Checks a learner message before any model call: these never cost a turn or a request. */
export function checkLearnerMessage(raw: unknown, state: MissionState): MessageCheck {
  if (state.done) return { ok: false, code: "mission_over", error: "This mission is already over." };
  const text = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (!text) return { ok: false, code: "empty", error: "Say something first." };
  if (text.length > MAX_MISSION_MESSAGE_LENGTH) {
    return { ok: false, code: "too_long", error: `Keep it under ${MAX_MISSION_MESSAGE_LENGTH} characters — short lines work best.` };
  }
  if ((text.match(/\p{L}/gu)?.length ?? 0) < 1) return { ok: false, code: "no_letters", error: "Try saying it in words." };
  if (state.lastLearnerMessage && comparable(state.lastLearnerMessage) === comparable(text)) {
    return { ok: false, code: "repeat", error: "You just said that. Try saying something new." };
  }
  return { ok: true, text };
}

export interface TurnResult {
  state: MissionState;
  /** Objective ids this turn met, in mission order. */
  credited: string[];
  /** Ids the model reported that did not count (unknown, already met, out of order, not understood). */
  rejected: string[];
  understood: boolean;
  correction: MissionCorrection | null;
}

/**
 * Applies one learner turn. Only ids of objectives that are still open, known, and whose prerequisites
 * are met (counting ones met earlier in the same message) are credited, and only when the message was
 * understandable target-language text. The turn always counts against the budget.
 */
export function applyTurn(params: {
  state: MissionState;
  mission: EngineMission;
  language: string;
  message: string;
  output: MissionTurnOutput;
}): TurnResult {
  const { mission, language, message, output } = params;
  if (params.state.done) throw new Error("Mission is already over");

  const state: MissionState = structuredClone(params.state);
  const understood = output.understood && hasTargetScript(message, language);
  const reported = Array.from(new Set(output.completed));
  const candidates = new Set(understood ? reported : []);
  const met = metIds(state);
  const turnNumber = state.turnsUsed + 1;
  const credited: string[] = [];

  // In mission order, so an objective and the one that requires it can both count in one message.
  for (const objective of state.objectives) {
    if (objective.met || !candidates.has(objective.id) || !requirementsMet(mission, objective.id, met)) continue;
    objective.met = true;
    objective.metTurn = turnNumber;
    met.add(objective.id);
    credited.push(objective.id);
  }
  const rejected = reported.filter((id) => !credited.includes(id));

  const correction = understood ? output.correction : null;
  if (correction) {
    state.corrections = [...state.corrections, { ...correction, context: message }].slice(-MAX_STORED_CORRECTIONS);
  }

  state.turnsUsed = turnNumber;
  state.turns = [...state.turns, { understood, corrected: Boolean(correction), credited }];
  state.lastLearnerMessage = message;

  // A fresh line for the objective the character now steers towards replaces the pooled one.
  const next = nextOpenObjective(state, mission);
  if (output.hint && next && output.hint.objectiveId === next) {
    state.phrases = { ...state.phrases, [next]: output.hint };
  }

  if (state.objectives.every((objective) => objective.met)) {
    state.done = true;
    state.endReason = "goal";
  } else if (state.turnsUsed >= state.turnBudget) {
    state.done = true;
    state.endReason = "turns";
  }

  return { state, credited, rejected, understood, correction };
}

export interface HintResult {
  state: MissionState;
  objectiveId: string;
  phrase: MissionPhrase | null;
  /** The hint for this objective had already been revealed (no further penalty). */
  alreadyUsed: boolean;
}

/** Reveals a line for the next open objective and marks that objective as hinted. Null when none is open. */
export function revealHint(current: MissionState, mission: EngineMission): HintResult | null {
  if (current.done) return null;
  const objectiveId = nextOpenObjective(current, mission);
  if (!objectiveId) return null;
  const state: MissionState = structuredClone(current);
  const objective = state.objectives.find((item) => item.id === objectiveId)!;
  const alreadyUsed = objective.hintUsed;
  objective.hintUsed = true;
  return { state, objectiveId, phrase: state.phrases[objectiveId] ?? null, alreadyUsed };
}

/** The learner stops early: whatever is open counts as missed. */
export function endEarly(current: MissionState): MissionState {
  if (current.done) return current;
  return { ...structuredClone(current), done: true, endReason: "ended" };
}
