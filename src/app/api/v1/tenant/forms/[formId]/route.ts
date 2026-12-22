import type { Prisma } from "../../../../../../generated/prisma/client";
import { authJson } from "../../../../../../lib/auth-http";
import { getPrismaClient } from "../../../../../../lib/prisma";
import {
  createFormSelect,
  lockActiveTenantWrite,
  lockTenantForm,
  requireSurveyTenantAccess,
  readSurveyJson,
  SURVEY_ID_PATTERN,
  toSurveyForm,
  validateSurveyMutationRequest,
} from "../../../../../../lib/survey-server";
import { validateSurveyDefinition } from "../../../../../../lib/survey-validation";

type FormRouteContext = { params: Promise<{ formId: string }> };

export async function GET(request: Request, context: FormRouteContext) {
  const { formId } = await context.params;
  if (!SURVEY_ID_PATTERN.test(formId)) {
    return authJson({ message: "No se encontró la encuesta." }, 404);
  }

  const access = await requireSurveyTenantAccess(request);
  if (access.response) return access.response;

  const form = await getPrismaClient().form.findFirst({
    where: { id: formId, tenantId: access.context.tenant.id },
    select: createFormSelect(),
  });
  if (!form) return authJson({ message: "No se encontró la encuesta." }, 404);
  return authJson({ form: toSurveyForm(form) });
}

export async function PUT(request: Request, context: FormRouteContext) {
  const requestError = validateSurveyMutationRequest(request);
  if (requestError) return requestError;

  const { formId } = await context.params;
  if (!SURVEY_ID_PATTERN.test(formId)) {
    return authJson({ message: "No se encontró la encuesta." }, 404);
  }

  const body = await readSurveyJson(request);
  if (!body || Object.keys(body).length !== 1 || !("definition" in body)) {
    return authJson({ message: "Solicitud inválida." }, 400);
  }

  const validation = validateSurveyDefinition(body.definition);
  if (!validation.value) {
    return authJson({ message: "Revisa los campos de la encuesta." , fieldErrors: validation.fieldErrors }, 400);
  }

  const access = await requireSurveyTenantAccess(request, true);
  if (access.response) return access.response;

  const result = await getPrismaClient().$transaction(async (transaction) => {
    if (!(await lockActiveTenantWrite(transaction, access.context))) return { kind: "access" as const };
    if (!(await lockTenantForm(transaction, access.context.tenant.id, formId))) return { kind: "missing" as const };
    const form = await transaction.form.update({
      where: { id: formId },
      data: {
        title: validation.value.title,
        draftDefinition: validation.value as Prisma.InputJsonValue,
      },
      select: createFormSelect(),
    });
    return { kind: "form" as const, form };
  });

  if (result.kind === "access") {
    return authJson({ message: "El negocio activo cambió. Actualiza la página e inténtalo de nuevo." }, 409);
  }
  if (result.kind === "missing") return authJson({ message: "No se encontró la encuesta." }, 404);
  return authJson({ form: toSurveyForm(result.form) });
}
