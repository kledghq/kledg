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
  CHECK ("kind" IN ('accounts-approval', 'dividend-distribution', 'capital-increase', 'capital-reduction', 'president-appointment', 'president-revocation', 'regulated-agreement', 'seat-transfer', 'share-transfer-approval', 'other'));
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
