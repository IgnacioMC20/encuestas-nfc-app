import type { PublicSurvey } from "../../../../../../lib/survey-contract";
import { authJson } from "../../../../../../lib/auth-http";
import { getPrismaClient } from "../../../../../../lib/prisma";
import { SURVEY_TOKEN_PATTERN } from "../../../../../../lib/survey-server";
import { createSurveySnapshotToken, isSurveySnapshotConfigured } from "../../../../../../lib/survey-snapshot";
import { validateSurveyDefinition } from "../../../../../../lib/survey-validation";

type PublicTagRouteContext = { params: Promise<{ token: string }> };

export async function GET(_request: Request, context: PublicTagRouteContext) {
  const { token } = await context.params;
  if (!SURVEY_TOKEN_PATTERN.test(token)) {
    return authJson({ message: "Esta encuesta no está disponible." }, 404);
  }

  const tag = await getPrismaClient().nfcTag.findUnique({
    where: { token },
    select: {
      id: true,
      tenantId: true,
      active: true,
      form: {
        select: {
          tenant: {
            select: {
              name: true,
              activeForm: {
                select: {
                  id: true,
                  status: true,
                  versions: {
                    orderBy: { versionNumber: "desc" },
                    take: 1,
                    select: { id: true, definition: true },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  const activeForm = tag?.form.tenant.activeForm;
  const latest = activeForm?.versions[0];
  if (!tag?.active || activeForm?.status !== "PUBLISHED" || !latest) {
    return authJson({ message: "Esta encuesta no está disponible." }, 404);
  }

  const validation = validateSurveyDefinition(latest.definition, true);
  if (!validation.value) {
    return authJson({ message: "Esta encuesta no está disponible." }, 404);
  }
  if (!isSurveySnapshotConfigured()) {
    return authJson({
      code: "SNAPSHOT_NOT_CONFIGURED",
      message: "La encuesta no está disponible temporalmente.",
    }, 503);
  }

  const survey: PublicSurvey = {
    tenantName: tag.form.tenant.name,
    versionId: latest.id,
    definition: validation.value,
    snapshotToken: createSurveySnapshotToken({
      tagId: tag.id,
      tenantId: tag.tenantId,
      formId: activeForm.id,
      versionId: latest.id,
    }),
  };
  return authJson({ survey });
}
