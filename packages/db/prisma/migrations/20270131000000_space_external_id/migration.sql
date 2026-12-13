ALTER TABLE "spaces" ADD COLUMN "externalId" TEXT;

CREATE UNIQUE INDEX "spaces_organizationId_externalId_key"
  ON "spaces" ("organizationId", lower("externalId")) WHERE "externalId" IS NOT NULL;
