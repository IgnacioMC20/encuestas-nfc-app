import type { ActiveTenantContext } from "../../../../../../lib/tenant-access";
import { authJson } from "../../../../../../lib/auth-http";
import { getPrismaClient } from "../../../../../../lib/prisma";
import {
  lockActiveTenantWrite,
  readSurveyJson,
  requireSurveyTenantAccess,
  SURVEY_ID_PATTERN,
  toSurveyTag,
  validateSurveyMutationRequest,
} from "../../../../../../lib/survey-server";

type TagRouteContext = { params: Promise<{ tagId: string }> };

export async function PATCH(request: Request, context: TagRouteContext) {
  const requestError = validateSurveyMutationRequest(request);
  if (requestError) return requestError;

  const { tagId } = await context.params;
  if (!SURVEY_ID_PATTERN.test(tagId)) {
    return authJson({ message: "No se encontró el enlace." }, 404);
  }

  const body = await readSurveyJson(request);
  if (!body || Object.keys(body).length !== 1 || typeof body.active !== "boolean") {
    return authJson({ message: "Indica si el enlace debe estar activo." }, 400);
  }

  const access = await requireSurveyTenantAccess(request, true);
  if (access.response) return access.response;

  const result = await updateTagActive(access.context, tagId, body.active, request.url);
  if (result.kind === "access") {
    return authJson({ message: "El negocio activo cambió. Actualiza la página e inténtalo de nuevo." }, 409);
  }
  if (result.kind === "missing") return authJson({ message: "No se encontró el enlace." }, 404);
  if (result.kind === "preparation") {
    return authJson({ message: "No se pudo preparar el enlace. Revisa la configuración del dominio público." }, 503);
  }

  return authJson({ tag: result.tag });
}

async function updateTagActive(context: ActiveTenantContext, tagId: string, active: boolean, requestUrl: string) {
  return getPrismaClient().$transaction(async (transaction) => {
    if (!(await lockActiveTenantWrite(transaction, context))) return { kind: "access" as const };

    const tag = await transaction.nfcTag.findFirst({
      where: { id: tagId, tenantId: context.tenant.id },
      select: {
        id: true,
        formId: true,
        token: true,
        active: true,
        createdAt: true,
        form: { select: { title: true } },
      },
    });
    if (!tag) return { kind: "missing" as const };

    let preparedTag: Awaited<ReturnType<typeof toSurveyTag>>;
    try {
      preparedTag = await toSurveyTag(tag, requestUrl);
    } catch {
      return { kind: "preparation" as const };
    }

    const updated = await transaction.nfcTag.updateMany({
      where: { id: tagId, tenantId: context.tenant.id },
      data: { active },
    });
    if (updated.count === 0) return { kind: "missing" as const };
    return { kind: "tag" as const, tag: { ...preparedTag, active } };
  });
}
