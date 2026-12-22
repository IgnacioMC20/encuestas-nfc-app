import {
  verifyRegistrationResponse,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import {
  consumeAuthAttempt,
  hashSessionToken,
  MAX_PASSKEY_MANAGE_ATTEMPTS,
} from "../../../../../../../lib/auth";
import {
  authJson,
  getPreAuthSessionToken,
  getSessionToken,
  hasSameOrigin,
  isJsonRequest,
  readJsonObject,
} from "../../../../../../../lib/auth-http";
import { getSessionUser } from "../../../../../../../lib/auth";
import { getPasskeyConfig } from "../../../../../../../lib/passkey-challenges";
import { getPrismaClient } from "../../../../../../../lib/prisma";

const INVALID_REGISTRATION_MESSAGE = "No se pudo verificar la llave de acceso. Inténtalo de nuevo.";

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
  const session = await getSessionUser(getSessionToken(request));
  if (!session) {
    return authJson({ message: "Inicia sesión para continuar." }, 401);
  }
  if (!(await consumeAuthAttempt("passkey-manage", session.email, MAX_PASSKEY_MANAGE_ATTEMPTS))) {
    return authJson({ message: "Demasiados intentos. Inténtalo de nuevo más tarde." }, 429);
  }

  const preAuthToken = getPreAuthSessionToken(request);
  const responseValue = body.response;
  const challengeId = typeof body.challengeId === "string" ? body.challengeId : "";
  const label = typeof body.label === "string" ? body.label.trim() : "";
  if (!preAuthToken || !isRegistrationResponse(responseValue) || !challengeId || label.length < 1 || label.length > 80) {
    return authJson({ message: "Revisa el nombre de la llave de acceso." }, 400);
  }

  const preAuthSessionHash = hashSessionToken(preAuthToken);
  const now = new Date();
  const prisma = getPrismaClient();
  const challenge = await prisma.webAuthnChallenge.findFirst({
    where: {
      id: challengeId,
      purpose: "REGISTER",
      userId: session.id,
      preAuthSessionHash,
      expiresAt: { gt: now },
      consumedAt: null,
    },
    select: { id: true, challenge: true },
  });
  if (!challenge) {
    return authJson({ message: INVALID_REGISTRATION_MESSAGE }, 400);
  }

  let verification: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
  try {
    const config = getPasskeyConfig();
    verification = await verifyRegistrationResponse({
      response: responseValue,
      expectedChallenge: challenge.challenge,
      expectedOrigin: config.expectedOrigin,
      expectedRPID: config.rpID,
      requireUserVerification: true,
    });
  } catch {
    return authJson({ message: INVALID_REGISTRATION_MESSAGE }, 400);
  }

  if (!verification.verified || !verification.registrationInfo.userVerified) {
    return authJson({ message: INVALID_REGISTRATION_MESSAGE }, 400);
  }

  try {
    await prisma.$transaction(async (transaction) => {
      const consumed = await transaction.webAuthnChallenge.updateMany({
        where: {
          id: challenge.id,
          purpose: "REGISTER",
          userId: session.id,
          preAuthSessionHash,
          expiresAt: { gt: now },
          consumedAt: null,
        },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) {
        throw new InvalidRegistrationChallengeError();
      }

      const credential = verification.registrationInfo.credential;
      await transaction.passkey.create({
        data: {
          userId: session.id,
          credentialId: credential.id,
          publicKey: credential.publicKey,
          counter: BigInt(credential.counter),
          transports: credential.transports ?? [],
          label,
        },
      });
    });
  } catch (error) {
    if (error instanceof InvalidRegistrationChallengeError || isUniqueConstraintError(error)) {
      return authJson({ message: INVALID_REGISTRATION_MESSAGE }, 400);
    }
    throw error;
  }

  return authJson({ message: "Llave de acceso agregada." }, 201);
}

class InvalidRegistrationChallengeError extends Error {}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRegistrationResponse(value: unknown): value is RegistrationResponseJSON {
  if (!isObject(value) || !isObject(value.response) || !isObject(value.clientExtensionResults)) {
    return false;
  }
  return value.type === "public-key"
    && typeof value.id === "string"
    && typeof value.rawId === "string"
    && typeof value.response.clientDataJSON === "string"
    && typeof value.response.attestationObject === "string"
    && (value.response.transports === undefined || Array.isArray(value.response.transports));
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
