import { getPrismaClient } from "../../../../../lib/prisma";
import { authJson } from "../../../../../lib/auth-http";
import type { ActiveTenantContext } from "../../../../../lib/tenant-access";
import {
  createSurveyToken,
  getSurveyPublicOrigin,
  getSurveyQrDataUrl,
  isUniqueConstraintError,
  lockActiveTenantWrite,
  lockTenantForm,
  readSurveyJson,
  requireSurveyTenantAccess,
  SURVEY_ID_PATTERN,
  toSurveyTag,
  validateSurveyMutationRequest,
} from "../../../../../lib/survey-server";

export async function GET(request: Request) {
  const access = await requireSurveyTenantAccess(request);
  if (access.response) return access.response;

  const records = await getPrismaClient().nfcTag.findMany({
    where: { tenantId: access.context.tenant.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      formId: true,
      token: true,
      active: true,
      createdAt: true,
      form: { select: { title: true } },
    },
  });

  const tags = await Promise.all(records.map((record) => toSurveyTag(record, request.url)));
  return authJson({ tags });
}

export async function POST(request: Request) {
  const requestError = validateSurveyMutationRequest(request);
  if (requestError) return requestError;

  const body = await readSurveyJson(request);
  if (
    !body ||
    Object.keys(body).length !== 1 ||
    typeof body.formId !== "string" ||
    !SURVEY_ID_PATTERN.test(body.formId)
  ) {
    return authJson({ message: "Selecciona una encuesta válida." }, 400);
  }

  const access = await requireSurveyTenantAccess(request, true);
  if (access.response) return access.response;

  let publicOrigin: string;
  try {
    publicOrigin = getSurveyPublicOrigin(request.url);
  } catch {
    return authJson({ message: "No se pudo preparar el enlace. Revisa la configuración del dominio público." }, 503);
  }

  let record: Awaited<ReturnType<typeof createTagForForm>> | null = null;
  let preparedQrDataUrl: string | null = null;
  for (let attempt = 0; attempt < 3 && !record; attempt += 1) {
    const token = createSurveyToken();
    try {
      preparedQrDataUrl = await getSurveyQrDataUrl(`${publicOrigin}/s/t/${token}`);
    } catch {
      return authJson({ message: "No se pudo preparar el código QR." }, 503);
    }
    try {
      record = await createTagForForm(access.context, body.formId, token);
    } catch (error) {
      if (!isUniqueConstraintError(error) || attempt === 2) throw error;
    }
  }

  if (!record || record.kind === "missing") {
    return authJson({ message: "No se encontró una encuesta publicada en este negocio." }, 404);
  }
  if (record.kind === "access") {
    return authJson({ message: "El negocio activo cambió. Actualiza la página e inténtalo de nuevo." }, 409);
  }

  const tag = await toSurveyTag(record.tag, request.url, preparedQrDataUrl ?? undefined);
  return authJson({ tag }, 201);
}

async function createTagForForm(
  context: ActiveTenantContext,
  formId: string,
  token: string,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    if (!(await lockActiveTenantWrite(transaction, context))) return { kind: "access" as const };
    if (!(await lockTenantForm(transaction, context.tenant.id, formId))) return { kind: "missing" as const };

    const form = await transaction.form.findFirst({
      where: { id: formId, tenantId: context.tenant.id, status: "PUBLISHED" },
      select: { id: true, versions: { take: 1, select: { id: true } } },
    });
    if (!form || form.versions.length === 0) return { kind: "missing" as const };

    const tag = await transaction.nfcTag.create({
      data: {
        tenantId: context.tenant.id,
        formId,
        token,
      },
      select: {
        id: true,
        formId: true,
        token: true,
        active: true,
        createdAt: true,
        form: { select: { title: true } },
      },
    });
    return { kind: "tag" as const, tag };
  });
}
