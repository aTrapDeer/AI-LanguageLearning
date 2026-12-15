import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { createHandoffCode, isValidPkceValue, MOBILE_CALLBACK_URL } from "@/lib/mobile-auth";

/*
 * Last step of web sign-in for the iOS app (Google etc.). The app opens
 * /login?callbackUrl=/api/mobile/auth/complete?challenge=<S256 challenge> in a secure browser sheet;
 * once the learner is signed in on the web, this hands a one-time code back to the app.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const challenge = url.searchParams.get("challenge");
  if (!isValidPkceValue(challenge)) {
    return NextResponse.json({ error: "Invalid sign-in request" }, { status: 400 });
  }

  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (typeof userId !== "string" || userId === "") {
    const login = new URL("/login", url.origin);
    login.searchParams.set("callbackUrl", `${url.pathname}${url.search}`);
    return NextResponse.redirect(login);
  }

  const callback = new URL(MOBILE_CALLBACK_URL);
  callback.searchParams.set("code", await createHandoffCode(userId, challenge));
  return NextResponse.redirect(callback.toString(), { headers: { "Cache-Control": "no-store" } });
}
