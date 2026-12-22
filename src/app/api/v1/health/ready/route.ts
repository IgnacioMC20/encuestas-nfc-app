import { getPrismaClient } from "../../../../../lib/prisma";

export async function GET() {
  const headers = { "Cache-Control": "no-store" };

  try {
    const result = await getPrismaClient().$queryRaw<Array<{ ready: number }>>`SELECT 1 AS "ready"`;
    if (result[0]?.ready !== 1) throw new Error("Database readiness query returned no result.");
    return Response.json({ status: "ok" }, { headers });
  } catch {
    return Response.json(
      { status: "unavailable", message: "Servicio temporalmente no disponible." },
      { status: 503, headers },
    );
  }
}
