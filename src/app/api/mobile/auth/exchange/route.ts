import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api-auth";
import { getUserById } from "@/lib/database";
import { issueMobileToken, redeemHandoffCode } from "@/lib/mobile-auth";

const ExchangeSchema = z.object({
  code: z.string().min(1).max(4000),
  verifier: z.string().min(43).max(128),
});

// Public by design: trades a handoff code from /api/mobile/auth/complete (plus the PKCE verifier) for a token.
export async function POST(req: Request) {
  const parsed = ExchangeSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return jsonError(400, "Invalid sign-in request");
  }

  try {
    const userId = await redeemHandoffCode(parsed.data.code, parsed.data.verifier);
    const user = userId ? await getUserById(userId) : null;
    if (!user) {
      return jsonError(401, "Sign-in expired. Please try again.");
    }
    return NextResponse.json(await issueMobileToken(user));
  } catch (error) {
    console.error("[MOBILE_EXCHANGE]", error);
    return jsonError(500, "Couldn't sign in. Please try again.");
  }
}
