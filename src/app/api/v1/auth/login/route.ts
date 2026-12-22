import { createSessionMaterial, consumeAuthAttempt, isValidEmail, MAX_LOGIN_ATTEMPTS, normalizeEmail, resetAuthAttempts, verifyPassword } from "../../../../../lib/auth";
import { appendSessionCookie, authJson, hasSameOrigin, isJsonRequest, readJsonObject } from "../../../../../lib/auth-http";
import { getPrismaClient } from "../../../../../lib/prisma";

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
  const allowed = await consumeAuthAttempt("login", email, MAX_LOGIN_ATTEMPTS);
  if (!allowed) {
    return authJson({ message: "Demasiados intentos. Espera 15 minutos antes de volver a intentarlo." }, 429);
  }

  const password = typeof body.password === "string" ? body.password : "";
  const user = isValidEmail(email)
    ? await getPrismaClient().user.findUnique({
        where: { email },
        select: { id: true, passwordHash: true, emailVerifiedAt: true },
      })
    : null;
  const passwordToVerify = password.length <= 128 ? password : "";
  const passwordMatches = await verifyPassword(passwordToVerify, user?.passwordHash ?? null);
  if (!user || !user.emailVerifiedAt || !passwordMatches || password.length === 0 || password.length > 128) {
    return authJson({ message: "Correo o contraseña incorrectos." }, 401);
  }

  await resetAuthAttempts("login", email);
  const session = createSessionMaterial();
  await getPrismaClient().authSession.create({
    data: { userId: user.id, tokenHash: session.tokenHash, expiresAt: session.expiresAt },
  });

  return appendSessionCookie(
    authJson({ message: "Sesión iniciada." }),
    session.token,
    session.expiresAt,
  );
}
