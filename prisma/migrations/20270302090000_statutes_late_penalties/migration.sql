-- The simple SASU, company law and commercial obligations:
-- - company_statutes: the text of the statuts as the user gave it, article by
--   article with the clause each one holds, so that Kledg can produce the
--   updated statuts filed after a change (C. com. R123-105);
-- - companies.latePenaltyRateBp: the late payment penalty rate of the
--   company's conditions of sale (C. com. L441-10, II); null: the legal rate.
-- Additive. Row level security (docs/rls.md): one company table.

-- AlterTable
ALTER TABLE "companies" ADD COLUMN "latePenaltyRateBp" INTEGER;
ALTER TABLE "companies" ADD CONSTRAINT "companies_late_penalty_rate_check" CHECK ("latePenaltyRateBp" IS NULL OR ("latePenaltyRateBp" >= 0 AND "latePenaltyRateBp" <= 10000));

-- CreateTable
CREATE TABLE "company_statutes" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "asOf" TIMESTAMP(3) NOT NULL,
    "articles" JSONB NOT NULL DEFAULT '[]',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_statutes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "company_statutes_companyId_key" ON "company_statutes"("companyId");

-- AddForeignKey
ALTER TABLE "company_statutes" ADD CONSTRAINT "company_statutes_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Invariants of every code path.
ALTER TABLE "company_statutes" ADD CONSTRAINT "company_statutes_articles_check" CHECK (jsonb_typeof("articles") = 'array');

-- Row level security: company tables
ALTER TABLE "company_statutes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "company_statutes" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "company_statutes" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "company_statutes" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "company_statutes" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
