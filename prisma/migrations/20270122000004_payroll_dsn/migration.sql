-- Payroll and DSN.
--
-- The unreleased migrations of this area, squashed before the release
-- (no database outside development ran them), in their original order. They
-- replace:
--   20270217090000_payroll
--   20270224090000_payroll_payslip_model
--   20270306090000_payroll_dsn_exported
--   20270307090000_payroll_dsn_gaps
--   20270308090000_payroll_dsn_events
--   20270316090000_payroll_at_rate_benefits
--   20270325090000_international_obligations
--   20270326090000_equity_gains_rls
--   20270327090000_payroll_annual_facts
--   20270328090000_payslip_obligations
--   20270401090000_payroll_payment_and_end_of_contract
--   20270405090000_pay_elements_termination_facts
--   20270407093000_employee_salary_payment_requests
--   20270408090000_collective_agreement

-- ===== Payroll =====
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

-- ===== Payslip model =====
-- Payslip of the arrêté du 25 février 2016: the payment date of the month,
-- and the death cover of cadres as a choice for a corporate officer.
ALTER TABLE "employment_contracts" ADD COLUMN "officerDeathCover" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "payroll_periods" ADD COLUMN "paymentDate" DATE;

-- ===== DSN export =====
-- When the DSN of a payroll month was last exported (not a test file); a month closes only once it is set.
ALTER TABLE "payroll_periods" ADD COLUMN "dsnExportedAt" TIMESTAMP(3);

-- ===== DSN gaps =====
-- Versement mobilité, PAS rate identifier and death cover in the DSN (docs/paie.md).
ALTER TABLE "payroll_settings" ADD COLUMN "establishmentInseeCode" TEXT,
ADD COLUMN "deathCoverContractRef" TEXT,
ADD COLUMN "deathCoverInsurerCode" TEXT,
ADD COLUMN "deathCoverDelegateCode" TEXT;

ALTER TABLE "employment_contracts" ADD COLUMN "withholdingRateId" TEXT;

-- ===== DSN events =====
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

-- ===== AT/MP rate and benefits in kind =====
-- Payroll (docs/paie.md): the compte AT/MP and the work-accident rate it notifies (CSS art. L242-5, D242-6-2), and the
-- benefits in kind valued under the arrêté du 25 février 2025 (meals of the month, housing, vehicle and NTIC of the
-- contract, the yearly revaluation rates of art. 8).

ALTER TABLE "payroll_settings" ADD COLUMN "accidentAccountOpenedOn" DATE,
ADD COLUMN "notifiedAccidentRateBp" INTEGER,
ADD COLUMN "notifiedAccidentRateFrom" DATE,
ADD COLUMN "benefitRevaluationRatesBp" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

ALTER TABLE "payroll_settings" ADD CONSTRAINT "payroll_settings_notified_accident_rate_check" CHECK ("notifiedAccidentRateBp" IS NULL OR ("notifiedAccidentRateBp" >= 0 AND "notifiedAccidentRateBp" <= 10000));

ALTER TABLE "pay_elements" ADD COLUMN "meals" JSONB;

ALTER TABLE "employment_contracts" ADD COLUMN "benefits" JSONB;

-- ===== Employees abroad and equity gains =====
-- The tax domicile of an employee outside France: the withholding of CGI art. 182 A instead of the prélèvement à la source
ALTER TABLE "employees" ADD COLUMN "taxCountry" TEXT;
ALTER TABLE "employees" ADD CONSTRAINT "employees_tax_country_check" CHECK ("taxCountry" IS NULL OR "taxCountry" ~ '^[A-Z]{2}$');

-- Exercises of stock options and BSPCE, final acquisitions of free shares (CGI art. 182 A ter; ann. III art. 38 septdecies, 41 V bis)
CREATE TABLE "equity_gains" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "employeeId" TEXT,
    "beneficiaryName" TEXT NOT NULL,
    "plan" TEXT NOT NULL,
    "grantedOn" DATE,
    "acquiredOn" DATE NOT NULL,
    "soldOn" DATE,
    "gain" DECIMAL(15,2),
    "nonResident" BOOLEAN NOT NULL DEFAULT false,
    "threeYearsInCompany" BOOLEAN NOT NULL DEFAULT true,
    "inDsn" BOOLEAN NOT NULL DEFAULT true,
    "accountKeptElsewhere" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "equity_gains_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "equity_gains_plan_check" CHECK ("plan" IN ('stock_options', 'free_shares', 'bspce')),
    CONSTRAINT "equity_gains_gain_check" CHECK ("gain" IS NULL OR "gain" >= 0),
    CONSTRAINT "equity_gains_sale_check" CHECK ("soldOn" IS NULL OR "soldOn" >= "acquiredOn")
);

CREATE INDEX "equity_gains_companyId_idx" ON "equity_gains"("companyId");
CREATE INDEX "equity_gains_employeeId_idx" ON "equity_gains"("employeeId");

ALTER TABLE "equity_gains" ADD CONSTRAINT "equity_gains_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "equity_gains" ADD CONSTRAINT "equity_gains_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ===== Row level security of equity_gains =====
-- Row level security of equity_gains: a company table, scoped by its
-- companyId like the others (docs/rls.md).

ALTER TABLE "equity_gains" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "equity_gains" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "equity_gains" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "equity_gains" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "equity_gains" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- ===== Annual payroll facts =====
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

-- ===== Payslip obligations =====
-- Obligations that act on the payslip or the employment contract (docs/paie.md): the waiver of the collective health
-- cover on the employee, the health cover of the company, the transport passes, the end-of-contract indemnity, the
-- intéressement and participation, the daily allowances of a work stoppage, the certificate of a work stoppage, and
-- the facts of the employer contribution on stock options and free shares, and the sums a payslip pays outside the gross.

ALTER TABLE "employees" ADD COLUMN "healthCoverWaiver" TEXT;
ALTER TABLE "employees" ADD COLUMN "healthCoverWaiverProof" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "employees" ADD COLUMN "healthCoverWaiverInAct" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "employees" ADD COLUMN "healthCoverWaiverUntil" DATE;

ALTER TABLE "pay_elements" ADD COLUMN "transportPassCost" DECIMAL(15,2) NOT NULL DEFAULT 0;
ALTER TABLE "pay_elements" ADD COLUMN "terminationIndemnity" DECIMAL(15,2) NOT NULL DEFAULT 0;
ALTER TABLE "pay_elements" ADD COLUMN "terminationNonTaxable" DECIMAL(15,2) NOT NULL DEFAULT 0;
ALTER TABLE "pay_elements" ADD COLUMN "terminationKind" TEXT;
ALTER TABLE "pay_elements" ADD COLUMN "incentiveBonus" DECIMAL(15,2) NOT NULL DEFAULT 0;
ALTER TABLE "pay_elements" ADD COLUMN "profitSharing" DECIMAL(15,2) NOT NULL DEFAULT 0;
ALTER TABLE "pay_elements" ADD COLUMN "sickAllowances" DECIMAL(15,2) NOT NULL DEFAULT 0;

ALTER TABLE "payroll_settings" ADD COLUMN "healthCoverMonthly" DECIMAL(15,2);
ALTER TABLE "payroll_settings" ADD COLUMN "healthCoverEmployer" DECIMAL(15,2);
ALTER TABLE "payroll_settings" ADD COLUMN "healthCoverAct" TEXT;

ALTER TABLE "work_stoppages" ADD COLUMN "certifiedWithin48Hours" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "equity_gains" ADD COLUMN "optionsBase" TEXT;
ALTER TABLE "equity_gains" ADD COLUMN "contributionValue" DECIMAL(15,2);
ALTER TABLE "equity_gains" ADD COLUMN "noDividendSinceCreation" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "equity_gains" ADD COLUMN "companySize" TEXT;
ALTER TABLE "equity_gains" ADD COLUMN "deMinimisRespected" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "equity_gains" ADD COLUMN "gainTaxedAsSalary" BOOLEAN NOT NULL DEFAULT false;

-- The sums a payslip pays outside the gross: in its net pay and its employer cost.
ALTER TABLE "payslips" ADD COLUMN "exempt" DECIMAL(15,2) NOT NULL DEFAULT 0;
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_amounts_check"
  CHECK (
    "gross" >= 0 AND "withholding" >= 0 AND "benefitsInKind" >= 0 AND "advance" >= 0 AND "exempt" >= 0
    AND "employerCost" = "gross" + "employerContributions" + "exempt"
    AND "netPay" = "gross" - "employeeContributions" - "withholding" - "benefitsInKind" - "advance" + "exempt"
  );

ALTER TABLE "pay_elements" ADD CONSTRAINT "pay_elements_obligations_check"
  CHECK (
    "transportPassCost" >= 0 AND "terminationIndemnity" >= 0 AND "incentiveBonus" >= 0 AND "profitSharing" >= 0 AND "sickAllowances" >= 0
    AND "terminationNonTaxable" BETWEEN 0 AND "terminationIndemnity"
    AND ("terminationKind" IS NULL OR "terminationKind" IN ('agreed_termination', 'forced_retirement', 'dismissal'))
  );

-- ===== Payment method and end of contract =====
-- Payroll (lib/payroll): how the pay of a month is paid and what the end of a
-- contract needs on its last payslip.
--
-- payroll_periods."paymentMethod": transfer (virement), cheque (chèque barré)
-- or cash (espèces) for the net pay of the month (C. trav. art. L3241-1;
-- cash only up to the monthly amount of D3241-1). Checked on the payroll page
-- (lib/payroll/salary-payment.ts).
--
-- pay_elements."leaveDaysOwed": days of paid leave earned and not taken at
-- the end of the contract, paid as the indemnité compensatrice (C. trav. art.
-- L3141-28, paidLeaveIndemnity of @kledg/law); null: none.
-- The reason of the end (licenciement, faute grave, rupture conventionnelle)
-- is the DSN code already held on the contract (employment_contracts.
-- "endReason", S21.G00.62.002): it decides the legal dismissal indemnity.
--
-- Additive, with defaults that keep the behaviour of every row (paid by
-- transfer, no leave owed). Both tables already have row
-- level security.

ALTER TABLE "payroll_periods" ADD COLUMN "paymentMethod" TEXT NOT NULL DEFAULT 'transfer';
ALTER TABLE "pay_elements" ADD COLUMN "leaveDaysOwed" DECIMAL(5,2);

-- ===== Termination facts =====
-- Payroll: the facts of an indemnity of rupture @kledg/law needs for its part not taxable (CGI art. 80 duodecies)
-- and its CSG base (CSS art. L136-1-1, III, 5°): the conventional indemnity when above the legal one, and on a
-- rupture conventionnelle whether the employee may claim a pension. "terminationNonTaxable" stays (no longer read).
ALTER TABLE "pay_elements" ADD COLUMN "terminationConventional" DECIMAL(15,2) NOT NULL DEFAULT 0;
ALTER TABLE "pay_elements" ADD COLUMN "terminationPensionEntitled" BOOLEAN NOT NULL DEFAULT false;

-- ===== Salary payment requests =====
-- Payment of the salary (lib/payroll/salary-payment.ts): whether the
-- employee asked to be paid in cash (C. trav. art. L3241-1, alinéa 3;
-- décret n° 85-1073, art. 2) and for the advance of the fortnight (L3242-1,
-- alinéa 3), so the payment checks pass them to @kledg/law. Additive: two
-- booleans, false meaning no request.

-- AlterTable
ALTER TABLE "employees" ADD COLUMN "cashPaymentRequested" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "employees" ADD COLUMN "fortnightAdvanceRequested" BOOLEAN NOT NULL DEFAULT false;

-- ===== Collective agreement =====
-- Collective agreement of the main activity (C. trav. art. L2261-2,
-- lib/payroll/collective-agreement.ts): its IDCC on the payroll settings, the
-- default of the contracts that name none, and the classification of each
-- contract in the agreement's grid with, for IDCC 1486, the working-time
-- arrangement, so the payslip checks the minimum wages through @kledg/law.
-- Additive: nullable columns and a boolean false by default, on tables that
-- already have row level security.

-- AlterTable
ALTER TABLE "payroll_settings" ADD COLUMN "idcc" TEXT;

-- AlterTable
ALTER TABLE "employment_contracts" ADD COLUMN "agreementCategory" TEXT;
ALTER TABLE "employment_contracts" ADD COLUMN "agreementCoefficient" INTEGER;
ALTER TABLE "employment_contracts" ADD COLUMN "agreementLevel" INTEGER;
ALTER TABLE "employment_contracts" ADD COLUMN "agreementEchelon" INTEGER;
ALTER TABLE "employment_contracts" ADD COLUMN "agreementWelcomePeriod" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "employment_contracts" ADD COLUMN "workingTimeArrangement" TEXT;
