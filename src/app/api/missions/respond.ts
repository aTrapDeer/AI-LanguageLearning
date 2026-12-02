import { NextResponse } from "next/server";
import { resolveLanguageCode, type SupportedLanguageCode } from "@/lib/language-config";
import type { ServiceResult } from "@/lib/mission/service";

/** Mission service results as responses: data, or `{ error, code }` with the status. */
export function respond<T>(result: ServiceResult<T>, status = 200): NextResponse {
  if (result.ok) {
    return NextResponse.json(result.data, { status, headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json({ error: result.error, code: result.code }, { status: result.status, headers: { "Cache-Control": "no-store" } });
}

export function serverError(tag: string, error: unknown): NextResponse {
  console.error(tag, error);
  return NextResponse.json({ error: "Something went wrong. Please try again.", code: "server_error" }, { status: 500 });
}

export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  const body = (await req.json().catch(() => null)) as unknown;
  return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
}

export function parseLanguage(value: unknown): SupportedLanguageCode | null {
  return resolveLanguageCode(value);
}
