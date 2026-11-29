"use client";

import { useEffect } from "react";

const asked = new Set<string>();

/**
 * Asks the server to get the learner's next lesson ready in the background (once per unit per page
 * load), so tapping "Continue" opens it straight away. Fire-and-forget: the answer is not needed.
 */
export function usePrepareLesson(language: string | null | undefined, unitId: string | null | undefined, enabled = true) {
  useEffect(() => {
    if (!enabled || !language || !unitId) return;
    const key = `${language}|${unitId}`;
    if (asked.has(key)) return;
    asked.add(key);
    void fetch("/api/lessons/prepare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language, unitId }),
      keepalive: true,
    }).catch(() => asked.delete(key));
  }, [enabled, language, unitId]);
}
