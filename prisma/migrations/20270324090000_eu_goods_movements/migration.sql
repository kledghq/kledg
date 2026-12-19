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
