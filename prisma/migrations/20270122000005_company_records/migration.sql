-- Company records (dividends, registers, changes, statutes, loans, premises, vigilance).
--
-- The unreleased migrations of this area, squashed before the release
-- (no database outside development ran them), in their original order. They
-- replace:
--   20270216090000_dividend_distributions
--   20270218090000_sasu_registers
--   20270221090000_company_changes
--   20270223090000_loans_premises_vigilance
--   20270302090000_statutes_late_penalties
--   20270406090000_loan_lender_link

-- ===== Dividends =====
-- Dividends of a company at the IS (lib/dividends, docs/dividendes.md):
-- the distributions voted at the approval of the accounts, with the share
-- of each associé, and their payments with what was withheld on each
-- (prélèvement forfaitaire non libératoire of CGI art. 117 quater,
-- prélèvements sociaux of CSS art. L136-7, retenue à la source of CGI art.
-- 119 bis, 2). The 2777-SD of each month, the IFU of each year and the nine
-- months of C. com. L232-13 are read from them.
--
-- Row level security (docs/rls.md): two company tables, the kledg_rls_*
-- policies on "companyId".

-- CreateTable
CREATE TABLE "dividend_distributions" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "decidedOn" TIMESTAMP(3) NOT NULL,
    "beneficiaries" JSONB NOT NULL DEFAULT '[]',
    "totalAmount" DECIMAL(15,2) NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dividend_distributions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dividend_payments" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "distributionId" TEXT NOT NULL,
    "beneficiaryId" TEXT NOT NULL,
    "paidOn" TIMESTAMP(3) NOT NULL,
    "regime" TEXT NOT NULL,
    "incomeTaxRateBp" INTEGER NOT NULL,
    "gross" DECIMAL(15,2) NOT NULL,
    "incomeTax" DECIMAL(15,2) NOT NULL,
    "csg" DECIMAL(15,2) NOT NULL,
    "crds" DECIMAL(15,2) NOT NULL,
    "solidarity" DECIMAL(15,2) NOT NULL,
    "net" DECIMAL(15,2) NOT NULL,
    "reference" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dividend_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "dividend_distributions_companyId_idx" ON "dividend_distributions"("companyId");

-- CreateIndex
CREATE INDEX "dividend_distributions_fiscalYearId_companyId_idx" ON "dividend_distributions"("fiscalYearId", "companyId");

-- CreateIndex
CREATE INDEX "dividend_payments_companyId_paidOn_idx" ON "dividend_payments"("companyId", "paidOn");

-- CreateIndex
CREATE INDEX "dividend_payments_distributionId_idx" ON "dividend_payments"("distributionId");

-- CreateIndex
CREATE UNIQUE INDEX "dividend_payments_companyId_reference_key" ON "dividend_payments"("companyId", "reference");

-- AddForeignKey
ALTER TABLE "dividend_distributions" ADD CONSTRAINT "dividend_distributions_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dividend_distributions" ADD CONSTRAINT "dividend_distributions_fiscalYearId_companyId_fkey" FOREIGN KEY ("fiscalYearId", "companyId") REFERENCES "fiscal_years"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dividend_payments" ADD CONSTRAINT "dividend_payments_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dividend_payments" ADD CONSTRAINT "dividend_payments_distributionId_fkey" FOREIGN KEY ("distributionId") REFERENCES "dividend_distributions"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Invariants of every code path.
ALTER TABLE "dividend_distributions" ADD CONSTRAINT "dividend_distributions_beneficiaries_check" CHECK (jsonb_typeof("beneficiaries") = 'array');
ALTER TABLE "dividend_distributions" ADD CONSTRAINT "dividend_distributions_total_check" CHECK ("totalAmount" > 0);
ALTER TABLE "dividend_payments" ADD CONSTRAINT "dividend_payments_regime_check"
  CHECK ("regime" IN ('pfnl', 'pfnl-dispensed', 'non-resident', 'non-resident-exempt', 'none'));
-- What is withheld and paid adds up to the gross amount, none negative.
ALTER TABLE "dividend_payments" ADD CONSTRAINT "dividend_payments_amounts_check"
  CHECK ("gross" > 0 AND "incomeTax" >= 0 AND "csg" >= 0 AND "crds" >= 0 AND "solidarity" >= 0 AND "net" >= 0
    AND "gross" = "incomeTax" + "csg" + "crds" + "solidarity" + "net");
ALTER TABLE "dividend_payments" ADD CONSTRAINT "dividend_payments_rate_check" CHECK ("incomeTaxRateBp" BETWEEN 0 AND 10000);

-- Row level security: company tables
ALTER TABLE "dividend_distributions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "dividend_distributions" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "dividend_distributions" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "dividend_distributions" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "dividend_distributions" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

ALTER TABLE "dividend_payments" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "dividend_payments" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "dividend_payments" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "dividend_payments" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "dividend_payments" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- ===== Registers =====
-- Registers of a share company (lib/registers, docs/registres.md):
-- - share_movements: the register of the registered shares and their
--   movements, the comptes-titres the issuer keeps (CMF L211-3, L211-4,
--   R211-1, R211-2; C. com. L228-1, R228-8), numbered in the order of
--   inscription;
-- - company_decisions: the register of the decisions of the associés, for a
--   SASU those of the associé unique (C. com. L227-9, al. 3; L227-10, al. 4);
-- - beneficial_owner_controls and beneficial_owner_declarations: what the
--   register does not tell about the beneficial owners (CMF L561-2-2,
--   R561-1) and the declarations filed at the registry (L561-46, R561-55).
--
-- Row level security (docs/rls.md): four company tables, the kledg_rls_*
-- policies on "companyId".

-- CreateTable
CREATE TABLE "share_movements" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "kind" TEXT NOT NULL,
    "fromShareholderId" TEXT,
    "toShareholderId" TEXT,
    "shares" INTEGER NOT NULL,
    "shareCategory" TEXT NOT NULL DEFAULT 'ordinaires',
    "firstShareNumber" INTEGER,
    "lastShareNumber" INTEGER,
    "amount" DECIMAL(15,2),
    "orderDate" TIMESTAMP(3),
    "pledgee" TEXT,
    "releasesId" TEXT,
    "decisionId" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "share_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_decisions" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "decidedOn" TIMESTAMP(3) NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "blocks" JSONB NOT NULL DEFAULT '[]',
    "details" JSONB NOT NULL DEFAULT '{}',
    "fiscalYearId" TEXT,
    "distributionId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "beneficial_owner_controls" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "personId" TEXT,
    "name" TEXT NOT NULL,
    "criterion" TEXT NOT NULL,
    "percentBp" INTEGER,
    "description" TEXT,
    "nationality" TEXT,
    "startedOn" TIMESTAMP(3) NOT NULL,
    "endedOn" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "beneficial_owner_controls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "beneficial_owner_declarations" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "effectiveOn" TIMESTAMP(3) NOT NULL,
    "owners" JSONB NOT NULL DEFAULT '[]',
    "declaredOn" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "beneficial_owner_declarations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "share_movements_companyId_date_idx" ON "share_movements"("companyId", "date");

-- CreateIndex
CREATE INDEX "share_movements_fromShareholderId_idx" ON "share_movements"("fromShareholderId");

-- CreateIndex
CREATE INDEX "share_movements_toShareholderId_idx" ON "share_movements"("toShareholderId");

-- CreateIndex
CREATE INDEX "share_movements_decisionId_idx" ON "share_movements"("decisionId");

-- CreateIndex
CREATE UNIQUE INDEX "share_movements_companyId_number_key" ON "share_movements"("companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "company_decisions_distributionId_key" ON "company_decisions"("distributionId");

-- CreateIndex
CREATE INDEX "company_decisions_companyId_decidedOn_idx" ON "company_decisions"("companyId", "decidedOn");

-- CreateIndex
CREATE UNIQUE INDEX "company_decisions_companyId_number_key" ON "company_decisions"("companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "company_decisions_fiscalYearId_companyId_key" ON "company_decisions"("fiscalYearId", "companyId");

-- CreateIndex
CREATE INDEX "beneficial_owner_controls_companyId_idx" ON "beneficial_owner_controls"("companyId");

-- CreateIndex
CREATE INDEX "beneficial_owner_controls_personId_idx" ON "beneficial_owner_controls"("personId");

-- CreateIndex
CREATE UNIQUE INDEX "beneficial_owner_declarations_companyId_effectiveOn_key" ON "beneficial_owner_declarations"("companyId", "effectiveOn");

-- CreateIndex
CREATE UNIQUE INDEX "shareholders_id_companyId_key" ON "shareholders"("id", "companyId");

-- AddForeignKey
ALTER TABLE "share_movements" ADD CONSTRAINT "share_movements_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "share_movements" ADD CONSTRAINT "share_movements_fromShareholderId_companyId_fkey" FOREIGN KEY ("fromShareholderId", "companyId") REFERENCES "shareholders"("id", "companyId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "share_movements" ADD CONSTRAINT "share_movements_toShareholderId_companyId_fkey" FOREIGN KEY ("toShareholderId", "companyId") REFERENCES "shareholders"("id", "companyId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "share_movements" ADD CONSTRAINT "share_movements_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "company_decisions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_decisions" ADD CONSTRAINT "company_decisions_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_decisions" ADD CONSTRAINT "company_decisions_fiscalYearId_companyId_fkey" FOREIGN KEY ("fiscalYearId", "companyId") REFERENCES "fiscal_years"("id", "companyId") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_decisions" ADD CONSTRAINT "company_decisions_distributionId_fkey" FOREIGN KEY ("distributionId") REFERENCES "dividend_distributions"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "beneficial_owner_controls" ADD CONSTRAINT "beneficial_owner_controls_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "beneficial_owner_controls" ADD CONSTRAINT "beneficial_owner_controls_personId_fkey" FOREIGN KEY ("personId") REFERENCES "persons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "beneficial_owner_declarations" ADD CONSTRAINT "beneficial_owner_declarations_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Invariants of every code path.
ALTER TABLE "share_movements" ADD CONSTRAINT "share_movements_kind_check"
  CHECK ("kind" IN ('opening', 'subscription', 'transfer', 'gift', 'inheritance', 'pledge', 'pledge-release', 'cancellation'));
ALTER TABLE "share_movements" ADD CONSTRAINT "share_movements_number_check" CHECK ("number" > 0);
ALTER TABLE "share_movements" ADD CONSTRAINT "share_movements_shares_check" CHECK ("shares" > 0);
ALTER TABLE "share_movements" ADD CONSTRAINT "share_movements_amount_check" CHECK ("amount" IS NULL OR "amount" >= 0);
-- The accounts a kind moves: an opening or a subscription credits one, a cancellation, a pledge and its
-- release name the holder only, a transfer, a gift or an inheritance goes from one holder to another.
ALTER TABLE "share_movements" ADD CONSTRAINT "share_movements_accounts_check" CHECK (
  CASE
    WHEN "kind" IN ('opening', 'subscription') THEN "fromShareholderId" IS NULL AND "toShareholderId" IS NOT NULL
    WHEN "kind" IN ('transfer', 'gift', 'inheritance') THEN "fromShareholderId" IS NOT NULL AND "toShareholderId" IS NOT NULL AND "fromShareholderId" <> "toShareholderId"
    ELSE "fromShareholderId" IS NOT NULL AND "toShareholderId" IS NULL
  END
);
ALTER TABLE "share_movements" ADD CONSTRAINT "share_movements_pledge_check"
  CHECK (("kind" <> 'pledge' OR "pledgee" IS NOT NULL) AND ("kind" <> 'pledge-release' OR "releasesId" IS NOT NULL));
ALTER TABLE "share_movements" ADD CONSTRAINT "share_movements_numbers_check"
  CHECK (("firstShareNumber" IS NULL) = ("lastShareNumber" IS NULL)
    AND ("firstShareNumber" IS NULL OR ("firstShareNumber" > 0 AND "lastShareNumber" - "firstShareNumber" + 1 = "shares")));
ALTER TABLE "company_decisions" ADD CONSTRAINT "company_decisions_kind_check"
  CHECK ("kind" IN ('accounts-approval', 'dividend-distribution', 'capital-increase', 'capital-reduction', 'capital-call', 'president-appointment', 'president-revocation', 'regulated-agreement', 'seat-transfer', 'name-change', 'purpose-change', 'statutes-amendment', 'share-transfer-approval', 'other'));
ALTER TABLE "company_decisions" ADD CONSTRAINT "company_decisions_number_check" CHECK ("number" > 0);
ALTER TABLE "company_decisions" ADD CONSTRAINT "company_decisions_blocks_check" CHECK (jsonb_typeof("blocks") = 'array');
ALTER TABLE "company_decisions" ADD CONSTRAINT "company_decisions_links_check"
  CHECK (("kind" = 'accounts-approval') = ("fiscalYearId" IS NOT NULL) AND ("kind" = 'dividend-distribution') = ("distributionId" IS NOT NULL));
ALTER TABLE "beneficial_owner_controls" ADD CONSTRAINT "beneficial_owner_controls_criterion_check"
  CHECK ("criterion" IN ('votes', 'indirect-capital', 'de-facto-control', 'appointment-power', 'legal-representative', 'identity'));
ALTER TABLE "beneficial_owner_controls" ADD CONSTRAINT "beneficial_owner_controls_percent_check"
  CHECK ("percentBp" IS NULL OR "percentBp" BETWEEN 0 AND 10000);
ALTER TABLE "beneficial_owner_controls" ADD CONSTRAINT "beneficial_owner_controls_period_check"
  CHECK ("endedOn" IS NULL OR "endedOn" >= "startedOn");
ALTER TABLE "beneficial_owner_declarations" ADD CONSTRAINT "beneficial_owner_declarations_owners_check" CHECK (jsonb_typeof("owners") = 'array');

-- Row level security: company tables
ALTER TABLE "share_movements" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "share_movements" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "share_movements" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "share_movements" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "share_movements" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- Row level security: company tables
ALTER TABLE "company_decisions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "company_decisions" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "company_decisions" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "company_decisions" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "company_decisions" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- Row level security: company tables
ALTER TABLE "beneficial_owner_controls" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "beneficial_owner_controls" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "beneficial_owner_controls" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "beneficial_owner_controls" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "beneficial_owner_controls" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- Row level security: company tables
ALTER TABLE "beneficial_owner_declarations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "beneficial_owner_declarations" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "beneficial_owner_declarations" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "beneficial_owner_declarations" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "beneficial_owner_declarations" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- ===== Company changes and capital calls =====
-- Changes of the company and paying up of the cash capital (lib/company-changes,
-- docs/modifications-societe.md):
-- - company_changes: a change of président, seat, capital, name, purpose or
--   statuts, its decision in the register of decisions, the day the company
--   data follow, the legal notice (C. com. R210-9) and the filing on the
--   guichet unique within one month (R123-66, R123-105), as recorded by the user;
-- - capital_subscriptions: cash capital subscribed and not fully paid up
--   (L225-3, L225-144 by L227-1), from which the five years run;
-- - capital_calls: the calls of the président and their payment.
-- The register of decisions holds the kinds of these decisions and the calls
-- of the président (company_decisions_kind_check).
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

-- ===== Loans, premises, vigilance =====
-- Declaration of loan contracts 2062 (CGI art. 242 ter, 3, ann. III art.
-- 49 B, ann. IV art. 23 L; lib/loans, docs/emprunts-2062.md): the register
-- of the loans the company received, with the terms the 2062 asks for.
--
-- Declaration of rents DECLOYER (CGI art. 1498 bis, ann. IV art. 121
-- quinquies-0 DC; lib/premises, docs/locaux-decloyer.md): the premises the
-- company occupies, with the lease and the annual rent.
--
-- Obligation of vigilance (C. trav. L8222-1, R8222-1, D8222-5; CSS
-- L243-15; lib/vigilance, docs/vigilance.md): what the user says of a
-- supplier, and the attestations it handed over, kept as justificatifs.
--
-- Row level security (docs/rls.md): four company tables, the kledg_rls_*
-- policies on "companyId".

-- CreateTable
CREATE TABLE "loans" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "lenderName" TEXT NOT NULL,
    "lenderAddress" TEXT,
    "intermediaryName" TEXT,
    "accountCode" TEXT,
    "concludedOn" TIMESTAMP(3) NOT NULL,
    "principal" DECIMAL(15,2) NOT NULL,
    "rateBp" INTEGER,
    "durationMonths" INTEGER,
    "repayment" TEXT NOT NULL,
    "firstRepaymentOn" TIMESTAMP(3),
    "conditions" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "loans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "premises" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "street" TEXT NOT NULL,
    "postalCode" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "occupancy" TEXT NOT NULL,
    "lessorName" TEXT,
    "localId" TEXT,
    "surfaceM2" INTEGER,
    "startOn" TIMESTAMP(3) NOT NULL,
    "endOn" TIMESTAMP(3),
    "annualRent" DECIMAL(15,2),
    "rentAccountCode" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "premises_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_vigilances" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "tiersId" TEXT NOT NULL,
    "notConcerned" BOOLEAN NOT NULL DEFAULT false,
    "registrationNotRequired" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "supplier_vigilances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vigilance_documents" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "tiersId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "issuedOn" TIMESTAMP(3) NOT NULL,
    "fileId" TEXT,
    "fileName" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vigilance_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "loans_companyId_concludedOn_idx" ON "loans"("companyId", "concludedOn");

-- CreateIndex
CREATE INDEX "premises_companyId_idx" ON "premises"("companyId");

-- CreateIndex
CREATE INDEX "supplier_vigilances_tiersId_idx" ON "supplier_vigilances"("tiersId");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_vigilances_companyId_tiersId_key" ON "supplier_vigilances"("companyId", "tiersId");

-- CreateIndex
CREATE INDEX "vigilance_documents_companyId_tiersId_idx" ON "vigilance_documents"("companyId", "tiersId");

-- CreateIndex
CREATE INDEX "vigilance_documents_tiersId_idx" ON "vigilance_documents"("tiersId");

-- CreateIndex
CREATE INDEX "vigilance_documents_fileId_idx" ON "vigilance_documents"("fileId");

-- AddForeignKey
ALTER TABLE "loans" ADD CONSTRAINT "loans_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "premises" ADD CONSTRAINT "premises_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_vigilances" ADD CONSTRAINT "supplier_vigilances_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_vigilances" ADD CONSTRAINT "supplier_vigilances_tiersId_fkey" FOREIGN KEY ("tiersId") REFERENCES "tiers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vigilance_documents" ADD CONSTRAINT "vigilance_documents_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vigilance_documents" ADD CONSTRAINT "vigilance_documents_tiersId_fkey" FOREIGN KEY ("tiersId") REFERENCES "tiers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vigilance_documents" ADD CONSTRAINT "vigilance_documents_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "receipt_files"("id") ON DELETE NO ACTION ON UPDATE CASCADE;


-- Invariants of every code path.
ALTER TABLE "loans" ADD CONSTRAINT "loans_kind_check" CHECK ("kind" IN ('bank', 'associate-current-account', 'associate-loan', 'other-loan'));
ALTER TABLE "loans" ADD CONSTRAINT "loans_repayment_check" CHECK ("repayment" IN ('constant-instalments', 'linear', 'in-fine', 'on-demand'));
ALTER TABLE "loans" ADD CONSTRAINT "loans_principal_check" CHECK ("principal" > 0);
ALTER TABLE "loans" ADD CONSTRAINT "loans_terms_check" CHECK (("rateBp" IS NULL OR "rateBp" >= 0) AND ("durationMonths" IS NULL OR "durationMonths" > 0));
ALTER TABLE "premises" ADD CONSTRAINT "premises_occupancy_check" CHECK ("occupancy" IN ('lease', 'sublease', 'domiciliation', 'owned', 'free'));
ALTER TABLE "premises" ADD CONSTRAINT "premises_dates_check" CHECK ("endOn" IS NULL OR "endOn" >= "startOn");
ALTER TABLE "premises" ADD CONSTRAINT "premises_amounts_check" CHECK (("annualRent" IS NULL OR "annualRent" >= 0) AND ("surfaceM2" IS NULL OR "surfaceM2" > 0));
ALTER TABLE "vigilance_documents" ADD CONSTRAINT "vigilance_documents_kind_check" CHECK ("kind" IN ('urssaf', 'registration'));

-- Row level security: company tables
ALTER TABLE "loans" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "loans" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "loans" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "loans" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "loans" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

ALTER TABLE "premises" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "premises" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "premises" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "premises" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "premises" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

ALTER TABLE "supplier_vigilances" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "supplier_vigilances" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "supplier_vigilances" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "supplier_vigilances" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "supplier_vigilances" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

ALTER TABLE "vigilance_documents" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "vigilance_documents" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "vigilance_documents" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "vigilance_documents" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "vigilance_documents" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- ===== Statutes =====
-- company_statutes: the text of the statuts as the user gave it, article by
-- article with the clause each one holds, so that Kledg can produce the
-- updated statuts filed after a change (C. com. R123-105).
-- Additive. Row level security (docs/rls.md): one company table.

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

-- ===== Lender of a loan =====
-- Interest on sums lent by a related or associée enterprise (CGI art. 212,
-- I; lib/corporate-tax/partner-interest.ts): who the lender of a loan of
-- the register is to the company, and the market rate the company
-- justifies, so the worksheet passes those loans to interestDeductionLimits
-- of @kledg/law. Additive: two nullable columns, null meaning not answered.

-- AlterTable
ALTER TABLE "loans" ADD COLUMN "lenderLink" TEXT;
ALTER TABLE "loans" ADD COLUMN "marketRateBp" INTEGER;

ALTER TABLE "loans" ADD CONSTRAINT "loans_lender_link_check" CHECK ("lenderLink" IS NULL OR "lenderLink" IN ('related', 'associate', 'other'));
ALTER TABLE "loans" ADD CONSTRAINT "loans_market_rate_check" CHECK ("marketRateBp" IS NULL OR ("marketRateBp" >= 0 AND "marketRateBp" <= 10000));
