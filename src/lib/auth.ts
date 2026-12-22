import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { getPrismaClient } from "./prisma";

export const SESSION_COOKIE_NAME = "encuestas_session";
export const SESSION_LIFETIME_SECONDS = 7 * 24 * 60 * 60;
export const PREAUTH_COOKIE_NAME = "encuestas_preauth";
export const PREAUTH_COOKIE_LIFETIME_SECONDS = 10 * 60;
export const EMAIL_VERIFICATION_TOKEN_LIFETIME_SECONDS = 24 * 60 * 60;
export const PASSWORD_RESET_TOKEN_LIFETIME_SECONDS = 60 * 60;
export const WEBAUTHN_CHALLENGE_LIFETIME_SECONDS = 5 * 60;
export const AUTH_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
export const MAX_REGISTER_ATTEMPTS = 5;
export const MAX_LOGIN_ATTEMPTS = 10;
export const MAX_RECOVERY_ATTEMPTS = 5;
export const MAX_PASSKEY_LOGIN_ATTEMPTS = 60;
export const MAX_PASSKEY_MANAGE_ATTEMPTS = 10;

const PASSWORD_HASH_OPTIONS = {
  algorithm: 2,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

const DUMMY_PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$UOPWe5jIBRHNjfotVb6t+A$YJXP+SlQOliAdK14dRU/k0o5/HpFg4QAN9f39RMCxSE";

export type AuthAttemptAction =
  | "register"
  | "login"
  | "verification-resend"
  | "email-verification-complete"
  | "password-reset"
  | "password-reset-complete"
  | "passkey-login"
  | "passkey-manage";

export type AuthSessionUser = {
  id: string;
  email: string;
};

export function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().normalize("NFKC").toLowerCase() : "";
}

export function isValidEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function makeTenantSlug(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return `${base || "negocio"}-${randomBytes(6).toString("hex")}`;
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password, PASSWORD_HASH_OPTIONS);
}

export async function verifyPassword(
  password: string,
  passwordHash: string | null,
): Promise<boolean> {
  try {
    return await verify(passwordHash ?? DUMMY_PASSWORD_HASH, password);
  } catch {
    return false;
  }
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function createSingleUseToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashSessionToken(token) };
}

export function isValidPassword(password: string): boolean {
  return password.length >= 12 && password.length <= 128;
}

export async function consumeAuthAttempt(
  action: AuthAttemptAction,
  email: string,
  maxAttempts: number,
  windowMs = AUTH_ATTEMPT_WINDOW_MS,
): Promise<boolean> {
  const prisma = getPrismaClient();
  const key = createHash("sha256")
    .update(`${action}\0${normalizeEmail(email)}`)
    .digest("hex");
  const rows = await prisma.$queryRaw<Array<{ attempts: number }>>`
    INSERT INTO "AuthAttemptLimit" ("key", "windowStartedAt", "attempts", "updatedAt")
    VALUES (${key}, CURRENT_TIMESTAMP, 1, CURRENT_TIMESTAMP)
    ON CONFLICT ("key") DO UPDATE SET
      "attempts" = CASE
        WHEN "AuthAttemptLimit"."windowStartedAt" <= CURRENT_TIMESTAMP - (${windowMs} * INTERVAL '1 millisecond')
          THEN 1
        ELSE "AuthAttemptLimit"."attempts" + 1
      END,
      "windowStartedAt" = CASE
        WHEN "AuthAttemptLimit"."windowStartedAt" <= CURRENT_TIMESTAMP - (${windowMs} * INTERVAL '1 millisecond')
          THEN CURRENT_TIMESTAMP
        ELSE "AuthAttemptLimit"."windowStartedAt"
      END,
      "updatedAt" = CURRENT_TIMESTAMP
    RETURNING "attempts"
  `;

  await prisma.$executeRaw`
    DELETE FROM "AuthAttemptLimit"
    WHERE "key" IN (
      SELECT "key" FROM "AuthAttemptLimit"
      WHERE "windowStartedAt" < CURRENT_TIMESTAMP - INTERVAL '1 day'
      ORDER BY "windowStartedAt"
      LIMIT 50
    )
  `;

  return (rows[0]?.attempts ?? maxAttempts + 1) <= maxAttempts;
}

export async function resetAuthAttempts(action: AuthAttemptAction, email: string): Promise<void> {
  const key = createHash("sha256")
    .update(`${action}\0${normalizeEmail(email)}`)
    .digest("hex");
  await getPrismaClient().authAttemptLimit.deleteMany({ where: { key } });
}

export async function getSessionUser(token: string | null | undefined): Promise<AuthSessionUser | null> {
  if (!token) {
    return null;
  }

  const session = await getPrismaClient().authSession.findFirst({
    where: {
      tokenHash: hashSessionToken(token),
      expiresAt: { gt: new Date() },
      revokedAt: null,
      user: { emailVerifiedAt: { not: null } },
    },
    select: { user: { select: { id: true, email: true } } },
  });

  return session?.user ?? null;
}

export function createSessionMaterial(now = new Date()) {
  const token = randomBytes(32).toString("base64url");
  return {
    token,
    tokenHash: hashSessionToken(token),
    expiresAt: new Date(now.getTime() + SESSION_LIFETIME_SECONDS * 1000),
  };
}
