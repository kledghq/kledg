/**
 * Entry numbering.
 *
 * Definitive numbers are assigned at validation, never at draft creation:
 * the FEC field EcritureNum is "le numéro sur une séquence continue de
 * l'écriture comptable" (LPF art. A47 A-1) and the numbering "doit être
 * croissante dans le temps et ne pas comporter de rupture" (BOI-CF-IOR-60-40-20
 * § 100), the validation date being the moment a draft becomes definitive by
 * receiving its identifier (same BOFiP, § 250). A draft that is deleted
 * therefore never leaves a gap.
 *
 * Kledg numbers entries with one sequence per fiscal year shared by all
 * journals (1, 2, 3, ...), number 1 kept for the opening entry while the
 * previous year is not closed (openingNumbering, LPF art. A47 A-1, VII 3°), which BOI-CF-IOR-60-40-20 § 100 allows as well as
 * one sequence per journal. The sequence restarts at 1 each fiscal year
 * (entryNumber is unique per fiscal year). Numbers are assigned under a
 * transaction-scoped advisory lock per fiscal year, so concurrent validations
 * never collide nor skip a number.
 *
 * A fiscal year imported from a FEC numbered per journal keeps that
 * numbering (#127): its entries are imported as "<journal>-<number>"
 * (lib/import/fec/plan.ts, "VT-12"), and once a year holds such entries
 * sharing a number across journals, each journal continues its own
 * sequence ("VT-13", "AC-81"). One global sequence on top of it would break both: journal AC
 * would jump from 80 to 102, and the FEC check would report the gap.
 *
 * Drafts carry a provisional number "BR-<random>". The next definitive
 * number reads the largest sequence number of the validated entries with
 * one indexed query (kledg_entry_sequence, the SQL twin of sequentialPartOf,
 * migration 20261125100000_entry_number_sequence), not every entry of the
 * year: bulk validation stays linear.
 */

import { randomBytes } from 'crypto'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import * as Lpf_a47_a_1 from '@kledg/law/Lpf_a47_a_1'
import { date, textInForce } from '@kledg/law/valeurs'
import { isOpeningJournal } from '@/lib/fec/format'
import { todayParis } from '@/lib/accounting/entry-date'

/**
 * Largest sequence number a fiscal year can reach. Longer numbers are not part
 * of the sequence: legacy rule entries were numbered "TR-<timestamp>"
 * (13 digits), and counting them made the next number jump to the timestamp.
 */
const MAX_SEQUENTIAL_DIGITS = 9

/** Prefix of provisional draft numbers. */
export const PROVISIONAL_PREFIX = 'BR-'

/** Whether an entry number is a provisional draft number. */
export function isProvisionalEntryNumber(entryNumber: string): boolean {
  return entryNumber.startsWith(PROVISIONAL_PREFIX)
}

/** A new provisional number for a draft (unique per fiscal year in practice: 48 random bits). */
export function provisionalEntryNumber(): string {
  return `${PROVISIONAL_PREFIX}${randomBytes(6).toString('hex').toUpperCase()}`
}

/**
 * Sequence number of an entry number: the whole number ("42"), or its last
 * group of digits for composed formats ("2026-2" -> 2, "OD-42" -> 42).
 * Null when there is none, it is not sequential (timestamps) or provisional.
 */
export function sequentialPartOf(entryNumber: string): number | null {
  if (isProvisionalEntryNumber(entryNumber)) return null
  const groups = entryNumber.match(/\d+/g)
  const last = groups?.[groups.length - 1]
  if (!last) return null
  const digits = last.replace(/^0+(?=\d)/, '')
  if (digits.length > MAX_SEQUENTIAL_DIGITS) return null
  return parseInt(digits, 10)
}

type EntryReader = Pick<Prisma.TransactionClient, '$queryRaw'>

/**
 * Serializes numbering in a fiscal year until the end of the transaction.
 * Same key as lib/reconciliation, so reconciliation drafts and validations
 * wait for each other.
 */
export async function lockEntryNumbering(
  db: Pick<Prisma.TransactionClient, '$executeRaw'>,
  fiscalYearId: string,
): Promise<void> {
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:entry-number:${fiscalYearId}`}))`
}

/**
 * The number after the highest one given in a sequence, 1 for the first
 * (@kledg/law Lpf_a47_a_1.prochainNumero: « séquence continue », LPF art. A47 A-1, VII
 * and VIII). `asOf`: the day the number is given. Before the version the
 * library holds (2013), the same rule: one more than the highest.
 */
export function followingEntryNumber(highest: number, asOf: string = todayParis(), opening = false): number {
  if (!textInForce(Lpf_a47_a_1, asOf)) return Math.max(highest, 0) + 1
  if (highest > 0 && !Number.isSafeInteger(highest)) throw new RangeError(`highest must be a whole number, got ${highest}`)
  const law = Lpf_a47_a_1.prochainNumero({ dateAppreciationIn: date(asOf), numerosIn: highest > 0 ? [BigInt(highest)] : [], numerosDeRepriseIn: [], repriseDesSoldesIn: opening })
  return Number(law.numero)
}

/**
 * Next definitive number of a fiscal year: one more than the largest
 * sequence number of its validated entries (index
 * accounting_entries_validated_sequence_idx). Call under lockEntryNumbering
 * when the number is assigned.
 */
export async function nextDefinitiveEntryNumber(
  fiscalYearId: string,
  db: EntryReader = prisma,
  journal?: { id: string; code: string },
): Promise<string> {
  if (journal && (await numberedPerJournal(fiscalYearId, db))) {
    const [row] = await db.$queryRaw<Array<{ max: bigint | null }>>`
      SELECT max(kledg_entry_sequence("entryNumber")) AS max
      FROM "accounting_entries"
      WHERE "fiscalYearId" = ${fiscalYearId} AND "status" = 'validated' AND "journalId" = ${journal.id}`
    return `${journal.code}-${followingEntryNumber(Number(row?.max ?? 0))}`
  }
  const [row] = await db.$queryRaw<Array<{ max: bigint | null; first_free: boolean; opening_expected: boolean }>>`
    SELECT
      max(kledg_entry_sequence(e."entryNumber")) AS max,
      NOT bool_or(kledg_entry_sequence(e."entryNumber") = 1) IS TRUE AS first_free,
      EXISTS (
        SELECT 1 FROM "fiscal_years" f JOIN "fiscal_years" p ON p."companyId" = f."companyId" AND p."endDate" < f."startDate"
        WHERE f."id" = ${fiscalYearId} AND NOT p."isClosed"
          AND EXISTS (SELECT 1 FROM "accounting_entries" pe WHERE pe."fiscalYearId" = p."id" AND pe."status" = 'validated')
      ) AS opening_expected
    FROM "accounting_entries" e
    WHERE e."fiscalYearId" = ${fiscalYearId} AND e."status" = 'validated'`
  const max = Number(row?.max ?? 0)
  const opening = journal !== undefined && isOpeningJournal(journal.code)
  const order = openingNumbering({ max, firstFree: row?.first_free ?? true, openingExpected: row?.opening_expected ?? false, opening })
  return String(order)
}

/**
 * The number an entry takes in a global sequence: the one after the highest
 * (`followingEntryNumber`), except that the opening entry carries the first
 * one (LPF art. A47 A-1, VII 3°, GAPS 117): while the previous fiscal year,
 * with validated entries, is not closed, its opening entry is still to come,
 * so number 1 is kept for it and the other entries start at 2; the opening
 * entry then takes number 1 when it is free. Reserving number 1 is Kledg's
 * choice (the article only says the first numbers go to those entries).
 */
export function openingNumbering(input: { max: number; firstFree: boolean; openingExpected: boolean; opening: boolean; asOf?: string }): number {
  if (input.opening && input.firstFree && input.max >= 2) return 1
  if (!input.opening && input.max === 0 && input.openingExpected) return 2
  return followingEntryNumber(input.max, input.asOf, input.opening)
}

/**
 * Whether a fiscal year is numbered per journal (#127): two of its
 * validated entries of different journals, each numbered "<its
 * journal>-<number>", share a sequence number (the rule the FEC import
 * and check apply). Older global numbers in that form ("OD-42", "VT-43")
 * never share one, so they stay one sequence.
 */
export async function numberedPerJournal(fiscalYearId: string, db: EntryReader = prisma): Promise<boolean> {
  const [row] = await db.$queryRaw<Array<{ found: boolean }>>`
    WITH prefixed AS (
      SELECT e."journalId", kledg_entry_sequence(e."entryNumber") AS seq
      FROM "accounting_entries" e JOIN "journals" j ON j."id" = e."journalId"
      WHERE e."fiscalYearId" = ${fiscalYearId} AND e."status" = 'validated'
        AND left(e."entryNumber", length(j."code") + 1) = j."code" || '-'
    )
    SELECT EXISTS (
      SELECT 1 FROM prefixed WHERE seq IS NOT NULL GROUP BY seq HAVING count(DISTINCT "journalId") > 1
    ) AS found`
  return row?.found ?? false
}
