-- Changes of the company and paying up of the cash capital (lib/company-changes,
-- docs/modifications-societe.md):
-- - company_changes: a change of président, seat, capital, name, purpose or
--   statuts, its decision in the register of decisions, the day the company
--   data follow, the legal notice (C. com. R210-9) and the filing on the
--   guichet unique within one month (R123-66, R123-105), as recorded by the user;
-- - capital_subscriptions: cash capital subscribed and not fully paid up
--   (L225-3, L225-144 by L227-1), from which the five years run;
-- - capital_calls: the calls of the président and their payment.
-- The register of decisions gets the kinds of these decisions.
--
-- Row level security (docs/rls.md): three company tables, the kledg_rls_*
-- policies on "companyId".

-- CreateTable
CREATE TABLE "company_changes" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "decidedOn" TIMESTAMP(3) NOT NULL,
    "effectiveOn" TIMESTAMP(3) NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "previous" JSONB NOT NULL DEFAULT '{}',
    "decisionId" TEXT,
    "appliedOn" TIMESTAMP(3),
    "noticePublishedOn" TIMESTAMP(3),
    "noticeMedium" TEXT,
    "filedOn" TIMESTAMP(3),
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capital_subscriptions" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "changeId" TEXT,
    "startsOn" TIMESTAMP(3) NOT NULL,
    "nominal" DECIMAL(15,2) NOT NULL,
    "paidAtSubscription" DECIMAL(15,2) NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "capital_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capital_calls" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "decidedOn" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "payBy" TIMESTAMP(3) NOT NULL,
    "decisionId" TEXT,
    "paidOn" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "capital_calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "company_changes_decisionId_key" ON "company_changes"("decisionId");

-- CreateIndex
CREATE INDEX "company_changes_companyId_decidedOn_idx" ON "company_changes"("companyId", "decidedOn");

-- CreateIndex
CREATE UNIQUE INDEX "capital_subscriptions_changeId_key" ON "capital_subscriptions"("changeId");

-- CreateIndex
CREATE INDEX "capital_subscriptions_companyId_idx" ON "capital_subscriptions"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "capital_calls_decisionId_key" ON "capital_calls"("decisionId");

-- CreateIndex
CREATE INDEX "capital_calls_companyId_idx" ON "capital_calls"("companyId");

-- CreateIndex
CREATE INDEX "capital_calls_subscriptionId_idx" ON "capital_calls"("subscriptionId");

-- AddForeignKey
ALTER TABLE "company_changes" ADD CONSTRAINT "company_changes_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_changes" ADD CONSTRAINT "company_changes_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "company_decisions"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capital_subscriptions" ADD CONSTRAINT "capital_subscriptions_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capital_subscriptions" ADD CONSTRAINT "capital_subscriptions_changeId_fkey" FOREIGN KEY ("changeId") REFERENCES "company_changes"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capital_calls" ADD CONSTRAINT "capital_calls_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capital_calls" ADD CONSTRAINT "capital_calls_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "capital_subscriptions"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capital_calls" ADD CONSTRAINT "capital_calls_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "company_decisions"("id") ON DELETE NO ACTION ON UPDATE CASCADE;


-- Invariants of every code path.
ALTER TABLE "company_changes" ADD CONSTRAINT "company_changes_kind_check"
  CHECK ("kind" IN ('president', 'seat', 'capital-increase', 'capital-reduction', 'name', 'purpose', 'statutes'));
ALTER TABLE "company_changes" ADD CONSTRAINT "company_changes_dates_check" CHECK ("effectiveOn" >= "decidedOn");
ALTER TABLE "company_changes" ADD CONSTRAINT "company_changes_json_check" CHECK (jsonb_typeof("details") = 'object' AND jsonb_typeof("previous") = 'object');
ALTER TABLE "capital_subscriptions" ADD CONSTRAINT "capital_subscriptions_origin_check"
  CHECK ("origin" IN ('incorporation', 'increase') AND (("origin" = 'increase') = ("changeId" IS NOT NULL)));
ALTER TABLE "capital_subscriptions" ADD CONSTRAINT "capital_subscriptions_amounts_check"
  CHECK ("nominal" > 0 AND "paidAtSubscription" >= 0 AND "paidAtSubscription" <= "nominal");
ALTER TABLE "capital_calls" ADD CONSTRAINT "capital_calls_amount_check" CHECK ("amount" > 0);
ALTER TABLE "capital_calls" ADD CONSTRAINT "capital_calls_dates_check" CHECK ("payBy" >= "decidedOn" AND ("paidOn" IS NULL OR "paidOn" >= "decidedOn"));

-- The register of decisions holds the decisions of these changes and the calls of the président.
ALTER TABLE "company_decisions" DROP CONSTRAINT "company_decisions_kind_check";
ALTER TABLE "company_decisions" ADD CONSTRAINT "company_decisions_kind_check"
  CHECK ("kind" IN ('accounts-approval', 'dividend-distribution', 'capital-increase', 'capital-reduction', 'capital-call', 'president-appointment', 'president-revocation', 'regulated-agreement', 'seat-transfer', 'name-change', 'purpose-change', 'statutes-amendment', 'share-transfer-approval', 'other'));

-- Row level security: company tables
ALTER TABLE "company_changes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "company_changes" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "company_changes" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "company_changes" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "company_changes" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- Row level security: company tables
ALTER TABLE "capital_subscriptions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "capital_subscriptions" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "capital_subscriptions" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "capital_subscriptions" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "capital_subscriptions" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- Row level security: company tables
ALTER TABLE "capital_calls" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "capital_calls" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "capital_calls" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "capital_calls" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "capital_calls" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
