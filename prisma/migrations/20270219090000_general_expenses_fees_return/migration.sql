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
