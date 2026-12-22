import "server-only";
import { MembershipRole } from "../generated/prisma/enums";
import { getPrismaClient } from "./prisma";
import { hashSessionToken } from "./auth";

export type SessionContext = {
  id: string;
  userId: string;
  activeTenantId: string | null;
};

export type TenantMembership = {
  id: string;
  name: string;
  slug: string;
  role: MembershipRole;
};

export type ActiveTenantContext = {
  session: SessionContext;
  tenant: { id: string; name: string; slug: string; activeFormId: string | null };
  role: MembershipRole;
};

export async function getValidSession(token: string | null): Promise<SessionContext | null> {
  if (!token) {
    return null;
  }

  return getPrismaClient().authSession.findFirst({
    where: {
      tokenHash: hashSessionToken(token),
      expiresAt: { gt: new Date() },
      revokedAt: null,
      user: { emailVerifiedAt: { not: null } },
    },
    select: { id: true, userId: true, activeTenantId: true },
  });
}

export async function getTenantMemberships(token: string | null): Promise<{
  session: SessionContext;
  tenants: TenantMembership[];
  activeTenantId: string | null;
  activeTenantUnavailable: boolean;
} | null> {
  const session = await getValidSession(token);
  if (!session) {
    return null;
  }

  const memberships = await getPrismaClient().membership.findMany({
    where: { userId: session.userId },
    orderBy: { tenant: { name: "asc" } },
    select: {
      role: true,
      tenant: { select: { id: true, name: true, slug: true } },
    },
  });
  const tenants = memberships.map(({ role, tenant }) => ({ ...tenant, role }));
  const activeTenantUnavailable = Boolean(
    session.activeTenantId && !tenants.some((tenant) => tenant.id === session.activeTenantId),
  );

  if (activeTenantUnavailable && session.activeTenantId) {
    await getPrismaClient().authSession.updateMany({
      where: { id: session.id, activeTenantId: session.activeTenantId },
      data: { activeTenantId: null },
    });
  }

  return {
    session,
    tenants,
    activeTenantId: activeTenantUnavailable ? null : session.activeTenantId,
    activeTenantUnavailable,
  };
}

export async function getActiveTenantContext(token: string | null): Promise<
  | { kind: "unauthenticated" }
  | { kind: "unselected"; session: SessionContext }
  | { kind: "selected"; context: ActiveTenantContext }
> {
  const session = await getValidSession(token);
  if (!session) {
    return { kind: "unauthenticated" };
  }
  if (!session.activeTenantId) {
    return { kind: "unselected", session };
  }

  const membership = await getPrismaClient().membership.findUnique({
    where: {
      userId_tenantId: { userId: session.userId, tenantId: session.activeTenantId },
    },
    select: {
      role: true,
      tenant: { select: { id: true, name: true, slug: true, activeFormId: true } },
    },
  });

  if (!membership) {
    await getPrismaClient().authSession.updateMany({
      where: { id: session.id, activeTenantId: session.activeTenantId },
      data: { activeTenantId: null },
    });
    return { kind: "unselected", session: { ...session, activeTenantId: null } };
  }

  return {
    kind: "selected",
    context: { session, tenant: membership.tenant, role: membership.role },
  };
}

export function isTenantAdministrator(role: MembershipRole): boolean {
  return role === MembershipRole.OWNER || role === MembershipRole.ADMIN;
}
