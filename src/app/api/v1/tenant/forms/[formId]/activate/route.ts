import { authJson } from "../../../../../../../lib/auth-http";
import { getPrismaClient } from "../../../../../../../lib/prisma";
import {
  lockActiveTenantWrite,
  lockTenantForm,
  lockTenantRow,
  readSurveyJson,
  requireSurveyTenantAccess,
  SURVEY_ID_PATTERN,
  validateSurveyMutationRequest,
} from "../../../../../../../lib/survey-server";

type FormRouteContext = { params: Promise<{ formId: string }> };

export async function POST(request: Request, context: FormRouteContext) {
  const requestError = validateSurveyMutationRequest(request);
  if (requestError) return requestError;

  const { formId } = await context.params;
  if (!SURVEY_ID_PATTERN.test(formId)) {
    return authJson({ message: "No se encontró la encuesta." }, 404);
  }

  const body = await readSurveyJson(request);
  if (!body || Object.keys(body).length !== 0) {
    return authJson({ message: "Solicitud inválida." }, 400);
  }

  const access = await requireSurveyTenantAccess(request, true);
  if (access.response) return access.response;

  const result = await getPrismaClient().$transaction(async (transaction) => {
    if (!(await lockActiveTenantWrite(transaction, access.context))) return { kind: "access" as const };
    if (!(await lockTenantRow(transaction, access.context.tenant.id))) return { kind: "access" as const };
    if (!(await lockTenantForm(transaction, access.context.tenant.id, formId))) return { kind: "missing" as const };

    const form = await transaction.form.findFirst({
      where: { id: formId, tenantId: access.context.tenant.id, status: "PUBLISHED" },
      select: { id: true, versions: { take: 1, select: { id: true } } },
    });
    if (!form || form.versions.length === 0) return { kind: "missing" as const };

    await transaction.tenant.update({
      where: { id: access.context.tenant.id },
      data: { activeFormId: formId },
    });
    return { kind: "activated" as const, activeFormId: formId };
  });

  if (result.kind === "access") {
    return authJson({ message: "El negocio activo cambió. Actualiza la página e inténtalo de nuevo." }, 409);
  }
  if (result.kind === "missing") return authJson({ message: "No se encontró una encuesta publicada en este negocio." }, 404);
  return authJson({ activeFormId: result.activeFormId });
}
