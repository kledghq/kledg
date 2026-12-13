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
