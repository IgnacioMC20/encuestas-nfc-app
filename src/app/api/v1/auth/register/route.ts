import {
  consumeAuthAttempt,
  createSingleUseToken,
  EMAIL_VERIFICATION_TOKEN_LIFETIME_SECONDS,
  isValidEmail,
  MAX_REGISTER_ATTEMPTS,
  normalizeEmail,
} from "../../../../../lib/auth";
import { authJson, hasSameOrigin, isJsonRequest, readJsonObject } from "../../../../../lib/auth-http";
import { sendVerificationEmail } from "../../../../../lib/email";
import { getPrismaClient } from "../../../../../lib/prisma";

const VERIFICATION_MESSAGE = "Si el correo puede registrarse, te enviaremos un enlace para verificarlo.";

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return authJson({ message: "Solicitud no permitida." }, 403);
  }
  if (!isJsonRequest(request)) {
    return authJson({ message: "Solicitud inválida." }, 400);
  }

  const body = await readJsonObject(request);
  if (!body || "password" in body) {
    return authJson({ message: "Solicitud inválida." }, 400);
  }

  const email = normalizeEmail(body.email);
  const allowed = await consumeAuthAttempt("register", email, MAX_REGISTER_ATTEMPTS);
  if (!allowed) {
    return authJson({ message: "Demasiados intentos. Espera 15 minutos antes de volver a intentarlo." }, 429);
  }

  const businessName = typeof body.businessName === "string" ? body.businessName.trim() : "";
  if (!isValidEmail(email)) {
    return authJson({ message: "Escribe un correo electrónico válido." }, 400);
  }
  if (businessName.length < 2 || businessName.length > 100) {
    return authJson({ message: "El nombre del negocio debe tener entre 2 y 100 caracteres." }, 400);
  }

  const prisma = getPrismaClient();
  const existingUser = await prisma.user.findUnique({
    where: { email },
    select: { id: true, emailVerifiedAt: true },
  });

  await prisma.emailVerificationToken.deleteMany({ where: { email } });
  if (!existingUser?.emailVerifiedAt) {
    const material = createSingleUseToken();
    await prisma.emailVerificationToken.create({
      data: {
        tokenHash: material.tokenHash,
        email,
        businessName: existingUser ? null : businessName,
        userId: existingUser?.id ?? null,
        expiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TOKEN_LIFETIME_SECONDS * 1000),
      },
    });

    try {
      await sendVerificationEmail(email, material.token);
    } catch {}
  }

  return authJson({ message: VERIFICATION_MESSAGE }, 202);
}
