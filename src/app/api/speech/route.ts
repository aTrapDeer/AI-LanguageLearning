import { jsonError, requireUser } from "@/lib/api-auth";
import { getSpeechClipData, isKnownSpeechText } from "@/lib/database";
import { isOpenAIConfigured } from "@/lib/openai";
import { ensureClip, resolveClipRequest } from "@/lib/speech/service";
import { isKnownStoryLine } from "@/lib/story/store";
import { isStoryVoice } from "@/lib/story/voices";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// A missing clip is generated while the request waits (up to two takes of a few seconds each).
export const maxDuration = 60;

/** How long a request waits for the same clip that another request is generating. */
const WAIT_FOR_OTHER_MS = 20_000;

function noStore(status: number, headers: Record<string, string> = {}) {
  return new Response(null, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

/** Serves stored bytes with byte-range support (Safari fetches media in ranges and needs 206 replies). */
function serve(request: Request, bytes: Uint8Array, mimeType: string): Response {
  const total = bytes.byteLength;
  const headers: Record<string, string> = {
    "Content-Type": mimeType,
    "Accept-Ranges": "bytes",
    // A clip's bytes never change: a ready row is never regenerated and the URL names its version.
    "Cache-Control": "private, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  };

  const range = request.headers.get("range");
  const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (range && match && (match[1] || match[2])) {
    let start: number;
    let end: number;
    if (match[1]) {
      start = Number(match[1]);
      end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
    } else {
      const suffix = Number(match[2]);
      start = Math.max(0, total - suffix);
      end = total - 1;
    }
    if (start >= total || start > end) {
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${total}` } });
    }
    const part = bytes.subarray(start, end + 1);
    return new Response(part, {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": String(part.byteLength) },
    });
  }

  return new Response(bytes, { status: 200, headers: { ...headers, "Content-Length": String(total) } });
}

/**
 * GET /api/speech?l=<language>&t=<text>&r=<reading aid>&vo=<voice>&v=<format>
 * A read-aloud clip (MP3) of a text from a lesson, review card or tutor reply; with `vo`, a story line
 * in its speaker's voice (only the two story voices, only for lines of a stored story). Stored clips are served
 * straight away; a missing one is generated for the signed-in learner (charged to their `speech` quota)
 * while the request waits, then stored for everyone. Requests marked `X-Clip-Prefetch: 1` never generate
 * (204 when the clip is not stored yet).
 * Errors are not cacheable, so the browser asks again next time.
 */
export async function GET(request: Request) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;

    const url = new URL(request.url);
    const rawText = url.searchParams.get("t") ?? "";
    const voice = url.searchParams.get("vo");
    if (voice !== null && !isStoryVoice(voice)) {
      return jsonError(400, "Invalid clip request");
    }
    const clip = resolveClipRequest({
      language: url.searchParams.get("l") ?? "",
      text: rawText,
      romanization: url.searchParams.get("r"),
      ...(voice !== null ? { voice } : {}),
    });
    if (!clip) {
      return jsonError(400, "Invalid clip request");
    }

    const stored = await getSpeechClipData(clip.clipKey);
    if (stored?.status === "ready" && stored.data && stored.mimeType) {
      return serve(request, stored.data, stored.mimeType);
    }
    if (request.headers.get("x-clip-prefetch") === "1") {
      // Not stored yet: nothing to prefetch (not an error, so browsers don't log it as one).
      return noStore(204);
    }
    if (!isOpenAIConfigured()) {
      return noStore(503);
    }

    // Only text the app showed this learner may be generated: no general text-to-speech service.
    if (!stored || stored.status === "failed") {
      const known = clip.voice
        ? await isKnownStoryLine({ language: clip.language, text: clip.text, voice: clip.voice })
        : (await isKnownSpeechText({ userId: auth.userId, language: clip.language, text: rawText.trim() })) ||
          (rawText.trim() !== clip.text && (await isKnownSpeechText({ userId: auth.userId, language: clip.language, text: clip.text })));
      if (!known) {
        return noStore(404);
      }
    }

    const result = await ensureClip({ request: clip, userId: auth.userId, waitMs: WAIT_FOR_OTHER_MS });
    if (result.status === "ready") {
      const ready = await getSpeechClipData(clip.clipKey);
      if (ready?.data && ready.mimeType) return serve(request, ready.data, ready.mimeType);
    }
    if (result.status === "quota") {
      return noStore(429);
    }
    return noStore(503, { "Retry-After": "30" });
  } catch (error) {
    console.error("[SPEECH_GET]", error);
    return noStore(500);
  }
}
