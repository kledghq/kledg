-- Corrective returns (déclarations rectificatives) Kledg drafts for a return
-- already filed and found wrong (lib/late-obligations): marked by the user or
-- proposed after a change of the books. Drafts only: Kledg never files.
-- A company table with row level security (docs/rls.md). Additive.

CREATE TABLE "corrective_returns" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "deadlineId" TEXT NOT NULL,
    "origin" TEXT NOT NULL DEFAULT 'user',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "filedAmount" DECIMAL(15,2),
    "correctedAmount" DECIMAL(15,2),
    "conduct" TEXT NOT NULL DEFAULT 'good-faith',
    "firstOffence" BOOLEAN NOT NULL DEFAULT true,
    "omissions" INTEGER NOT NULL DEFAULT 0,
    "reason" TEXT,
    "correctionFiledOn" DATE,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "corrective_returns_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "corrective_returns_companyId_deadlineId_key" ON "corrective_returns"("companyId", "deadlineId");
CREATE INDEX "corrective_returns_companyId_idx" ON "corrective_returns"("companyId");

ALTER TABLE "corrective_returns" ADD CONSTRAINT "corrective_returns_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "corrective_returns" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "corrective_returns" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "corrective_returns" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "corrective_returns" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "corrective_returns" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
