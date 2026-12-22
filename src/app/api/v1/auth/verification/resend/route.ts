import {
  consumeAuthAttempt,
  createSingleUseToken,
  EMAIL_VERIFICATION_TOKEN_LIFETIME_SECONDS,
  isValidEmail,
  MAX_RECOVERY_ATTEMPTS,
  normalizeEmail,
} from "../../../../../../lib/auth";
import { authJson, hasSameOrigin, isJsonRequest, readJsonObject } from "../../../../../../lib/auth-http";
import { sendVerificationEmail } from "../../../../../../lib/email";
import { getPrismaClient } from "../../../../../../lib/prisma";

const RESPONSE_MESSAGE = "Si la cuenta necesita verificación, enviaremos un enlace al correo indicado.";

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
  const allowed = await consumeAuthAttempt("verification-resend", email, MAX_RECOVERY_ATTEMPTS);
  if (!allowed) {
    return authJson({ message: "Demasiados intentos. Espera 15 minutos antes de volver a intentarlo." }, 429);
  }

  if (isValidEmail(email)) {
    const prisma = getPrismaClient();
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, emailVerifiedAt: true },
    });

    const pendingRegistration = user
      ? null
      : await prisma.emailVerificationToken.findFirst({
          where: { email, userId: null, businessName: { not: null }, consumedAt: null },
          orderBy: { createdAt: "desc" },
          select: { businessName: true },
        });
    const verificationTarget = user && !user.emailVerifiedAt
      ? { userId: user.id, businessName: null }
      : !user && pendingRegistration?.businessName
        ? { userId: null, businessName: pendingRegistration.businessName }
        : null;

    if (verificationTarget) {
      await prisma.emailVerificationToken.deleteMany({ where: { email } });
      const material = createSingleUseToken();
      await prisma.emailVerificationToken.create({
        data: {
          tokenHash: material.tokenHash,
          email,
          ...verificationTarget,
          expiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TOKEN_LIFETIME_SECONDS * 1000),
        },
      });
      try {
        await sendVerificationEmail(email, material.token);
      } catch {}
    }
  }

  return authJson({ message: RESPONSE_MESSAGE });
}
