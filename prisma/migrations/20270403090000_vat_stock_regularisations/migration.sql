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
