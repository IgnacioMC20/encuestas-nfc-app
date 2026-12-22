import "server-only";
import { Prisma } from "../generated/prisma/client";
import { authJson, getSessionToken } from "./auth-http";
import { getPrismaClient } from "./prisma";
import { getValidSession, type SessionContext, type TenantMembership } from "./tenant-access";
import { SURVEY_ID_PATTERN } from "./survey-server";
import { listDays, parseResultsFilters } from "./results-validation";
import type {
  MetricIdentity,
  RecommendationResult,
  ResponseDetailWorkspace,
  ResultsFilters,
  ResultsWorkspace,
  SatisfactionResult,
} from "./results-contract";
import type { SurveyAnswers, SurveyDefinition } from "./survey-contract";

const PAGE_SIZE = 25;

type MetricRow = {
  tenantId: string;
  tenantName: string;
  formId: string;
  formTitle: string;
  questionId: string;
  questionLabel: string;
  metric: "SATISFACTION" | "RECOMMENDATION";
  min: number;
  max: number;
  versionNumber: number;
  value: number | null;
  count: bigint;
};

type ResultsTenant = Pick<TenantMembership, "id" | "name" | "slug" | "role">;

async function withResultsAccess(
  request: Request,
  read: (transaction: Prisma.TransactionClient, context: {
    session: SessionContext;
    tenants: ResultsTenant[];
    selectedTenantId: string | null;
  }) => Promise<Response>,
): Promise<Response> {
  const session = await getValidSession(getSessionToken(request));
  if (!session) return authJson({ message: "Inicia sesión para continuar." }, 401);
  const params = new URL(request.url).searchParams;
  const rawTenantId = params.get("tenantId");
  const selectedTenantId = rawTenantId ?? (params.get("all") === "1" ? null : session.activeTenantId);
  if (selectedTenantId && !SURVEY_ID_PATTERN.test(selectedTenantId)) {
    return authJson({ message: "No se encontró el negocio." }, 404);
  }

  return getPrismaClient().$transaction(async (transaction) => {
    const validSession = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT session."id"
      FROM "AuthSession" AS session
      WHERE session."id" = ${session.id}::uuid
        AND session."userId" = ${session.userId}::uuid
        AND session."expiresAt" > CURRENT_TIMESTAMP AND session."revokedAt" IS NULL
      FOR SHARE OF session
    `;
    if (!validSession.length) return authJson({ message: "Inicia sesión para continuar." }, 401);
    const tenants = await transaction.$queryRaw<ResultsTenant[]>`
      SELECT membership."role"::text AS role
        , tenant."id", tenant."name", tenant."slug"
      FROM "Membership" AS membership
      JOIN "Tenant" AS tenant ON tenant."id" = membership."tenantId"
      WHERE membership."userId" = ${session.userId}::uuid
      ORDER BY tenant."name" ASC, tenant."id" ASC
      FOR SHARE OF membership
    `;
    const scopedTenants = selectedTenantId
      ? tenants.filter((tenant) => tenant.id === selectedTenantId)
      : tenants;
    if (selectedTenantId && scopedTenants.length === 0) {
      return authJson({ message: "No tienes acceso a ese negocio." }, 403);
    }
    return read(transaction, { session, tenants: scopedTenants, selectedTenantId });
  });
}

function responseScope(tenantIds: string[], filters: ResultsFilters) {
  const tenantList = Prisma.join(tenantIds.map((tenantId) => Prisma.sql`${tenantId}::uuid`));
  return Prisma.sql`
    r."tenantId" IN (${tenantList})
    AND (${filters.formId}::uuid IS NULL OR r."formId" = ${filters.formId}::uuid)
    AND r."submittedAt" >= (${filters.from}::date::timestamp AT TIME ZONE 'America/Guatemala' AT TIME ZONE 'UTC')
    AND r."submittedAt" < ((${filters.to}::date + 1)::timestamp AT TIME ZONE 'America/Guatemala' AT TIME ZONE 'UTC')
  `;
}

export function buildMetricResults(rows: MetricRow[]): {
  satisfaction: SatisfactionResult[];
  recommendation: RecommendationResult[];
} {
  const groups = new Map<string, { identity: MetricIdentity; metric: MetricRow["metric"]; bins: Map<number, number> }>();
  for (const row of rows) {
    const key = JSON.stringify([row.tenantId, row.formId, row.questionId, row.metric, row.min, row.max]);
    let group = groups.get(key);
    if (!group) {
      group = {
        identity: {
          key, tenantId: row.tenantId, tenantName: row.tenantName,
          formId: row.formId, formTitle: row.formTitle, questionId: row.questionId,
          questionLabel: row.questionLabel, min: row.min, max: row.max, versionNumbers: [], count: 0,
        },
        metric: row.metric,
        bins: new Map(),
      };
      groups.set(key, group);
    }
    if (!group.identity.versionNumbers.includes(row.versionNumber)) group.identity.versionNumbers.push(row.versionNumber);
    group.identity.questionLabel = row.questionLabel;
    if (row.value === null || !Number.isInteger(row.value) || row.value < row.min || row.value > row.max) continue;
    const count = Number(row.count);
    group.bins.set(row.value, (group.bins.get(row.value) ?? 0) + count);
    group.identity.count += count;
  }

  const satisfaction: SatisfactionResult[] = [];
  const recommendation: RecommendationResult[] = [];
  for (const { identity, metric, bins } of groups.values()) {
    identity.versionNumbers.sort((a, b) => a - b);
    const percentage = (count: number) => identity.count ? count / identity.count * 100 : 0;
    if (metric === "SATISFACTION") {
      const distribution = Array.from({ length: identity.max - identity.min + 1 }, (_, index) => {
        const value = identity.min + index;
        const count = bins.get(value) ?? 0;
        return { value, count, percentage: percentage(count) };
      });
      satisfaction.push({
        ...identity,
        average: identity.count ? distribution.reduce((sum, bin) => sum + bin.value * bin.count, 0) / identity.count : null,
        distribution,
      });
    } else {
      const segment = (min: number, max: number) => {
        let count = 0;
        for (const [value, amount] of bins) if (value >= min && value <= max) count += amount;
        return { count, percentage: percentage(count) };
      };
      const detractors = segment(0, 6);
      const passives = segment(7, 8);
      const promoters = segment(9, 10);
      recommendation.push({
        ...identity, detractors, passives, promoters,
        nps: identity.count ? promoters.percentage - detractors.percentage : null,
      });
    }
  }
  return { satisfaction, recommendation };
}

export async function getResultsWorkspace(request: Request): Promise<Response> {
  return withResultsAccess(request, async (transaction, context) => {
    const parsed = parseResultsFilters(new URL(request.url).searchParams);
    if (!parsed) return authJson({ message: "Selecciona un rango de fechas válido de hasta 3661 días." }, 400);
    const { filters } = parsed;
    if (filters.formId && !SURVEY_ID_PATTERN.test(filters.formId)) {
      return authJson({ message: "No se encontró la encuesta." }, 404);
    }
    const tenantIds = context.tenants.map(({ id }) => id);
    const tenantNames = new Map(context.tenants.map(({ id, name }) => [id, name]));
    const forms = await transaction.form.findMany({
      where: { tenantId: { in: tenantIds } },
      select: { id: true, title: true, tenantId: true },
      orderBy: [{ title: "asc" }, { id: "asc" }],
    });
    if (filters.formId && !forms.some((form) => form.id === filters.formId)) {
      return authJson({ message: "No se encontró la encuesta." }, 404);
    }
    if (tenantIds.length === 0) {
      const daily = listDays(filters.from, filters.to).map((date) => ({ date, count: 0 }));
      const result: ResultsWorkspace = {
        tenant: null, role: null, businesses: [], forms: [], filters,
        summary: { totalResponses: 0, daily, satisfaction: [], recommendation: [] },
        responses: { items: [], page: 1, pageSize: PAGE_SIZE, totalItems: 0, totalPages: 1 },
      };
      return authJson({ ...result });
    }
    const scope = responseScope(tenantIds, filters);
    const dailyRows = await transaction.$queryRaw<Array<{ tenantId: string; date: string; count: bigint }>>(Prisma.sql`
      SELECT r."tenantId" AS "tenantId",
        to_char((r."submittedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'America/Guatemala')::date, 'YYYY-MM-DD') AS date,
        count(*) AS count
      FROM "Response" AS r WHERE ${scope}
      GROUP BY r."tenantId", 2 ORDER BY r."tenantId", 2
    `);
    const dates = listDays(filters.from, filters.to);
    const dailyCounts = new Map(dailyRows.map((row) => [`${row.tenantId}:${row.date}`, Number(row.count)]));
    const daily = dates.map((date) => ({
      date,
      count: dailyRows.reduce((sum, row) => sum + (row.date === date ? Number(row.count) : 0), 0),
    }));
    const totalItems = daily.reduce((sum, day) => sum + day.count, 0);
    const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
    const page = Math.min(parsed.page, totalPages);

    const bounds = await transaction.$queryRaw<Array<{ start: Date; end: Date }>>`
      SELECT (${filters.from}::date::timestamp AT TIME ZONE 'America/Guatemala') AS start,
        ((${filters.to}::date + 1)::timestamp AT TIME ZONE 'America/Guatemala') AS end
    `;
    const records = await transaction.response.findMany({
      where: {
        tenantId: { in: tenantIds }, ...(filters.formId ? { formId: filters.formId } : {}),
        submittedAt: { gte: bounds[0].start, lt: bounds[0].end },
      },
      select: {
        id: true, tenantId: true, formId: true, submittedAt: true,
        form: { select: { title: true } }, version: { select: { versionNumber: true } },
      },
      orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
    });

    const metrics = await transaction.$queryRaw<MetricRow[]>(Prisma.sql`
      WITH questions AS (
        SELECT f."tenantId" AS tenant_id, t."name" AS tenant_name, f."id" AS form_id, f."title" AS form_title, v."id" AS version_id,
          v."versionNumber" AS version_number, q.question
        FROM "Form" AS f
        JOIN "Tenant" AS t ON t."id" = f."tenantId"
        JOIN "FormVersion" AS v ON v."formId" = f."id"
        CROSS JOIN LATERAL jsonb_array_elements(v."definition" -> 'questions') AS q(question)
        WHERE f."tenantId" IN (${Prisma.join(tenantIds.map((tenantId) => Prisma.sql`${tenantId}::uuid`))})
          AND (${filters.formId}::uuid IS NULL OR f."id" = ${filters.formId}::uuid)
          AND q.question ->> 'metric' IN ('SATISFACTION', 'RECOMMENDATION')
      ), answers AS (
        SELECT r."versionId", r."answers", r."id"
        FROM "Response" AS r WHERE ${scope}
      )
      SELECT q.tenant_id AS "tenantId", q.tenant_name AS "tenantName",
        q.form_id AS "formId", q.form_title AS "formTitle",
        q.question ->> 'id' AS "questionId", q.question ->> 'label' AS "questionLabel",
        q.question ->> 'metric' AS metric, (q.question ->> 'min')::int AS min,
        (q.question ->> 'max')::int AS max, q.version_number AS "versionNumber",
        CASE WHEN jsonb_typeof(a."answers" -> (q.question ->> 'id')) = 'number'
          THEN (a."answers" ->> (q.question ->> 'id'))::double precision END AS value,
        count(a."id") AS count
      FROM questions AS q LEFT JOIN answers AS a ON a."versionId" = q.version_id
      GROUP BY q.tenant_id, q.tenant_name, q.form_id, q.form_title, q.question, q.version_number, value
      ORDER BY q.form_title, q.form_id, q.version_number, "questionId", value
    `);
    const metricResults = buildMetricResults(metrics);
    const summary = { totalResponses: totalItems, daily, ...metricResults };
    const responseItems = records.map((record) => ({
      id: record.id, tenantId: record.tenantId, tenantName: tenantNames.get(record.tenantId) ?? "",
      formId: record.formId, formTitle: record.form.title,
      versionNumber: record.version.versionNumber, submittedAt: record.submittedAt.toISOString(),
    }));
    const businesses = context.tenants.map((tenant) => {
      const tenantMetrics = buildMetricResults(metrics.filter((metric) => metric.tenantId === tenant.id));
      const tenantDaily = dates.map((date) => ({ date, count: dailyCounts.get(`${tenant.id}:${date}`) ?? 0 }));
      const items = responseItems.filter((item) => item.tenantId === tenant.id);
      return {
        tenant: { id: tenant.id, name: tenant.name },
        role: tenant.role,
        summary: { totalResponses: tenantDaily.reduce((sum, day) => sum + day.count, 0), daily: tenantDaily, ...tenantMetrics },
        responses: items,
      };
    });
    const result: ResultsWorkspace = {
      tenant: context.selectedTenantId ? { id: context.tenants[0].id, name: context.tenants[0].name } : null,
      role: context.selectedTenantId ? context.tenants[0].role : null,
      businesses,
      forms: forms.map((form) => ({ ...form, tenantName: tenantNames.get(form.tenantId) ?? "" })),
      filters, summary,
      responses: {
        items: responseItems,
        page, pageSize: PAGE_SIZE, totalItems, totalPages,
      },
    };
    return authJson({ ...result });
  });
}

export async function getResultsResponse(request: Request, responseId: string): Promise<Response> {
  return withResultsAccess(request, async (transaction, context) => {
    if (!SURVEY_ID_PATTERN.test(responseId)) return authJson({ message: "No se encontró la respuesta." }, 404);
    const tenantId = context.selectedTenantId ?? context.session.activeTenantId;
    const tenant = context.tenants.find((item) => item.id === tenantId);
    if (!tenant) return authJson({ message: "Selecciona un negocio para continuar.", code: "TENANT_NOT_SELECTED" }, 409);
    const record = await transaction.response.findFirst({
      where: { id: responseId, tenantId: tenant.id },
      select: {
        id: true, formId: true, versionId: true, submittedAt: true, answers: true,
        form: { select: { title: true } }, version: { select: { versionNumber: true, definition: true } },
      },
    });
    if (!record) return authJson({ message: "No se encontró la respuesta." }, 404);
    const result: ResponseDetailWorkspace = {
      tenant: { id: tenant.id, name: tenant.name }, role: tenant.role,
      response: {
        id: record.id, tenantId: tenant.id, tenantName: tenant.name, formId: record.formId, formTitle: record.form.title,
        versionNumber: record.version.versionNumber, versionId: record.versionId,
        submittedAt: record.submittedAt.toISOString(),
        definition: record.version.definition as SurveyDefinition, answers: record.answers as SurveyAnswers,
      },
    };
    return authJson({ ...result });
  });
}
