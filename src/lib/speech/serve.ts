/** HTTP delivery of a stored read-aloud clip (shared by /api/speech and the level test's audio route). */

/** Serves stored bytes with byte-range support (Safari fetches media in ranges and needs 206 replies). */
export function serveClip(request: Request, bytes: Uint8Array, mimeType: string): Response {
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
