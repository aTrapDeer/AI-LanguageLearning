import { NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/api-auth";
import { getUserById } from "@/lib/database";
import { issueMobileToken } from "@/lib/mobile-auth";

/** Swaps a still-valid app token for a fresh one (and returns the current user). */
export async function POST() {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;

  try {
    const user = await getUserById(auth.userId);
    if (!user) return jsonError(401, "Unauthorized");
    return NextResponse.json(await issueMobileToken(user));
  } catch (error) {
    console.error("[MOBILE_REFRESH]", error);
    return jsonError(500, "Couldn't refresh your session.");
  }
}
