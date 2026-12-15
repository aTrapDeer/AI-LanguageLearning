import { createHash, timingSafeEqual } from "node:crypto";
import type { Session } from "next-auth";
import { decode, encode } from "next-auth/jwt";
import { getUserById, type DatabaseUser } from "./database";

/*
 * Sign-in for the native iOS app.
 *
 * The app sends `Authorization: Bearer <token>` on every request. The token is a NextAuth JWT
 * (same secret and format as the web session cookie), so the app can also hand it to an embedded
 * web view as the session cookie and those pages are signed in too.
 *
 * Google (and any other web sign-in) reaches the app through a one-time handoff code:
 * the app opens /login with a callback to /api/mobile/auth/complete?challenge=…, which redirects to
 * flucent://auth/callback?code=…; the app then trades the code and its secret verifier for a token
 * at /api/mobile/auth/exchange (PKCE, S256).
 */

export const MOBILE_TOKEN_MAX_AGE_SECONDS = 60 * 24 * 60 * 60;
const HANDOFF_MAX_AGE_SECONDS = 120;
const HANDOFF_PURPOSE = "mobile_handoff";
export const MOBILE_CALLBACK_URL = "flucent://auth/callback";

/** base64url, 43–128 chars: the PKCE code challenge/verifier alphabet (RFC 7636). */
const PKCE_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/;

function authSecret(): string {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) {
    throw new Error("AUTH_SECRET is not configured");
  }
  return secret;
}

export interface MobileUser {
  id: string;
  name: string | null;
  email: string;
  image: string | null;
  activeLanguage: string;
  learningLanguages: string[];
  accountSetup: boolean;
}

export function toMobileUser(user: DatabaseUser): MobileUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    image: user.image,
    activeLanguage: user.activeLanguage,
    learningLanguages: user.learningLanguages,
    accountSetup: user.accountSetup,
  };
}

export interface MobileTokenResponse {
  token: string;
  expiresAt: string;
  user: MobileUser;
}

export async function issueMobileToken(user: DatabaseUser): Promise<MobileTokenResponse> {
  const token = await encode({
    secret: authSecret(),
    maxAge: MOBILE_TOKEN_MAX_AGE_SECONDS,
    token: {
      sub: user.id,
      id: user.id,
      email: user.email,
      name: user.name,
      picture: user.image ?? undefined,
      learningLanguages: user.learningLanguages,
      accountSetup: user.accountSetup,
    },
  });

  return {
    token,
    expiresAt: new Date(Date.now() + MOBILE_TOKEN_MAX_AGE_SECONDS * 1000).toISOString(),
    user: toMobileUser(user),
  };
}

function bearerToken(authorization: string | null | undefined): string | null {
  if (!authorization) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  return match ? match[1].trim() || null : null;
}

/** Resolves an `Authorization: Bearer` header to the signed-in user, or null. */
export async function getMobileSession(
  authorization: string | null | undefined
): Promise<{ userId: string; session: Session } | null> {
  const raw = bearerToken(authorization);
  if (!raw) return null;

  let payload: Awaited<ReturnType<typeof decode>>;
  try {
    payload = await decode({ token: raw, secret: authSecret() });
  } catch {
    return null;
  }

  // Handoff codes carry a purpose and no user id; only session tokens are accepted here.
  if (!payload || "purpose" in payload || typeof payload.id !== "string" || payload.id === "") {
    return null;
  }

  const user = await getUserById(payload.id);
  if (!user) return null;

  const expiresAt = typeof payload.exp === "number" ? new Date(payload.exp * 1000) : new Date(Date.now() + 60_000);
  return {
    userId: user.id,
    session: {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        image: user.image,
        learningLanguages: user.learningLanguages,
        accountSetup: user.accountSetup,
      },
      expires: expiresAt.toISOString(),
    },
  };
}

export function isValidPkceValue(value: unknown): value is string {
  return typeof value === "string" && PKCE_PATTERN.test(value);
}

export function pkceChallengeFor(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

/** A short-lived code that can be traded once, with the matching verifier, for a token. */
export async function createHandoffCode(userId: string, challenge: string): Promise<string> {
  return encode({
    secret: authSecret(),
    maxAge: HANDOFF_MAX_AGE_SECONDS,
    token: { purpose: HANDOFF_PURPOSE, uid: userId, challenge },
  });
}

/** Returns the user id the code was issued for, or null when the code or verifier doesn't match. */
export async function redeemHandoffCode(code: string, verifier: string): Promise<string | null> {
  if (!isValidPkceValue(verifier)) return null;

  let payload: Awaited<ReturnType<typeof decode>>;
  try {
    payload = await decode({ token: code, secret: authSecret() });
  } catch {
    return null;
  }

  if (
    !payload ||
    payload.purpose !== HANDOFF_PURPOSE ||
    typeof payload.uid !== "string" ||
    typeof payload.challenge !== "string"
  ) {
    return null;
  }

  const expected = Buffer.from(payload.challenge);
  const actual = Buffer.from(pkceChallengeFor(verifier));
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }

  return payload.uid;
}
