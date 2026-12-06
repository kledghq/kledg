-- Analytic keys and the analytic tags of assignment rules (#197 phase 2,
-- docs/analytique.md).
--
-- A key is a reusable split of an axis between its tags, in hundredths of a
-- percent adding up to 100 % (checked by the service under the axis lock).
-- Applying a key copies its split onto the line (entry_line_allocations):
-- the key may change later, the lines it split stay as they are.
--
-- A rule gives, per axis, one tag or one key to the class 6 and 7 lines of
-- the draft entries it creates. Tags, keys and axes used by a key or a rule
-- cannot be deleted (NO ACTION), like a tag used by a line.


-- CreateTable
CREATE TABLE "transaction_rule_analytics" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "axisId" TEXT NOT NULL,
    "tagId" TEXT,
    "keyId" TEXT,

    CONSTRAINT "transaction_rule_analytics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytic_keys" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "axisId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "analytic_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytic_key_shares" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "axisId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,
    "basisPoints" INTEGER NOT NULL,

    CONSTRAINT "analytic_key_shares_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "transaction_rule_analytics_companyId_idx" ON "transaction_rule_analytics"("companyId");

-- CreateIndex
CREATE INDEX "transaction_rule_analytics_axisId_companyId_idx" ON "transaction_rule_analytics"("axisId", "companyId");

-- CreateIndex
CREATE INDEX "transaction_rule_analytics_tagId_axisId_companyId_idx" ON "transaction_rule_analytics"("tagId", "axisId", "companyId");

-- CreateIndex
CREATE INDEX "transaction_rule_analytics_keyId_axisId_companyId_idx" ON "transaction_rule_analytics"("keyId", "axisId", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_rule_analytics_ruleId_axisId_key" ON "transaction_rule_analytics"("ruleId", "axisId");

-- CreateIndex
CREATE INDEX "analytic_keys_companyId_idx" ON "analytic_keys"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "analytic_keys_axisId_name_key" ON "analytic_keys"("axisId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "analytic_keys_id_axisId_companyId_key" ON "analytic_keys"("id", "axisId", "companyId");

-- CreateIndex
CREATE INDEX "analytic_key_shares_tagId_axisId_companyId_idx" ON "analytic_key_shares"("tagId", "axisId", "companyId");

-- CreateIndex
CREATE INDEX "analytic_key_shares_companyId_idx" ON "analytic_key_shares"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "analytic_key_shares_keyId_tagId_key" ON "analytic_key_shares"("keyId", "tagId");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_rules_id_companyId_key" ON "transaction_rules"("id", "companyId");

-- AddForeignKey
ALTER TABLE "transaction_rule_analytics" ADD CONSTRAINT "transaction_rule_analytics_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_rule_analytics" ADD CONSTRAINT "transaction_rule_analytics_ruleId_companyId_fkey" FOREIGN KEY ("ruleId", "companyId") REFERENCES "transaction_rules"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_rule_analytics" ADD CONSTRAINT "transaction_rule_analytics_axisId_companyId_fkey" FOREIGN KEY ("axisId", "companyId") REFERENCES "analytic_axes"("id", "companyId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_rule_analytics" ADD CONSTRAINT "transaction_rule_analytics_tagId_axisId_companyId_fkey" FOREIGN KEY ("tagId", "axisId", "companyId") REFERENCES "analytic_tags"("id", "axisId", "companyId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_rule_analytics" ADD CONSTRAINT "transaction_rule_analytics_keyId_axisId_companyId_fkey" FOREIGN KEY ("keyId", "axisId", "companyId") REFERENCES "analytic_keys"("id", "axisId", "companyId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytic_keys" ADD CONSTRAINT "analytic_keys_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytic_keys" ADD CONSTRAINT "analytic_keys_axisId_companyId_fkey" FOREIGN KEY ("axisId", "companyId") REFERENCES "analytic_axes"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytic_key_shares" ADD CONSTRAINT "analytic_key_shares_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytic_key_shares" ADD CONSTRAINT "analytic_key_shares_keyId_axisId_companyId_fkey" FOREIGN KEY ("keyId", "axisId", "companyId") REFERENCES "analytic_keys"("id", "axisId", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytic_key_shares" ADD CONSTRAINT "analytic_key_shares_tagId_axisId_companyId_fkey" FOREIGN KEY ("tagId", "axisId", "companyId") REFERENCES "analytic_tags"("id", "axisId", "companyId") ON DELETE NO ACTION ON UPDATE CASCADE;


-- A rule gives one tag or one key on an axis, never both or neither
ALTER TABLE "transaction_rule_analytics" ADD CONSTRAINT "transaction_rule_analytics_tag_or_key" CHECK (num_nonnulls("tagId", "keyId") = 1);

-- A share of a key is a positive part of 100 %
ALTER TABLE "analytic_key_shares" ADD CONSTRAINT "analytic_key_shares_basis_points" CHECK ("basisPoints" > 0 AND "basisPoints" <= 10000);

-- Row level security: company table
ALTER TABLE "analytic_keys" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "analytic_keys" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "analytic_keys" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "analytic_keys" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "analytic_keys" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- Row level security: company table
ALTER TABLE "analytic_key_shares" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "analytic_key_shares" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "analytic_key_shares" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "analytic_key_shares" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "analytic_key_shares" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- Row level security: company table
ALTER TABLE "transaction_rule_analytics" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "transaction_rule_analytics" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "transaction_rule_analytics" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "transaction_rule_analytics" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "transaction_rule_analytics" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
