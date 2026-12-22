import {
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
} from "@simplewebauthn/server";
import {
  consumeAuthAttempt,
  createSessionMaterial,
  hashSessionToken,
  MAX_PASSKEY_LOGIN_ATTEMPTS,
} from "../../../../../../../lib/auth";
import {
  appendSessionCookie,
  authJson,
  clearPreAuthCookie,
  getPreAuthSessionToken,
  hasSameOrigin,
  isJsonRequest,
  readJsonObject,
} from "../../../../../../../lib/auth-http";
import { getPasskeyConfig } from "../../../../../../../lib/passkey-challenges";
import { getPrismaClient } from "../../../../../../../lib/prisma";

const INVALID_PASSKEY_MESSAGE = "No se pudo verificar la llave de acceso. Inténtalo de nuevo.";

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return authJson({ message: "Solicitud no permitida." }, 403);
  }
  if (!isJsonRequest(request)) {
    return authJson({ message: "Solicitud inválida." }, 400);
  }

  const body = await readJsonObject(request);
  if (!body) {
    return authJson({ message: "Solicitud inválida." }, 400);
  }
  const preAuthToken = getPreAuthSessionToken(request);
  const responseValue = body.response;
  const challengeId = typeof body.challengeId === "string" ? body.challengeId : "";
  if (!preAuthToken || !isAuthenticationResponse(responseValue) || !challengeId) {
    return authJson({ message: INVALID_PASSKEY_MESSAGE }, 401);
  }

  const rateKey = hashSessionToken(preAuthToken);
  if (!(await consumeAuthAttempt("passkey-login", rateKey, MAX_PASSKEY_LOGIN_ATTEMPTS))) {
    return authJson({ message: "Demasiados intentos. Inténtalo de nuevo más tarde." }, 429);
  }

  const prisma = getPrismaClient();
  const preAuthSessionHash = hashSessionToken(preAuthToken);
  const now = new Date();
  const challenge = await prisma.webAuthnChallenge.findFirst({
    where: {
      id: challengeId,
      purpose: "LOGIN",
      userId: null,
      preAuthSessionHash,
      expiresAt: { gt: now },
      consumedAt: null,
    },
    select: { id: true, challenge: true },
  });
  if (!challenge) {
    return authJson({ message: INVALID_PASSKEY_MESSAGE }, 401);
  }

  const passkey = await prisma.passkey.findUnique({
    where: { credentialId: responseValue.id },
    include: { user: { select: { id: true, emailVerifiedAt: true } } },
  });
  if (!passkey || !passkey.user.emailVerifiedAt || !Number.isSafeInteger(Number(passkey.counter))) {
    return authJson({ message: INVALID_PASSKEY_MESSAGE }, 401);
  }

  let verification: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
  try {
    const config = getPasskeyConfig();
    verification = await verifyAuthenticationResponse({
      response: responseValue,
      expectedChallenge: challenge.challenge,
      expectedOrigin: config.expectedOrigin,
      expectedRPID: config.rpID,
      credential: {
        id: passkey.credentialId,
        publicKey: passkey.publicKey,
        counter: Number(passkey.counter),
        transports: passkey.transports,
      },
      requireUserVerification: true,
    });
  } catch {
    return authJson({ message: INVALID_PASSKEY_MESSAGE }, 401);
  }

  if (!verification.verified || !verification.authenticationInfo.userVerified) {
    return authJson({ message: INVALID_PASSKEY_MESSAGE }, 401);
  }

  const sessionMaterial = createSessionMaterial(now);
  try {
    const sessionCreated = await prisma.$transaction(async (transaction) => {
      const consumed = await transaction.webAuthnChallenge.updateMany({
        where: {
          id: challenge.id,
          purpose: "LOGIN",
          userId: null,
          preAuthSessionHash,
          expiresAt: { gt: now },
          consumedAt: null,
        },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) {
        throw new InvalidPasskeyAssertionError();
      }

      const updatedPasskey = await transaction.passkey.updateMany({
        where: { id: passkey.id, counter: passkey.counter },
        data: {
          counter: BigInt(verification.authenticationInfo.newCounter),
          lastUsedAt: now,
        },
      });
      if (updatedPasskey.count !== 1) {
        throw new InvalidPasskeyAssertionError();
      }

      await transaction.authSession.create({
        data: {
          userId: passkey.user.id,
          tokenHash: sessionMaterial.tokenHash,
          expiresAt: sessionMaterial.expiresAt,
        },
      });
      return true;
    });
    if (!sessionCreated) {
      return authJson({ message: INVALID_PASSKEY_MESSAGE }, 401);
    }
  } catch {
    return authJson({ message: INVALID_PASSKEY_MESSAGE }, 401);
  }

  return clearPreAuthCookie(appendSessionCookie(
    authJson({ message: "Sesión iniciada." }),
    sessionMaterial.token,
    sessionMaterial.expiresAt,
  ));
}

class InvalidPasskeyAssertionError extends Error {}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAuthenticationResponse(value: unknown): value is AuthenticationResponseJSON {
  if (!isObject(value) || !isObject(value.response) || !isObject(value.clientExtensionResults)) {
    return false;
  }
  return value.type === "public-key"
    && typeof value.id === "string"
    && typeof value.rawId === "string"
    && typeof value.response.clientDataJSON === "string"
    && typeof value.response.authenticatorData === "string"
    && typeof value.response.signature === "string"
    && (value.response.userHandle === undefined || typeof value.response.userHandle === "string");
}
