"use client";

import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import { getLocalDateString } from "@/lib/local-date";
import type {
  MissionApiError,
  MissionAttemptDto,
  MissionDetailResponse,
  MissionEndResponse,
  MissionHintResponse,
  MissionListResponse,
  MissionTurnResponse,
} from "@/lib/mission/types";

export class MissionRequestError extends Error {
  readonly status: number;
  readonly code: string | null;

  constructor(status: number, message: string, code: string | null) {
    super(message);
    this.name = "MissionRequestError";
    this.status = status;
    this.code = code;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", ...init });
  } catch {
    throw new MissionRequestError(0, "You seem to be offline. Check your connection and try again.", "network");
  }
  const body = (await response.json().catch(() => null)) as (T & Partial<MissionApiError>) | null;
  if (!response.ok || !body) {
    throw new MissionRequestError(response.status, body?.error ?? "Something went wrong. Please try again.", body?.code ?? null);
  }
  return body;
}

const post = (payload: unknown = {}): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(payload),
});

export function fetchMissionList(language: string, signal?: AbortSignal) {
  return request<MissionListResponse>(`/api/missions?${new URLSearchParams({ language }).toString()}`, { signal });
}

export function fetchMissionDetail(language: string, id: string, signal?: AbortSignal) {
  return request<MissionDetailResponse>(`/api/missions?${new URLSearchParams({ language, id }).toString()}`, { signal });
}

export function startMissionAttempt(language: string, missionId: string, restart: boolean) {
  return request<MissionAttemptDto>("/api/missions/attempts", post({ language, missionId, restart }));
}

export function sendMissionTurn(attemptId: string, message: string) {
  return request<MissionTurnResponse>(`/api/missions/attempts/${encodeURIComponent(attemptId)}/turn`, post({ message, localDate: getLocalDateString() }));
}

export function requestMissionHint(attemptId: string) {
  return request<MissionHintResponse>(`/api/missions/attempts/${encodeURIComponent(attemptId)}/hint`, post());
}

export function endMissionAttempt(attemptId: string) {
  return request<MissionEndResponse>(`/api/missions/attempts/${encodeURIComponent(attemptId)}/end`, post({ localDate: getLocalDateString() }));
}

/** The mission list for small entry points (dashboard, tutor picker). Errors just hide the entry. */
export function useMissionList(language: string | null): MissionListResponse | null {
  const { data: session } = useSession();
  const userId = session?.user?.id ?? null;
  const [list, setList] = useState<MissionListResponse | null>(null);

  useEffect(() => {
    if (!language || !userId) return;
    const controller = new AbortController();
    fetchMissionList(language, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setList(next);
      })
      .catch(() => {
        if (!controller.signal.aborted) setList(null);
      });
    return () => controller.abort();
  }, [language, userId]);

  return list;
}
