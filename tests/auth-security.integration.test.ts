import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { test } from "node:test";
import { POST as login } from "../src/app/api/v1/auth/login/route";
import { POST as passwordReset } from "../src/app/api/v1/auth/password-reset/route";
import { POST as completePasswordReset } from "../src/app/api/v1/auth/password-reset/complete/route";
import { POST as resendVerification } from "../src/app/api/v1/auth/verification/resend/route";
import { POST as completeVerification } from "../src/app/api/v1/auth/verification/complete/route";
import { POST as authenticationOptions } from "../src/app/api/v1/auth/passkeys/authentication/options/route";
import { POST as verifyAuthentication } from "../src/app/api/v1/auth/passkeys/authentication/verify/route";
import { POST as registrationOptions } from "../src/app/api/v1/auth/passkeys/registration/options/route";
import { POST as verifyRegistration } from "../src/app/api/v1/auth/passkeys/registration/verify/route";
import { createSessionMaterial, createSingleUseToken, getSessionUser, hashSessionToken, hashPassword, SESSION_COOKIE_NAME, verifyPassword } from "../src/lib/auth";
import { getValidSession } from "../src/lib/tenant-access";
import { setEmailSenderForTests } from "../src/lib/email";
import { getPrismaClient } from "../src/lib/prisma";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl || process.env.DATABASE_URL !== testDatabaseUrl) {
  throw new Error("Run database integration tests through `pnpm db:test`.");
}

const prisma = getPrismaClient();
const applicationOrigin = "http://localhost:3000";
const preAuthCookieName = "encuestas_preauth";
const outgoingEmails: TestEmail[] = [];
const passkeyRateLimitKeys: string[] = [];
const passkeyPreAuthHashes: string[] = [];

type TestEmail = { to: string; subject: string; text: string; html: string };
type PasskeyOptions = { options: { challenge: string; userVerification?: string; allowCredentials?: unknown[]; authenticatorSelection?: { residentKey?: string; userVerification?: string } }; challengeId: string };

test("legacy verification, password recovery and discoverable passkey security", async (t) => {
  process.env.APP_ORIGIN = applicationOrigin;
  process.env.PASSKEY_RP_ID = "localhost";
  const suffix = randomBytes(8).toString("hex");
  const tenant = await prisma.tenant.create({ data: { name: `Seguridad ${suffix}`, slug: `security-${suffix}` } });
  const legacyEmail = `legacy-${suffix}@example.test`;
  const resetEmail = `reset-${suffix}@example.test`;
  const userPassword = "a-long-current-password";
  const testKeys: string[] = [];
  testKeys.push(
    attemptKey("login", legacyEmail),
    attemptKey("login", resetEmail),
    attemptKey("verification-resend", legacyEmail),
    attemptKey("email-verification-complete", legacyEmail),
    attemptKey("password-reset", resetEmail),
    attemptKey("password-reset-complete", resetEmail),
    attemptKey("password-reset", `missing-${suffix}@example.test`),
    attemptKey("passkey-manage", resetEmail),
  );
  const credentialId = randomBytes(32).toString("base64url");
  const keyPair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const cosePublicKey = coseEc2PublicKey(keyPair.publicKey.export({ format: "jwk" }));
  let legacyUserId = "";
  let resetUserId = "";
  let legacyVerifyToken = "";
  let resetToken = "";
  let preAuthToken = "";

  outgoingEmails.length = 0;
  passkeyRateLimitKeys.length = 0;
  setEmailSenderForTests(async (message) => { outgoingEmails.push(message); });

  t.after(async () => {
    setEmailSenderForTests(null);
    try {
      await prisma.emailVerificationToken.deleteMany({ where: { email: legacyEmail } });
      await prisma.passwordResetToken.deleteMany({ where: { user: { email: resetEmail } } });
      await prisma.webAuthnChallenge.deleteMany({ where: { userId: { in: [legacyUserId, resetUserId] } } });
      await prisma.webAuthnChallenge.deleteMany({ where: { preAuthSessionHash: { in: passkeyPreAuthHashes } } });
      await prisma.user.deleteMany({ where: { id: { in: [legacyUserId, resetUserId] } } });
      await prisma.tenant.deleteMany({ where: { id: tenant.id } });
      await prisma.authAttemptLimit.deleteMany({ where: { key: { in: [...testKeys, ...passkeyRateLimitKeys] } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  await t.test("legacy users must verify and set a new password before sessions and APIs accept them", async () => {
    const legacy = await prisma.user.create({
      data: { email: legacyEmail, passwordHash: null, emailVerifiedAt: null },
    });
    legacyUserId = legacy.id;
    const oldSession = createSessionMaterial();
    await prisma.authSession.create({
      data: { userId: legacy.id, tokenHash: oldSession.tokenHash, expiresAt: oldSession.expiresAt },
    });
    await prisma.membership.create({ data: { userId: legacy.id, tenantId: tenant.id, role: "OWNER" } });

    assert.equal(await getSessionUser(oldSession.token), null);
    assert.equal(await getValidSession(oldSession.token), null);
    const blockedRegistration = await registrationOptions(post(
      "/api/v1/auth/passkeys/registration/options",
      { password: userPassword },
      `${SESSION_COOKIE_NAME}=${oldSession.token}`,
    ));
    assert.equal(blockedRegistration.status, 401);
    const oldPasswordLogin = await login(post("/api/v1/auth/login", { email: legacyEmail, password: userPassword }));
    assert.equal(oldPasswordLogin.status, 401);

    const expiredVerification = createSingleUseToken();
    await prisma.emailVerificationToken.create({
      data: {
        tokenHash: expiredVerification.tokenHash,
        email: legacyEmail,
        userId: legacy.id,
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    const expiredVerificationResponse = await completeVerification(post("/api/v1/auth/verification/complete", {
      token: expiredVerification.token,
      password: userPassword,
      passwordConfirmation: userPassword,
    }));
    assert.equal(expiredVerificationResponse.status, 400);
    assert.equal((await prisma.emailVerificationToken.findUniqueOrThrow({ where: { tokenHash: expiredVerification.tokenHash } })).consumedAt, null);

    const resend = await resendVerification(post("/api/v1/auth/verification/resend", { email: legacyEmail }));
    assert.equal(resend.status, 200);
    assert.equal((await resend.json() as { message: string }).message,
      "Si la cuenta necesita verificación, enviaremos un enlace al correo indicado.");
    assert.equal(outgoingEmails.length, 1);
    legacyVerifyToken = emailToken(outgoingEmails[0]);
    const verification = await prisma.emailVerificationToken.findUniqueOrThrow({
      where: { tokenHash: hashSessionToken(legacyVerifyToken) },
    });
    assert.equal(verification.userId, legacy.id);
    assert.equal(verification.businessName, null);
    assert.ok(verification.expiresAt.getTime() - Date.now() > 23 * 60 * 60 * 1000);

    const complete = await completeVerification(post("/api/v1/auth/verification/complete", {
      token: legacyVerifyToken,
      password: userPassword,
      passwordConfirmation: userPassword,
    }));
    assert.equal(complete.status, 200);
    assert.equal(complete.headers.get("set-cookie"), null);
    const updated = await prisma.user.findUniqueOrThrow({ where: { id: legacy.id } });
    assert.ok(updated.emailVerifiedAt);
    assert.equal(await verifyPassword(userPassword, updated.passwordHash), true);
    assert.equal(await prisma.membership.count({ where: { userId: legacy.id, tenantId: tenant.id } }), 1);
    assert.ok((await prisma.authSession.findUniqueOrThrow({ where: { tokenHash: oldSession.tokenHash } })).revokedAt);
    assert.equal(await prisma.tenant.count({ where: { memberships: { some: { userId: legacy.id } } } }), 1);
    assert.ok(await login(post("/api/v1/auth/login", { email: legacyEmail, password: userPassword })).then((response) => response.ok));
  });

  await t.test("password reset hides account existence, uses a one-hour token, revokes all sessions and preserves passkeys", async () => {
    const passwordHash = await hashPassword(userPassword);
    const resetUser = await prisma.user.create({
      data: { email: resetEmail, passwordHash, emailVerifiedAt: new Date() },
    });
    resetUserId = resetUser.id;
    await prisma.passkey.create({
      data: {
        userId: resetUser.id,
        credentialId,
        publicKey: new Uint8Array(cosePublicKey),
        counter: BigInt(0),
        transports: [],
        label: "Test device",
      },
    });
    await assert.rejects(prisma.passkey.create({
      data: {
        userId: resetUser.id,
        credentialId,
        publicKey: new Uint8Array(cosePublicKey),
        counter: BigInt(0),
        transports: [],
        label: "Duplicate device",
      },
    }), { code: "P2002" });
    const activeSessions = [createSessionMaterial(), createSessionMaterial()];
    await prisma.authSession.createMany({
      data: activeSessions.map((session) => ({
        userId: resetUser.id,
        tokenHash: session.tokenHash,
        expiresAt: session.expiresAt,
      })),
    });

    const known = await passwordReset(post("/api/v1/auth/password-reset", { email: resetEmail }));
    const unknown = await passwordReset(post("/api/v1/auth/password-reset", { email: `missing-${suffix}@example.test` }));
    assert.equal(known.status, 200);
    assert.equal(unknown.status, 200);
    assert.deepEqual(await known.json(), await unknown.json());
    assert.equal(outgoingEmails.length, 2);
    resetToken = emailToken(outgoingEmails[1]);
    const reset = await prisma.passwordResetToken.findUniqueOrThrow({
      where: { tokenHash: hashSessionToken(resetToken) },
    });
    assert.equal(reset.userId, resetUser.id);
    assert.ok(reset.expiresAt.getTime() - Date.now() <= 60 * 60 * 1000);
    assert.ok(reset.expiresAt.getTime() - Date.now() > 59 * 60 * 1000);

    assert.equal((await prisma.passwordResetToken.findUniqueOrThrow({ where: { tokenHash: reset.tokenHash } })).consumedAt, null);
    const wrongPurpose = await completeVerification(post("/api/v1/auth/verification/complete", {
      token: resetToken,
      password: "a-new-long-password",
      passwordConfirmation: "a-new-long-password",
    }));
    assert.equal(wrongPurpose.status, 400);
    assert.equal((await prisma.passwordResetToken.findUniqueOrThrow({ where: { tokenHash: reset.tokenHash } })).consumedAt, null);
    const mismatch = await completePasswordReset(post("/api/v1/auth/password-reset/complete", {
      token: resetToken,
      password: "a-new-long-password",
      passwordConfirmation: "a-different-password",
    }));
    assert.equal(mismatch.status, 400);
    assert.equal((await prisma.passwordResetToken.findUniqueOrThrow({ where: { tokenHash: reset.tokenHash } })).consumedAt, null);

    const newPassword = "a-new-long-password";
    const complete = await completePasswordReset(post("/api/v1/auth/password-reset/complete", {
      token: resetToken,
      password: newPassword,
      passwordConfirmation: newPassword,
    }));
    assert.equal(complete.status, 200);
    assert.equal(complete.headers.get("set-cookie"), null);
    const updated = await prisma.user.findUniqueOrThrow({ where: { id: resetUser.id } });
    assert.equal(await verifyPassword(newPassword, updated.passwordHash), true);
    assert.equal(await verifyPassword(userPassword, updated.passwordHash), false);
    assert.equal(await prisma.passkey.count({ where: { userId: resetUser.id } }), 1);
    for (const session of activeSessions) {
      assert.ok((await prisma.authSession.findUniqueOrThrow({ where: { tokenHash: session.tokenHash } })).revokedAt);
      assert.equal(await getSessionUser(session.token), null);
    }
    const newPasswordLogin = await login(post("/api/v1/auth/login", { email: resetEmail, password: newPassword }));
    assert.equal(newPasswordLogin.status, 200);
    const oldPasswordLogin = await login(post("/api/v1/auth/login", { email: resetEmail, password: userPassword }));
    assert.equal(oldPasswordLogin.status, 401);

    const replay = await completePasswordReset(post("/api/v1/auth/password-reset/complete", {
      token: resetToken,
      password: newPassword,
      passwordConfirmation: newPassword,
    }));
    assert.equal(replay.status, 400);

    const expiredMaterial = createSingleUseToken();
    await prisma.passwordResetToken.create({
      data: {
        tokenHash: expiredMaterial.tokenHash,
        userId: resetUser.id,
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    const expired = await completePasswordReset(post("/api/v1/auth/password-reset/complete", {
      token: expiredMaterial.token,
      password: newPassword,
      passwordConfirmation: newPassword,
    }));
    assert.equal(expired.status, 400);
    assert.equal((await prisma.passwordResetToken.findUniqueOrThrow({ where: { tokenHash: expiredMaterial.tokenHash } })).consumedAt, null);
  });

  await t.test("passkey login binds one-use challenges to a browser cookie and verifies origin, RP ID and user verification", async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: resetUserId } });
    const loginOptionsResponse = await authenticationOptions(post("/api/v1/auth/passkeys/authentication/options", {}));
    assert.equal(loginOptionsResponse.status, 200);
    const loginOptions = await loginOptionsResponse.json() as PasskeyOptions;
    assert.equal(loginOptions.options.userVerification, "required");
    assert.equal(loginOptions.options.allowCredentials, undefined);
    const preAuthSetCookie = loginOptionsResponse.headers.get("set-cookie");
    assert.ok(preAuthSetCookie);
    preAuthToken = readCookieToken(preAuthSetCookie, preAuthCookieName);
    const preAuthSessionHash = hashSessionToken(preAuthToken);
    passkeyRateLimitKeys.push(attemptKey("passkey-login", preAuthSessionHash));
    passkeyPreAuthHashes.push(preAuthSessionHash);
    const loginChallenge = await prisma.webAuthnChallenge.findUniqueOrThrow({ where: { id: loginOptions.challengeId } });
    assert.equal(loginChallenge.preAuthSessionHash, preAuthSessionHash);
    assert.equal(loginChallenge.purpose, "LOGIN");
    assert.equal(loginChallenge.userId, null);
    assert.ok(loginChallenge.expiresAt.getTime() - Date.now() <= 5 * 60 * 1000);
    assert.ok(loginChallenge.expiresAt.getTime() - Date.now() > 4 * 60 * 1000);
    assert.equal(await prisma.authSession.count({ where: { userId: user.id, revokedAt: null } }), 1);

    const boundAssertion = makeAssertion(loginOptions.options.challenge, credentialId, keyPair.privateKey, "https://attacker.example", "localhost");
    const wrongOrigin = await verifyAuthentication(post(
      "/api/v1/auth/passkeys/authentication/verify",
      { challengeId: loginOptions.challengeId, response: boundAssertion },
      `${preAuthCookieName}=${preAuthToken}`,
    ));
    assert.equal(wrongOrigin.status, 401);
    assert.equal(await prisma.authSession.count({ where: { userId: user.id, revokedAt: null } }), 1);
    assert.equal((await prisma.webAuthnChallenge.findUniqueOrThrow({ where: { id: loginOptions.challengeId } })).consumedAt, null);

    const wrongBrowser = await verifyAuthentication(post(
      "/api/v1/auth/passkeys/authentication/verify",
      { challengeId: loginOptions.challengeId, response: makeAssertion(loginOptions.options.challenge, credentialId, keyPair.privateKey) },
      `${preAuthCookieName}=${randomBytes(32).toString("base64url")}`,
    ));
    assert.equal(wrongBrowser.status, 401);
    assert.equal(await prisma.authSession.count({ where: { userId: user.id, revokedAt: null } }), 1);

    const wrongRpIdOptions = await authenticationOptions(post(
      "/api/v1/auth/passkeys/authentication/options",
      {},
      `${preAuthCookieName}=${preAuthToken}`,
    ));
    const wrongRpIdChallenge = await wrongRpIdOptions.json() as PasskeyOptions;
    const wrongRpId = await verifyAuthentication(post(
      "/api/v1/auth/passkeys/authentication/verify",
      {
        challengeId: wrongRpIdChallenge.challengeId,
        response: makeAssertion(wrongRpIdChallenge.options.challenge, credentialId, keyPair.privateKey, applicationOrigin, "attacker.example"),
      },
      `${preAuthCookieName}=${preAuthToken}`,
    ));
    assert.equal(wrongRpId.status, 401);
    assert.equal(await prisma.authSession.count({ where: { userId: user.id, revokedAt: null } }), 1);

    const uvOptionsResponse = await authenticationOptions(post(
      "/api/v1/auth/passkeys/authentication/options",
      {},
      `${preAuthCookieName}=${preAuthToken}`,
    ));
    const uvOptions = await uvOptionsResponse.json() as PasskeyOptions;
    const missingUserVerification = await verifyAuthentication(post(
      "/api/v1/auth/passkeys/authentication/verify",
      {
        challengeId: uvOptions.challengeId,
        response: makeAssertion(uvOptions.options.challenge, credentialId, keyPair.privateKey, applicationOrigin, "localhost", false),
      },
      `${preAuthCookieName}=${preAuthToken}`,
    ));
    assert.equal(missingUserVerification.status, 401);
    assert.equal(await prisma.authSession.count({ where: { userId: user.id, revokedAt: null } }), 1);

    const expiredOptionsResponse = await authenticationOptions(post(
      "/api/v1/auth/passkeys/authentication/options",
      {},
      `${preAuthCookieName}=${preAuthToken}`,
    ));
    const expiredOptions = await expiredOptionsResponse.json() as PasskeyOptions;
    await prisma.webAuthnChallenge.update({
      where: { id: expiredOptions.challengeId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expiredChallenge = await verifyAuthentication(post(
      "/api/v1/auth/passkeys/authentication/verify",
      {
        challengeId: expiredOptions.challengeId,
        response: makeAssertion(expiredOptions.options.challenge, credentialId, keyPair.privateKey),
      },
      `${preAuthCookieName}=${preAuthToken}`,
    ));
    assert.equal(expiredChallenge.status, 401);
    assert.equal(await prisma.authSession.count({ where: { userId: user.id, revokedAt: null } }), 1);
    assert.equal((await prisma.webAuthnChallenge.findUniqueOrThrow({ where: { id: expiredOptions.challengeId } })).consumedAt, null);

    const validOptionsResponse = await authenticationOptions(post(
      "/api/v1/auth/passkeys/authentication/options",
      {},
      `${preAuthCookieName}=${preAuthToken}`,
    ));
    const validOptions = await validOptionsResponse.json() as PasskeyOptions;
    const validAssertion = makeAssertion(validOptions.options.challenge, credentialId, keyPair.privateKey);
    const valid = await verifyAuthentication(post(
      "/api/v1/auth/passkeys/authentication/verify",
      { challengeId: validOptions.challengeId, response: validAssertion },
      `${preAuthCookieName}=${preAuthToken}`,
    ));
    assert.equal(valid.status, 200);
    assert.match(valid.headers.get("set-cookie") ?? "", new RegExp(`^${SESSION_COOKIE_NAME}=`));
    assert.match(valid.headers.get("set-cookie") ?? "", /encuestas_preauth=;/);
    const sessionCookie = valid.headers.get("set-cookie") ?? "";
    const activePasskeySessionToken = readCookieToken(sessionCookie, SESSION_COOKIE_NAME);
    assert.equal((await getSessionUser(activePasskeySessionToken))?.id, user.id);
    assert.equal((await prisma.passkey.findUniqueOrThrow({ where: { credentialId } })).counter, BigInt(1));

    const replay = await verifyAuthentication(post(
      "/api/v1/auth/passkeys/authentication/verify",
      { challengeId: validOptions.challengeId, response: validAssertion },
      `${preAuthCookieName}=${preAuthToken}`,
    ));
    assert.equal(replay.status, 401);
    assert.equal(await prisma.authSession.count({ where: { userId: user.id, revokedAt: null } }), 2);

    const manageSession = createSessionMaterial();
    await prisma.authSession.create({
      data: { userId: user.id, tokenHash: manageSession.tokenHash, expiresAt: manageSession.expiresAt },
    });
    const registration = await registrationOptions(post(
      "/api/v1/auth/passkeys/registration/options",
      { password: "a-new-long-password" },
      `${SESSION_COOKIE_NAME}=${manageSession.token}`,
    ));
    assert.equal(registration.status, 200);
    const registrationOptionsResult = await registration.json() as PasskeyOptions;
    assert.equal(registrationOptionsResult.options.authenticatorSelection?.residentKey, "required");
    assert.equal(registrationOptionsResult.options.authenticatorSelection?.userVerification, "required");
    const registrationChallenge = await prisma.webAuthnChallenge.findUniqueOrThrow({ where: { id: registrationOptionsResult.challengeId } });
    assert.equal(registrationChallenge.userId, user.id);
    assert.equal(registrationChallenge.purpose, "REGISTER");

    const registrationCookie = readCookieToken(registration.headers.get("set-cookie") ?? "", preAuthCookieName);
    passkeyPreAuthHashes.push(hashSessionToken(registrationCookie));
    const invalidRegistration = await verifyRegistration(post(
      "/api/v1/auth/passkeys/registration/verify",
      {
        challengeId: registrationOptionsResult.challengeId,
        label: "Wrong origin",
        response: makeRegistrationResponse(registrationOptionsResult.options.challenge, "https://attacker.example"),
      },
      `${SESSION_COOKIE_NAME}=${manageSession.token}; ${preAuthCookieName}=${registrationCookie}`,
    ));
    assert.equal(invalidRegistration.status, 400);
    assert.equal(await prisma.passkey.count({ where: { userId: user.id } }), 1);
    assert.equal((await prisma.webAuthnChallenge.findUniqueOrThrow({ where: { id: registrationOptionsResult.challengeId } })).consumedAt, null);
  });

});

function post(path: string, body: unknown, cookie?: string, origin = applicationOrigin): Request {
  const headers = new Headers({ "content-type": "application/json", origin });
  if (cookie) {
    headers.set("cookie", cookie);
    const preAuth = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${preAuthCookieName}=`));
    if (preAuth) {
      const token = preAuth.slice(preAuth.indexOf("=") + 1);
      passkeyRateLimitKeys.push(attemptKey("passkey-login", hashSessionToken(token)));
      passkeyPreAuthHashes.push(hashSessionToken(token));
    }
  }
  return new Request(`${applicationOrigin}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
}

function emailToken(email: TestEmail): string {
  const match = email.text.match(/token=([A-Za-z0-9_-]{43})/);
  assert.ok(match);
  return match[1];
}

function readCookieToken(setCookie: string, name: string): string {
  const match = setCookie.match(new RegExp(`(?:^|;\\s*)${name}=([A-Za-z0-9_-]{43});`));
  assert.ok(match);
  return match[1];
}

function attemptKey(action: string, identifier: string): string {
  return createHash("sha256").update(`${action}\0${identifier.trim().normalize("NFKC").toLowerCase()}`).digest("hex");
}

function makeAssertion(
  challenge: string,
  credentialId: string,
  privateKey: ReturnType<typeof generateKeyPairSync>["privateKey"],
  origin = applicationOrigin,
  rpID = "localhost",
  userVerified = true,
) {
  const clientDataJSON = Buffer.from(JSON.stringify({
    type: "webauthn.get",
    challenge,
    origin,
    crossOrigin: false,
  }));
  const authenticatorData = Buffer.alloc(37);
  createHash("sha256").update(rpID).digest().copy(authenticatorData, 0);
  authenticatorData[32] = userVerified ? 0x05 : 0x01;
  authenticatorData.writeUInt32BE(1, 33);
  const signature = sign(
    "sha256",
    Buffer.concat([authenticatorData, createHash("sha256").update(clientDataJSON).digest()]),
    privateKey,
  );
  return {
    id: credentialId,
    rawId: credentialId,
    type: "public-key",
    response: {
      clientDataJSON: clientDataJSON.toString("base64url"),
      authenticatorData: authenticatorData.toString("base64url"),
      signature: signature.toString("base64url"),
      userHandle: Buffer.from("passkey-test-user").toString("base64url"),
    },
    clientExtensionResults: {},
  };
}

function makeRegistrationResponse(challenge: string, origin: string) {
  return {
    id: "invalid-registration-id",
    rawId: "invalid-registration-id",
    type: "public-key",
    response: {
      clientDataJSON: Buffer.from(JSON.stringify({
        type: "webauthn.create",
        challenge,
        origin,
        crossOrigin: false,
      })).toString("base64url"),
      attestationObject: Buffer.from([0]).toString("base64url"),
    },
    clientExtensionResults: {},
  };
}

function coseEc2PublicKey(jwk: JsonWebKey): Buffer {
  assert.equal(jwk.kty, "EC");
  assert.equal(jwk.crv, "P-256");
  assert.ok(jwk.x && jwk.y);
  const x = Buffer.from(jwk.x, "base64url");
  const y = Buffer.from(jwk.y, "base64url");
  assert.equal(x.length, 32);
  assert.equal(y.length, 32);
  return Buffer.concat([
    Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20]),
    x,
    Buffer.from([0x22, 0x58, 0x20]),
    y,
  ]);
}
