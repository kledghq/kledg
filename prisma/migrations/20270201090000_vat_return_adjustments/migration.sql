-- VAT returns (docs/declarations-tva.md, lib/vat-returns).
--
-- 1. vat_return_adjustments: what a return asks and the books do not hold,
--    typed by the user for a period: the energy excise credit (line X4,
--    imputed on line X5) and the excise due (line Z4), the taxes assimilées
--    (CA3 line 29, CA12 line 55), the payment group of CGI art. 1693 ter
--    (CA3 lines AA and AB) and the bases of the lines of cadre A the books
--    cannot tell (CA3 A5, B1, B3, E4 to E6, F1, F3 to F7, F9; CA12 01, 3B,
--    4B, 4D). One row per period of a company; a NULL amount is not answered.
--
-- 2. vat_return_filings: the annual return of a shifted exercice and the
--    start and end periods of the régime simplifié (CIBS art. D162-2) are now
--    prepared; their period keys are the ones of the deadline calendar,
--    "exercice-<closing>" and "periode-<start>-<end>".
--
-- Row level security (docs/rls.md): company table, the kledg_rls_* policies
-- on "companyId".

-- CreateTable
CREATE TABLE "vat_return_adjustments" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "form" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "exciseCredit" DECIMAL(15,2),
    "exciseDue" DECIMAL(15,2),
    "assimilatedTaxes" DECIMAL(15,2),
    "groupMember" BOOLEAN NOT NULL DEFAULT false,
    "baseLines" JSONB NOT NULL DEFAULT '{}',
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vat_return_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vat_return_adjustments_companyId_periodKey_key" ON "vat_return_adjustments"("companyId", "periodKey");

-- CreateIndex
CREATE INDEX "vat_return_adjustments_companyId_idx" ON "vat_return_adjustments"("companyId");

-- AddForeignKey
ALTER TABLE "vat_return_adjustments" ADD CONSTRAINT "vat_return_adjustments_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Invariants of every code path: a known form, amounts never negative, the
-- payment group on a CA3 only, the typed bases as one JSON object.
ALTER TABLE "vat_return_adjustments" ADD CONSTRAINT "vat_return_adjustments_form_check"
  CHECK ("form" IN ('CA3', 'CA12') AND ("form" = 'CA3' OR "groupMember" = false));
ALTER TABLE "vat_return_adjustments" ADD CONSTRAINT "vat_return_adjustments_amounts_check"
  CHECK (("exciseCredit" IS NULL OR "exciseCredit" >= 0) AND ("exciseDue" IS NULL OR "exciseDue" >= 0) AND ("assimilatedTaxes" IS NULL OR "assimilatedTaxes" >= 0));
ALTER TABLE "vat_return_adjustments" ADD CONSTRAINT "vat_return_adjustments_lines_check"
  CHECK (jsonb_typeof("baseLines") = 'object');

-- Row level security: company table
ALTER TABLE "vat_return_adjustments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "vat_return_adjustments" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "vat_return_adjustments" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "vat_return_adjustments" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "vat_return_adjustments" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- The period keys of the CA12 of a shifted exercice (CIBS art. D162-2)
ALTER TABLE "vat_return_filings" DROP CONSTRAINT "vat_return_filings_form_check";
ALTER TABLE "vat_return_filings" ADD CONSTRAINT "vat_return_filings_form_check"
  CHECK (("form" = 'CA3' AND "periodKey" ~ '^[0-9]{4}-(0[1-9]|1[0-2]|T[1-4])$')
    OR ("form" = 'CA12' AND "periodKey" ~ '^([0-9]{4}|exercice-[0-9]{4}-[0-9]{2}-[0-9]{2}|periode-[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{4}-[0-9]{2}-[0-9]{2})$'));
