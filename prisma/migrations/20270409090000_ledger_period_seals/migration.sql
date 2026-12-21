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
