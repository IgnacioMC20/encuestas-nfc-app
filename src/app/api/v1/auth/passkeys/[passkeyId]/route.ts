import {
  consumeAuthAttempt,
  getSessionUser,
  MAX_PASSKEY_MANAGE_ATTEMPTS,
  verifyPassword,
} from "../../../../../../lib/auth";
import {
  authJson,
  getSessionToken,
  hasSameOrigin,
  isJsonRequest,
  readJsonObject,
} from "../../../../../../lib/auth-http";
import { getPrismaClient } from "../../../../../../lib/prisma";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ passkeyId: string }> },
) {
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
  const session = await getSessionUser(getSessionToken(request));
  if (!session) {
    return authJson({ message: "Inicia sesión para continuar." }, 401);
  }
  if (!(await consumeAuthAttempt("passkey-manage", session.email, MAX_PASSKEY_MANAGE_ATTEMPTS))) {
    return authJson({ message: "Demasiados intentos. Inténtalo de nuevo más tarde." }, 429);
  }

  const { passkeyId } = await context.params;
  const password = typeof body.password === "string" ? body.password : "";
  if (!/^[0-9a-f-]{36}$/i.test(passkeyId)) {
    return authJson({ message: "No se encontró la llave de acceso." }, 404);
  }
  const user = await getPrismaClient().user.findUnique({
    where: { id: session.id },
    select: { passwordHash: true, emailVerifiedAt: true },
  });
  if (!user?.emailVerifiedAt || !(await verifyPassword(password, user.passwordHash))) {
    return authJson({ message: "La contraseña actual no es correcta." }, 401);
  }

  const deleted = await getPrismaClient().passkey.deleteMany({
    where: { id: passkeyId, userId: session.id },
  });
  if (deleted.count !== 1) {
    return authJson({ message: "No se encontró la llave de acceso." }, 404);
  }
  return authJson({ message: "Llave de acceso eliminada." });
}
