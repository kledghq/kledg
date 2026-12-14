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

