-- Payroll draft (docs/paie.md, lib/payroll): employees, their employment
-- contracts, the pay periods of a company (a month, with the values
-- @kledg/law takes as inputs: hourly SMIC, notified AT/MP rate, versement
-- mobilité rate, headcount) and the payslips computed for them, with the
-- snapshot of their lines. Additive: four new tables.
--
-- Row level security (docs/rls.md): four company tables, the kledg_rls_*
-- policies on "companyId".

-- CreateTable
CREATE TABLE "employees" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "jobTitle" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "employment_contracts" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'permanent',
    "executive" BOOLEAN NOT NULL DEFAULT false,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "monthlyGross" DECIMAL(15,2) NOT NULL,
    "workingTimeShare" DECIMAL(5,4) NOT NULL DEFAULT 1,
    "withholdingRateBp" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employment_contracts_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "payroll_periods" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "hourlySmic" DECIMAL(15,2) NOT NULL,
    "headcount" INTEGER NOT NULL DEFAULT 1,
    "elevenOrMore" BOOLEAN NOT NULL DEFAULT false,
    "accidentRateBp" INTEGER NOT NULL,
    "mobilityRateBp" INTEGER NOT NULL DEFAULT 0,
    "mobilityPopulation" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_periods_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "payslips" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "payrollPeriodId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "gross" DECIMAL(15,2) NOT NULL,
    "employeeContributions" DECIMAL(15,2) NOT NULL,
    "employerContributions" DECIMAL(15,2) NOT NULL,
    "taxable" DECIMAL(15,2) NOT NULL,
    "withholding" DECIMAL(15,2) NOT NULL,
    "netPay" DECIMAL(15,2) NOT NULL,
    "employerCost" DECIMAL(15,2) NOT NULL,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payslips_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "employees_companyId_idx" ON "employees"("companyId");
CREATE INDEX "employment_contracts_companyId_idx" ON "employment_contracts"("companyId");
CREATE INDEX "employment_contracts_employeeId_idx" ON "employment_contracts"("employeeId");
CREATE INDEX "payroll_periods_companyId_idx" ON "payroll_periods"("companyId");
CREATE UNIQUE INDEX "payroll_periods_companyId_month_key" ON "payroll_periods"("companyId", "month");
CREATE INDEX "payslips_companyId_idx" ON "payslips"("companyId");
CREATE INDEX "payslips_payrollPeriodId_idx" ON "payslips"("payrollPeriodId");
CREATE INDEX "payslips_employeeId_idx" ON "payslips"("employeeId");
CREATE INDEX "payslips_contractId_idx" ON "payslips"("contractId");
CREATE UNIQUE INDEX "payslips_payrollPeriodId_contractId_key" ON "payslips"("payrollPeriodId", "contractId");

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "employment_contracts" ADD CONSTRAINT "employment_contracts_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "employment_contracts" ADD CONSTRAINT "employment_contracts_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payroll_periods" ADD CONSTRAINT "payroll_periods_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_payrollPeriodId_fkey" FOREIGN KEY ("payrollPeriodId") REFERENCES "payroll_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "employment_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Invariants of every code path.
ALTER TABLE "employees" ADD CONSTRAINT "employees_names_check"
  CHECK (length("firstName") BETWEEN 1 AND 100 AND length("lastName") BETWEEN 1 AND 100 AND ("jobTitle" IS NULL OR length("jobTitle") BETWEEN 1 AND 120));
ALTER TABLE "employment_contracts" ADD CONSTRAINT "employment_contracts_values_check"
  CHECK (
    "kind" IN ('permanent', 'fixed_term')
    AND "monthlyGross" >= 0
    AND "workingTimeShare" > 0 AND "workingTimeShare" <= 1
    AND ("withholdingRateBp" IS NULL OR "withholdingRateBp" BETWEEN 0 AND 4300)
    AND ("endDate" IS NULL OR "endDate" >= "startDate")
  );
ALTER TABLE "payroll_periods" ADD CONSTRAINT "payroll_periods_values_check"
  CHECK (
    EXTRACT(DAY FROM "month") = 1
    AND "hourlySmic" > 0
    AND "headcount" >= 0
    AND "accidentRateBp" BETWEEN 0 AND 10000
    AND "mobilityRateBp" BETWEEN 0 AND 10000
    AND ("mobilityPopulation" IS NULL OR "mobilityPopulation" >= 0)
  );
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_amounts_check"
  CHECK (
    "gross" >= 0 AND "withholding" >= 0
    AND "employerCost" = "gross" + "employerContributions"
    AND "netPay" = "gross" - "employeeContributions" - "withholding"
  );

-- Row level security
ALTER TABLE "employees" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "employees" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "employees" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "employees" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "employees" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

ALTER TABLE "employment_contracts" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "employment_contracts" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "employment_contracts" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "employment_contracts" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "employment_contracts" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

ALTER TABLE "payroll_periods" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "payroll_periods" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "payroll_periods" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "payroll_periods" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "payroll_periods" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

ALTER TABLE "payslips" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "payslips" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "payslips" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "payslips" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "payslips" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
