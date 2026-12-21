-- Accounting and closing (fixed assets, closing exchange rates, labels lock, provisions, ledger archives and seals).
--
-- The unreleased migrations of this area, squashed before the release
-- (no database outside development ran them), in their original order. They
-- replace:
--   20270122093000_fixed_asset_vat_and_used
--   20270203090000_closing_exchange_rates
--   20270207090000_fixed_asset_entry_mode_gift_beneficiary
--   20270210090000_fixed_asset_vat_change_of_use_date
--   20270213090000_validated_labels_lock
--   20270215090000_provision_tax_nature
--   20270323090000_disposal_universality_transfer
--   20270330090000_ledger_archives
--   20270409090000_ledger_period_seals

-- ===== Fixed assets: VAT regularisations and used assets =====
-- Fixed assets: what the declining method and the VAT regularisations need.
--
-- acquiredUsed: an asset already used when the company acquired it is excluded
-- from declining depreciation (CGI ann. II art. 22, last paragraph).
-- initialVat and the three reference coefficients: the "taxe initiale" and the
-- coefficients of the initial deduction (CGI ann. II art. 207, V), from which
-- Kledg computes the yearly regularisations by fifths and twentieths (art.
-- 207, II), the global regularisation on a disposal (art. 207, III) and, from
-- 2027-01-01, the yearly deduction of an investment good (CIBS art. L223-24
-- to L223-26 and L231-31). A null coefficient reads as 100.
--
-- Additive: new columns only, nullable or with a default.

ALTER TABLE "fixed_assets" ADD COLUMN "acquiredUsed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "fixed_assets" ADD COLUMN "initialVat" DECIMAL(15,2);
ALTER TABLE "fixed_assets" ADD COLUMN "vatLiabilityPercent" INTEGER;
ALTER TABLE "fixed_assets" ADD COLUMN "vatTaxationPercent" INTEGER;
ALTER TABLE "fixed_assets" ADD COLUMN "vatAdmissionPercent" INTEGER;

ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_initial_vat_check" CHECK ("initialVat" IS NULL OR "initialVat" >= 0);
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_vat_percents_check" CHECK (
  ("vatLiabilityPercent" IS NULL OR ("vatLiabilityPercent" >= 0 AND "vatLiabilityPercent" <= 100))
  AND ("vatTaxationPercent" IS NULL OR ("vatTaxationPercent" >= 0 AND "vatTaxationPercent" <= 100))
  AND ("vatAdmissionPercent" IS NULL OR ("vatAdmissionPercent" >= 0 AND "vatAdmissionPercent" <= 100))
);

-- ===== Closing exchange rates =====
-- Closing rate of a foreign currency per fiscal year (PCG art. 420-5 and
-- 420-7, docs/provisions-et-subventions.md): the rate the receivables,
-- debts and cash in that currency are converted at, kept so the year-end
-- work reads it again instead of receiving it with each preparation.
-- globalPosition: the user states that the unrealised losses and gains of
-- the currency form an overall exchange position, which limits the
-- provision to the excess of the losses over the gains (PCG art. 420-6, 3°).

-- CreateTable
CREATE TABLE "closing_exchange_rates" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "rate" DECIMAL(19,10) NOT NULL,
    "globalPosition" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "closing_exchange_rates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "closing_exchange_rates_companyId_idx" ON "closing_exchange_rates"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "closing_exchange_rates_fiscalYearId_currency_key" ON "closing_exchange_rates"("fiscalYearId", "currency");

-- AddForeignKey
ALTER TABLE "closing_exchange_rates" ADD CONSTRAINT "closing_exchange_rates_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "closing_exchange_rates" ADD CONSTRAINT "closing_exchange_rates_fiscalYearId_companyId_fkey" FOREIGN KEY ("fiscalYearId", "companyId") REFERENCES "fiscal_years"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- A rate is a positive number of euros for one unit of a foreign currency (ISO 4217, never the euro)
ALTER TABLE "closing_exchange_rates" ADD CONSTRAINT "closing_exchange_rates_values_check"
  CHECK ("rate" > 0 AND "currency" ~ '^[A-Z]{3}$' AND "currency" <> 'EUR');

-- The rates of a closed fiscal year are as closed: no insert, update or delete
CREATE TRIGGER "closing_exchange_rates_closed_year_lock"
BEFORE INSERT OR UPDATE OR DELETE ON "closing_exchange_rates"
FOR EACH ROW EXECUTE FUNCTION kledg_lock_closed_year_adjustments();

-- Row level security: company table
ALTER TABLE "closing_exchange_rates" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "kledg_rls_select" ON "closing_exchange_rates" FOR SELECT USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_insert" ON "closing_exchange_rates" FOR INSERT WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_update" ON "closing_exchange_rates" FOR UPDATE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[]))) WITH CHECK (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));
CREATE POLICY "kledg_rls_delete" ON "closing_exchange_rates" FOR DELETE USING (((SELECT kledg_rls_unrestricted()) OR "companyId" = ANY ((SELECT kledg_rls_company_ids())::text[])));

-- ===== Fixed assets: entry mode; expense lines: gift beneficiary =====
-- Fixed assets: how the asset entered the books (GAPS 96).
--
-- PCG art. 213-1 values an asset at its acquisition cost (acquired for a
-- price), its production cost (produced) or its market value (acquired free
-- of charge, or by exchange: art. 213-3); art. 213-2 gives a contribution in
-- kind the values of the traité d'apport. Kledg checked every asset as a
-- purchase: acquisitionType records the mode, and the PCG checks of
-- lib/pcg/services/fixed-assets.ts read it.
--
-- Expense lines: who received a gift (GAPS 53).
--
-- CGI ann. IV art. 28-00 A: the VAT of a gift stays deductible up to a value
-- "par objet et par an pour un même bénéficiaire". giftBeneficiary names the
-- beneficiary of a GIFTS line, so the gifts of a year to the same beneficiary
-- are summed (lib/expense-reports/gift-ceiling.ts). Null: checked per line.
--
-- Additive: one column with a default, one nullable column.

ALTER TABLE "fixed_assets" ADD COLUMN "acquisitionType" TEXT NOT NULL DEFAULT 'purchase';
ALTER TABLE "fixed_assets" ADD CONSTRAINT "fixed_assets_acquisition_type_check" CHECK (
  "acquisitionType" IN ('purchase', 'production', 'contribution', 'exchange', 'gift')
);

ALTER TABLE "expense_lines" ADD COLUMN "giftBeneficiary" TEXT;

-- ===== Fixed assets: change of use =====
-- Day of the last change of use of a fixed asset regularised from 2027
-- (CIBS art. L223-32 to L223-34): its next calendar year is the year of
-- taking into account of the yearly regularisations (art. L223-31 and
-- L223-34, lib/vat-deduction/fixed-asset-regularisation.ts).

ALTER TABLE "fixed_assets" ADD COLUMN "vatChangeOfUseDate" TIMESTAMP(3);

-- ===== Labels of validated entries =====
-- Labels of the journals and accounts carried by validated entries (GAPS
-- 120). Additive: functions replaced, no column, no backfill, no entry
-- rewritten.
--
-- The FEC gives back JournalLib and CompteLib for each line (LPF art. A47
-- A-1): renaming a journal or an account rewrites the validated entries that
-- use it, and a validated entry is final (PCG art. 1031-3). Before, a label
-- stayed editable until the fiscal year was closed; now it is frozen as soon
-- as a validated entry uses it, like the code. The application refuses first
-- with a French message (lib/accounting/manage-accounts.service.ts,
-- manage-journals.service.ts, entryCanChange of @kledg/law).

CREATE OR REPLACE FUNCTION kledg_guard_journal_reference() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."code" IS DISTINCT FROM OLD."code" AND EXISTS (
    SELECT 1 FROM "accounting_entries" WHERE "journalId" = OLD."id" AND "status" = 'validated'
  ) THEN
    RAISE EXCEPTION 'KLEDG_LEDGER_REFERENCE: le journal % porte des écritures validées : son code ne peut plus changer', OLD."code"
      USING ERRCODE = 'P0001';
  END IF;
  IF NEW."label" IS DISTINCT FROM OLD."label" AND NOT kledg_closed_year_bypass() AND EXISTS (
    SELECT 1 FROM "accounting_entries" e JOIN "fiscal_years" f ON f."id" = e."fiscalYearId"
    WHERE e."journalId" = OLD."id" AND f."isClosed"
  ) THEN
    RAISE EXCEPTION 'KLEDG_LEDGER_REFERENCE: le journal % porte des écritures d''un exercice clôturé : son libellé ne peut plus changer', OLD."code"
      USING ERRCODE = 'P0001';
  END IF;
  IF NEW."label" IS DISTINCT FROM OLD."label" AND NOT kledg_closed_year_bypass() AND EXISTS (
    SELECT 1 FROM "accounting_entries" WHERE "journalId" = OLD."id" AND "status" = 'validated'
  ) THEN
    RAISE EXCEPTION 'KLEDG_LEDGER_REFERENCE: le journal % porte des écritures validées : son libellé ne peut plus changer', OLD."code"
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION kledg_guard_account_reference() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."code" IS DISTINCT FROM OLD."code" AND EXISTS (
    SELECT 1 FROM "entry_lines" l JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    WHERE l."accountId" = OLD."id" AND e."status" = 'validated'
  ) THEN
    RAISE EXCEPTION 'KLEDG_LEDGER_REFERENCE: le compte % porte des écritures validées : son numéro ne peut plus changer', OLD."code"
      USING ERRCODE = 'P0001';
  END IF;
  IF (NEW."code" IS DISTINCT FROM OLD."code" OR NEW."label" IS DISTINCT FROM OLD."label")
     AND NOT kledg_closed_year_bypass()
     AND EXISTS (SELECT 1 FROM "fiscal_years" WHERE "id" = OLD."fiscalYearId" AND "isClosed") THEN
    RAISE EXCEPTION 'KLEDG_LEDGER_REFERENCE: le compte % appartient à un exercice clôturé : il ne peut plus changer', OLD."code"
      USING ERRCODE = 'P0001';
  END IF;
  IF NEW."label" IS DISTINCT FROM OLD."label" AND NOT kledg_closed_year_bypass() AND EXISTS (
    SELECT 1 FROM "entry_lines" l JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    WHERE l."accountId" = OLD."id" AND e."status" = 'validated'
  ) THEN
    RAISE EXCEPTION 'KLEDG_LEDGER_REFERENCE: le compte % porte des écritures validées : son libellé ne peut plus changer', OLD."code"
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

-- ===== Provisions: tax nature =====
-- What a provision covers for its tax deductibility (CGI art. 39, 1, 5° and
-- 2, `provisionDeductibility` of @kledg/law, lib/provisions/tax.ts). Until
-- now the deductibility was a flag set by account (1514 and 1521 not
-- deductible); the flag stays as "conditions of art. 39, 1, 5° met" and the
-- nature carries the rest. Existing provisions: fines (1514) take the
-- nature of art. 39, 2, the 1521 marked not deductible the nature of
-- retirement allowances; their flag is unchanged, so nothing they gave
-- before changes.

CREATE TYPE "ProvisionTaxNature" AS ENUM (
  'PROBABLE_LOSS_OR_CHARGE',
  'RETIREMENT',
  'LOSS_ON_CONTRACT_IN_PROGRESS',
  'UNSOLD_STOCK_MARKETING',
  'ARTWORK',
  'LENT_PLEDGED_OR_REPO_SECURITIES',
  'REAL_ESTATE_COMPANY_SHARES',
  'ECONOMIC_REDUNDANCY',
  'EXCHANGE_RISK_ON_OPTED_LOANS',
  'INVESTMENT_PROPERTY_IMPAIRMENT',
  'FINES_AND_PENALTIES'
);

ALTER TABLE "provisions" ADD COLUMN "taxNature" "ProvisionTaxNature" NOT NULL DEFAULT 'PROBABLE_LOSS_OR_CHARGE';

UPDATE "provisions" SET "taxNature" = 'FINES_AND_PENALTIES' WHERE "accountCode" LIKE '1514%';
UPDATE "provisions" SET "taxNature" = 'RETIREMENT' WHERE "accountCode" LIKE '1521%' AND "taxDeductible" = false;

-- ===== Fixed assets: transfer of a universality =====
-- The transfer of a universality of goods recorded with the sale of a fixed asset (CGI art. 257 bis; CIBS art. L211-107 and L211-108 from 2027),
-- and whether the buyer is liable to VAT, read by vatBusinessTransfer for the VAT cessation deadline.
ALTER TABLE "fixed_assets" ADD COLUMN "disposalUniversalityTransfer" BOOLEAN;
ALTER TABLE "fixed_assets" ADD COLUMN "disposalBuyerLiableToVat" BOOLEAN;

-- ===== Ledger archives =====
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

-- ===== Seals of an archived period =====
-- Seals of an archived period (GAPS 238, lib/accounting/integrity): the seal an
-- archive rests on covers the validated entries dated in its period, not the
-- whole fiscal year. A seal with a period carries its first and last day; the
-- seals of the period locks and closings keep none and still cover the year.
-- Additive: two nullable columns on a table that already has row level
-- security, a check and a new function.

-- AlterTable
ALTER TABLE "ledger_seals" ADD COLUMN "periodStart" DATE;
ALTER TABLE "ledger_seals" ADD COLUMN "periodEnd" DATE;
ALTER TABLE "ledger_seals" ADD CONSTRAINT "ledger_seals_period_check"
  CHECK (("periodStart" IS NULL) = ("periodEnd" IS NULL) AND ("periodEnd" IS NULL OR "periodEnd" >= "periodStart"));

-- Seal of the validated entries of a fiscal year dated from `period_from` to `period_to` and hashed up to `through`
-- (all of them when null), in hashing order: kledg_ledger_seal restricted to the days of a period.
CREATE OR REPLACE FUNCTION kledg_ledger_period_seal(fiscal_year_id text, period_from timestamp, period_to timestamp, through timestamp)
RETURNS TABLE (entry_count integer, last_hashed_at timestamp, seal_hash text)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT count(*)::integer, max(e."hashedAt"),
    encode(sha256(convert_to(coalesce(string_agg(e."id" || ':' || coalesce(e."contentHash", ''), E'\n' ORDER BY e."hashedAt", e."id"), ''), 'UTF8')), 'hex')
  FROM "accounting_entries" e
  WHERE e."fiscalYearId" = fiscal_year_id AND e."status" = 'validated'
    AND e."date" >= period_from AND e."date" <= period_to
    AND (through IS NULL OR e."hashedAt" <= through)
$$;
