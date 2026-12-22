import { hashSessionToken } from "../../../../../lib/auth";
import { authJson, clearSessionCookie, getSessionToken, hasSameOrigin } from "../../../../../lib/auth-http";
import { getPrismaClient } from "../../../../../lib/prisma";

export async function POST(request: Request) {
  if (!hasSameOrigin(request)) {
    return authJson({ message: "Solicitud no permitida." }, 403);
  }

  const token = getSessionToken(request);
  if (token) {
    await getPrismaClient().authSession.updateMany({
      where: { tokenHash: hashSessionToken(token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  const response = new Response(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
  return clearSessionCookie(response);
}
