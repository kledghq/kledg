-- Payroll (docs/paie.md): the compte AT/MP and the work-accident rate it notifies (CSS art. L242-5, D242-6-2), and the
-- work accidents declared to the CPAM (CSS art. L441-2).

ALTER TABLE "payroll_settings" ADD COLUMN "accidentAccountOpenedOn" DATE,
ADD COLUMN "notifiedAccidentRateBp" INTEGER,
ADD COLUMN "notifiedAccidentRateFrom" DATE;

ALTER TABLE "payroll_settings" ADD CONSTRAINT "payroll_settings_notified_accident_rate_check" CHECK ("notifiedAccidentRateBp" IS NULL OR ("notifiedAccidentRateBp" >= 0 AND "notifiedAccidentRateBp" <= 10000));

CREATE TABLE "work_accidents" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "occurredOn" DATE NOT NULL,
    "occurredTime" TEXT,
    "knownOn" DATE NOT NULL,
    "knownTime" TEXT,
    "commute" BOOLEAN NOT NULL DEFAULT false,
    "place" TEXT,
    "circumstances" TEXT,
    "declaredOn" DATE,
    "declarationRef" TEXT,
    "victimSheetGivenOn" DATE,
    "minorRegister" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_accidents_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "work_accidents_companyId_idx" ON "work_accidents"("companyId");
CREATE INDEX "work_accidents_contractId_idx" ON "work_accidents"("contractId");

ALTER TABLE "work_accidents" ADD CONSTRAINT "work_accidents_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "work_accidents" ADD CONSTRAINT "work_accidents_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "employment_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row level security (docs/rls.md): work_accidents is a company table.
ALTER TABLE "work_accidents" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "work_accidents" FOR SELECT USING ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "work_accidents" FOR INSERT WITH CHECK ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "work_accidents" FOR UPDATE USING ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "work_accidents" FOR DELETE USING ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
