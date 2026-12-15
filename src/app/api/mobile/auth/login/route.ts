import { compare } from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError } from "@/lib/api-auth";
import { getUserByEmail } from "@/lib/database";
import { issueMobileToken } from "@/lib/mobile-auth";

const LoginSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(200),
});

// Public by design: email/password sign-in for the iOS app. Same checks as the web credentials provider.
export async function POST(req: Request) {
  const parsed = LoginSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return jsonError(400, "Enter your email and password.");
  }

  try {
    const user = await getUserByEmail(parsed.data.email);
    if (!user) {
      return jsonError(401, "That email and password don't match.");
    }
    if (!user.password) {
      return jsonError(401, "This account uses Google sign-in. Tap “Continue with Google”.", { code: "use_google" });
    }
    if (!(await compare(parsed.data.password, user.password))) {
      return jsonError(401, "That email and password don't match.");
    }

    return NextResponse.json(await issueMobileToken(user));
  } catch (error) {
    console.error("[MOBILE_LOGIN]", error);
    return jsonError(500, "Couldn't sign in. Please try again.");
  }
}
