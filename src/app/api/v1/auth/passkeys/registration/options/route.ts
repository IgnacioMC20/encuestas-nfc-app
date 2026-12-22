import { generateRegistrationOptions } from "@simplewebauthn/server";
import {
  consumeAuthAttempt,
  MAX_PASSKEY_MANAGE_ATTEMPTS,
  getSessionUser,
  verifyPassword,
} from "../../../../../../../lib/auth";
import {
  appendPreAuthCookie,
  authJson,
  getSessionToken,
  hasSameOrigin,
  isJsonRequest,
  readJsonObject,
} from "../../../../../../../lib/auth-http";
import { getPasskeyConfig, storeWebAuthnChallenge } from "../../../../../../../lib/passkey-challenges";
import { getPrismaClient } from "../../../../../../../lib/prisma";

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

  const password = typeof body.password === "string" ? body.password : "";
  const user = await getPrismaClient().user.findUnique({
    where: { id: session.id },
    select: { email: true, passwordHash: true, emailVerifiedAt: true },
  });
  if (!user?.emailVerifiedAt || !(await verifyPassword(password, user.passwordHash))) {
    return authJson({ message: "La contraseña actual no es correcta." }, 401);
  }

  const passkeys = await getPrismaClient().passkey.findMany({
    where: { userId: session.id },
    select: { credentialId: true, transports: true },
  });
  const { rpID } = getPasskeyConfig();
  const options = await generateRegistrationOptions({
    rpName: "Encuestas NFC",
    rpID,
    userID: Buffer.from(session.id),
    userName: user.email,
    userDisplayName: user.email,
    attestationType: "none",
    authenticatorSelection: {
      residentKey: "required",
      userVerification: "required",
    },
    excludeCredentials: passkeys.map(({ credentialId, transports }) => ({ id: credentialId, transports })),
  });
  const challenge = await storeWebAuthnChallenge(request, options.challenge, "REGISTER", session.id);
  const response = authJson({ options, challengeId: challenge.challengeId });
  return challenge.shouldSetCookie ? appendPreAuthCookie(response, challenge.preAuthToken) : response;
}
