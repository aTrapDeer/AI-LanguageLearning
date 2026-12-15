import { encode } from "next-auth/jwt";
import { beforeAll, describe, expect, it, vi } from "vitest";

const USER = {
  id: "user-1",
  name: "Test",
  email: "t@example.com",
  password: null,
  nativeLanguage: "en",
  activeLanguage: "de",
  learningLanguages: ["de"],
  accountSetup: true,
  dailyXpGoal: null,
  emailVerified: null,
  image: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

vi.mock("@/lib/database", () => ({
  getUserById: vi.fn(async (id: string) => (id === USER.id ? USER : null)),
}));

const {
  createHandoffCode,
  getMobileSession,
  issueMobileToken,
  isValidPkceValue,
  pkceChallengeFor,
  redeemHandoffCode,
} = await import("../mobile-auth");

const VERIFIER = "a".repeat(20) + "B".repeat(20) + "-._~0123456789";

beforeAll(() => {
  process.env.AUTH_SECRET = "test-secret-for-mobile-auth-tests";
});

describe("mobile tokens", () => {
  it("round-trips a token through the Bearer header", async () => {
    const { token, user } = await issueMobileToken(USER);
    expect(user).toMatchObject({ id: USER.id, activeLanguage: "de", accountSetup: true });
    expect(user).not.toHaveProperty("password");

    const session = await getMobileSession(`Bearer ${token}`);
    expect(session?.userId).toBe(USER.id);
    expect(session?.session.user.learningLanguages).toEqual(["de"]);
  });

  it("rejects missing, malformed and foreign tokens", async () => {
    expect(await getMobileSession(null)).toBeNull();
    expect(await getMobileSession("Basic abc")).toBeNull();
    expect(await getMobileSession("Bearer not-a-token")).toBeNull();

    const foreign = await encode({ secret: "another-secret", token: { id: USER.id } });
    expect(await getMobileSession(`Bearer ${foreign}`)).toBeNull();
  });

  it("rejects tokens for users that no longer exist", async () => {
    const orphan = await encode({ secret: process.env.AUTH_SECRET!, token: { id: "gone" } });
    expect(await getMobileSession(`Bearer ${orphan}`)).toBeNull();
  });

  it("never accepts a handoff code as a session token", async () => {
    const code = await createHandoffCode(USER.id, pkceChallengeFor(VERIFIER));
    expect(await getMobileSession(`Bearer ${code}`)).toBeNull();
  });
});

describe("handoff codes (PKCE)", () => {
  it("validates the PKCE alphabet and length", () => {
    expect(isValidPkceValue(VERIFIER)).toBe(true);
    expect(isValidPkceValue("short")).toBe(false);
    expect(isValidPkceValue("x".repeat(43) + "/")).toBe(false);
    expect(isValidPkceValue(undefined)).toBe(false);
  });

  it("redeems only with the matching verifier", async () => {
    const code = await createHandoffCode(USER.id, pkceChallengeFor(VERIFIER));
    expect(await redeemHandoffCode(code, VERIFIER)).toBe(USER.id);
    expect(await redeemHandoffCode(code, VERIFIER.replace("a", "b"))).toBeNull();
  });

  it("does not redeem a session token as a code", async () => {
    const { token } = await issueMobileToken(USER);
    expect(await redeemHandoffCode(token, VERIFIER)).toBeNull();
  });
});
