-- Corporate tax, liasse and registration duties.
--
-- The unreleased migrations of this area, squashed before the release
-- (no database outside development ran them), in their original order. They
-- replace:
--   20270202090000_company_vehicles
--   20270205090000_liasse_answers_and_regime_turnover
--   20270220090000_general_expenses_fees_return
--   20270315090000_sasu_tax_states
--   20270325090000_international_obligations
--   20270327190000_non_professional_assets_facts
--   20270329090000_registration_facts
--   20270404090000_corporate_tax_facts

-- ===== Interest on partner loans =====
-- corporate_tax_returns: the average sums left by the partners and the limit
-- rate of the year, from which Kledg computes the interest that is not
-- deductible (CGI art. 39, 1, 3°). Additive: two nullable columns.

-- AlterTable
ALTER TABLE "corporate_tax_returns" ADD COLUMN "partnerLoansAverage" DECIMAL(15,2);
ALTER TABLE "corporate_tax_returns" ADD COLUMN "partnerRateBp" INTEGER;
ALTER TABLE "corporate_tax_returns" ADD CONSTRAINT "corporate_tax_returns_partner_interest_check" CHECK (
  ("partnerLoansAverage" IS NULL OR "partnerLoansAverage" >= 0)
  AND ("partnerRateBp" IS NULL OR ("partnerRateBp" >= 0 AND "partnerRateBp" <= 10000))
);

-- ===== Liasse answers and regime turnover =====
-- Typed inputs of the liasse fiscale of a fiscal year (forms 2054, 2054 bis, 2055 cadre B, 2059-A, 2059-B, 2059-D),
-- stored next to the answers of the annexe (GAPS 104, 105).
ALTER TABLE "annexe_notes" ADD COLUMN "liasseAnswers" JSONB;

-- Main activity and turnover by category behind the choice of a profit tax regime (CGI art. 50-0, 302 septies A bis; GAPS 80).
ALTER TABLE "tax_regime_history" ADD COLUMN "mainActivity" TEXT;
ALTER TABLE "tax_regime_history" ADD COLUMN "microTurnover" JSONB;

-- ===== General expenses statement and DAS2 =====
-- Relevé détaillé des frais généraux (2067-SD, CGI art. 54 quater, ann. IV
-- art. 4 J; lib/general-expenses, docs/frais-generaux.md): what the books do
-- not say for an exercice (vehicles and property outside the premises,
-- amounts replacing those of the accounts), one row per fiscal year.
--
-- Declaration of fees (DAS2, CGI art. 240 and 241; lib/fees-return,
-- docs/das2.md): the profession of a beneficiary and whether it is left out,
-- one row per tiers. The amounts are read from the books, never stored.
--
-- Row level security (docs/rls.md): two company tables, the kledg_rls_*
-- policies on "companyId".

-- CreateTable
CREATE TABLE "general_expenses_statements" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "inputs" JSONB NOT NULL DEFAULT '{}',
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "general_expenses_statements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fees_return_beneficiaries" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "tiersId" TEXT NOT NULL,
    "profession" TEXT,
    "excluded" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fees_return_beneficiaries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "general_expenses_statements_fiscalYearId_key" ON "general_expenses_statements"("fiscalYearId");

-- CreateIndex
CREATE INDEX "general_expenses_statements_companyId_idx" ON "general_expenses_statements"("companyId");

-- CreateIndex
CREATE INDEX "general_expenses_statements_fiscalYearId_companyId_idx" ON "general_expenses_statements"("fiscalYearId", "companyId");

-- CreateIndex
CREATE INDEX "fees_return_beneficiaries_tiersId_idx" ON "fees_return_beneficiaries"("tiersId");

-- CreateIndex
CREATE UNIQUE INDEX "fees_return_beneficiaries_companyId_tiersId_key" ON "fees_return_beneficiaries"("companyId", "tiersId");

-- AddForeignKey
ALTER TABLE "general_expenses_statements" ADD CONSTRAINT "general_expenses_statements_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "general_expenses_statements" ADD CONSTRAINT "general_expenses_statements_fiscalYearId_companyId_fkey" FOREIGN KEY ("fiscalYearId", "companyId") REFERENCES "fiscal_years"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fees_return_beneficiaries" ADD CONSTRAINT "fees_return_beneficiaries_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fees_return_beneficiaries" ADD CONSTRAINT "fees_return_beneficiaries_tiersId_fkey" FOREIGN KEY ("tiersId") REFERENCES "tiers"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Invariants of every code path.
ALTER TABLE "general_expenses_statements" ADD CONSTRAINT "general_expenses_statements_inputs_check" CHECK (jsonb_typeof("inputs") = 'object');

-- Row level security: company tables
ALTER TABLE "general_expenses_statements" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "general_expenses_statements" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "general_expenses_statements" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "general_expenses_statements" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "general_expenses_statements" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

ALTER TABLE "fees_return_beneficiaries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "fees_return_beneficiaries" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "fees_return_beneficiaries" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "fees_return_beneficiaries" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "fees_return_beneficiaries" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- ===== Distribution inquiries =====
-- Requests to name the beneficiaries of an excess of distribution (CGI art. 117)
CREATE TABLE "distribution_inquiries" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "receivedOn" DATE NOT NULL,
  "reference" TEXT,
  "period" TEXT,
  "amount" DECIMAL(15,2),
  "answeredOn" DATE,
  "note" TEXT,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "distribution_inquiries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "distribution_inquiries_amount_check" CHECK ("amount" IS NULL OR "amount" >= 0),
  CONSTRAINT "distribution_inquiries_answer_check" CHECK ("answeredOn" IS NULL OR "answeredOn" >= "receivedOn")
);
CREATE INDEX "distribution_inquiries_companyId_idx" ON "distribution_inquiries"("companyId");
ALTER TABLE "distribution_inquiries" ADD CONSTRAINT "distribution_inquiries_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row level security (docs/rls.md): distribution_inquiries is a company table.
ALTER TABLE "distribution_inquiries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "distribution_inquiries" FOR SELECT USING ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "distribution_inquiries" FOR INSERT WITH CHECK ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "distribution_inquiries" FOR UPDATE USING ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "distribution_inquiries" FOR DELETE USING ((((SELECT kledg_rls_unrestricted())) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- ===== International links of an exercice =====
-- Links abroad and overseas investments of an exercice (CGI art. 223 quinquies B, 209 B, 242 sexies; LPF L13 AA)
ALTER TABLE "corporate_tax_returns" ADD COLUMN "international" JSONB NOT NULL DEFAULT '{}';

-- ===== Non-professional assets =====
-- Taxe sur les actifs non professionnels des sociétés patrimoniales (CGI art. 235 ter C): what the books cannot tell
-- (market value of the assets, share of a natural person, control in fact, base of the tax), typed on the IS page
ALTER TABLE "corporate_tax_returns" ADD COLUMN "nonProfessionalAssets" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "corporate_tax_returns" ADD CONSTRAINT "corporate_tax_returns_non_professional_assets_check" CHECK (jsonb_typeof("nonProfessionalAssets") = 'object');

-- ===== Registration duties =====
-- Registration duties (lib/registration-duties, @kledg/law enregistrement):
-- the facts the books and the registers do not hold.
--
-- share_movements."registrationFacts": for a transfer of shares, the case of
-- CGI art. 726, II the transfer falls in (repo, buyback for a savings plan or
-- an increase, safeguard or receivership, same group, financial transactions
-- tax) and whether the company is a real-estate company of art. 726, I, 2°
-- (5 %). Read by shareTransferDuty.
--
-- fixed_assets."registrationFacts": for a fonds commercial or a droit au bail
-- bought (206, 207), whether the business is in a commune of more than 5 000
-- inhabitants (CGI art. 1584, else 1595 bis), the zone of art. 722 bis, the
-- buyer's five-year undertaking and the de minimis ceiling respected. Read by
-- businessPurchaseDuty.
--
-- Additive: nullable JSON objects, null for every row (behaviour unchanged:
-- a taxable transfer, a commune of more than 5 000 inhabitants, no zone).
-- Both tables already have row level security.

ALTER TABLE "share_movements" ADD COLUMN "registrationFacts" JSONB;
ALTER TABLE "share_movements" ADD CONSTRAINT "share_movements_registration_facts_check" CHECK ("registrationFacts" IS NULL OR jsonb_typeof("registrationFacts") = 'object');

ALTER TABLE "fixed_assets" ADD COLUMN "registrationFacts" JSONB;
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_registration_facts_check" CHECK ("registrationFacts" IS NULL OR jsonb_typeof("registrationFacts") = 'object');

-- ===== Corporate tax facts =====
-- Impôt sur les sociétés: what the user says of the exercice that the books cannot tell (lib/corporate-tax/facts.ts):
-- the EU size for the innovation credit, an activity added or given up, expenses paid abroad under CGI art. 238 A,
-- the estimate of the contribution exceptionnelle
ALTER TABLE "corporate_tax_returns" ADD COLUMN "facts" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "corporate_tax_returns" ADD CONSTRAINT "corporate_tax_returns_facts_check" CHECK (jsonb_typeof("facts") = 'object');
