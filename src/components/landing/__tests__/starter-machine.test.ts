import { describe, expect, it } from "vitest";
import { STARTER_LANGUAGES, STARTER_LESSONS } from "@/lib/starter-lesson";
import { currentWord, isRetry, startLesson, starterReducer, type StarterAction, type StarterState } from "../starter-machine";

const run = (state: StarterState, ...actions: StarterAction[]) => actions.reduce(starterReducer, state);
const answer = (option: number): StarterAction => ({ type: "answer", option });
const next: StarterAction = { type: "next" };

function placeAll(state: StarterState): StarterState {
  return STARTER_LESSONS[state.language].parts.reduce((current, _, part) => starterReducer(current, { type: "place", part }), state);
}

describe("starter lesson", () => {
  it.each(STARTER_LANGUAGES)("can be finished without a mistake in %s", (language) => {
    const order = run(startLesson(language), answer(0), next, answer(1), next, answer(2), next);
    const done = starterReducer(placeAll(order), next);
    expect(done.end).toBe("completed");
    expect(done.learned).toEqual([0, 1, 2, 3]);
  });

  it("brings a missed word back once, after the others", () => {
    let state = run(startLesson("de"), answer(2));
    expect(state.correct).toBe(false);
    state = placeAll(run(state, next, answer(1), next, answer(2), next));
    state = starterReducer(state, next);
    expect(state.end).toBeNull();
    expect(isRetry(state)).toBe(true);
    expect(currentWord(state)).toBe(0);
    state = run(state, answer(1), next);
    expect(state.end).toBe("completed");
    expect(state.learned).toEqual([1, 2, 3]);
  });

  it("ignores taps while an answer is showing and after the end", () => {
    const answered = run(startLesson("de"), answer(0));
    expect(run(answered, answer(1))).toBe(answered);
    const skipped = run(answered, { type: "skip" });
    expect(skipped.learned).toEqual([0]);
    expect(run(skipped, answer(1), next)).toBe(skipped);
  });

  it("marks a wrong tile and starts over in another language", () => {
    const order = run(startLesson("ko"), answer(0), next, answer(1), next, answer(2), next);
    expect(run(order, { type: "place", part: 1 }).correct).toBe(false);
    expect(run(order, { type: "start", language: "no" })).toEqual(startLesson("no"));
  });
});
