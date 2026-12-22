import {
  consumeAuthAttempt,
  createSingleUseToken,
  isValidEmail,
  MAX_RECOVERY_ATTEMPTS,
  normalizeEmail,
  PASSWORD_RESET_TOKEN_LIFETIME_SECONDS,
} from "../../../../../lib/auth";
import { authJson, hasSameOrigin, isJsonRequest, readJsonObject } from "../../../../../lib/auth-http";
import { sendPasswordResetEmail } from "../../../../../lib/email";
import { getPrismaClient } from "../../../../../lib/prisma";

const RESPONSE_MESSAGE = "Si existe una cuenta con ese correo, enviaremos instrucciones para restablecer la contraseña.";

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

  const email = normalizeEmail(body.email);
  const allowed = await consumeAuthAttempt("password-reset", email, MAX_RECOVERY_ATTEMPTS);
  if (!allowed) {
    return authJson({ message: "Demasiados intentos. Espera 15 minutos antes de volver a intentarlo." }, 429);
  }

  if (isValidEmail(email)) {
    const prisma = getPrismaClient();
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, emailVerifiedAt: true },
    });
    if (user?.emailVerifiedAt) {
      await prisma.passwordResetToken.deleteMany({ where: { userId: user.id } });
      const material = createSingleUseToken();
      await prisma.passwordResetToken.create({
        data: {
          tokenHash: material.tokenHash,
          userId: user.id,
          expiresAt: new Date(Date.now() + PASSWORD_RESET_TOKEN_LIFETIME_SECONDS * 1000),
        },
      });
      try {
        await sendPasswordResetEmail(email, material.token);
      } catch {
        await prisma.passwordResetToken.deleteMany({ where: { tokenHash: material.tokenHash } });
      }
    }
  }

  return authJson({ message: RESPONSE_MESSAGE });
}
