import {
  consumeAuthAttempt,
  getSessionUser,
  MAX_PASSKEY_MANAGE_ATTEMPTS,
} from "../../../../../lib/auth";
import { authJson, getSessionToken } from "../../../../../lib/auth-http";
import { getPrismaClient } from "../../../../../lib/prisma";

export async function GET(request: Request) {
  const session = await getSessionUser(getSessionToken(request));
  if (!session) {
    return authJson({ message: "Inicia sesión para continuar." }, 401);
  }
  if (!(await consumeAuthAttempt("passkey-manage", session.email, MAX_PASSKEY_MANAGE_ATTEMPTS))) {
    return authJson({ message: "Demasiadas solicitudes. Inténtalo de nuevo más tarde." }, 429);
  }

  const passkeys = await getPrismaClient().passkey.findMany({
    where: { userId: session.id },
    orderBy: { createdAt: "asc" },
    select: { id: true, label: true, createdAt: true, lastUsedAt: true },
  });
  return authJson({ passkeys });
}
