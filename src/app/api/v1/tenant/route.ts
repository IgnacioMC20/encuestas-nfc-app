import { authJson, getSessionToken, hasSameOrigin, isJsonRequest, readJsonObject } from "../../../../lib/auth-http";
import { getPrismaClient } from "../../../../lib/prisma";
import { getActiveTenantContext, getValidSession, isTenantAdministrator } from "../../../../lib/tenant-access";

export async function GET(request: Request) {
  const access = await getActiveTenantContext(getSessionToken(request));
  if (access.kind === "unauthenticated") {
    return authJson({ message: "Inicia sesión para continuar." }, 401);
  }
  if (access.kind === "unselected") {
    return authJson({ message: "Selecciona un negocio para continuar.", code: "TENANT_NOT_SELECTED" }, 409);
  }

  const tenant = {
    id: access.context.tenant.id,
    name: access.context.tenant.name,
    slug: access.context.tenant.slug,
  };
  return authJson({ tenant, role: access.context.role });
}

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
    Object.keys(body).some((key) => key !== "name") ||
    typeof body.name !== "string" ||
    body.name.trim().length < 2 ||
    body.name.trim().length > 100
  ) {
    return authJson({ message: "El nombre debe tener entre 2 y 100 caracteres." }, 400);
  }

  const token = getSessionToken(request);
  const access = await getActiveTenantContext(token);
  if (access.kind === "unauthenticated") {
    return authJson({ message: "Inicia sesión para continuar." }, 401);
  }
  if (access.kind === "unselected") {
    return authJson({ message: "Selecciona un negocio para continuar.", code: "TENANT_NOT_SELECTED" }, 409);
  }
  if (!isTenantAdministrator(access.context.role)) {
    return authJson({ message: "Tu rol solo permite consultar este negocio." }, 403);
  }

  const name = body.name.trim();
  const updated = await getPrismaClient().$queryRaw<Array<{ id: string; name: string; slug: string }>>`
    UPDATE "Tenant" AS tenant
    SET "name" = ${name}
    WHERE tenant."id" = ${access.context.tenant.id}::uuid
      AND EXISTS (
        SELECT 1 FROM "Membership" AS membership
        WHERE membership."tenantId" = tenant."id"
          AND membership."userId" = ${access.context.session.userId}::uuid
          AND membership."role" IN ('OWNER', 'ADMIN')
      )
      AND EXISTS (
        SELECT 1 FROM "AuthSession" AS session
        WHERE session."id" = ${access.context.session.id}::uuid
          AND session."userId" = ${access.context.session.userId}::uuid
          AND session."activeTenantId" = tenant."id"
          AND session."expiresAt" > CURRENT_TIMESTAMP
          AND session."revokedAt" IS NULL
      )
    RETURNING tenant."id", tenant."name", tenant."slug"
  `;

  if (updated.length === 0) {
    const session = await getValidSession(token);
    if (!session) {
      return authJson({ message: "Inicia sesión para continuar." }, 401);
    }
    const currentAccess = await getActiveTenantContext(token);
    if (currentAccess.kind === "unauthenticated") {
      return authJson({ message: "Inicia sesión para continuar." }, 401);
    }
    if (currentAccess.kind === "unselected") {
      return authJson({ message: "Selecciona un negocio para continuar.", code: "TENANT_NOT_SELECTED" }, 409);
    }
    if (currentAccess.kind === "selected" && !isTenantAdministrator(currentAccess.context.role)) {
      return authJson({ message: "Tu rol solo permite consultar este negocio." }, 403);
    }
    return authJson({ message: "El negocio activo cambió. Actualiza la página e inténtalo de nuevo." }, 409);
  }

  return authJson({ tenant: updated[0], role: access.context.role });
}
