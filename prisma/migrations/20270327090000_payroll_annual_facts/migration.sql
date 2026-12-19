-- Facts of a calendar year for the yearly and headcount-threshold payroll obligations (lib/payroll/annual): OETH,
-- participation, value sharing, PEEC, CSA, tax on foreign workers, C2P, BTP paid leave fund, apprenticeship contracts.
CREATE TABLE "payroll_annual_facts" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "facts" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_annual_facts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payroll_annual_facts_year_check" CHECK ("year" BETWEEN 2000 AND 2100)
);

CREATE UNIQUE INDEX "payroll_annual_facts_companyId_year_key" ON "payroll_annual_facts"("companyId", "year");

ALTER TABLE "payroll_annual_facts" ADD CONSTRAINT "payroll_annual_facts_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row level security: a company table, scoped by its companyId like the others (docs/rls.md).
ALTER TABLE "payroll_annual_facts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "payroll_annual_facts" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "payroll_annual_facts" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "payroll_annual_facts" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "payroll_annual_facts" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
