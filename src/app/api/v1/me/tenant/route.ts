import { authJson, getSessionToken, hasSameOrigin, isJsonRequest, readJsonObject } from "../../../../../lib/auth-http";
import { getPrismaClient } from "../../../../../lib/prisma";
import { getValidSession } from "../../../../../lib/tenant-access";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function PATCH(request: Request) {
  if (!hasSameOrigin(request)) {
    return authJson({ message: "Solicitud no permitida." }, 403);
  }
  if (!isJsonRequest(request)) {
    return authJson({ message: "Solicitud inválida." }, 400);
  }

  const body = await readJsonObject(request);
  if (
    !body ||
    Object.keys(body).some((key) => key !== "tenantId") ||
    !("tenantId" in body) ||
    (body.tenantId !== null && (typeof body.tenantId !== "string" || !UUID_PATTERN.test(body.tenantId)))
  ) {
    return authJson({ message: "Selecciona un negocio válido." }, 400);
  }

  const token = getSessionToken(request);
  const session = await getValidSession(token);
  if (!session) {
    return authJson({ message: "Inicia sesión para continuar." }, 401);
  }

  const tenantId = body.tenantId;
  if (typeof tenantId === "string") {
    const membership = await getPrismaClient().membership.findUnique({
      where: { userId_tenantId: { userId: session.userId, tenantId } },
      select: { tenantId: true },
    });
    if (!membership) {
      return authJson({ message: "No tienes acceso a ese negocio." }, 403);
    }
  }

  const changed = await getPrismaClient().$executeRaw`
    UPDATE "AuthSession" AS session
    SET "activeTenantId" = ${tenantId}::uuid
    WHERE session."id" = ${session.id}::uuid
      AND session."userId" = ${session.userId}::uuid
      AND session."expiresAt" > CURRENT_TIMESTAMP
      AND session."revokedAt" IS NULL
      AND (
        ${tenantId}::uuid IS NULL
        OR EXISTS (
          SELECT 1 FROM "Membership" AS membership
          WHERE membership."userId" = session."userId"
            AND membership."tenantId" = ${tenantId}::uuid
        )
      )
  `;

  if (changed === 0) {
    const currentSession = await getValidSession(token);
    if (!currentSession) {
      return authJson({ message: "Inicia sesión para continuar." }, 401);
    }
    return authJson({ message: "El acceso al negocio cambió. Actualiza la página e inténtalo de nuevo." }, 403);
  }

  return authJson({ activeTenantId: tenantId });
}
