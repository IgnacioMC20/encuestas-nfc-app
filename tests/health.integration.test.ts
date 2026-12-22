import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { GET as getReadiness } from "../src/app/api/v1/health/ready/route";

if (!process.env.TEST_DATABASE_URL || process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) {
  throw new Error("Run database integration tests through `pnpm db:test`.");
}

test("readiness reports a reachable database without exposing details", async () => {
  const response = await getReadiness();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("readiness returns a generic 503 when its isolated database connection fails", () => {
  const childSource = `
    const route = await import("./src/app/api/v1/health/ready/route.ts");
    const getReadiness = route.GET ?? route.default?.GET;
    const prisma = await import("./src/lib/prisma.ts");
    const getPrismaClient = prisma.getPrismaClient ?? prisma.default?.getPrismaClient;
    try {
      const response = await getReadiness();
      console.log(JSON.stringify({
        status: response.status,
        body: await response.json(),
        cacheControl: response.headers.get("cache-control"),
      }));
    } finally {
      await getPrismaClient().$disconnect();
    }
  `;
  const child = spawnSync(process.execPath, [
    "--conditions=react-server",
    "--import",
    "tsx",
    "--input-type=module",
    "-e",
    childSource,
  ], {
    cwd: process.cwd(),
    encoding: "utf8",
    timeout: 10_000,
    env: {
      ...process.env,
      DATABASE_URL: "postgresql://health-check:health-check@127.0.0.1:1/health_check?connect_timeout=1",
    },
  });

  assert.equal(child.error, undefined, child.error?.message);
  assert.equal(child.status, 0, child.stderr);
  assert.deepEqual(JSON.parse(child.stdout.trim()), {
    status: 503,
    body: { status: "unavailable", message: "Servicio temporalmente no disponible." },
    cacheControl: "no-store",
  });
});
