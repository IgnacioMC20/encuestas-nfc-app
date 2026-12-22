import type { Prisma } from "../../../../../../../generated/prisma/client";
import { authJson, isJsonRequest } from "../../../../../../../lib/auth-http";
import { getPrismaClient } from "../../../../../../../lib/prisma";
import {
  consumePublicResponseLimit,
  MAX_SURVEY_BODY_BYTES,
  SURVEY_TOKEN_PATTERN,
} from "../../../../../../../lib/survey-server";
import { readJsonObject } from "../../../../../../../lib/auth-http";
import { verifySurveySnapshotToken } from "../../../../../../../lib/survey-snapshot";
import { validateSurveyAnswers, validateSurveyDefinition } from "../../../../../../../lib/survey-validation";

type PublicResponseRouteContext = { params: Promise<{ token: string }> };

export async function POST(request: Request, context: PublicResponseRouteContext) {
  const { token } = await context.params;
  if (!SURVEY_TOKEN_PATTERN.test(token)) {
    return authJson({ message: "Esta encuesta no está disponible." }, 404);
  }
  if (!isJsonRequest(request)) {
    return authJson({ message: "Solicitud inválida." }, 400);
  }

  const body = await readJsonObject(request, MAX_SURVEY_BODY_BYTES);
  if (
    !body ||
    Object.keys(body).length !== 3 ||
    typeof body.snapshotToken !== "string" ||
    body.snapshotToken.length > 4096 ||
    typeof body.versionId !== "string" ||
    !("answers" in body)
  ) {
    return authJson({ message: "Envía la encuesta y las respuestas con un formato válido." }, 400);
  }

  const verification = verifySurveySnapshotToken(body.snapshotToken);
  if (verification.kind === "unconfigured") {
    return authJson({
      code: "SNAPSHOT_NOT_CONFIGURED",
      message: "La encuesta no está disponible temporalmente.",
    }, 503);
  }
  if (verification.kind === "expired") {
    return authJson({
      code: "SNAPSHOT_EXPIRED",
      message: "El comprobante venció. Recarga la encuesta para responder.",
    }, 409);
  }
  if (verification.kind === "invalid" || verification.snapshot.versionId !== body.versionId) {
    return invalidSnapshotResponse();
  }

  const snapshot = verification.snapshot;
  const prisma = getPrismaClient();
  const initialTag = await prisma.nfcTag.findUnique({
    where: { token },
    select: { id: true, tenantId: true, active: true },
  });
  if (!initialTag?.active) {
    return authJson({ message: "Esta encuesta no está disponible." }, 404);
  }
  if (snapshot.tagId !== initialTag.id || snapshot.tenantId !== initialTag.tenantId) {
    return invalidSnapshotResponse();
  }
  if (!(await consumePublicResponseLimit(initialTag.id))) {
    return authJson({ message: "Se recibieron muchas respuestas para esta encuesta. Inténtalo más tarde." }, 429);
  }

  const result = await prisma.$transaction(async (transaction) => {
    const lockedTag = await transaction.$queryRaw<Array<{ id: string; tenantId: string }>>`
      SELECT tag."id", tag."tenantId"
      FROM "NfcTag" AS tag
      WHERE tag."id" = ${initialTag.id}::uuid
        AND tag."token" = ${token}
        AND tag."active" = TRUE
      FOR UPDATE OF tag
    `;
    const tag = lockedTag[0];
    if (!tag) return { kind: "missing" as const };
    if (tag.tenantId !== snapshot.tenantId) return { kind: "invalid-snapshot" as const };

    const lockedForm = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT form."id"
      FROM "Form" AS form
      WHERE form."id" = ${snapshot.formId}::uuid
        AND form."tenantId" = ${tag.tenantId}::uuid
        AND form."status" = 'PUBLISHED'
      FOR UPDATE OF form
    `;
    if (lockedForm.length === 0) return { kind: "missing" as const };

    const latest = await transaction.formVersion.findFirst({
      where: { formId: snapshot.formId },
      orderBy: { versionNumber: "desc" },
      select: { id: true, definition: true },
    });
    if (!latest) return { kind: "missing" as const };
    if (latest.id !== snapshot.versionId) return { kind: "version-changed" as const };

    const definitionValidation = validateSurveyDefinition(latest.definition, true);
    if (!definitionValidation.value) return { kind: "missing" as const };

    const answersValidation = validateSurveyAnswers(body.answers, definitionValidation.value);
    if (!answersValidation.value) {
      return { kind: "invalid" as const, fieldErrors: answersValidation.fieldErrors };
    }
    if (Math.floor(Date.now() / 1000) >= verification.expiresAt) return { kind: "expired" as const };

    await transaction.response.create({
      data: {
        tenantId: tag.tenantId,
        formId: snapshot.formId,
        versionId: latest.id,
        tagId: tag.id,
        answers: answersValidation.value as Prisma.InputJsonValue,
      },
    });
    return { kind: "submitted" as const };
  });

  if (result.kind === "missing") {
    return authJson({ message: "Esta encuesta no está disponible." }, 404);
  }
  if (result.kind === "invalid-snapshot") return invalidSnapshotResponse();
  if (result.kind === "expired") {
    return authJson({
      code: "SNAPSHOT_EXPIRED",
      message: "El comprobante venció. Recarga la encuesta para responder.",
    }, 409);
  }
  if (result.kind === "version-changed") {
    return authJson({
      code: "VERSION_CHANGED",
      message: "La encuesta cambió desde que la abriste. Recárgala para responder.",
    }, 409);
  }
  if (result.kind === "invalid") {
    return authJson({ message: "Revisa tus respuestas.", fieldErrors: result.fieldErrors }, 400);
  }
  return authJson({ message: "Tu respuesta se guardó." }, 201);
}

function invalidSnapshotResponse(): Response {
  return authJson({
    code: "SNAPSHOT_INVALID",
    message: "No se pudo comprobar la encuesta que abriste. Recárgala para responder.",
  }, 409);
}
