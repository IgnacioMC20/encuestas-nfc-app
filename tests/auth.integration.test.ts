import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import { POST as login } from "../src/app/api/v1/auth/login/route";
import { POST as logout } from "../src/app/api/v1/auth/logout/route";
import { POST as register } from "../src/app/api/v1/auth/register/route";
import { POST as resendVerification } from "../src/app/api/v1/auth/verification/resend/route";
import { POST as completeVerification } from "../src/app/api/v1/auth/verification/complete/route";
import {
  consumeAuthAttempt,
  getSessionUser,
  hashSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_LIFETIME_SECONDS,
  verifyPassword,
} from "../src/lib/auth";
import { setEmailSenderForTests } from "../src/lib/email";
import { getPrismaClient } from "../src/lib/prisma";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl || process.env.DATABASE_URL !== testDatabaseUrl) {
  throw new Error("Run database integration tests through `pnpm db:test`.");
}

const prisma = getPrismaClient();
const applicationOrigin = "http://localhost:3000";
const outgoingEmails: TestEmail[] = [];

type TestEmail = { to: string; subject: string; text: string; html: string };

test("email verification, password login, session revocation and registration limits", async (t) => {
  process.env.APP_ORIGIN = applicationOrigin;
  const suffix = randomUUID();
  const email = `auth-${suffix}@example.test`;
  const normalizedEmail = email.toLowerCase();
  const retryEmail = `retry-${suffix}@example.test`;
  let failNextEmail = false;
  const rateLimitKeys = [
    authAttemptKey("register", normalizedEmail),
    authAttemptKey("login", normalizedEmail),
    authAttemptKey("email-verification-complete", normalizedEmail),
    authAttemptKey("login", `limit-${suffix}@example.test`),
    authAttemptKey("register", retryEmail),
    authAttemptKey("verification-resend", retryEmail),
  ];
  let tenantId: string | undefined;
  let userId = "";
  let tokenHash = "";
  let token = "";

  outgoingEmails.length = 0;
  setEmailSenderForTests(async (message) => {
    if (failNextEmail) {
      failNextEmail = false;
      throw new Error("Temporary email provider failure.");
    }
    outgoingEmails.push(message);
  });

  t.after(async () => {
    setEmailSenderForTests(null);
    try {
      await prisma.emailVerificationToken.deleteMany({ where: { email: { in: [normalizedEmail, retryEmail] } } });
      await prisma.user.deleteMany({ where: { email: { in: [normalizedEmail, retryEmail] } } });
      if (tenantId) {
        await prisma.tenant.deleteMany({ where: { id: tenantId } });
      }
      await prisma.authAttemptLimit.deleteMany({ where: { key: { in: rateLimitKeys } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  await t.test("requires exact same-origin requests and rejects a password during registration", async () => {
    const crossOrigin = await register(jsonRequest("/api/v1/auth/register", {
      email,
      businessName: "Cafetería La Luna",
    }, "https://attacker.example"));
    assert.equal(crossOrigin.status, 403);

    const prematurePassword = await register(jsonRequest("/api/v1/auth/register", {
      email,
      businessName: "Cafetería La Luna",
      password: "a-long-test-password",
    }));
    assert.equal(prematurePassword.status, 400);
    assert.equal(await prisma.user.count({ where: { email: normalizedEmail } }), 0);
  });

  await t.test("registration stores only a hashed email token until the user proves mailbox access", async () => {
    const response = await register(jsonRequest("/api/v1/auth/register", {
      email: ` ${email.toUpperCase()} `,
      businessName: "Cafetería La Luna",
    }));
    assert.equal(response.status, 202);
    assert.deepEqual(await response.json(), {
      message: "Si el correo puede registrarse, te enviaremos un enlace para verificarlo.",
    });
    assert.equal(await prisma.user.count({ where: { email: normalizedEmail } }), 0);
    assert.equal(await prisma.tenant.count({ where: { memberships: { some: { user: { email: normalizedEmail } } } } }), 0);
    assert.equal(outgoingEmails.length, 1);

    token = tokenFromEmail(outgoingEmails[0]);
    tokenHash = hashSessionToken(token);
    assert.notEqual(tokenHash, token);
    const verification = await prisma.emailVerificationToken.findUnique({ where: { tokenHash } });
    assert.ok(verification);
    assert.equal(verification.email, normalizedEmail);
    assert.equal(verification.businessName, "Cafetería La Luna");
    assert.equal(verification.consumedAt, null);
    assert.ok(verification.expiresAt.getTime() - Date.now() > 23 * 60 * 60 * 1000);
    assert.equal(await prisma.authSession.count({ where: { user: { email: normalizedEmail } } }), 0);
  });

  await t.test("a pending registration can resend after email delivery fails", async () => {
    failNextEmail = true;
    const response = await register(jsonRequest("/api/v1/auth/register", {
      email: retryEmail,
      businessName: "Tienda de prueba",
    }));
    assert.equal(response.status, 202);
    assert.equal(await prisma.user.count({ where: { email: retryEmail } }), 0);
    const pending = await prisma.emailVerificationToken.findFirstOrThrow({ where: { email: retryEmail } });
    assert.equal(pending.userId, null);
    assert.equal(pending.businessName, "Tienda de prueba");

    const resend = await resendVerification(jsonRequest("/api/v1/auth/verification/resend", { email: retryEmail }));
    assert.equal(resend.status, 200);
    assert.equal(outgoingEmails.length, 2);
    assert.equal(outgoingEmails[1].to, retryEmail);
    assert.equal(await prisma.user.count({ where: { email: retryEmail } }), 0);
    const resentToken = tokenFromEmail(outgoingEmails[1]);
    const resentTokenHash = hashSessionToken(resentToken);
    const updatedPending = await prisma.emailVerificationToken.findUniqueOrThrow({ where: { tokenHash: resentTokenHash } });
    assert.equal(updatedPending.businessName, "Tienda de prueba");
    assert.equal(updatedPending.userId, null);
    assert.equal(await prisma.emailVerificationToken.count({ where: { email: retryEmail } }), 1);
  });

  await t.test("the token stays unused until a successful POST creates all account records", async () => {
    assert.equal((await prisma.emailVerificationToken.findUniqueOrThrow({ where: { tokenHash } })).consumedAt, null);

    const response = await completeVerification(jsonRequest("/api/v1/auth/verification/complete", {
      token,
      password: "a-long-test-password",
      passwordConfirmation: "a-long-test-password",
    }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("set-cookie"), null);

    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    assert.ok(user);
    assert.ok(user.emailVerifiedAt);
    assert.match(user.passwordHash ?? "", /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    assert.equal(await verifyPassword("a-long-test-password", user.passwordHash), true);
    userId = user.id;

    const membership = await prisma.membership.findFirst({
      where: { userId },
      include: { tenant: true },
    });
    assert.ok(membership);
    tenantId = membership.tenantId;
    assert.equal(membership.role, "OWNER");
    assert.equal(membership.tenant.name, "Cafetería La Luna");
    assert.match(membership.tenant.slug, /^cafeteria-la-luna-[a-f0-9]{12}$/);
    assert.ok((await prisma.emailVerificationToken.findUniqueOrThrow({ where: { tokenHash } })).consumedAt);
    assert.equal(await prisma.authSession.count({ where: { userId } }), 0);
  });

  await t.test("verification tokens are single use and duplicate registration does not reveal account state", async () => {
    const reused = await completeVerification(jsonRequest("/api/v1/auth/verification/complete", {
      token,
      password: "another-long-password",
      passwordConfirmation: "another-long-password",
    }));
    assert.equal(reused.status, 400);

    const beforeEmailCount = outgoingEmails.length;
    const duplicate = await register(jsonRequest("/api/v1/auth/register", {
      email,
      businessName: "Otro negocio",
    }));
    assert.equal(duplicate.status, 202);
    assert.equal(outgoingEmails.length, beforeEmailCount);
    assert.equal(await prisma.membership.count({ where: { userId } }), 1);
  });

  await t.test("allows normalized-email login and revokes that session on logout", async () => {
    const response = await login(jsonRequest("/api/v1/auth/login", {
      email: ` ${email.toUpperCase()} `,
      password: "a-long-test-password",
    }));
    assert.equal(response.status, 200);
    const loginCookie = response.headers.get("set-cookie");
    assert.ok(loginCookie);
    assert.match(loginCookie, new RegExp(`^${SESSION_COOKIE_NAME}=[A-Za-z0-9_-]{43};`));
    assert.match(loginCookie, /HttpOnly/);
    assert.match(loginCookie, /SameSite=Lax/);
    assert.match(loginCookie, /Path=\//);
    assert.match(loginCookie, new RegExp(`Max-Age=${SESSION_LIFETIME_SECONDS}`));
    const sessionToken = readCookieToken(loginCookie);
    const session = await prisma.authSession.findUnique({ where: { tokenHash: hashSessionToken(sessionToken) } });
    assert.ok(session);
    assert.notEqual(session.tokenHash, sessionToken);
    assert.equal(session.userId, userId);
    const sessionDuration = session.expiresAt.getTime() - session.createdAt.getTime();
    assert.ok(sessionDuration <= SESSION_LIFETIME_SECONDS * 1000);
    assert.ok(sessionDuration > SESSION_LIFETIME_SECONDS * 1000 - 60_000);
    assert.equal((await getSessionUser(sessionToken))?.email, normalizedEmail);

    const rejectedLogout = await logout(new Request(`${applicationOrigin}/api/v1/auth/logout`, {
      method: "POST",
      headers: { origin: "https://attacker.example", cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
    }));
    assert.equal(rejectedLogout.status, 403);
    assert.ok(await getSessionUser(sessionToken));

    const loggedOut = await logout(new Request(`${applicationOrigin}/api/v1/auth/logout`, {
      method: "POST",
      headers: { origin: applicationOrigin, cookie: `${SESSION_COOKIE_NAME}=${sessionToken}` },
    }));
    assert.equal(loggedOut.status, 204);
    assert.match(loggedOut.headers.get("set-cookie") ?? "", /Max-Age=0/);
    assert.equal(await getSessionUser(sessionToken), null);
  });

  await t.test("counts normalized email attempts in the shared database window", async () => {
    const limitEmail = `limit-${suffix}@example.test`;
    assert.equal(await consumeAuthAttempt("login", limitEmail.toUpperCase(), 2, 60_000), true);
    assert.equal(await consumeAuthAttempt("login", limitEmail, 2, 60_000), true);
    assert.equal(await consumeAuthAttempt("login", limitEmail, 2, 60_000), false);

    const row = await prisma.authAttemptLimit.findUnique({ where: { key: rateLimitKeys[3] } });
    assert.equal(row?.attempts, 3);
  });
});

function jsonRequest(
  path: string,
  body: Record<string, string>,
  origin: string | null = applicationOrigin,
): Request {
  const headers = new Headers({ "content-type": "application/json" });
  if (origin) {
    headers.set("origin", origin);
  }
  return new Request(`${applicationOrigin}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

function tokenFromEmail(email: TestEmail): string {
  const match = email.text.match(/token=([A-Za-z0-9_-]{43})/);
  assert.ok(match);
  return match[1];
}

function readCookieToken(setCookie: string): string {
  const match = setCookie.match(new RegExp(`^${SESSION_COOKIE_NAME}=([A-Za-z0-9_-]{43});`));
  assert.ok(match);
  return match[1];
}

function authAttemptKey(action: string, email: string): string {
  return createHash("sha256").update(`${action}\0${email}`).digest("hex");
}
