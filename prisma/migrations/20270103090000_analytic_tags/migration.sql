-- Analytic accounting (#197, docs/analytique.md): axes, their tags, and the
-- share of each income or expense line given to a tag.
--
-- Kept outside the ledger on purpose: the PCG has no analytic class since
-- 2014 (PCG 2026 art. 1131-1, eight classes) and the FEC carries no analytic
-- field, so a tag never changes an entry, its content hash or the FEC. A
-- validated entry may be tagged afterwards; once its fiscal year is closed,
-- its tags no longer change, like the books they split (PCG art. 1031-4).
--
-- analytic_tags references its axis on (axisId, companyId), and an
-- allocation its tag on (tagId, axisId, companyId): a tag is always of its
-- axis's company, an allocation of its tag's axis and company. The trigger
-- below checks that the line belongs to the same company and that its
-- fiscal year is open.

-- CreateTable
CREATE TABLE "analytic_axes" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "analytic_axes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "analytic_tags" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "axisId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "analytic_tags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entry_line_allocations" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "entryLineId" TEXT NOT NULL,
    "axisId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "entry_line_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "analytic_axes_companyId_idx" ON "analytic_axes"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "analytic_axes_companyId_name_key" ON "analytic_axes"("companyId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "analytic_axes_id_companyId_key" ON "analytic_axes"("id", "companyId");

-- CreateIndex
CREATE INDEX "analytic_tags_companyId_idx" ON "analytic_tags"("companyId");

-- CreateIndex
CREATE INDEX "analytic_tags_axisId_companyId_idx" ON "analytic_tags"("axisId", "companyId");

-- CreateIndex
CREATE UNIQUE INDEX "analytic_tags_axisId_name_key" ON "analytic_tags"("axisId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "analytic_tags_id_axisId_companyId_key" ON "analytic_tags"("id", "axisId", "companyId");

-- CreateIndex
CREATE INDEX "entry_line_allocations_entryLineId_axisId_idx" ON "entry_line_allocations"("entryLineId", "axisId");

-- CreateIndex
CREATE INDEX "entry_line_allocations_tagId_axisId_companyId_idx" ON "entry_line_allocations"("tagId", "axisId", "companyId");

-- CreateIndex
CREATE INDEX "entry_line_allocations_companyId_idx" ON "entry_line_allocations"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "entry_line_allocations_entryLineId_tagId_key" ON "entry_line_allocations"("entryLineId", "tagId");

-- AddForeignKey
ALTER TABLE "analytic_axes" ADD CONSTRAINT "analytic_axes_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytic_tags" ADD CONSTRAINT "analytic_tags_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "analytic_tags" ADD CONSTRAINT "analytic_tags_axisId_companyId_fkey" FOREIGN KEY ("axisId", "companyId") REFERENCES "analytic_axes"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entry_line_allocations" ADD CONSTRAINT "entry_line_allocations_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entry_line_allocations" ADD CONSTRAINT "entry_line_allocations_entryLineId_fkey" FOREIGN KEY ("entryLineId") REFERENCES "entry_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entry_line_allocations" ADD CONSTRAINT "entry_line_allocations_tagId_axisId_companyId_fkey" FOREIGN KEY ("tagId", "axisId", "companyId") REFERENCES "analytic_tags"("id", "axisId", "companyId") ON DELETE NO ACTION ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- An allocation belongs to the company of its line, and changes only while
-- the fiscal year of the line's entry is open (the company purge and the
-- maintenance bypass go through kledg_assert_fiscal_year_open). Rows are
-- replaced, never updated in place.
CREATE OR REPLACE FUNCTION kledg_guard_entry_line_allocation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  line_company TEXT;
  entry_year TEXT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'KLEDG_ALLOCATION_IMMUTABLE: an allocation is replaced, never updated';
  END IF;
  SELECT e."companyId", e."fiscalYearId" INTO line_company, entry_year
    FROM "entry_lines" l
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
   WHERE l."id" = CASE WHEN TG_OP = 'DELETE' THEN OLD."entryLineId" ELSE NEW."entryLineId" END;
  -- A line deleted with its draft takes its allocations with it (cascade): nothing left to check
  IF TG_OP = 'INSERT' AND line_company IS DISTINCT FROM NEW."companyId" THEN
    RAISE EXCEPTION 'KLEDG_ALLOCATION_COMPANY: the entry line % is not of the company %', NEW."entryLineId", NEW."companyId";
  END IF;
  PERFORM kledg_assert_fiscal_year_open(entry_year);
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "entry_line_allocations_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "entry_line_allocations"
FOR EACH ROW EXECUTE FUNCTION kledg_guard_entry_line_allocation();

-- Row level security: company table
ALTER TABLE "analytic_axes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "analytic_axes" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "analytic_axes" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "analytic_axes" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "analytic_axes" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- Row level security: company table
ALTER TABLE "analytic_tags" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "analytic_tags" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "analytic_tags" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "analytic_tags" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "analytic_tags" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- Row level security: company table
ALTER TABLE "entry_line_allocations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "entry_line_allocations" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "entry_line_allocations" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "entry_line_allocations" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "entry_line_allocations" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

