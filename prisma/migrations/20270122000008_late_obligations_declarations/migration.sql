-- Late obligations and declarations.
--
-- The unreleased migrations of this area, squashed before the release
-- (no database outside development ran them), in their original order. They
-- replace:
--   20270309120000_legal_duties_partials
--   20270319100000_declaration_formal_notice
--   20270402090000_corrective_returns

-- ===== Filing and payment methods =====
-- How a return was filed and a tax paid (CGI 1649 quater B quater, 1681 septies, 1738; docs/conformite.md).
ALTER TABLE "declaration_statuses"
  ADD COLUMN "filingMethod" TEXT,
  ADD COLUMN "paymentMethod" TEXT;

ALTER TABLE "declaration_statuses"
  ADD CONSTRAINT "declaration_statuses_filing_method" CHECK ("filingMethod" IS NULL OR "filingMethod" IN ('online', 'edi', 'other')),
  ADD CONSTRAINT "declaration_statuses_payment_method" CHECK ("paymentMethod" IS NULL OR "paymentMethod" IN ('online', 'debit', 'other'));

-- ===== Formal notice =====
-- Mise en demeure received for a deadline of the calendar (lib/late-obligations): the day the
-- company received the administration's formal notice to file, which changes the surcharge stage.
ALTER TABLE "declaration_statuses" ADD COLUMN "formalNoticeReceivedOn" DATE;

-- A row that only says how a return was filed or a tax paid, or that only
-- records a formal notice, says something too.
ALTER TABLE "declaration_statuses" DROP CONSTRAINT "declaration_statuses_content_check";
ALTER TABLE "declaration_statuses" ADD CONSTRAINT "declaration_statuses_content_check"
  CHECK ("filedOn" IS NOT NULL OR "paidOn" IS NOT NULL OR "notDue" OR "note" IS NOT NULL OR "attachmentId" IS NOT NULL OR "attachmentReference" IS NOT NULL OR "filingMethod" IS NOT NULL OR "paymentMethod" IS NOT NULL OR "formalNoticeReceivedOn" IS NOT NULL);

-- ===== Corrective returns =====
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
