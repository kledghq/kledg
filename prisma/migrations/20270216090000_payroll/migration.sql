-- Payroll (docs/paie.md, lib/payroll): employees with the identity the DSN
-- declares, their employment contracts, the payroll settings of a company
-- (DSN contact and organisms, previous headcounts), the pay periods (a
-- month, open or closed, computed or imported from a DSN), the variable pay
-- elements of a contract for a month, the payslips with the snapshot of
-- their lines, and the DSN files imported or generated. Additive: seven
-- new tables.
--
-- Row level security (docs/rls.md): seven company tables, the kledg_rls_*
-- policies on "companyId".

-- CreateTable
CREATE TABLE "employees" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "usageName" TEXT,
    "jobTitle" TEXT,
    "employeeNumber" TEXT,
    "nir" TEXT,
    "birthDate" DATE,
    "birthPlace" TEXT,
    "birthDepartment" TEXT,
    "birthCountry" TEXT,
    "addressLine" TEXT,
    "postalCode" TEXT,
    "city" TEXT,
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
    "contractNumber" TEXT,
    "conventionalStatus" TEXT,
    "pcsEse" TEXT,
    "idcc" TEXT,
    "endReason" TEXT,
    "fixedTermReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employment_contracts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payroll_settings" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "establishmentId" TEXT,
    "contactName" TEXT,
    "contactEmail" TEXT,
    "contactPhone" TEXT,
    "urssafId" TEXT,
    "pensionId" TEXT,
    "paymentIban" TEXT,
    "accidentRiskCode" TEXT,
    "previousHeadcounts" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_settings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payroll_periods" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'kledg',
    "status" TEXT NOT NULL DEFAULT 'open',
    "closedAt" TIMESTAMP(3),
    "headcount" INTEGER NOT NULL DEFAULT 1,
    "accidentRateBp" INTEGER,
    "mobilityRateBp" INTEGER NOT NULL DEFAULT 0,
    "mobilityPopulation" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payroll_periods_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pay_elements" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "absenceHours" DECIMAL(7,2) NOT NULL DEFAULT 0,
    "absenceDays" INTEGER NOT NULL DEFAULT 0,
    "weeklyOvertime" JSONB NOT NULL DEFAULT '[]',
    "bonus" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "benefitInKind" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "advance" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "leaveDaysTaken" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "endIndemnityOwed" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pay_elements_pkey" PRIMARY KEY ("id")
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
    "benefitsInKind" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "advance" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "netPay" DECIMAL(15,2) NOT NULL,
    "employerCost" DECIMAL(15,2) NOT NULL,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payslips_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "dsn_files" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "direction" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dsn_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "employees_companyId_idx" ON "employees"("companyId");
CREATE UNIQUE INDEX "employees_companyId_nir_key" ON "employees"("companyId", "nir");
CREATE INDEX "employment_contracts_companyId_idx" ON "employment_contracts"("companyId");
CREATE INDEX "employment_contracts_employeeId_idx" ON "employment_contracts"("employeeId");
CREATE UNIQUE INDEX "payroll_settings_companyId_key" ON "payroll_settings"("companyId");
CREATE INDEX "payroll_settings_establishmentId_idx" ON "payroll_settings"("establishmentId");
CREATE INDEX "payroll_periods_companyId_idx" ON "payroll_periods"("companyId");
CREATE UNIQUE INDEX "payroll_periods_companyId_month_key" ON "payroll_periods"("companyId", "month");
CREATE INDEX "pay_elements_companyId_idx" ON "pay_elements"("companyId");
CREATE UNIQUE INDEX "pay_elements_contractId_month_key" ON "pay_elements"("contractId", "month");
CREATE INDEX "payslips_companyId_idx" ON "payslips"("companyId");
CREATE INDEX "payslips_payrollPeriodId_idx" ON "payslips"("payrollPeriodId");
CREATE INDEX "payslips_employeeId_idx" ON "payslips"("employeeId");
CREATE INDEX "payslips_contractId_idx" ON "payslips"("contractId");
CREATE UNIQUE INDEX "payslips_payrollPeriodId_contractId_key" ON "payslips"("payrollPeriodId", "contractId");
CREATE INDEX "dsn_files_companyId_idx" ON "dsn_files"("companyId");

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "employment_contracts" ADD CONSTRAINT "employment_contracts_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "employment_contracts" ADD CONSTRAINT "employment_contracts_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payroll_settings" ADD CONSTRAINT "payroll_settings_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payroll_settings" ADD CONSTRAINT "payroll_settings_establishmentId_fkey" FOREIGN KEY ("establishmentId") REFERENCES "establishments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payroll_periods" ADD CONSTRAINT "payroll_periods_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pay_elements" ADD CONSTRAINT "pay_elements_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "pay_elements" ADD CONSTRAINT "pay_elements_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "employment_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_payrollPeriodId_fkey" FOREIGN KEY ("payrollPeriodId") REFERENCES "payroll_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "employment_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "dsn_files" ADD CONSTRAINT "dsn_files_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Invariants of every code path.
ALTER TABLE "employees" ADD CONSTRAINT "employees_values_check"
  CHECK (
    length("firstName") BETWEEN 1 AND 100 AND length("lastName") BETWEEN 1 AND 100
    AND ("usageName" IS NULL OR length("usageName") BETWEEN 1 AND 100)
    AND ("jobTitle" IS NULL OR length("jobTitle") BETWEEN 1 AND 120)
    AND ("employeeNumber" IS NULL OR length("employeeNumber") BETWEEN 1 AND 30)
    AND ("nir" IS NULL OR "nir" ~ '^[12378][0-9]{4}(2A|2B|[0-9]{2})[0-9]{6}$')
    AND ("birthDepartment" IS NULL OR "birthDepartment" ~ '^([0-9]{2,3}|2A|2B)$')
    AND ("birthCountry" IS NULL OR "birthCountry" ~ '^[A-Z]{2}$')
    AND ("birthPlace" IS NULL OR length("birthPlace") BETWEEN 1 AND 60)
    AND ("addressLine" IS NULL OR length("addressLine") BETWEEN 1 AND 120)
    AND ("postalCode" IS NULL OR length("postalCode") BETWEEN 1 AND 10)
    AND ("city" IS NULL OR length("city") BETWEEN 1 AND 60)
  );
ALTER TABLE "employment_contracts" ADD CONSTRAINT "employment_contracts_values_check"
  CHECK (
    "kind" IN ('permanent', 'fixed_term', 'corporate_officer')
    AND "monthlyGross" >= 0
    AND "workingTimeShare" > 0 AND "workingTimeShare" <= 1
    AND ("withholdingRateBp" IS NULL OR "withholdingRateBp" BETWEEN 0 AND 4300)
    AND ("endDate" IS NULL OR "endDate" >= "startDate")
    AND ("contractNumber" IS NULL OR length("contractNumber") BETWEEN 1 AND 20)
    AND ("conventionalStatus" IS NULL OR "conventionalStatus" ~ '^[0-9]{2}$')
    AND ("pcsEse" IS NULL OR "pcsEse" ~ '^[0-9]{3}[a-z]$')
    AND ("idcc" IS NULL OR "idcc" ~ '^[0-9A-Z]{4}$')
    AND ("endReason" IS NULL OR "endReason" ~ '^[0-9]{3}$')
    AND ("fixedTermReason" IS NULL OR "fixedTermReason" ~ '^[0-9]{2}$')
  );
ALTER TABLE "payroll_settings" ADD CONSTRAINT "payroll_settings_values_check"
  CHECK (
    ("urssafId" IS NULL OR "urssafId" ~ '^[0-9]{14}$')
    AND ("pensionId" IS NULL OR "pensionId" ~ '^[0-9]{14}$')
    AND ("paymentIban" IS NULL OR "paymentIban" ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$')
    AND ("accidentRiskCode" IS NULL OR "accidentRiskCode" ~ '^[0-9A-Z]{5,6}$')
    AND ("contactName" IS NULL OR length("contactName") BETWEEN 1 AND 80)
    AND ("contactEmail" IS NULL OR length("contactEmail") BETWEEN 3 AND 100)
    AND ("contactPhone" IS NULL OR length("contactPhone") BETWEEN 1 AND 20)
    AND cardinality("previousHeadcounts") <= 5
  );
ALTER TABLE "payroll_periods" ADD CONSTRAINT "payroll_periods_values_check"
  CHECK (
    EXTRACT(DAY FROM "month") = 1
    AND "source" IN ('kledg', 'dsn')
    AND "status" IN ('open', 'closed')
    AND (("status" = 'closed') = ("closedAt" IS NOT NULL))
    AND ("source" = 'dsn' OR "accidentRateBp" IS NOT NULL)
    AND ("source" = 'kledg' OR "status" = 'closed')
    AND "headcount" >= 0
    AND ("accidentRateBp" IS NULL OR "accidentRateBp" BETWEEN 0 AND 10000)
    AND "mobilityRateBp" BETWEEN 0 AND 10000
    AND ("mobilityPopulation" IS NULL OR "mobilityPopulation" >= 0)
  );
ALTER TABLE "pay_elements" ADD CONSTRAINT "pay_elements_values_check"
  CHECK (
    EXTRACT(DAY FROM "month") = 1
    AND "absenceHours" >= 0 AND "absenceDays" BETWEEN 0 AND 31
    AND jsonb_typeof("weeklyOvertime") = 'array'
    AND "bonus" >= 0 AND "benefitInKind" >= 0 AND "advance" >= 0
    AND "leaveDaysTaken" BETWEEN 0 AND 31
  );
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_amounts_check"
  CHECK (
    "gross" >= 0 AND "withholding" >= 0 AND "benefitsInKind" >= 0 AND "advance" >= 0
    AND "employerCost" = "gross" + "employerContributions"
    AND "netPay" = "gross" - "employeeContributions" - "withholding" - "benefitsInKind" - "advance"
  );
ALTER TABLE "dsn_files" ADD CONSTRAINT "dsn_files_values_check"
  CHECK (
    EXTRACT(DAY FROM "month") = 1
    AND "direction" IN ('import', 'export')
    AND length("fileName") BETWEEN 1 AND 200
    AND length("content") <= 5000000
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
ALTER TABLE "payroll_settings" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "payroll_settings" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "payroll_settings" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "payroll_settings" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "payroll_settings" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
ALTER TABLE "payroll_periods" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "payroll_periods" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "payroll_periods" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "payroll_periods" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "payroll_periods" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
ALTER TABLE "pay_elements" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "pay_elements" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "pay_elements" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "pay_elements" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "pay_elements" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
ALTER TABLE "payslips" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "payslips" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "payslips" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "payslips" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "payslips" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
ALTER TABLE "dsn_files" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "dsn_files" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "dsn_files" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "dsn_files" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "dsn_files" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
