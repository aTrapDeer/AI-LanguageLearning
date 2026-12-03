import { requireUser } from "@/lib/api-auth";
import { getSpeechClipData } from "@/lib/database";
import { resolveSittingAudio } from "@/lib/level-test/service";
import { serveClip } from "@/lib/speech/serve";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/level-test/sittings/:id/audio?item=<itemId> | ?line=<index> — the stored clip of a listening
 * item's word or of a line of the stage's story, for the sitting's owner. The URL names no text, so
 * the answer can't be read off it. Only stored clips are served (the stage only uses words and lines
 * that have one); anything else is 404.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireUser();
    if (!auth.ok) return auth.response;
    const { id } = await params;
    const url = new URL(request.url);
    const clip = await resolveSittingAudio({ userId: auth.userId, sittingId: id, item: url.searchParams.get("item"), line: url.searchParams.get("line") });
    const stored = clip ? await getSpeechClipData(clip.clipKey) : null;
    if (!stored || stored.status !== "ready" || !stored.data || !stored.mimeType) {
      return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    return serveClip(request, stored.data, stored.mimeType);
  } catch (error) {
    console.error("[LEVEL_TEST_AUDIO]", error);
    return new Response(null, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
