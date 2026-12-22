ALTER TABLE "AuthSession"
ADD COLUMN "activeTenantId" UUID;

CREATE INDEX "AuthSession_activeTenantId_idx"
ON "AuthSession"("activeTenantId");

ALTER TABLE "AuthSession"
ADD CONSTRAINT "AuthSession_activeTenantId_fkey"
FOREIGN KEY ("activeTenantId") REFERENCES "Tenant"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
