-- The simple SASU, VAT instalments of the régime simplifié and vehicle taxes:
-- - vat_instalment_bases: what the user types once for the July and December
--   instalments of a year (CGI art. 287, 3): the tax of the previous exercice
--   (line 57 of its CA12) when that CA12 is not in Kledg, the credit of line
--   52 set against the instalments (line 02 of the 3514), an instalment the
--   company reduces or suspends;
-- - company_vehicles: a car of a director or an employee whose costs the
--   company bears by mileage allowances (holding 'reimbursed', CIBS art.
--   L. 421-95, 2°), with the claimant whose allowances give its kilometres
--   (art. L. 421-110) or the kilometres typed by year.
-- Additive (the holding check is widened). Row level security (docs/rls.md): one company table.

-- AlterTable
ALTER TABLE "company_vehicles" ADD COLUMN "claimantId" TEXT;
ALTER TABLE "company_vehicles" ADD COLUMN "reimbursedKm" JSONB NOT NULL DEFAULT '{}';

-- CreateIndex
CREATE INDEX "company_vehicles_claimantId_idx" ON "company_vehicles"("claimantId");

-- AddForeignKey
ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_claimantId_fkey" FOREIGN KEY ("claimantId") REFERENCES "expense_claimants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Invariants of every code path: a reimbursed car is not owned by the company (no asset), only it has a claimant.
-- kledg:allow-destructive the check of holding is replaced by a wider one (a third value), no row can fail it
ALTER TABLE "company_vehicles" DROP CONSTRAINT "company_vehicles_holding_check";
ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_holding_check" CHECK ("holding" IN ('owned', 'leased', 'reimbursed'));
ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_reimbursed_check" CHECK (("holding" = 'reimbursed' OR "claimantId" IS NULL) AND ("holding" <> 'reimbursed' OR "fixedAssetId" IS NULL));
ALTER TABLE "company_vehicles" ADD CONSTRAINT "company_vehicles_reimbursed_km_check" CHECK (jsonb_typeof("reimbursedKm") = 'object');

-- Line 57 of a CA12 recorded as filed: the base of the next year's instalments as Kledg computed it
ALTER TABLE "vat_return_filings" ADD COLUMN "instalmentBase" DECIMAL(15,2);

-- CreateTable
CREATE TABLE "vat_instalment_bases" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "previousVat" DECIMAL(15,2),
    "creditOnInstalments" DECIMAL(15,2),
    "julyAmount" DECIMAL(15,2),
    "decemberAmount" DECIMAL(15,2),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vat_instalment_bases_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vat_instalment_bases_companyId_year_key" ON "vat_instalment_bases"("companyId", "year");
CREATE INDEX "vat_instalment_bases_companyId_idx" ON "vat_instalment_bases"("companyId");

-- AddForeignKey
ALTER TABLE "vat_instalment_bases" ADD CONSTRAINT "vat_instalment_bases_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Invariants of every code path: amounts are never negative.
ALTER TABLE "vat_instalment_bases" ADD CONSTRAINT "vat_instalment_bases_amounts_check" CHECK (("previousVat" IS NULL OR "previousVat" >= 0) AND ("creditOnInstalments" IS NULL OR "creditOnInstalments" >= 0) AND ("julyAmount" IS NULL OR "julyAmount" >= 0) AND ("decemberAmount" IS NULL OR "decemberAmount" >= 0));

-- Row level security: company tables
ALTER TABLE "vat_instalment_bases" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "vat_instalment_bases" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "vat_instalment_bases" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "vat_instalment_bases" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "vat_instalment_bases" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
