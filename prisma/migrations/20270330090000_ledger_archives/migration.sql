-- Archives of the ledger by period (CGI art. 286, I, 3° bis until 2026, CIBS
-- art. L216-40 from 2027; BOI-TVA-DECLA-30-10-30 § 220 to 260): the data of
-- a closed period frozen once, with the FEC of the period, a French notice
-- and a manifest, in a ZIP kept in the row with its SHA-256. Append only, as
-- the seals they rest on (ledger_seals): an archive is never changed or
-- deleted, except with its company (purge or cascade).

CREATE TABLE "ledger_archives" (
  "id" TEXT NOT NULL,
  "companyId" TEXT NOT NULL,
  "fiscalYearId" TEXT NOT NULL,
  "sealId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "periodStart" DATE NOT NULL,
  "periodEnd" DATE NOT NULL,
  "entryCount" INTEGER NOT NULL,
  "entriesHash" TEXT NOT NULL,
  "sealHash" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "sha256" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "content" BYTEA NOT NULL,
  "keepUntil" DATE NOT NULL,
  "createdById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ledger_archives_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ledger_archives_companyId_idx" ON "ledger_archives"("companyId");
CREATE INDEX "ledger_archives_sealId_idx" ON "ledger_archives"("sealId");
CREATE UNIQUE INDEX "ledger_archives_fiscalYearId_periodEnd_key" ON "ledger_archives"("fiscalYearId", "periodEnd");
ALTER TABLE "ledger_archives" ADD CONSTRAINT "ledger_archives_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ledger_archives" ADD CONSTRAINT "ledger_archives_fiscalYearId_fkey" FOREIGN KEY ("fiscalYearId") REFERENCES "fiscal_years"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ledger_archives" ADD CONSTRAINT "ledger_archives_sealId_fkey" FOREIGN KEY ("sealId") REFERENCES "ledger_seals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ledger_archives" ADD CONSTRAINT "ledger_archives_reason_check" CHECK ("reason" IN ('period_lock', 'closing'));
ALTER TABLE "ledger_archives" ADD CONSTRAINT "ledger_archives_period_check" CHECK ("periodEnd" >= "periodStart");
ALTER TABLE "ledger_archives" ADD CONSTRAINT "ledger_archives_hash_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$' AND "entriesHash" ~ '^[0-9a-f]{64}$' AND "sealHash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "ledger_archives" ADD CONSTRAINT "ledger_archives_size_check" CHECK ("sizeBytes" = octet_length("content"));

CREATE OR REPLACE FUNCTION kledg_guard_ledger_archive() RETURNS trigger
SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF pg_trigger_depth() > 1 OR kledg_company_purge() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'KLEDG_IMMUTABLE_ARCHIVE: une archive du grand livre ne se modifie ni ne se supprime' USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ledger_archives_guard"
  BEFORE UPDATE OR DELETE ON "ledger_archives"
  FOR EACH ROW EXECUTE FUNCTION kledg_guard_ledger_archive();

-- Row level security: company table
ALTER TABLE "ledger_archives" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "ledger_archives" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "ledger_archives" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "ledger_archives" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "ledger_archives" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
