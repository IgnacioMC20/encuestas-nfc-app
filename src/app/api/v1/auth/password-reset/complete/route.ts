import {
  consumeAuthAttempt,
  hashPassword,
  hashSessionToken,
  isValidPassword,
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
  const reset = await prisma.passwordResetToken.findFirst({
    where: { tokenHash, consumedAt: null, expiresAt: { gt: new Date() } },
    select: { userId: true, user: { select: { email: true, emailVerifiedAt: true } } },
  });
  if (!reset) {
    return authJson({ message: INVALID_TOKEN_MESSAGE }, 400);
  }

  const allowed = await consumeAuthAttempt("password-reset-complete", reset.user.email, MAX_RECOVERY_ATTEMPTS);
  if (!allowed) {
    return authJson({ message: "Demasiados intentos. Espera 15 minutos antes de volver a intentarlo." }, 429);
  }

  const passwordHash = await hashPassword(password);
  const now = new Date();
  let consumed: boolean;
  try {
    consumed = await prisma.$transaction(async (transaction) => {
      const tokenUpdate = await transaction.passwordResetToken.updateMany({
        where: { tokenHash, userId: reset.userId, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (tokenUpdate.count !== 1) {
        throw new InvalidPasswordResetTokenError();
      }

      const userUpdate = await transaction.user.updateMany({
        where: { id: reset.userId, emailVerifiedAt: { not: null } },
        data: { passwordHash },
      });
      if (userUpdate.count !== 1) {
        throw new InvalidPasswordResetTokenError();
      }

      await transaction.authSession.updateMany({
        where: { userId: reset.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      return true;
    });
  } catch (error) {
    if (error instanceof InvalidPasswordResetTokenError) {
      return authJson({ message: INVALID_TOKEN_MESSAGE }, 400);
    }
    throw error;
  }

  if (!consumed) {
    return authJson({ message: INVALID_TOKEN_MESSAGE }, 400);
  }

  return authJson({ message: "Contraseña actualizada. Inicia sesión con la nueva contraseña." });
}

class InvalidPasswordResetTokenError extends Error {}
