import {
  consumeAuthAttempt,
  hashPassword,
  hashSessionToken,
  isValidPassword,
  makeTenantSlug,
  MAX_RECOVERY_ATTEMPTS,
} from "../../../../../../lib/auth";
import { authJson, hasSameOrigin, isJsonRequest, readJsonObject } from "../../../../../../lib/auth-http";
import { getPrismaClient } from "../../../../../../lib/prisma";

const INVALID_TOKEN_MESSAGE = "El enlace ya no es válido. Solicita uno nuevo e inténtalo otra vez.";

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

  const token = typeof body.token === "string" ? body.token : "";
  const password = typeof body.password === "string" ? body.password : "";
  const passwordConfirmation = typeof body.passwordConfirmation === "string" ? body.passwordConfirmation : "";
  const tokenHash = hashSessionToken(token);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return authJson({ message: INVALID_TOKEN_MESSAGE }, 400);
  }
  if (!isValidPassword(password)) {
    return authJson({ message: "La contraseña debe tener entre 12 y 128 caracteres." }, 400);
  }
  if (password !== passwordConfirmation) {
    return authJson({ message: "Las contraseñas no coinciden." }, 400);
  }

  const prisma = getPrismaClient();
  const verification = await prisma.emailVerificationToken.findFirst({
    where: { tokenHash, consumedAt: null, expiresAt: { gt: new Date() } },
    select: { email: true, businessName: true, userId: true },
  });
  if (!verification) {
    return authJson({ message: INVALID_TOKEN_MESSAGE }, 400);
  }

  const allowed = await consumeAuthAttempt("email-verification-complete", verification.email, MAX_RECOVERY_ATTEMPTS);
  if (!allowed) {
    return authJson({ message: "Demasiados intentos. Espera 15 minutos antes de volver a intentarlo." }, 429);
  }

  const passwordHash = await hashPassword(password);
  try {
    await prisma.$transaction(async (transaction) => {
      const consumed = await transaction.emailVerificationToken.updateMany({
        where: { tokenHash, consumedAt: null, expiresAt: { gt: new Date() } },
        data: { consumedAt: new Date() },
      });
      if (consumed.count !== 1) {
        throw new InvalidVerificationTokenError();
      }

      if (verification.userId) {
        const updated = await transaction.user.updateMany({
          where: { id: verification.userId, email: verification.email, emailVerifiedAt: null },
          data: { passwordHash, emailVerifiedAt: new Date() },
        });
        if (updated.count !== 1) {
          throw new InvalidVerificationTokenError();
        }
        await transaction.authSession.updateMany({
          where: { userId: verification.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      } else {
        if (!verification.businessName) {
          throw new InvalidVerificationTokenError();
        }
        const user = await transaction.user.create({
          data: { email: verification.email, passwordHash, emailVerifiedAt: new Date() },
          select: { id: true },
        });
        const tenant = await transaction.tenant.create({
          data: { name: verification.businessName, slug: makeTenantSlug(verification.businessName) },
          select: { id: true },
        });
        await transaction.membership.create({
          data: { userId: user.id, tenantId: tenant.id, role: "OWNER" },
        });
      }
    });
  } catch (error) {
    if (error instanceof InvalidVerificationTokenError || isUniqueConstraintError(error)) {
      return authJson({ message: INVALID_TOKEN_MESSAGE }, 400);
    }
    throw error;
  }

  return authJson({ message: "Correo verificado. Ahora puedes iniciar sesión." });
}

class InvalidVerificationTokenError extends Error {}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
