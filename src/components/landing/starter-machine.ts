import type { SupportedLanguageCode } from "@/lib/language-config";
import { STARTER_LESSONS, STARTER_ORDER_STEP, STARTER_WORD_COUNT } from "@/lib/starter-lesson";

/** The café lesson as plain state: four questions, and each missed one comes back once at the end. */

export interface StarterState {
  language: SupportedLanguageCode;
  /** 0–3 are the questions; from 4 on, the retries. */
  position: number;
  retries: number[];
  /** Words answered correctly, in the order they were learned. */
  learned: number[];
  /** The option or tile that ended the current question. */
  picked: number | null;
  correct: boolean | null;
  /** Tiles placed so far in the order question. */
  placed: number[];
  end: "completed" | "skipped" | null;
}

export type StarterAction =
  | { type: "start"; language: SupportedLanguageCode }
  | { type: "answer"; option: number }
  | { type: "place"; part: number }
  | { type: "next" }
  | { type: "skip" };

export function startLesson(language: SupportedLanguageCode): StarterState {
  return { language, position: 0, retries: [], learned: [], picked: null, correct: null, placed: [], end: null };
}

/** The word the current question is about. */
export function currentWord(state: StarterState): number | undefined {
  return state.position < STARTER_WORD_COUNT ? state.position : state.retries[state.position - STARTER_WORD_COUNT];
}

export function isRetry(state: StarterState): boolean {
  return state.position >= STARTER_WORD_COUNT;
}

function settle(state: StarterState, picked: number, correct: boolean): StarterState {
  const word = currentWord(state);
  if (word === undefined) return state;
  return {
    ...state,
    picked,
    correct,
    learned: correct && !state.learned.includes(word) ? [...state.learned, word] : state.learned,
    retries: !correct && !isRetry(state) ? [...state.retries, word] : state.retries,
  };
}

export function starterReducer(state: StarterState, action: StarterAction): StarterState {
  if (action.type === "start") return startLesson(action.language);
  if (state.end) return state;
  const word = currentWord(state);

  switch (action.type) {
    case "answer":
      if (state.correct !== null || word === undefined || word === STARTER_ORDER_STEP) return state;
      return settle(state, action.option, action.option === word);
    case "place": {
      if (state.correct !== null || word !== STARTER_ORDER_STEP || state.placed.includes(action.part)) return state;
      if (action.part !== state.placed.length) return settle(state, action.part, false);
      const placed = [...state.placed, action.part];
      const next = { ...state, placed };
      return placed.length === STARTER_LESSONS[state.language].parts.length ? settle(next, action.part, true) : next;
    }
    case "next": {
      if (state.correct === null) return state;
      const next: StarterState = { ...state, position: state.position + 1, picked: null, correct: null, placed: [] };
      return currentWord(next) === undefined ? { ...next, end: "completed" } : next;
    }
    case "skip":
      return { ...state, picked: null, correct: null, placed: [], end: "skipped" };
  }
}
