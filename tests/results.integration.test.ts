import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { DELETE as deleteResponse } from "../src/app/api/v1/tenant/results/[responseId]/route";
import { GET as getResults } from "../src/app/api/v1/tenant/results/route";
import { GET as getResponse } from "../src/app/api/v1/tenant/results/[responseId]/route";
import { createSessionMaterial, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { getPrismaClient } from "../src/lib/prisma";
import type { ResponseDetailWorkspace, ResultsWorkspace } from "../src/lib/results-contract";
import type { SurveyDefinition } from "../src/lib/survey-contract";

if (!process.env.TEST_DATABASE_URL || process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) {
  throw new Error("Run database integration tests through `pnpm db:test`.");
}

const prisma = getPrismaClient();
const applicationOrigin = process.env.APP_ORIGIN
  ? new URL(process.env.APP_ORIGIN).origin
  : "http://localhost:3000";
const definition = (label: string, min = 1): SurveyDefinition => ({
  title: label, description: "", thankYouMessage: "Gracias",
  questions: [
    { id: "rating", type: "RATING", metric: "SATISFACTION", label, required: false, min, max: 5 },
    { id: "nps", type: "SCALE", metric: "RECOMMENDATION", label: "Recomendación", required: false, min: 0, max: 10 },
    {
      id: "choice", type: "SINGLE_CHOICE", label: "Canal", required: false,
      options: [{ id: "option", label: `Opción ${label}` }],
    },
  ],
});

function request(path: string, token?: string): Request {
  return new Request(`http://localhost:3000/api/v1/tenant/results${path}`, {
    headers: token ? { cookie: `${SESSION_COOKIE_NAME}=${token}` } : {},
  });
}

function deleteRequest(
  responseId: string,
  token?: string,
  body = "{}",
  origin = applicationOrigin,
): Request {
  const headers = new Headers({ origin, "content-type": "application/json" });
  if (token) headers.set("cookie", `${SESSION_COOKIE_NAME}=${token}`);
  return new Request(`http://localhost:3000/api/v1/tenant/results/${responseId}`, {
    method: "DELETE",
    headers,
    body,
  });
}

test("results honor tenant access, dates, versions, metrics and pagination", async (t) => {
  const suffix = randomUUID();
  const tenants = await Promise.all(["A", "B"].map((name) => prisma.tenant.create({
    data: { name: `Resultados ${name}`, slug: `results-${name}-${suffix}` },
  })));
  const users = await Promise.all(["OWNER", "ADMIN", "VIEWER", "OTHER"].map((role) => prisma.user.create({
    data: { email: `results-${role}-${suffix}@example.test`, passwordHash: "unused", emailVerifiedAt: new Date() },
  })));
  const [a, b] = tenants;
  const formIds: string[] = [];
  t.after(async () => {
    try {
      await prisma.response.deleteMany({ where: { tenantId: { in: tenants.map(({ id }) => id) } } });
      await prisma.formVersion.deleteMany({ where: { formId: { in: formIds } } });
      await prisma.form.deleteMany({ where: { id: { in: formIds } } });
      await prisma.authSession.deleteMany({ where: { userId: { in: users.map(({ id }) => id) } } });
      await prisma.membership.deleteMany({ where: { userId: { in: users.map(({ id }) => id) } } });
      await prisma.user.deleteMany({ where: { id: { in: users.map(({ id }) => id) } } });
      await prisma.tenant.deleteMany({ where: { id: { in: tenants.map(({ id }) => id) } } });
    } finally {
      await prisma.$disconnect();
    }
  });
  await prisma.membership.createMany({
    data: [
      { userId: users[0].id, tenantId: a.id, role: "OWNER" },
      { userId: users[0].id, tenantId: b.id, role: "VIEWER" },
      { userId: users[1].id, tenantId: a.id, role: "ADMIN" },
      { userId: users[2].id, tenantId: a.id, role: "VIEWER" },
      { userId: users[3].id, tenantId: b.id, role: "OWNER" },
    ],
  });
  const tokens = await Promise.all(users.map(async (user, index) => {
    const material = createSessionMaterial();
    await prisma.authSession.create({ data: {
      userId: user.id, activeTenantId: index === 3 ? b.id : a.id,
      tokenHash: material.tokenHash, expiresAt: material.expiresAt,
    } });
    return material.token;
  }));
  const forms = await Promise.all(tenants.map((tenant) => prisma.form.create({
    data: {
      tenantId: tenant.id, slug: "results", title: `Encuesta ${tenant.name}`,
      draftDefinition: definition("Original"),
    },
  })));
  formIds.push(...forms.map(({ id }) => id));
  const versions = await Promise.all([
    prisma.formVersion.create({ data: { formId: forms[0].id, versionNumber: 1, definition: definition("Original") } }),
    prisma.formVersion.create({ data: { formId: forms[0].id, versionNumber: 2, definition: definition("Actual") } }),
    prisma.formVersion.create({ data: { formId: forms[0].id, versionNumber: 3, definition: definition("Otra escala", 2) } }),
    prisma.formVersion.create({ data: { formId: forms[1].id, versionNumber: 1, definition: definition("Privada") } }),
  ]);
  const first = await prisma.response.create({ data: {
    tenantId: a.id, formId: forms[0].id, versionId: versions[0].id,
    submittedAt: new Date("2026-12-01T06:00:00Z"), answers: { rating: 5, nps: 10 },
  } });
  const second = await prisma.response.create({ data: {
    tenantId: a.id, formId: forms[0].id, versionId: versions[0].id,
    submittedAt: new Date("2026-12-02T05:59:59Z"), answers: { rating: 1, nps: 0, choice: "option" },
  } });
  await prisma.response.create({ data: {
    tenantId: a.id, formId: forms[0].id, versionId: versions[1].id,
    submittedAt: new Date("2026-12-02T06:00:00Z"), answers: { rating: 3, nps: 8 },
  } });
  await prisma.response.createMany({ data: [
    ...Array.from({ length: 26 }, () => ({
      tenantId: a.id, formId: forms[0].id, versionId: versions[1].id,
      submittedAt: new Date("2026-12-02T12:00:00Z"), answers: {},
    })),
    ...["2026-12-01T05:59:59Z", "2026-12-04T06:00:00Z"].map((date) => ({
      tenantId: a.id, formId: forms[0].id, versionId: versions[0].id,
      submittedAt: new Date(date), answers: { rating: 2, nps: 5 },
    })),
  ] });
  const other = await prisma.response.create({ data: {
    tenantId: b.id, formId: forms[1].id, versionId: versions[3].id,
    submittedAt: new Date("2026-12-01T12:00:00Z"), answers: { rating: 4, nps: 9 },
  } });
  const query = "?from=2026-12-01&to=2026-12-03";
  const list = (suffix = "", token = tokens[0], tenantId: string | null = a.id) =>
    getResults(request(query + (tenantId ? `&tenantId=${tenantId}` : "") + suffix, token));
  const detail = (id: string, token = tokens[0]) => getResponse(request(`/${id}`, token), {
    params: Promise.resolve({ responseId: id }),
  });

  assert.equal((await getResults(request(query))).status, 401);
  assert.equal((await detail(first.id, "invalid")).status, 401);
  for (const [index, role] of ["OWNER", "ADMIN", "VIEWER"].entries()) {
    const response = await list("", tokens[index]);
    assert.equal(response.status, 200);
    const result = await response.json() as ResultsWorkspace;
    assert.equal(result.role, role);
    assert.equal(result.businesses.length, 1);
    assert.deepEqual(result.forms.map(({ id }) => id), [forms[0].id]);
    assert.equal(result.summary.totalResponses, 29);
  }
  const result = await (await list()).json() as ResultsWorkspace;
  assert.deepEqual(result.summary.daily, [
    { date: "2026-12-01", count: 2 }, { date: "2026-12-02", count: 27 }, { date: "2026-12-03", count: 0 },
  ]);
  const rating = result.summary.satisfaction.find(({ min }) => min === 1)!;
  assert.equal(rating.count, 3);
  assert.equal(rating.average, 3);
  assert.equal(rating.questionLabel, "Actual");
  assert.deepEqual(rating.versionNumbers, [1, 2]);
  assert.equal(result.summary.satisfaction.find(({ min }) => min === 2)?.average, null);
  assert.equal(result.summary.recommendation[0].nps, 0);
  assert.equal(result.responses.items.length, 25);
  const page2 = await (await list("&page=2")).json() as ResultsWorkspace;
  assert.equal(page2.responses.items.length, 4);
  assert.equal(new Set([...result.responses.items, ...page2.responses.items].map(({ id }) => id)).size, 29);
  assert.equal((await (await list("&page=999")).json() as ResultsWorkspace).responses.page, 2);
  assert.equal((await list(`&formId=${forms[1].id}`)).status, 404);
  assert.equal((await detail(other.id)).status, 404);
  assert.equal((await detail(first.id, tokens[3])).status, 404);
  assert.equal((await list("", tokens[1], b.id)).status, 403);
  const otherResult = await (await list("", tokens[3], b.id)).json() as ResultsWorkspace;
  assert.equal(otherResult.summary.totalResponses, 1);
  assert.equal(otherResult.tenant?.id, b.id);
  assert.deepEqual(otherResult.forms.map(({ id }) => id), [forms[1].id]);
  assert.deepEqual(otherResult.responses.items.map(({ id }) => id), [other.id]);
  const historical = await (await detail(second.id)).json() as ResponseDetailWorkspace;
  assert.equal(historical.response.definition.questions[0].label, "Original");
  assert.equal(historical.response.definition.title, "Original");
  assert.equal(historical.response.definition.questions[2].options?.[0].label, "Opción Original");
  assert.equal(historical.response.versionNumber, 1);
  assert.deepEqual(historical.response.answers, { rating: 1, nps: 0, choice: "option" });
  const empty = await (await getResults(request("?from=2025-01-01&to=2025-01-02", tokens[0]))).json() as ResultsWorkspace;
  assert.equal(empty.summary.totalResponses, 0);
  assert.equal(empty.summary.satisfaction[0].count, 0);
  assert.equal(empty.summary.satisfaction[0].average, null);
  assert.equal(empty.summary.recommendation[0].nps, null);
  assert.equal(empty.responses.page, 1);
  assert.equal(empty.responses.totalPages, 1);
  assert.equal((await getResults(request("?from=2026-02-30&to=2026-03-01", tokens[0]))).status, 400);
  const extraForm = await prisma.form.create({ data: {
    tenantId: a.id, slug: "extra", title: "Otra encuesta", draftDefinition: definition("Otra"),
  } });
  formIds.push(extraForm.id);
  const extraVersion = await prisma.formVersion.create({ data: {
    formId: extraForm.id, versionNumber: 1, definition: definition("Otra"),
  } });
  await prisma.response.create({ data: {
    tenantId: a.id, formId: extraForm.id, versionId: extraVersion.id,
    submittedAt: new Date("2026-12-01T12:00:00Z"), answers: { rating: 4 },
  } });
  const allForms = await (await list()).json() as ResultsWorkspace;
  assert.equal(allForms.summary.totalResponses, 30);
  const allBusinesses = await (await list("&all=1", tokens[0], null)).json() as ResultsWorkspace;
  assert.equal(allBusinesses.tenant, null);
  assert.deepEqual(allBusinesses.businesses.map(({ tenant }) => tenant.id), [a.id, b.id]);
  assert.equal(allBusinesses.summary.totalResponses, 31);
  assert.deepEqual(allBusinesses.businesses.map(({ summary }) => summary.totalResponses), [30, 1]);
  await prisma.authSession.updateMany({ where: { userId: users[0].id }, data: { activeTenantId: null } });
  const noSelection = await (await getResults(request(query, tokens[0]))).json() as ResultsWorkspace;
  assert.equal(noSelection.tenant, null);
  assert.deepEqual(noSelection.businesses.map(({ tenant }) => tenant.id), [a.id, b.id]);
  await prisma.authSession.updateMany({ where: { userId: users[0].id }, data: { activeTenantId: a.id } });
  const defaultScope = await (await getResults(request(query, tokens[0]))).json() as ResultsWorkspace;
  assert.equal(defaultScope.tenant?.id, a.id);
  assert.deepEqual(defaultScope.businesses.map(({ tenant }) => tenant.id), [a.id]);
  const filtered = await (await list(`&formId=${forms[0].id}&page=2`)).json() as ResultsWorkspace;
  assert.equal(filtered.summary.totalResponses, 29);
  assert.equal(filtered.responses.items.length, 4);
  assert.ok(filtered.summary.satisfaction.every(({ formId }) => formId === forms[0].id));
  assert.ok(filtered.responses.items.every(({ formId }) => formId === forms[0].id));

  await t.test("response deletion requires same-origin OWNER or ADMIN access and updates results", async () => {
    const responseForOwner = await prisma.response.create({ data: {
      tenantId: a.id, formId: extraForm.id, versionId: extraVersion.id,
      submittedAt: new Date("2026-12-02T12:00:00Z"), answers: { rating: 1, nps: 0 },
    } });
    const responseForAdmin = await prisma.response.create({ data: {
      tenantId: a.id, formId: extraForm.id, versionId: extraVersion.id,
      submittedAt: new Date("2026-12-02T12:00:00Z"), answers: { rating: 5, nps: 10 },
    } });
    const remove = (id: string, token?: string, body = "{}", origin?: string) =>
      deleteResponse(deleteRequest(id, token, body, origin), { params: Promise.resolve({ responseId: id }) });

    const unauthenticated = await remove(responseForAdmin.id);
    assert.equal(unauthenticated.status, 401);
    await prisma.authSession.updateMany({ where: { userId: users[0].id }, data: { activeTenantId: null } });
    assert.equal((await remove(responseForOwner.id, tokens[0])).status, 409);
    await prisma.authSession.updateMany({ where: { userId: users[0].id }, data: { activeTenantId: a.id } });
    assert.equal((await remove(responseForAdmin.id, tokens[2])).status, 403);
    assert.equal((await remove(responseForAdmin.id, tokens[3])).status, 404);
    assert.equal((await remove(randomUUID(), tokens[0])).status, 404);
    assert.equal((await remove("not-a-response-id", tokens[0])).status, 404);
    assert.equal((await remove(responseForAdmin.id, tokens[0], "{")).status, 400);
    assert.equal((await remove(responseForAdmin.id, tokens[0], "{}", "https://attacker.example")).status, 403);
    assert.ok(await prisma.response.findUnique({ where: { id: responseForAdmin.id } }));

    const withBoth = await (await getResults(request(query, tokens[0]))).json() as ResultsWorkspace;
    assert.equal(withBoth.summary.totalResponses, 32);
    assert.equal(withBoth.summary.satisfaction.find(({ formId }) => formId === extraForm.id)?.count, 3);

    const adminDeleted = await remove(responseForAdmin.id, tokens[1]);
    assert.equal(adminDeleted.status, 200);
    const adminResult = await adminDeleted.json() as { message: string };
    assert.equal(typeof adminResult.message, "string");
    assert.ok(adminResult.message.length > 0);
    assert.equal(await prisma.response.findUnique({ where: { id: responseForAdmin.id } }), null);
    assert.equal((await getResponse(request(`/${responseForAdmin.id}`, tokens[0]), {
      params: Promise.resolve({ responseId: responseForAdmin.id }),
    })).status, 404);

    const afterAdminDelete = await (await getResults(request(query, tokens[0]))).json() as ResultsWorkspace;
    assert.equal(afterAdminDelete.summary.totalResponses, 31);
    const remainingRating = afterAdminDelete.summary.satisfaction.find(({ formId }) => formId === extraForm.id);
    assert.equal(remainingRating?.count, 2);
    assert.equal(remainingRating?.average, 2.5);

    const ownerDeleted = await remove(responseForOwner.id, tokens[0]);
    assert.equal(ownerDeleted.status, 200);
    assert.equal(await prisma.response.findUnique({ where: { id: responseForOwner.id } }), null);
    assert.equal((await getResponse(request(`/${responseForOwner.id}`, tokens[0]), {
      params: Promise.resolve({ responseId: responseForOwner.id }),
    })).status, 404);
    const afterOwnerDelete = await (await getResults(request(query, tokens[0]))).json() as ResultsWorkspace;
    assert.equal(afterOwnerDelete.summary.totalResponses, 30);
    assert.equal(afterOwnerDelete.summary.satisfaction.find(({ formId }) => formId === extraForm.id)?.count, 1);
    assert.equal((await prisma.response.findUnique({ where: { id: other.id } }))?.tenantId, b.id);
  });

  await prisma.membership.delete({ where: { userId_tenantId: { userId: users[2].id, tenantId: a.id } } });
  assert.equal((await list("", tokens[2])).status, 403);
  assert.equal((await detail(first.id, tokens[2])).status, 403);
  await prisma.authSession.updateMany({ where: { userId: users[1].id }, data: { revokedAt: new Date() } });
  assert.equal((await list("", tokens[1])).status, 401);
});
