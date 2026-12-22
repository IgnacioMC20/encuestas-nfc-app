import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { GET as getActiveTenant, PATCH as updateActiveTenant } from "../src/app/api/v1/tenant/route";
import { PATCH as selectActiveTenant } from "../src/app/api/v1/me/tenant/route";
import { GET as getMyTenants } from "../src/app/api/v1/me/tenants/route";
import { createSessionMaterial, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { getPrismaClient } from "../src/lib/prisma";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl || process.env.DATABASE_URL !== testDatabaseUrl) {
  throw new Error("Run database integration tests through `pnpm db:test`.");
}

const prisma = getPrismaClient();
const applicationOrigin = "http://localhost:3000";

test("tenant selection requires a live session and membership; roles scope active-business access", async (t) => {
  const suffix = randomUUID();
  const tenantA = await prisma.tenant.create({
    data: { name: `Negocio A ${suffix}`, slug: `negocio-a-${suffix}` },
  });
  const tenantB = await prisma.tenant.create({
    data: { name: `Negocio B ${suffix}`, slug: `negocio-b-${suffix}` },
  });
  const tenantC = await prisma.tenant.create({
    data: { name: `Negocio C ${suffix}`, slug: `negocio-c-${suffix}` },
  });
  const owner = await createUser(`owner-${suffix}@example.test`);
  const admin = await createUser(`admin-${suffix}@example.test`);
  const viewer = await createUser(`viewer-${suffix}@example.test`);
  const outsider = await createUser(`outsider-${suffix}@example.test`);
  const withoutMembership = await createUser(`empty-${suffix}@example.test`);

  await prisma.membership.createMany({
    data: [
      { userId: owner.id, tenantId: tenantA.id, role: "OWNER" },
      { userId: owner.id, tenantId: tenantB.id, role: "VIEWER" },
      { userId: admin.id, tenantId: tenantA.id, role: "ADMIN" },
      { userId: viewer.id, tenantId: tenantA.id, role: "VIEWER" },
      { userId: outsider.id, tenantId: tenantB.id, role: "OWNER" },
    ],
  });

  const ownerSession = await createSession(owner.id);
  const ownerSecondSession = await createSession(owner.id);
  const adminSession = await createSession(admin.id);
  const viewerSession = await createSession(viewer.id);
  const outsiderSession = await createSession(outsider.id);
  const emptySession = await createSession(withoutMembership.id);
  const expiredSession = await createSession(withoutMembership.id, {
    expiresAt: new Date(Date.now() - 60_000),
  });
  const revokedSession = await createSession(withoutMembership.id, { revokedAt: new Date() });

  t.after(async () => {
    try {
      await prisma.authSession.deleteMany({ where: { userId: { in: [owner.id, admin.id, viewer.id, outsider.id, withoutMembership.id] } } });
      await prisma.membership.deleteMany({ where: { userId: { in: [owner.id, admin.id, viewer.id, outsider.id, withoutMembership.id] } } });
      await prisma.user.deleteMany({ where: { id: { in: [owner.id, admin.id, viewer.id, outsider.id, withoutMembership.id] } } });
      await prisma.tenant.deleteMany({ where: { id: { in: [tenantA.id, tenantB.id, tenantC.id] } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  await t.test("lists only own memberships and reports an explicit no-selection state", async () => {
    assert.equal((await getMyTenants(request("/api/v1/me/tenants"))).status, 401);
    assert.equal((await getMyTenants(request("/api/v1/me/tenants", ownerSession.token))).status, 200);

    const response = await getMyTenants(request("/api/v1/me/tenants", ownerSession.token));
    const result = await response.json() as {
      tenants: Array<{ id: string; role: string }>;
      activeTenantId: string | null;
    };
    assert.deepEqual(result.tenants.map(({ id }) => id), [tenantA.id, tenantB.id]);
    assert.deepEqual(result.tenants.map(({ role }) => role), ["OWNER", "VIEWER"]);
    assert.equal(result.activeTenantId, null);

    const noSelection = await getActiveTenant(request("/api/v1/tenant", ownerSession.token));
    assert.equal(noSelection.status, 409);
    assert.equal((await noSelection.json() as { code: string }).code, "TENANT_NOT_SELECTED");

    const noMemberships = await getMyTenants(request("/api/v1/me/tenants", emptySession.token));
    assert.deepEqual((await noMemberships.json() as { tenants: unknown[] }).tenants, []);
    assert.equal((await getMyTenants(request("/api/v1/me/tenants", expiredSession.token))).status, 401);
    assert.equal((await getMyTenants(request("/api/v1/me/tenants", revokedSession.token))).status, 401);
  });

  await t.test("selects only current memberships, checks same origin and supports clearing", async () => {
    const crossOrigin = await selectActiveTenant(request("/api/v1/me/tenant", ownerSession.token, {
      method: "PATCH",
      body: { tenantId: tenantA.id },
      origin: "https://attacker.example",
    }));
    assert.equal(crossOrigin.status, 403);

    const malformed = await selectActiveTenant(request("/api/v1/me/tenant", ownerSession.token, {
      method: "PATCH",
      body: { tenantId: "not-a-uuid" },
    }));
    assert.equal(malformed.status, 400);

    const forbidden = await selectActiveTenant(request("/api/v1/me/tenant", ownerSession.token, {
      method: "PATCH",
      body: { tenantId: tenantC.id },
    }));
    assert.equal(forbidden.status, 403);

    const selected = await selectActiveTenant(request("/api/v1/me/tenant", ownerSession.token, {
      method: "PATCH",
      body: { tenantId: tenantA.id },
    }));
    assert.equal(selected.status, 200);
    assert.equal((await prisma.authSession.findUnique({ where: { id: ownerSession.id } }))?.activeTenantId, tenantA.id);

    const tenantResponse = await getActiveTenant(request("/api/v1/tenant", ownerSession.token));
    assert.equal(tenantResponse.status, 200);
    assert.deepEqual(await tenantResponse.json(), {
      tenant: { id: tenantA.id, name: tenantA.name, slug: tenantA.slug },
      role: "OWNER",
    });

    const secondSessionSelection = await selectActiveTenant(request("/api/v1/me/tenant", ownerSecondSession.token, {
      method: "PATCH",
      body: { tenantId: tenantB.id },
    }));
    assert.equal(secondSessionSelection.status, 200);
    assert.equal((await prisma.authSession.findUnique({ where: { id: ownerSession.id } }))?.activeTenantId, tenantA.id);
    assert.equal((await prisma.authSession.findUnique({ where: { id: ownerSecondSession.id } }))?.activeTenantId, tenantB.id);
    assert.deepEqual(await (await getActiveTenant(request("/api/v1/tenant", ownerSecondSession.token))).json(), {
      tenant: { id: tenantB.id, name: tenantB.name, slug: tenantB.slug },
      role: "VIEWER",
    });

    const cleared = await selectActiveTenant(request("/api/v1/me/tenant", ownerSession.token, {
      method: "PATCH",
      body: { tenantId: null },
    }));
    assert.equal(cleared.status, 200);
    assert.equal((await prisma.authSession.findUnique({ where: { id: ownerSession.id } }))?.activeTenantId, null);
    assert.equal((await getActiveTenant(request("/api/v1/tenant", ownerSession.token))).status, 409);
  });

  await t.test("OWNER and ADMIN can rename the active business; VIEWER cannot", async () => {
    const ownerSelected = await selectActiveTenant(request("/api/v1/me/tenant", ownerSession.token, {
      method: "PATCH",
      body: { tenantId: tenantA.id },
    }));
    assert.equal(ownerSelected.status, 200);

    const renamedByOwner = await updateActiveTenant(request("/api/v1/tenant", ownerSession.token, {
      method: "PATCH",
      body: { name: `Nombre OWNER ${suffix}` },
    }));
    assert.equal(renamedByOwner.status, 200);
    assert.equal((await prisma.tenant.findUnique({ where: { id: tenantA.id } }))?.name, `Nombre OWNER ${suffix}`);

    const adminSelected = await selectActiveTenant(request("/api/v1/me/tenant", adminSession.token, {
      method: "PATCH",
      body: { tenantId: tenantA.id },
    }));
    assert.equal(adminSelected.status, 200);

    const renamedByAdmin = await updateActiveTenant(request("/api/v1/tenant", adminSession.token, {
      method: "PATCH",
      body: { name: `Nombre ADMIN ${suffix}` },
    }));
    assert.equal(renamedByAdmin.status, 200);
    assert.equal((await prisma.tenant.findUnique({ where: { id: tenantA.id } }))?.name, `Nombre ADMIN ${suffix}`);

    const viewerSelected = await selectActiveTenant(request("/api/v1/me/tenant", viewerSession.token, {
      method: "PATCH",
      body: { tenantId: tenantA.id },
    }));
    assert.equal(viewerSelected.status, 200);
    assert.equal((await getActiveTenant(request("/api/v1/tenant", viewerSession.token))).status, 200);

    const viewerWrite = await updateActiveTenant(request("/api/v1/tenant", viewerSession.token, {
      method: "PATCH",
      body: { name: "Nombre no autorizado" },
    }));
    assert.equal(viewerWrite.status, 403);
    assert.equal((await prisma.tenant.findUnique({ where: { id: tenantA.id } }))?.name, `Nombre ADMIN ${suffix}`);

    const invalidName = await updateActiveTenant(request("/api/v1/tenant", adminSession.token, {
      method: "PATCH",
      body: { name: " " },
    }));
    assert.equal(invalidName.status, 400);
  });

  await t.test("does not accept a client tenant id and keeps writes in the selected business", async () => {
    const selected = await selectActiveTenant(request("/api/v1/me/tenant", outsiderSession.token, {
      method: "PATCH",
      body: { tenantId: tenantB.id },
    }));
    assert.equal(selected.status, 200);

    const crossTenantSelection = await selectActiveTenant(request("/api/v1/me/tenant", outsiderSession.token, {
      method: "PATCH",
      body: { tenantId: tenantA.id },
    }));
    assert.equal(crossTenantSelection.status, 403);

    const forgedTenantId = await updateActiveTenant(request("/api/v1/tenant", outsiderSession.token, {
      method: "PATCH",
      body: { name: "Cambio forzado", tenantId: tenantA.id },
    }));
    assert.equal(forgedTenantId.status, 400);

    const renamed = await updateActiveTenant(request("/api/v1/tenant", outsiderSession.token, {
      method: "PATCH",
      body: { name: `Nombre B ${suffix}` },
    }));
    assert.equal(renamed.status, 200);
    assert.equal((await prisma.tenant.findUnique({ where: { id: tenantA.id } }))?.name, `Nombre ADMIN ${suffix}`);
    assert.equal((await prisma.tenant.findUnique({ where: { id: tenantB.id } }))?.name, `Nombre B ${suffix}`);
  });

  await t.test("clears an active selection when its membership disappears", async () => {
    const selected = await selectActiveTenant(request("/api/v1/me/tenant", ownerSession.token, {
      method: "PATCH",
      body: { tenantId: tenantB.id },
    }));
    assert.equal(selected.status, 200);

    await prisma.membership.delete({
      where: { userId_tenantId: { userId: owner.id, tenantId: tenantB.id } },
    });

    const memberships = await getMyTenants(request("/api/v1/me/tenants", ownerSession.token));
    const result = await memberships.json() as { activeTenantId: string | null; activeTenantUnavailable: boolean };
    assert.equal(result.activeTenantId, null);
    assert.equal(result.activeTenantUnavailable, true);
    assert.equal((await prisma.authSession.findUnique({ where: { id: ownerSession.id } }))?.activeTenantId, null);
    assert.equal((await getActiveTenant(request("/api/v1/tenant", ownerSession.token))).status, 409);
  });

  await t.test("clears the session selection when the selected business is deleted", async () => {
    await prisma.membership.create({
      data: { userId: owner.id, tenantId: tenantC.id, role: "ADMIN" },
    });
    const selected = await selectActiveTenant(request("/api/v1/me/tenant", ownerSession.token, {
      method: "PATCH",
      body: { tenantId: tenantC.id },
    }));
    assert.equal(selected.status, 200);

    await prisma.tenant.delete({ where: { id: tenantC.id } });

    assert.equal((await prisma.authSession.findUnique({ where: { id: ownerSession.id } }))?.activeTenantId, null);
    assert.equal((await getActiveTenant(request("/api/v1/tenant", ownerSession.token))).status, 409);
  });
});

async function createUser(email: string) {
  return prisma.user.create({ data: { email, passwordHash: "not-a-real-hash", emailVerifiedAt: new Date() } });
}

async function createSession(userId: string, options: { expiresAt?: Date; revokedAt?: Date } = {}) {
  const material = createSessionMaterial();
  const session = await prisma.authSession.create({
    data: {
      userId,
      tokenHash: material.tokenHash,
      expiresAt: options.expiresAt ?? material.expiresAt,
      revokedAt: options.revokedAt ?? null,
    },
  });
  return { ...session, token: material.token };
}

function request(
  path: string,
  token?: string,
  options: { method?: string; body?: Record<string, unknown>; origin?: string | null } = {},
): Request {
  const headers = new Headers();
  if (options.origin !== null) {
    headers.set("origin", options.origin ?? applicationOrigin);
  }
  if (token) {
    headers.set("cookie", `${SESSION_COOKIE_NAME}=${token}`);
  }
  if (options.body) {
    headers.set("content-type", "application/json");
  }
  return new Request(`${applicationOrigin}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
}
