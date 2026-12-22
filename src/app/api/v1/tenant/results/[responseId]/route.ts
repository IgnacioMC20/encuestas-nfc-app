import { getResultsResponse } from "../../../../../../lib/results-server";
import { authJson, getSessionToken, hasSameOrigin, isJsonRequest, readJsonObject } from "../../../../../../lib/auth-http";
import { getPrismaClient } from "../../../../../../lib/prisma";
import { getValidSession } from "../../../../../../lib/tenant-access";
import { SURVEY_ID_PATTERN } from "../../../../../../lib/survey-server";

type ResponseRouteContext = { params: Promise<{ responseId: string }> };

export async function GET(request: Request, { params }: ResponseRouteContext) {
  const { responseId } = await params;
  return getResultsResponse(request, responseId);
}

export async function DELETE(request: Request, { params }: ResponseRouteContext) {
  if (!hasSameOrigin(request)) {
    return authJson({ message: "Solicitud no permitida." }, 403);
  }
  if (!isJsonRequest(request)) {
    return authJson({ message: "Solicitud inválida." }, 400);
  }

  const body = await readJsonObject(request);
  if (!body || Object.keys(body).length !== 0) {
    return authJson({ message: "Solicitud inválida." }, 400);
  }

  const { responseId } = await params;
  if (!SURVEY_ID_PATTERN.test(responseId)) {
    return authJson({ message: "No se encontró la respuesta." }, 404);
  }

  const requestedTenantIds = new URL(request.url).searchParams.getAll("tenantId");
  if (requestedTenantIds.length > 1 || (requestedTenantIds[0] && !SURVEY_ID_PATTERN.test(requestedTenantIds[0]))) {
    return authJson({ message: "No se encontró la respuesta." }, 404);
  }

  try {
    const session = await getValidSession(getSessionToken(request));
    if (!session) return authJson({ message: "Inicia sesión para continuar." }, 401);
    if (!session.activeTenantId) {
      return authJson({ message: "Selecciona un negocio para continuar.", code: "TENANT_NOT_SELECTED" }, 409);
    }

    const requestedTenantId = requestedTenantIds[0];
    if (requestedTenantId && requestedTenantId !== session.activeTenantId) {
      return authJson({ message: "Activa el negocio de esta respuesta para poder eliminarla." }, 409);
    }

    const tenantId = session.activeTenantId;
    const result = await getPrismaClient().$transaction(async (transaction) => {
      const sessions = await transaction.$queryRaw<Array<{ activeTenantId: string | null }>>`
        SELECT session."activeTenantId" AS "activeTenantId"
        FROM "AuthSession" AS session
        WHERE session."id" = ${session.id}::uuid
          AND session."userId" = ${session.userId}::uuid
          AND session."expiresAt" > CURRENT_TIMESTAMP
          AND session."revokedAt" IS NULL
        FOR UPDATE OF session
      `;
      if (!sessions.length) return { kind: "unauthenticated" as const };
      if (sessions[0].activeTenantId !== tenantId) return { kind: "active-changed" as const };

      const memberships = await transaction.$queryRaw<Array<{ role: string }>>`
        SELECT membership."role"::text AS role
        FROM "Membership" AS membership
        WHERE membership."userId" = ${session.userId}::uuid
          AND membership."tenantId" = ${tenantId}::uuid
        FOR UPDATE OF membership
      `;
      if (!memberships.length) return { kind: "membership-changed" as const };
      if (memberships[0].role !== "OWNER" && memberships[0].role !== "ADMIN") {
        return { kind: "forbidden" as const };
      }

      const responses = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT response."id"
        FROM "Response" AS response
        WHERE response."id" = ${responseId}::uuid
          AND response."tenantId" = ${tenantId}::uuid
        FOR UPDATE OF response
      `;
      if (!responses.length) return { kind: "missing" as const };

      const deleted = await transaction.response.deleteMany({ where: { id: responseId, tenantId } });
      return deleted.count === 1 ? { kind: "deleted" as const } : { kind: "missing" as const };
    });

    if (result.kind === "unauthenticated") {
      return authJson({ message: "Inicia sesión para continuar." }, 401);
    }
    if (result.kind === "active-changed") {
      return authJson({ message: "El negocio activo cambió. Actualiza la página e inténtalo de nuevo." }, 409);
    }
    if (result.kind === "membership-changed") {
      return authJson({ message: "El acceso a este negocio cambió. Selecciona un negocio para continuar." }, 409);
    }
    if (result.kind === "forbidden") {
      return authJson({ message: "Tu rol solo permite consultar este negocio." }, 403);
    }
    if (result.kind === "missing") return authJson({ message: "No se encontró la respuesta." }, 404);
    return authJson({ message: "Respuesta eliminada." });
  } catch {
    return authJson({ message: "No se pudo completar la solicitud." }, 503);
  }
}
