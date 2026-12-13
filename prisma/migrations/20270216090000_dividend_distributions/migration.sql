-- Dividends of a company at the IS (lib/dividends, docs/dividendes.md):
-- the distributions voted at the approval of the accounts, with the share
-- of each associé, and their payments with what was withheld on each
-- (prélèvement forfaitaire non libératoire of CGI art. 117 quater,
-- prélèvements sociaux of CSS art. L136-7, retenue à la source of CGI art.
-- 119 bis, 2). The 2777-SD of each month, the IFU of each year and the nine
-- months of C. com. L232-13 are read from them.
--
-- Row level security (docs/rls.md): two company tables, the kledg_rls_*
-- policies on "companyId".

-- CreateTable
CREATE TABLE "dividend_distributions" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "decidedOn" TIMESTAMP(3) NOT NULL,
    "beneficiaries" JSONB NOT NULL DEFAULT '[]',
    "totalAmount" DECIMAL(15,2) NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dividend_distributions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dividend_payments" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "distributionId" TEXT NOT NULL,
    "beneficiaryId" TEXT NOT NULL,
    "paidOn" TIMESTAMP(3) NOT NULL,
    "regime" TEXT NOT NULL,
    "incomeTaxRateBp" INTEGER NOT NULL,
    "gross" DECIMAL(15,2) NOT NULL,
    "incomeTax" DECIMAL(15,2) NOT NULL,
    "csg" DECIMAL(15,2) NOT NULL,
    "crds" DECIMAL(15,2) NOT NULL,
    "solidarity" DECIMAL(15,2) NOT NULL,
    "net" DECIMAL(15,2) NOT NULL,
    "reference" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dividend_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "dividend_distributions_companyId_idx" ON "dividend_distributions"("companyId");

-- CreateIndex
CREATE INDEX "dividend_distributions_fiscalYearId_companyId_idx" ON "dividend_distributions"("fiscalYearId", "companyId");

-- CreateIndex
CREATE INDEX "dividend_payments_companyId_paidOn_idx" ON "dividend_payments"("companyId", "paidOn");

-- CreateIndex
CREATE INDEX "dividend_payments_distributionId_idx" ON "dividend_payments"("distributionId");

-- CreateIndex
CREATE UNIQUE INDEX "dividend_payments_companyId_reference_key" ON "dividend_payments"("companyId", "reference");

-- AddForeignKey
ALTER TABLE "dividend_distributions" ADD CONSTRAINT "dividend_distributions_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dividend_distributions" ADD CONSTRAINT "dividend_distributions_fiscalYearId_companyId_fkey" FOREIGN KEY ("fiscalYearId", "companyId") REFERENCES "fiscal_years"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dividend_payments" ADD CONSTRAINT "dividend_payments_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dividend_payments" ADD CONSTRAINT "dividend_payments_distributionId_fkey" FOREIGN KEY ("distributionId") REFERENCES "dividend_distributions"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Invariants of every code path.
ALTER TABLE "dividend_distributions" ADD CONSTRAINT "dividend_distributions_beneficiaries_check" CHECK (jsonb_typeof("beneficiaries") = 'array');
ALTER TABLE "dividend_distributions" ADD CONSTRAINT "dividend_distributions_total_check" CHECK ("totalAmount" > 0);
ALTER TABLE "dividend_payments" ADD CONSTRAINT "dividend_payments_regime_check"
  CHECK ("regime" IN ('pfnl', 'pfnl-dispensed', 'non-resident', 'non-resident-exempt', 'none'));
-- What is withheld and paid adds up to the gross amount, none negative.
ALTER TABLE "dividend_payments" ADD CONSTRAINT "dividend_payments_amounts_check"
  CHECK ("gross" > 0 AND "incomeTax" >= 0 AND "csg" >= 0 AND "crds" >= 0 AND "solidarity" >= 0 AND "net" >= 0
    AND "gross" = "incomeTax" + "csg" + "crds" + "solidarity" + "net");
ALTER TABLE "dividend_payments" ADD CONSTRAINT "dividend_payments_rate_check" CHECK ("incomeTaxRateBp" BETWEEN 0 AND 10000);

-- Row level security: company tables
ALTER TABLE "dividend_distributions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "dividend_distributions" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "dividend_distributions" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "dividend_distributions" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "dividend_distributions" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

ALTER TABLE "dividend_payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "dividend_payments" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "dividend_payments" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "dividend_payments" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "dividend_payments" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

