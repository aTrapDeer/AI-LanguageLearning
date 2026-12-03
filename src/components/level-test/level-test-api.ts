"use client";

import { useCallback, useEffect, useState } from "react";
import type { ContentStatus, LevelTestStatus, SittingView, TestAnswer } from "@/lib/level-test/types";
import { getLocalDateString } from "@/lib/local-date";

export class LevelTestError extends Error {
  readonly status: number;
  readonly code: string | null;
  /** The sitting as it stands, when the server sent it with the error. */
  readonly view: SittingView | null;
  readonly nextAvailableAt: string | null;

  constructor(status: number, message: string, code: string | null, view: SittingView | null = null, nextAvailableAt: string | null = null) {
    super(message);
    this.name = "LevelTestError";
    this.status = status;
    this.code = code;
    this.view = view;
    this.nextAvailableAt = nextAvailableAt;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", ...init });
  } catch {
    throw new LevelTestError(0, "You seem to be offline. Check your connection and try again.", "network");
  }
  const body = (await response.json().catch(() => null)) as
    | (T & {
        error?: string;
        code?: string;
        view?: SittingView;
        nextAvailableAt?: string | null;
      })
    | null;
  if (!response.ok || !body) {
    throw new LevelTestError(
      response.status,
      body?.error ?? "Something went wrong. Please try again.",
      body?.code ?? null,
      body?.view ?? null,
      body?.nextAvailableAt ?? null
    );
  }
  return body;
}

const post = (payload: unknown = {}): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(payload),
});

export const levelTestApi = {
  status: (language: string, signal?: AbortSignal) => request<LevelTestStatus>(`/api/level-test?${new URLSearchParams({ language }).toString()}`, { signal }),
  prepare: (language: string) => request<ContentStatus>("/api/level-test/prepare", post({ language })),
  start: (language: string) => request<SittingView>("/api/level-test/sittings", post({ language, localDate: getLocalDateString() })),
  get: (id: string) => request<SittingView>(`/api/level-test/sittings/${encodeURIComponent(id)}`),
  answer: (id: string, itemId: string, answer: TestAnswer) =>
    request<SittingView>(`/api/level-test/sittings/${encodeURIComponent(id)}/answer`, post({ itemId, answer, localDate: getLocalDateString() })),
  continue: (id: string) => request<SittingView>(`/api/level-test/sittings/${encodeURIComponent(id)}/continue`, post()),
  finish: (id: string) => request<SittingView>(`/api/level-test/sittings/${encodeURIComponent(id)}/finish`, post({ localDate: getLocalDateString() })),
};

/**
 * The level test's status for a language (for entry points). It is read again when `refreshKey` changes
 * (pass the learner's level: a level change changes what the test offers) or on `refresh()`.
 */
export function useLevelTestStatus(language: string | null, refreshKey?: string | number | null) {
  const [status, setStatus] = useState<LevelTestStatus | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!language) return;
    const controller = new AbortController();
    levelTestApi
      .status(language, controller.signal)
      .then(setStatus)
      .catch(() => {
        if (!controller.signal.aborted) setStatus(null);
      });
    return () => controller.abort();
  }, [language, tick, refreshKey]);

  const refresh = useCallback(() => setTick((value) => value + 1), []);
  return {
    status: status && status.language === language ? status : null,
    refresh,
  };
}

export function levelTestHref(language: string): string {
  return `/level-test?${new URLSearchParams({ lang: language }).toString()}`;
}

/** "Tue, Dec 8" in the learner's own locale and time zone. */
export function formatTestDate(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
      });
}
