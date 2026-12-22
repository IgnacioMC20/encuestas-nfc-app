import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { getPrismaClient } from "../src/lib/prisma";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
if (!testDatabaseUrl || process.env.DATABASE_URL !== testDatabaseUrl) {
  throw new Error("Run database integration tests through `pnpm db:test`.");
}

const prisma = getPrismaClient();

async function rejectsPrismaCode(promise: Promise<unknown>, code: string) {
  await assert.rejects(
    promise,
    (error: unknown) =>
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === code,
  );
}

test("database relationships preserve tenant and form version boundaries", async (t) => {
  const suffix = randomUUID();
  const tenantIds: string[] = [];
  const userIds: string[] = [];
  const formIds: string[] = [];
  const tagIds: string[] = [];

  t.after(async () => {
    try {
      await prisma.response.deleteMany({ where: { formId: { in: formIds } } });
      await prisma.nfcTag.deleteMany({ where: { id: { in: tagIds } } });
      await prisma.formVersion.deleteMany({ where: { formId: { in: formIds } } });
      await prisma.form.deleteMany({ where: { id: { in: formIds } } });
      await prisma.membership.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  const tenantA = await prisma.tenant.create({
    data: { name: "Tenant A", slug: `tenant-a-${suffix}` },
  });
  tenantIds.push(tenantA.id);
  const tenantB = await prisma.tenant.create({
    data: { name: "Tenant B", slug: `tenant-b-${suffix}` },
  });
  tenantIds.push(tenantB.id);
  const user = await prisma.user.create({
    data: { email: `${suffix}@example.test`, passwordHash: "not-a-real-hash", emailVerifiedAt: new Date() },
  });
  userIds.push(user.id);
  await prisma.membership.create({
    data: { tenantId: tenantA.id, userId: user.id, role: "OWNER" },
  });
  await rejectsPrismaCode(
    prisma.membership.create({
      data: { tenantId: tenantA.id, userId: user.id, role: "VIEWER" },
    }),
    "P2002",
  );

  const formA = await prisma.form.create({
    data: {
      tenantId: tenantA.id,
      slug: `form-a-${suffix}`,
      title: "Form A",
      draftDefinition: { title: "Draft v1", questions: [] },
    },
  });
  formIds.push(formA.id);
  const formA2 = await prisma.form.create({
    data: {
      tenantId: tenantA.id,
      slug: `form-a2-${suffix}`,
      title: "Form A2",
      draftDefinition: { title: "Other form", questions: [] },
    },
  });
  formIds.push(formA2.id);
  const formB = await prisma.form.create({
    data: {
      tenantId: tenantB.id,
      slug: `form-b-${suffix}`,
      title: "Form B",
      draftDefinition: { title: "Tenant B form", questions: [] },
    },
  });
  formIds.push(formB.id);
  const versionA = await prisma.formVersion.create({
    data: {
      formId: formA.id,
      versionNumber: 1,
      definition: { title: "Published v1", questions: [{ id: "q1", label: "Rate us" }] },
    },
  });
  const versionA2OtherForm = await prisma.formVersion.create({
    data: { formId: formA2.id, versionNumber: 1, definition: { title: "A2", questions: [] } },
  });
  const versionB = await prisma.formVersion.create({
    data: { formId: formB.id, versionNumber: 1, definition: { title: "B", questions: [] } },
  });
  const tagA = await prisma.nfcTag.create({
    data: { tenantId: tenantA.id, formId: formA.id, token: `tag-a-${suffix}` },
  });
  tagIds.push(tagA.id);
  const tagA2 = await prisma.nfcTag.create({
    data: { tenantId: tenantA.id, formId: formA2.id, token: `tag-a2-${suffix}` },
  });
  tagIds.push(tagA2.id);
  const tagB = await prisma.nfcTag.create({
    data: { tenantId: tenantB.id, formId: formB.id, token: `tag-b-${suffix}` },
  });
  tagIds.push(tagB.id);

  await t.test("accepts responses with and without an NFC tag", async () => {
    const noTagResponse = await prisma.response.create({
      data: {
        tenantId: tenantA.id,
        formId: formA.id,
        versionId: versionA.id,
        answers: { q1: 5 },
      },
    });
    const taggedResponse = await prisma.response.create({
      data: {
        tenantId: tenantA.id,
        formId: formA.id,
        versionId: versionA.id,
        tagId: tagA.id,
        answers: { q1: 4 },
      },
    });

    assert.equal(noTagResponse.tagId, null);
    assert.equal(taggedResponse.tagId, tagA.id);
  });

  await t.test("rejects tenant and same-tenant form mismatches", async () => {
    await rejectsPrismaCode(
      prisma.response.create({
        data: {
          tenantId: tenantB.id,
          formId: formA.id,
          versionId: versionA.id,
          answers: { q1: 3 },
        },
      }),
      "P2003",
    );

    await rejectsPrismaCode(
      prisma.formVersion.create({
        data: { formId: formA.id, versionNumber: 1, definition: { title: "duplicate" } },
      }),
      "P2002",
    );

    await rejectsPrismaCode(
      prisma.response.create({
        data: {
          tenantId: tenantA.id,
          formId: formA2.id,
          versionId: versionA.id,
          answers: { q1: 3 },
        },
      }),
      "P2003",
    );

    await rejectsPrismaCode(
      prisma.response.create({
        data: {
          tenantId: tenantA.id,
          formId: formA.id,
          versionId: versionA2OtherForm.id,
          answers: { q1: 3 },
        },
      }),
      "P2003",
    );

    await rejectsPrismaCode(
      prisma.response.create({
        data: {
          tenantId: tenantA.id,
          formId: formA.id,
          versionId: versionB.id,
          answers: { q1: 3 },
        },
      }),
      "P2003",
    );

    await rejectsPrismaCode(
      prisma.nfcTag.create({
        data: { tenantId: tenantB.id, formId: formA.id, token: `wrong-tenant-${suffix}` },
      }),
      "P2003",
    );

    await rejectsPrismaCode(
      prisma.tenant.update({ where: { id: tenantA.id }, data: { activeFormId: formB.id } }),
      "P2003",
    );

    const responseWithTagAssignedToAnotherForm = await prisma.response.create({
      data: {
        tenantId: tenantA.id,
        formId: formA.id,
        versionId: versionA.id,
        tagId: tagA2.id,
        answers: { q1: 3 },
      },
    });
    assert.equal(responseWithTagAssignedToAnotherForm.formId, formA.id);
    assert.equal(responseWithTagAssignedToAnotherForm.tagId, tagA2.id);

    await rejectsPrismaCode(
      prisma.response.create({
        data: {
          tenantId: tenantA.id,
          formId: formA.id,
          versionId: versionA.id,
          tagId: tagB.id,
          answers: { q1: 3 },
        },
      }),
      "P2003",
    );
  });

  await t.test("keeps historical responses linked to their original form and version when a tag moves", async () => {
    const response = await prisma.response.create({
      data: {
        tenantId: tenantA.id,
        formId: formA.id,
        versionId: versionA.id,
        tagId: tagA.id,
        answers: { q1: 5 },
      },
    });

    await prisma.nfcTag.update({ where: { id: tagA.id }, data: { formId: formA2.id } });

    await prisma.form.update({
      where: { id: formA.id },
      data: { draftDefinition: { title: "Edited draft", questions: [{ id: "q2" }] } },
    });
    const publishedVersionA2 = await prisma.formVersion.create({
      data: {
        formId: formA.id,
        versionNumber: 2,
        definition: { title: "Published v2", questions: [{ id: "q2", label: "New question" }] },
      },
    });

    const history = await prisma.response.findUniqueOrThrow({
      where: { id: response.id },
      include: { version: true, form: true, tag: true },
    });
    assert.equal(history.versionId, versionA.id);
    assert.deepEqual(history.version.definition, versionA.definition);
    assert.equal(history.formId, formA.id);
    assert.equal(history.tagId, tagA.id);
    assert.equal(history.tag?.formId, formA2.id);
    assert.deepEqual(history.form.draftDefinition, {
      title: "Edited draft",
      questions: [{ id: "q2" }],
    });
    assert.notEqual(publishedVersionA2.id, history.versionId);
  });

  await t.test("prevents deleting a version that has responses", async () => {
    const response = await prisma.response.findFirstOrThrow({ where: { formId: formA.id } });
    await rejectsPrismaCode(
      prisma.formVersion.delete({ where: { id: response.versionId } }),
      "P2003",
    );
  });

  await t.test("runs active-survey migration backfill against pre-migration data in an isolated schema", async () => {
    const schemaName = `survey_migration_test_${randomUUID().replaceAll("-", "")}`;
    const migrationSql = await readFile(
      new URL("../prisma/migrations/20261220000000_active_survey_selection/migration.sql", import.meta.url),
      "utf8",
    );

    await prisma.$transaction(async (transaction) => {
      await transaction.$executeRawUnsafe(`CREATE SCHEMA "${schemaName}"`);
      try {
        await transaction.$executeRawUnsafe(`SET LOCAL search_path TO "${schemaName}"`);
        const selectedSchema = await transaction.$queryRawUnsafe<Array<{ schema: string }>>(
          "SELECT current_schema() AS schema",
        );
        assert.equal(selectedSchema[0]?.schema, schemaName);

        const executeScript = async (sql: string) => {
          for (const statement of sql.split(";").map((part) => part.trim()).filter(Boolean)) {
            await transaction.$executeRawUnsafe(statement);
          }
        };

        await executeScript(`
          CREATE TYPE "FormStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');
          CREATE TABLE "Tenant" (
            "id" UUID NOT NULL PRIMARY KEY,
            "name" TEXT NOT NULL,
            "slug" TEXT NOT NULL
          );
          CREATE TABLE "Form" (
            "id" UUID NOT NULL PRIMARY KEY,
            "tenantId" UUID NOT NULL,
            "status" "FormStatus" NOT NULL,
            CONSTRAINT "Form_tenantId_id_key" UNIQUE ("tenantId", "id"),
            CONSTRAINT "Form_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id")
          );
          CREATE TABLE "FormVersion" (
            "id" UUID NOT NULL PRIMARY KEY,
            "formId" UUID NOT NULL,
            "versionNumber" INTEGER NOT NULL,
            "definition" JSONB NOT NULL,
            "publishedAt" TIMESTAMP(3) NOT NULL,
            CONSTRAINT "FormVersion_formId_fkey" FOREIGN KEY ("formId") REFERENCES "Form"("id")
          );
          CREATE TABLE "NfcTag" (
            "id" UUID NOT NULL PRIMARY KEY,
            "tenantId" UUID NOT NULL,
            "formId" UUID NOT NULL,
            "token" TEXT NOT NULL,
            CONSTRAINT "NfcTag_tenantId_formId_fkey"
              FOREIGN KEY ("tenantId", "formId") REFERENCES "Form"("tenantId", "id")
          );
          CREATE UNIQUE INDEX "NfcTag_tenantId_formId_id_key"
            ON "NfcTag"("tenantId", "formId", "id");
          CREATE TABLE "Response" (
            "id" UUID NOT NULL PRIMARY KEY,
            "tenantId" UUID NOT NULL,
            "formId" UUID NOT NULL,
            "versionId" UUID NOT NULL,
            "tagId" UUID,
            "answers" JSONB NOT NULL
          );
          ALTER TABLE "Response"
            ADD CONSTRAINT "Response_tenantId_formId_tagId_fkey"
            FOREIGN KEY ("tenantId", "formId", "tagId")
            REFERENCES "NfcTag"("tenantId", "formId", "id")
            ON DELETE RESTRICT ON UPDATE CASCADE;
        `);

        const datedTenantId = randomUUID();
        const tiedTenantId = randomUUID();
        const draftOnlyTenantId = randomUUID();
        const datedOlderFormId = randomUUID();
        const datedNewestFormId = randomUUID();
        const datedDraftFormId = randomUUID();
        const tiedLowerFormId = randomUUID();
        const tiedWinnerFormId = randomUUID();
        const draftOnlyFormId = randomUUID();
        const datedOldVersionId = randomUUID();
        const datedNewestVersionId = randomUUID();
        const datedDraftVersionId = randomUUID();
        const tiedLowerVersionId = "00000000-0000-4000-8000-000000000010";
        const tiedWinnerVersionId = "00000000-0000-4000-8000-000000000020";

        const insertTenant = async (id: string, name: string, slug: string) => {
          await transaction.$executeRawUnsafe(
            'INSERT INTO "Tenant" ("id", "name", "slug") VALUES ($1::uuid, $2, $3)',
            id,
            name,
            slug,
          );
        };
        const insertForm = async (id: string, tenantId: string, status: "DRAFT" | "PUBLISHED") => {
          await transaction.$executeRawUnsafe(
            'INSERT INTO "Form" ("id", "tenantId", "status") VALUES ($1::uuid, $2::uuid, $3::"FormStatus")',
            id,
            tenantId,
            status,
          );
        };
        const insertVersion = async (id: string, formId: string, versionNumber: number, publishedAt: Date) => {
          await transaction.$executeRawUnsafe(
            'INSERT INTO "FormVersion" ("id", "formId", "versionNumber", "definition", "publishedAt") VALUES ($1::uuid, $2::uuid, $3, $4::jsonb, $5)',
            id,
            formId,
            versionNumber,
            JSON.stringify({ versionNumber }),
            publishedAt,
          );
        };

        await insertTenant(datedTenantId, "Tenant dated", `migration-dated-${suffix}`);
        await insertTenant(tiedTenantId, "Tenant tied", `migration-tied-${suffix}`);
        await insertTenant(draftOnlyTenantId, "Tenant draft only", `migration-draft-${suffix}`);
        await insertForm(datedOlderFormId, datedTenantId, "PUBLISHED");
        await insertForm(datedNewestFormId, datedTenantId, "PUBLISHED");
        await insertForm(datedDraftFormId, datedTenantId, "DRAFT");
        await insertForm(tiedLowerFormId, tiedTenantId, "PUBLISHED");
        await insertForm(tiedWinnerFormId, tiedTenantId, "PUBLISHED");
        await insertForm(draftOnlyFormId, draftOnlyTenantId, "DRAFT");
        await insertVersion(datedOldVersionId, datedOlderFormId, 1, new Date("2026-01-01T00:00:00.000Z"));
        await insertVersion(datedNewestVersionId, datedNewestFormId, 1, new Date("2026-02-01T00:00:00.000Z"));
        await insertVersion(datedDraftVersionId, datedDraftFormId, 1, new Date("2026-03-01T00:00:00.000Z"));
        const tiedPublishedAt = new Date("2026-04-01T00:00:00.000Z");
        await insertVersion(tiedLowerVersionId, tiedLowerFormId, 1, tiedPublishedAt);
        await insertVersion(tiedWinnerVersionId, tiedWinnerFormId, 1, tiedPublishedAt);

        const tagId = randomUUID();
        const responseId = randomUUID();
        await transaction.$executeRawUnsafe(
          'INSERT INTO "NfcTag" ("id", "tenantId", "formId", "token") VALUES ($1::uuid, $2::uuid, $3::uuid, $4)',
          tagId,
          datedTenantId,
          datedOlderFormId,
          `migration-tag-${suffix}`,
        );
        await transaction.$executeRawUnsafe(
          'INSERT INTO "Response" ("id", "tenantId", "formId", "versionId", "tagId", "answers") VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::jsonb)',
          responseId,
          datedTenantId,
          datedOlderFormId,
          datedOldVersionId,
          tagId,
          JSON.stringify({ historical: true }),
        );

        await executeScript(migrationSql);

        const selectedTenants = await transaction.$queryRawUnsafe<Array<{ slug: string; activeFormId: string | null }>>(
          'SELECT "slug", "activeFormId" FROM "Tenant" ORDER BY "slug"',
        );
        assert.equal(selectedTenants.find(({ slug }) => slug === `migration-dated-${suffix}`)?.activeFormId, datedNewestFormId);
        assert.equal(selectedTenants.find(({ slug }) => slug === `migration-tied-${suffix}`)?.activeFormId, tiedWinnerFormId);
        assert.equal(selectedTenants.find(({ slug }) => slug === `migration-draft-${suffix}`)?.activeFormId, null);

        await transaction.$executeRawUnsafe(
          'UPDATE "NfcTag" SET "formId" = $1::uuid WHERE "id" = $2::uuid',
          datedNewestFormId,
          tagId,
        );
        const history = await transaction.$queryRawUnsafe<Array<{
          tenantId: string;
          formId: string;
          versionId: string;
          tagId: string | null;
        }>>(
          'SELECT "tenantId", "formId", "versionId", "tagId" FROM "Response" WHERE "id" = $1::uuid',
          responseId,
        );
        assert.deepEqual(history[0], {
          tenantId: datedTenantId,
          formId: datedOlderFormId,
          versionId: datedOldVersionId,
          tagId,
        });
      } finally {
        await transaction.$executeRawUnsafe("SET LOCAL search_path TO public");
        await transaction.$executeRawUnsafe(`DROP SCHEMA "${schemaName}" CASCADE`);
      }
    }, { timeout: 15_000 });
  });
});
