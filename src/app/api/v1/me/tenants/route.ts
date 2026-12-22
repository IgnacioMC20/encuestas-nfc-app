import { authJson, getSessionToken } from "../../../../../lib/auth-http";
import { getTenantMemberships } from "../../../../../lib/tenant-access";

export async function GET(request: Request) {
  const memberships = await getTenantMemberships(getSessionToken(request));
  if (!memberships) {
    return authJson({ message: "Inicia sesión para continuar." }, 401);
  }

  return authJson({
    tenants: memberships.tenants,
    activeTenantId: memberships.activeTenantId,
    activeTenantUnavailable: memberships.activeTenantUnavailable,
  });
}
