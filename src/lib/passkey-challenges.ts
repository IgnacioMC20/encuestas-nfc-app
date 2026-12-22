import "server-only";
import { createSingleUseToken, hashSessionToken, WEBAUTHN_CHALLENGE_LIFETIME_SECONDS } from "./auth";
import { getPreAuthSessionToken } from "./auth-http";
import { getPrismaClient } from "./prisma";

export type ChallengePurpose = "LOGIN" | "REGISTER";

export function getPasskeyConfig() {
  const configuredOrigin = process.env.APP_ORIGIN;
  const rpID = process.env.PASSKEY_RP_ID;
  if (!configuredOrigin || !rpID) {
    throw new Error("Passkey origin and relying party ID must be configured.");
  }

  const originURL = new URL(configuredOrigin);
  if (originURL.origin !== configuredOrigin || !["http:", "https:"].includes(originURL.protocol)) {
    throw new Error("APP_ORIGIN must be an origin URL.");
  }
  if (process.env.NODE_ENV === "production" && originURL.protocol !== "https:") {
    throw new Error("APP_ORIGIN must use HTTPS in production.");
  }
  const hostname = originURL.hostname.toLowerCase();
  const normalizedRpID = rpID.trim().toLowerCase();
  if (!normalizedRpID || (hostname !== normalizedRpID && !hostname.endsWith(`.${normalizedRpID}`))) {
    throw new Error("PASSKEY_RP_ID must match APP_ORIGIN or a parent domain.");
  }

  return { expectedOrigin: originURL.origin, rpID: normalizedRpID };
}

export async function storeWebAuthnChallenge(
  request: Request,
  challenge: string,
  purpose: ChallengePurpose,
  userId: string | null,
  preAuthToken?: string,
) {
  const existingToken = getPreAuthSessionToken(request);
  const token = preAuthToken ?? existingToken ?? createSingleUseToken().token;
  const preAuthSessionHash = hashSessionToken(token);
  const now = new Date();
  const prisma = getPrismaClient();

  await prisma.webAuthnChallenge.updateMany({
    where: { preAuthSessionHash, purpose, userId, consumedAt: null },
    data: { consumedAt: now },
  });
  const storedChallenge = await prisma.webAuthnChallenge.create({
    data: {
      challenge,
      purpose,
      preAuthSessionHash,
      userId,
      expiresAt: new Date(now.getTime() + WEBAUTHN_CHALLENGE_LIFETIME_SECONDS * 1000),
    },
    select: { id: true },
  });

  return { challengeId: storedChallenge.id, preAuthToken: token, shouldSetCookie: existingToken === null };
}
