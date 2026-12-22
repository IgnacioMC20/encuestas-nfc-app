ALTER TABLE "Tenant"
ADD COLUMN "activeFormId" UUID;

WITH "latestPublished" AS (
    SELECT DISTINCT ON (form."tenantId")
        form."tenantId",
        form."id" AS "formId"
    FROM "Form" AS form
    INNER JOIN "FormVersion" AS version
        ON version."formId" = form."id"
    WHERE form."status" = 'PUBLISHED'
    ORDER BY form."tenantId", version."publishedAt" DESC, version."id" DESC
)
UPDATE "Tenant" AS tenant
SET "activeFormId" = latest."formId"
FROM "latestPublished" AS latest
WHERE tenant."id" = latest."tenantId";

CREATE UNIQUE INDEX "NfcTag_tenantId_id_key" ON "NfcTag"("tenantId", "id");

ALTER TABLE "Response"
DROP CONSTRAINT "Response_tenantId_formId_tagId_fkey";

ALTER TABLE "Response"
ADD CONSTRAINT "Response_tenantId_tagId_fkey"
FOREIGN KEY ("tenantId", "tagId") REFERENCES "NfcTag"("tenantId", "id")
ON DELETE RESTRICT ON UPDATE CASCADE;

DROP INDEX "NfcTag_tenantId_formId_id_key";

ALTER TABLE "Tenant"
ADD CONSTRAINT "Tenant_id_activeFormId_fkey"
FOREIGN KEY ("id", "activeFormId") REFERENCES "Form"("tenantId", "id")
ON DELETE RESTRICT ON UPDATE CASCADE;
