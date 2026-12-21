-- VAT.
--
-- The unreleased migrations of this area, squashed before the release
-- (no database outside development ran them), in their original order. They
-- replace:
--   20270123090000_vat_refund_ca12
--   20270201090000_vat_return_adjustments
--   20270305090000_vat_instalments_reimbursed_vehicles
--   20270315090000_sasu_tax_states
--   20270317090000_vat_instalment_estimate
--   20270320090000_company_vat_activity_end
--   20270321090000_company_cessation_kind
--   20270324090000_eu_goods_movements
--   20270403090000_vat_stock_regularisations

-- ===== Refund of a CA12 credit =====
-- Refund of a VAT credit requested with the annual return of the régime
-- simplifié (3517-S-SD, cadre VII: line 50, the rest carried on line 51;
-- CGI ann. II art. 242-0 C, I, 2). The refund column was limited to the CA3
-- (line 26, form 3519): it now also holds line 50 of a CA12. Still never
-- negative and only without an amount due.
ALTER TABLE "vat_return_filings" DROP CONSTRAINT "vat_return_filings_refund_check";
ALTER TABLE "vat_return_filings" ADD CONSTRAINT "vat_return_filings_refund_check"
  CHECK ("refundAmount" >= 0 AND ("refundAmount" = 0 OR "amountDue" = 0));

-- ===== VAT return adjustments =====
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

-- ===== VAT instalments =====
-- VAT instalments of the régime simplifié: vat_instalment_bases holds what the
-- user types once for the July and December instalments of a year (CGI art.
-- 287, 3): the tax of the previous exercice (line 57 of its CA12) when that
-- CA12 is not in Kledg, the credit of line 52 set against the instalments
-- (line 02 of the 3514), an instalment the company reduces or suspends.
-- Additive. Row level security (docs/rls.md): one company table.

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

-- ===== Déclaration d'existence =====
-- Déclaration d'existence (CGI art. 286, I, 1°): day of the first taxable operation
ALTER TABLE "companies" ADD COLUMN "vatActivityStartedOn" DATE;

-- ===== Estimated VAT of the year =====
-- 3514-SD, line 04 (notice, point D): the VAT the company estimates for the year, to suspend its instalments
ALTER TABLE "vat_instalment_bases" ADD COLUMN "estimatedYearVat" DECIMAL(15,2);

-- ===== End of the taxable operations =====
-- Day the taxable operations of the company ceased (CGI art. 287, 4: last VAT return)
ALTER TABLE "companies" ADD COLUMN "vatActivityEndedOn" DATE;

-- ===== Cessation kind =====
-- How the activity of the company ended on vatActivityEndedOn, for the deadlines of CGI art. 201, 1 (return of the profit
-- within sixty days): sale of the fonds de commerce (from its publication), other sale (from the taking over) or closure
ALTER TABLE "companies" ADD COLUMN "cessationKind" TEXT;
ALTER TABLE "companies" ADD COLUMN "cessationPublishedOn" DATE;
ALTER TABLE "companies" ADD CONSTRAINT "companies_cessation_kind_check" CHECK ("cessationKind" IS NULL OR "cessationKind" IN ('business-sale', 'other-sale', 'closure'));

-- ===== Movements of goods with another member state =====
-- Movements of the company's own goods with another member state that are not sales: the register of CGI art. 286 quater
-- (CIBS art. L216-42 and L216-43 from 2027), which no invoice shows.
CREATE TABLE "eu_goods_movements" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "situation" TEXT NOT NULL,
    "memberState" VARCHAR(2) NOT NULL,
    "movedOn" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" TEXT,
    "value" DECIMAL(15,2),
    "counterparty" TEXT,
    "closedOn" DATE,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "eu_goods_movements_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "eu_goods_movements_companyId_movedOn_idx" ON "eu_goods_movements"("companyId", "movedOn");

ALTER TABLE "eu_goods_movements" ADD CONSTRAINT "eu_goods_movements_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row level security (docs/rls.md): a company table, the kledg_rls_* policies
ALTER TABLE "eu_goods_movements" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "eu_goods_movements" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "eu_goods_movements" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "eu_goods_movements" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "eu_goods_movements" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- ===== Regularisations on stock and services =====
-- Events on goods other than fixed assets and on services whose VAT was deducted (stock that vanished, used for untaxed
-- operations, coming to serve taxed ones, left at cessation): the regularisation of CGI ann. II art. 207, IV, 2 and VI
-- (CIBS art. L221-17, L224-8 and L211-45 from 2027), which no invoice shows.
CREATE TABLE "vat_stock_regularisations" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "eventOn" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "cause" TEXT,
    "proven" BOOLEAN NOT NULL DEFAULT false,
    "proof" TEXT,
    "usedOrSoldBefore" BOOLEAN NOT NULL DEFAULT false,
    "lossInTheBusiness" BOOLEAN NOT NULL DEFAULT true,
    "deductiblePercent" INTEGER,
    "vat" DECIMAL(15,2) NOT NULL,
    "description" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vat_stock_regularisations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "vat_stock_regularisations_companyId_eventOn_idx" ON "vat_stock_regularisations"("companyId", "eventOn");

ALTER TABLE "vat_stock_regularisations" ADD CONSTRAINT "vat_stock_regularisations_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row level security (docs/rls.md): a company table, the kledg_rls_* policies
ALTER TABLE "vat_stock_regularisations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "vat_stock_regularisations" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "vat_stock_regularisations" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "vat_stock_regularisations" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "vat_stock_regularisations" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
