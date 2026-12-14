-- DSN annule et remplace and event signalements (arrêt de travail, reprise, fin de contrat)
ALTER TABLE "dsn_files"
  ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'monthly',
  ADD COLUMN "declarationType" TEXT NOT NULL DEFAULT '01',
  ADD COLUMN "orderNumber" INTEGER,
  ADD COLUMN "createdOn" DATE,
  ADD COLUMN "test" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "replacesId" TEXT,
  ADD COLUMN "contractId" TEXT,
  ADD COLUMN "workStoppageId" TEXT;
CREATE INDEX "dsn_files_workStoppageId_idx" ON "dsn_files"("workStoppageId");
CREATE INDEX "dsn_files_contractId_idx" ON "dsn_files"("contractId");

ALTER TABLE "employment_contracts"
  ADD COLUMN "noticeType" TEXT,
  ADD COLUMN "noticeStartDate" DATE,
  ADD COLUMN "noticeEndDate" DATE,
  ADD COLUMN "endNotifiedOn" DATE,
  ADD COLUMN "lastPaidDay" DATE;

CREATE TABLE "work_stoppages" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "contractId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "lastWorkedDay" DATE NOT NULL,
  "expectedEndDate" DATE NOT NULL,
  "knownOn" DATE NOT NULL,
  "accidentDate" DATE,
  "subrogation" BOOLEAN NOT NULL DEFAULT false,
  "subrogationStartDate" DATE,
  "subrogationEndDate" DATE,
  "returnDate" DATE,
  "returnReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "work_stoppages_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "work_stoppages_companyId_idx" ON "work_stoppages"("companyId");
CREATE INDEX "work_stoppages_contractId_idx" ON "work_stoppages"("contractId");
ALTER TABLE "work_stoppages" ADD CONSTRAINT "work_stoppages_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "work_stoppages" ADD CONSTRAINT "work_stoppages_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "employment_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row level security (docs/rls.md): work_stoppages is a company table.
ALTER TABLE "work_stoppages" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "work_stoppages" FOR SELECT USING ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "work_stoppages" FOR INSERT WITH CHECK ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "work_stoppages" FOR UPDATE USING ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "work_stoppages" FOR DELETE USING ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
