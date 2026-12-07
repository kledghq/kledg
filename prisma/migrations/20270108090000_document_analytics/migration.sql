-- Analytic tags of invoices and expense reports (#197 phase 3,
-- docs/analytique.md).
--
-- Per axis, a document gives one tag or one key to the class 6 and 7 lines
-- of its entry when it is posted. Kept on the document, not on its lines:
-- the lines are rewritten on every edit. Tags, keys and axes a document
-- uses cannot be deleted (NO ACTION), like those of a rule.

-- CreateTable
CREATE TABLE "invoice_analytics" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "axisId" TEXT NOT NULL,
    "tagId" TEXT,
    "keyId" TEXT,

    CONSTRAINT "invoice_analytics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_report_analytics" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "axisId" TEXT NOT NULL,
    "tagId" TEXT,
    "keyId" TEXT,

    CONSTRAINT "expense_report_analytics_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "invoice_analytics_companyId_idx" ON "invoice_analytics"("companyId");

-- CreateIndex
CREATE INDEX "invoice_analytics_invoiceId_companyId_idx" ON "invoice_analytics"("invoiceId", "companyId");

-- CreateIndex
CREATE INDEX "invoice_analytics_axisId_companyId_idx" ON "invoice_analytics"("axisId", "companyId");

-- CreateIndex
CREATE INDEX "invoice_analytics_tagId_axisId_companyId_idx" ON "invoice_analytics"("tagId", "axisId", "companyId");

-- CreateIndex
CREATE INDEX "invoice_analytics_keyId_axisId_companyId_idx" ON "invoice_analytics"("keyId", "axisId", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "invoice_analytics_invoiceId_axisId_key" ON "invoice_analytics"("invoiceId", "axisId");

-- CreateIndex
CREATE INDEX "expense_report_analytics_companyId_idx" ON "expense_report_analytics"("companyId");

-- CreateIndex
CREATE INDEX "expense_report_analytics_reportId_companyId_idx" ON "expense_report_analytics"("reportId", "companyId");

-- CreateIndex
CREATE INDEX "expense_report_analytics_axisId_companyId_idx" ON "expense_report_analytics"("axisId", "companyId");

-- CreateIndex
CREATE INDEX "expense_report_analytics_tagId_axisId_companyId_idx" ON "expense_report_analytics"("tagId", "axisId", "companyId");

-- CreateIndex
CREATE INDEX "expense_report_analytics_keyId_axisId_companyId_idx" ON "expense_report_analytics"("keyId", "axisId", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "expense_report_analytics_reportId_axisId_key" ON "expense_report_analytics"("reportId", "axisId");

-- CreateIndex
CREATE UNIQUE INDEX "expense_reports_id_companyId_key" ON "expense_reports"("id", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_id_companyId_key" ON "invoices"("id", "companyId");

-- AddForeignKey
ALTER TABLE "invoice_analytics" ADD CONSTRAINT "invoice_analytics_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_analytics" ADD CONSTRAINT "invoice_analytics_invoiceId_companyId_fkey" FOREIGN KEY ("invoiceId", "companyId") REFERENCES "invoices"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_analytics" ADD CONSTRAINT "invoice_analytics_axisId_companyId_fkey" FOREIGN KEY ("axisId", "companyId") REFERENCES "analytic_axes"("id", "companyId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_analytics" ADD CONSTRAINT "invoice_analytics_tagId_axisId_companyId_fkey" FOREIGN KEY ("tagId", "axisId", "companyId") REFERENCES "analytic_tags"("id", "axisId", "companyId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_analytics" ADD CONSTRAINT "invoice_analytics_keyId_axisId_companyId_fkey" FOREIGN KEY ("keyId", "axisId", "companyId") REFERENCES "analytic_keys"("id", "axisId", "companyId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_report_analytics" ADD CONSTRAINT "expense_report_analytics_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_report_analytics" ADD CONSTRAINT "expense_report_analytics_reportId_companyId_fkey" FOREIGN KEY ("reportId", "companyId") REFERENCES "expense_reports"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_report_analytics" ADD CONSTRAINT "expense_report_analytics_axisId_companyId_fkey" FOREIGN KEY ("axisId", "companyId") REFERENCES "analytic_axes"("id", "companyId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_report_analytics" ADD CONSTRAINT "expense_report_analytics_tagId_axisId_companyId_fkey" FOREIGN KEY ("tagId", "axisId", "companyId") REFERENCES "analytic_tags"("id", "axisId", "companyId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_report_analytics" ADD CONSTRAINT "expense_report_analytics_keyId_axisId_companyId_fkey" FOREIGN KEY ("keyId", "axisId", "companyId") REFERENCES "analytic_keys"("id", "axisId", "companyId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- One tag or one key per axis
ALTER TABLE "invoice_analytics" ADD CONSTRAINT "invoice_analytics_tag_or_key" CHECK (num_nonnulls("tagId", "keyId") = 1);

-- Row level security (docs/rls.md)
ALTER TABLE "invoice_analytics" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "invoice_analytics" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "invoice_analytics" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "invoice_analytics" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "invoice_analytics" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- One tag or one key per axis
ALTER TABLE "expense_report_analytics" ADD CONSTRAINT "expense_report_analytics_tag_or_key" CHECK (num_nonnulls("tagId", "keyId") = 1);

-- Row level security (docs/rls.md)
ALTER TABLE "expense_report_analytics" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "expense_report_analytics" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "expense_report_analytics" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "expense_report_analytics" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "expense_report_analytics" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
