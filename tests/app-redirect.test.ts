import assert from "node:assert/strict";
import { test } from "node:test";
import nextConfig from "../next.config";
import { getSafeAppRedirect } from "../src/lib/app-redirect";

test("allows app-local destinations and preserves their query", () => {
  assert.equal(getSafeAppRedirect("/app"), "/app");
  assert.equal(getSafeAppRedirect("/app/dashboard/forms/123?tab=draft"), "/app/dashboard/forms/123?tab=draft");
  assert.equal(getSafeAppRedirect("/app/dashboard#results"), "/app/dashboard#results");
});

test("rejects external and non-app redirect destinations", () => {
  for (const destination of [
    "https://outside.test/app",
    "//outside.test/app",
    "/dashboard",
    "/application",
    "/app/../iniciar-sesion",
    "/app/%2e%2e/iniciar-sesion",
    "/app\\@outside.test",
    "\n/app/dashboard",
    null,
    ["/app/dashboard"],
  ]) {
    assert.equal(getSafeAppRedirect(destination), "/app");
  }
});

test("redirects legacy dashboard paths to the protected app dashboard", async () => {
  const redirects = await nextConfig.redirects?.();
  assert.deepEqual(redirects, [
    {
      source: "/dashboard/:path*",
      destination: "/app/dashboard/:path*",
      permanent: true,
    },
  ]);
});
