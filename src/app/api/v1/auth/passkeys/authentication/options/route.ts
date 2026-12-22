import { generateAuthenticationOptions } from "@simplewebauthn/server";
import {
  consumeAuthAttempt,
  createSingleUseToken,
  hashSessionToken,
  MAX_PASSKEY_LOGIN_ATTEMPTS,
} from "../../../../../../../lib/auth";
import {
  appendPreAuthCookie,
  authJson,
  getPreAuthSessionToken,
  hasSameOrigin,
  isJsonRequest,
  readJsonObject,
} from "../../../../../../../lib/auth-http";
import { getPasskeyConfig, storeWebAuthnChallenge } from "../../../../../../../lib/passkey-challenges";

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return authJson({ message: "Solicitud no permitida." }, 403);
  }
  if (!isJsonRequest(request) || !(await readJsonObject(request))) {
    return authJson({ message: "Solicitud inválida." }, 400);
  }

  const preAuthToken = getPreAuthSessionToken(request);
  const tokenForBrowser = preAuthToken ?? createSingleUseToken().token;
  const rateLimitKey = hashSessionToken(tokenForBrowser);
  if (!(await consumeAuthAttempt("passkey-login", rateLimitKey, MAX_PASSKEY_LOGIN_ATTEMPTS))) {
    const response = authJson({ message: "Demasiados intentos. Inténtalo de nuevo más tarde." }, 429);
    return preAuthToken ? response : appendPreAuthCookie(response, tokenForBrowser);
  }

  const { rpID } = getPasskeyConfig();
  const options = await generateAuthenticationOptions({ rpID, userVerification: "required" });
  const challenge = await storeWebAuthnChallenge(request, options.challenge, "LOGIN", null, tokenForBrowser);
  const response = authJson({ options, challengeId: challenge.challengeId });
  return challenge.shouldSetCookie ? appendPreAuthCookie(response, challenge.preAuthToken) : response;
}
