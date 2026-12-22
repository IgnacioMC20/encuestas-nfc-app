import "server-only";
import { createHash, randomBytes } from "node:crypto";
import QRCode from "qrcode";
import type { Prisma } from "../generated/prisma/client";
import type { ActiveTenantContext } from "./tenant-access";
import { getActiveTenantContext, isTenantAdministrator } from "./tenant-access";
import { authJson, getSessionToken, hasSameOrigin, isJsonRequest, readJsonObject } from "./auth-http";
import { getPrismaClient } from "./prisma";
import type { SurveyDefinition, SurveyForm, SurveyTag } from "./survey-contract";

export const MAX_SURVEY_BODY_BYTES = 64 * 1024;
export const PUBLIC_RESPONSE_WINDOW_MS = 15 * 60 * 1000;
export const MAX_PUBLIC_RESPONSES_PER_WINDOW = 300;
export const SURVEY_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const SURVEY_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type TenantAccessResult =
  | { context: ActiveTenantContext; response: null }
  | { context: null; response: Response };

export async function requireSurveyTenantAccess(request: Request, write = false): Promise<TenantAccessResult> {
  const access = await getActiveTenantContext(getSessionToken(request));
  if (access.kind === "unauthenticated") {
    return { context: null, response: authJson({ message: "Inicia sesión para continuar." }, 401) };
  }
  if (access.kind === "unselected") {
    return { context: null, response: authJson({ message: "Selecciona un negocio para continuar." }, 409) };
  }
  if (write && !isTenantAdministrator(access.context.role)) {
    return { context: null, response: authJson({ message: "Tu rol solo permite consultar este negocio." }, 403) };
  }
  return { context: access.context, response: null };
}

export function validateSurveyMutationRequest(request: Request): Response | null {
  if (!hasSameOrigin(request)) {
    return authJson({ message: "Solicitud no permitida." }, 403);
  }
  if (!isJsonRequest(request)) {
    return authJson({ message: "Solicitud inválida." }, 400);
  }
  return null;
}

export async function readSurveyJson(request: Request): Promise<Record<string, unknown> | null> {
  return readJsonObject(request, MAX_SURVEY_BODY_BYTES);
}

export async function lockActiveTenantWrite(
  transaction: Prisma.TransactionClient,
  context: ActiveTenantContext,
): Promise<boolean> {
  const rows = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT session."id"
    FROM "AuthSession" AS session
    INNER JOIN "Membership" AS membership
      ON membership."userId" = session."userId"
      AND membership."tenantId" = session."activeTenantId"
    WHERE session."id" = ${context.session.id}::uuid
      AND session."userId" = ${context.session.userId}::uuid
      AND session."activeTenantId" = ${context.tenant.id}::uuid
      AND session."expiresAt" > CURRENT_TIMESTAMP
      AND session."revokedAt" IS NULL
      AND membership."role" IN ('OWNER', 'ADMIN')
    FOR UPDATE OF session, membership
  `;
  return rows.length > 0;
}

export async function lockTenantRow(transaction: Prisma.TransactionClient, tenantId: string): Promise<boolean> {
  const rows = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT tenant."id"
    FROM "Tenant" AS tenant
    WHERE tenant."id" = ${tenantId}::uuid
    FOR UPDATE OF tenant
  `;
  return rows.length > 0;
}

export async function lockTenantForm(
  transaction: Prisma.TransactionClient,
  tenantId: string,
  formId: string,
): Promise<boolean> {
  const rows = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT form."id"
    FROM "Form" AS form
    WHERE form."id" = ${formId}::uuid
      AND form."tenantId" = ${tenantId}::uuid
    FOR UPDATE OF form
  `;
  return rows.length > 0;
}

export function toSurveyForm(record: {
  id: string;
  title: string;
  slug: string;
  status: SurveyForm["status"];
  draftDefinition: Prisma.JsonValue;
  updatedAt: Date;
  versions: Array<{ id: string; versionNumber: number; publishedAt: Date }>;
}): SurveyForm {
  const draftDefinition = record.draftDefinition as SurveyDefinition;
  const latest = record.versions[0];
  return {
    id: record.id,
    title: record.title,
    slug: record.slug,
    status: record.status,
    draftDefinition,
    latestVersion: latest
      ? { id: latest.id, versionNumber: latest.versionNumber, publishedAt: latest.publishedAt.toISOString() }
      : null,
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function createFormSelect() {
  return {
    id: true,
    title: true,
    slug: true,
    status: true,
    draftDefinition: true,
    updatedAt: true,
    versions: {
      orderBy: { versionNumber: "desc" as const },
      take: 1,
      select: { id: true, versionNumber: true, publishedAt: true },
    },
  } as const;
}

export function getSurveyPublicOrigin(requestUrl: string): string {
  const configuredOrigin = process.env.APP_ORIGIN;
  if (!configuredOrigin && process.env.NODE_ENV === "production") {
    throw new Error("APP_ORIGIN must be set in production.");
  }

  const url = new URL(configuredOrigin ?? requestUrl);
  if (!configuredOrigin) {
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error("The request origin must use HTTP or HTTPS.");
    }
    return url.origin;
  }

  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("APP_ORIGIN must contain only the public application origin.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("APP_ORIGIN must use HTTP or HTTPS.");
  }
  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") {
    throw new Error("APP_ORIGIN must use HTTPS in production.");
  }
  return url.origin;
}

export function getSurveyTagUrl(token: string, requestUrl: string): string {
  return `${getSurveyPublicOrigin(requestUrl)}/s/t/${token}`;
}

export async function getSurveyQrDataUrl(url: string): Promise<string> {
  const svg = await QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M" });
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

export async function toSurveyTag(record: {
  id: string;
  formId: string;
  token: string;
  active: boolean;
  createdAt: Date;
  form: { title: string };
}, requestUrl: string, preparedQrDataUrl?: string): Promise<SurveyTag> {
  const url = getSurveyTagUrl(record.token, requestUrl);
  return {
    id: record.id,
    formId: record.formId,
    formTitle: record.form.title,
    token: record.token,
    active: record.active,
    createdAt: record.createdAt.toISOString(),
    url,
    qrDataUrl: preparedQrDataUrl ?? await getSurveyQrDataUrl(url),
  };
}

export function createSurveyToken(): string {
  return randomBytes(32).toString("base64url");
}

export async function consumePublicResponseLimit(
  tagId: string,
): Promise<boolean> {
  const key = createHash("sha256")
    .update(`survey-response\0${tagId}`)
    .digest("hex");

  const prisma = getPrismaClient();
  const rows = await prisma.$queryRaw<Array<{ attempts: number }>>`
    INSERT INTO "AuthAttemptLimit" ("key", "windowStartedAt", "attempts", "updatedAt")
    VALUES (${key}, CURRENT_TIMESTAMP, 1, CURRENT_TIMESTAMP)
    ON CONFLICT ("key") DO UPDATE SET
      "attempts" = CASE
        WHEN "AuthAttemptLimit"."windowStartedAt" <= CURRENT_TIMESTAMP - (${PUBLIC_RESPONSE_WINDOW_MS} * INTERVAL '1 millisecond')
          THEN 1
        ELSE "AuthAttemptLimit"."attempts" + 1
      END,
      "windowStartedAt" = CASE
        WHEN "AuthAttemptLimit"."windowStartedAt" <= CURRENT_TIMESTAMP - (${PUBLIC_RESPONSE_WINDOW_MS} * INTERVAL '1 millisecond')
          THEN CURRENT_TIMESTAMP
        ELSE "AuthAttemptLimit"."windowStartedAt"
      END,
      "updatedAt" = CURRENT_TIMESTAMP
    RETURNING "attempts"
  `;

  await prisma.$executeRaw`
    DELETE FROM "AuthAttemptLimit"
    WHERE "key" IN (
      SELECT "key" FROM "AuthAttemptLimit"
      WHERE "windowStartedAt" < CURRENT_TIMESTAMP - INTERVAL '1 day'
      ORDER BY "windowStartedAt"
      LIMIT 50
    )
  `;

  return (rows[0]?.attempts ?? MAX_PUBLIC_RESPONSES_PER_WINDOW + 1) <= MAX_PUBLIC_RESPONSES_PER_WINDOW;
}

export function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
}
