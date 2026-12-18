-- Weekly model budgets per organization member (MEMBER_WEEKLY_BUDGETS). Only the server reads
-- and writes them, as the system.
CREATE TABLE "organization_weekly_budgets" (
    "organizationId" TEXT NOT NULL,
    "amountMicros" BIGINT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organization_weekly_budgets_pkey" PRIMARY KEY ("organizationId")
);

CREATE TABLE "member_weekly_budgets" (
    "memberId" TEXT NOT NULL,
    "amountMicros" BIGINT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "member_weekly_budgets_pkey" PRIMARY KEY ("memberId")
);

ALTER TABLE "organization_weekly_budgets" ADD CONSTRAINT "organization_weekly_budgets_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "member_weekly_budgets" ADD CONSTRAINT "member_weekly_budgets_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rakazo_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "organization_weekly_budgets", "member_weekly_budgets" TO rakazo_app;
  END IF;
END $$;

ALTER TABLE "organization_weekly_budgets" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "organization_weekly_budgets_system" ON "organization_weekly_budgets"
    USING ((SELECT app_rls_bypass()));

ALTER TABLE "member_weekly_budgets" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "member_weekly_budgets_system" ON "member_weekly_budgets"
    USING ((SELECT app_rls_bypass()));
