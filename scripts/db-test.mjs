import "dotenv/config";
import { spawnSync } from "node:child_process";

function databaseIdentity(value, variableName) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${variableName} must be a valid PostgreSQL connection URL.`);
  }

  if (url.protocol !== "postgresql:" && url.protocol !== "postgres:") {
    throw new Error(`${variableName} must use the postgresql:// scheme.`);
  }

  const databaseName = decodeURIComponent(url.pathname.slice(1));
  if (!databaseName) {
    throw new Error(`${variableName} must include a database name.`);
  }

  const hostname = url.hostname.toLowerCase();
  const host = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(hostname)
    ? "local-loopback"
    : hostname;
  return `${host}:${url.port || "5432"}/${databaseName}`;
}

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl) {
  throw new Error("Set TEST_DATABASE_URL to a dedicated test database before running db:test.");
}

const testIdentity = databaseIdentity(testDatabaseUrl, "TEST_DATABASE_URL");
const applicationDatabaseUrl = process.env.DATABASE_URL;
if (applicationDatabaseUrl && testIdentity === databaseIdentity(applicationDatabaseUrl, "DATABASE_URL")) {
  throw new Error("TEST_DATABASE_URL must point to a different database than DATABASE_URL.");
}

const testEnvironment = {
  ...process.env,
  DATABASE_URL: testDatabaseUrl,
};

function run(args, env = process.env) {
  const result = spawnSync("pnpm", ["exec", ...args], {
    cwd: process.cwd(),
    env,
    stdio: "inherit",
  });

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run(["prisma", "--config", "prisma.config.ts", "generate"]);
run(["prisma", "--config", "prisma.config.ts", "migrate", "deploy"], testEnvironment);
run(["node", "--conditions=react-server", "--import", "tsx", "--test", "tests/db.integration.test.ts", "tests/auth.integration.test.ts", "tests/auth-security.integration.test.ts", "tests/tenant-access.integration.test.ts", "tests/survey-validation.test.ts", "tests/surveys.integration.test.ts", "tests/results-validation.test.ts", "tests/results.integration.test.ts", "tests/health.integration.test.ts", "tests/app-redirect.test.ts"], testEnvironment);
