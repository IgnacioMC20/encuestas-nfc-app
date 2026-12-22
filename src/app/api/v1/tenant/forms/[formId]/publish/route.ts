import type { Prisma } from "../../../../../../../generated/prisma/client";
import { authJson } from "../../../../../../../lib/auth-http";
import { getPrismaClient } from "../../../../../../../lib/prisma";
import {
  createFormSelect,
  lockActiveTenantWrite,
  lockTenantRow,
  lockTenantForm,
  requireSurveyTenantAccess,
  readSurveyJson,
  SURVEY_ID_PATTERN,
  toSurveyForm,
  validateSurveyMutationRequest,
} from "../../../../../../../lib/survey-server";
import { validateSurveyDefinition } from "../../../../../../../lib/survey-validation";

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
    const tenant = await transaction.tenant.findUnique({
      where: { id: access.context.tenant.id },
      select: { activeFormId: true },
    });
    if (!tenant) return { kind: "access" as const };
    if (!(await lockTenantForm(transaction, access.context.tenant.id, formId))) return { kind: "missing" as const };

    const current = await transaction.form.findFirst({
      where: { id: formId, tenantId: access.context.tenant.id },
      select: { draftDefinition: true },
    });
    if (!current) return { kind: "missing" as const };

    const validation = validateSurveyDefinition(current.draftDefinition, true);
    if (!validation.value) return { kind: "invalid" as const, fieldErrors: validation.fieldErrors };

    const latest = await transaction.formVersion.findFirst({
      where: { formId },
      orderBy: { versionNumber: "desc" },
      select: { id: true, versionNumber: true, definition: true },
    });

    let createdNewVersion = false;
    if (!latest || !sameJsonValue(validation.value, latest.definition)) {
      const versionNumber = (latest?.versionNumber ?? 0) + 1;
      await transaction.formVersion.create({
        data: {
          formId,
          versionNumber,
          definition: validation.value as Prisma.InputJsonValue,
        },
      });
      createdNewVersion = true;
    }

    const form = await transaction.form.update({
      where: { id: formId },
      data: {
        title: validation.value.title,
        status: "PUBLISHED",
      },
      select: createFormSelect(),
    });

    if (!tenant.activeFormId) {
      await transaction.tenant.update({
        where: { id: access.context.tenant.id },
        data: { activeFormId: formId },
      });
    }
    return { kind: "form" as const, form, createdNewVersion };
  });

  if (result.kind === "access") {
    return authJson({ message: "El negocio activo cambió. Actualiza la página e inténtalo de nuevo." }, 409);
  }
  if (result.kind === "missing") return authJson({ message: "No se encontró la encuesta." }, 404);
  if (result.kind === "invalid") {
    return authJson({ message: "Revisa los campos antes de publicar.", fieldErrors: result.fieldErrors }, 400);
  }
  return authJson({ form: toSurveyForm(result.form) });
}

function sameJsonValue(left: unknown, right: unknown): boolean {
  return stableJson(left) === stableJson(right);
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
