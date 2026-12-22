import { randomBytes } from "node:crypto";
import type { Prisma } from "../../../../../generated/prisma/client";
import { copySurveyDefinition, EMPTY_SURVEY_DEFINITION } from "../../../../../lib/survey-copy";
import { getPrismaClient } from "../../../../../lib/prisma";
import {
  createFormSelect,
  lockActiveTenantWrite,
  lockTenantForm,
  requireSurveyTenantAccess,
  toSurveyForm,
  validateSurveyMutationRequest,
  readSurveyJson,
  SURVEY_ID_PATTERN,
} from "../../../../../lib/survey-server";
import { authJson } from "../../../../../lib/auth-http";
import { SURVEY_LIMITS, validateSurveyDefinition } from "../../../../../lib/survey-validation";

export async function GET(request: Request) {
  const access = await requireSurveyTenantAccess(request);
  if (access.response) return access.response;

  const forms = await getPrismaClient().form.findMany({
    where: { tenantId: access.context.tenant.id },
    orderBy: { updatedAt: "desc" },
    select: createFormSelect(),
  });

  return authJson({ forms: forms.map(toSurveyForm), activeFormId: access.context.tenant.activeFormId });
}

export async function POST(request: Request) {
  const requestError = validateSurveyMutationRequest(request);
  if (requestError) return requestError;

  const body = await readSurveyJson(request);
  const createRequest = body ? parseCreateFormRequest(body) : null;
  if (!createRequest) {
    return authJson({ message: "Solicitud inválida." }, 400);
  }

  const access = await requireSurveyTenantAccess(request, true);
  if (access.response) return access.response;

  const result = await getPrismaClient().$transaction(async (transaction) => {
    if (!(await lockActiveTenantWrite(transaction, access.context))) return { kind: "access" as const };

    let definition = EMPTY_SURVEY_DEFINITION;
    if (createRequest.kind !== "empty") {
      if (!(await lockTenantForm(transaction, access.context.tenant.id, createRequest.copyFromFormId))) {
        return { kind: "missing" as const };
      }

      const source = await transaction.form.findFirst({
        where: { id: createRequest.copyFromFormId, tenantId: access.context.tenant.id },
        select: { draftDefinition: true },
      });
      if (!source) return { kind: "missing" as const };

      const validation = validateSurveyDefinition(source.draftDefinition);
      if (!validation.value) return { kind: "invalid-source" as const };

      if (createRequest.kind === "selected") {
        const sourceIds = new Set(validation.value.questions.map((question) => question.id));
        if (createRequest.questionIds.some((id) => !sourceIds.has(id))) {
          return { kind: "invalid-selection" as const };
        }
        definition = copySurveyDefinition(validation.value, createRequest.questionIds);
      } else {
        definition = copySurveyDefinition(validation.value);
      }
    }

    const form = await transaction.form.create({
      data: {
        tenantId: access.context.tenant.id,
        slug: `encuesta-${randomBytes(8).toString("hex")}`,
        title: definition.title,
        status: "DRAFT",
        draftDefinition: definition as Prisma.InputJsonValue,
      },
      select: createFormSelect(),
    });
    return { kind: "form" as const, form };
  });

  if (result.kind === "access") {
    return authJson({ message: "El negocio activo cambió. Actualiza la página e inténtalo de nuevo." }, 409);
  }
  if (result.kind === "missing") return authJson({ message: "No se encontró la encuesta de origen." }, 404);
  if (result.kind === "invalid-source") {
    return authJson({ message: "El borrador de origen no tiene un formato válido." }, 409);
  }
  if (result.kind === "invalid-selection") {
    return authJson({ message: "Selecciona preguntas que pertenezcan a la encuesta de origen." }, 400);
  }
  return authJson({ form: toSurveyForm(result.form) }, 201);
}

type CreateFormRequest =
  | { kind: "empty" }
  | { kind: "complete"; copyFromFormId: string }
  | { kind: "selected"; copyFromFormId: string; questionIds: string[] };

const QUESTION_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

function parseCreateFormRequest(body: Record<string, unknown>): CreateFormRequest | null {
  const keys = Object.keys(body);
  if (keys.length === 0) return { kind: "empty" };
  if (keys.some((key) => key !== "copyFromFormId" && key !== "questionIds")) return null;

  const copyFromFormId = body.copyFromFormId;
  if (typeof copyFromFormId !== "string" || !SURVEY_ID_PATTERN.test(copyFromFormId)) {
    return null;
  }
  if (!Object.hasOwn(body, "questionIds")) return { kind: "complete", copyFromFormId };

  const questionIdsValue = body.questionIds;
  if (!Array.isArray(questionIdsValue)) return null;

  const questionIds: unknown[] = questionIdsValue;
  if (questionIds.length === 0 || questionIds.length > SURVEY_LIMITS.questions) return null;

  const validQuestionIds: string[] = [];
  for (const id of questionIds) {
    if (typeof id !== "string" || !QUESTION_ID_PATTERN.test(id)) return null;
    validQuestionIds.push(id);
  }

  if (new Set(validQuestionIds).size !== validQuestionIds.length) return null;
  return { kind: "selected", copyFromFormId, questionIds: validQuestionIds };
}
