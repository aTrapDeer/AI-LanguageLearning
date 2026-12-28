/** Where "train these words" leads: a workout on these words, or on starred and weak ones when none are given. */
export function workoutHref(language: string, wordIds: string[] = []): string {
  const params = new URLSearchParams({ lang: language, mode: "words" });
  if (wordIds.length > 0) params.set("words", wordIds.join(","));
  return `/practice?${params}`;
}

export function checkpointHref(language: string, checkpointId: string): string {
  return `/practice?${new URLSearchParams({ lang: language, mode: "checkpoint", checkpoint: checkpointId })}`;
}
