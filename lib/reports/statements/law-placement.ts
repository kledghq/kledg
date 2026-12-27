/**
 * Where @kledg/law puts the balance of an account in the models of the
 * annual statements: PCG art. 821-1 and 821-2 (système de base, forms 2050
 * to 2053) and art. 822-1 and 822-2 (système abrégé, forms 2033-A and
 * 2033-B), with the tables of the ANC commentaries IR4 ("à titre
 * indicatif"). The tables follow the chart of règlement ANC n° 2022-06 and
 * apply to fiscal years opened from 1 January 2025.
 *
 * Two uses:
 * - the default layouts (default-pcg-config-*.ts) take the accounts of each
 *   line from the law (`lawAccountCodes`), plus the accounts the tables leave
 *   to the preparer, marked "Kledg choice" there;
 * - the allocation (allocation.ts) asks the law whether an account goes to a
 *   different poste with a debit and a credit balance (`balanceSignRule`):
 *   the tables mark only 44, 45, 51 and 52 "(D)" / "(C)".
 */

import * as Pcg_1121_1 from '@kledg/law/Pcg_1121_1'
import * as Pcg_821_1 from '@kledg/law/Pcg_821_1'
import * as Pcg_821_2 from '@kledg/law/Pcg_821_2'
import * as Pcg_822_1 from '@kledg/law/Pcg_822_1'
import * as Pcg_822_2 from '@kledg/law/Pcg_822_2'
import { date } from '@kledg/law/valeurs'

export type StatementVariant = 'complete' | 'simplified'
export type Kind = 'balance-sheet' | 'income-statement'
export type Balance = 'debit' | 'credit'

/**
 * The first day of the fiscal years the default layouts are drawn up for:
 * the chart of règlement ANC n° 2022-06 in the consolidation of 1 January
 * 2026, the one the IR4 tables of @kledg/law are read in. A layout is stored
 * per company, not per fiscal year; the allocation asks the law with the
 * first day of the year it draws up.
 */
export const DEFAULT_LAYOUT_AS_OF = '2026-01-01'

export interface Placement {
  /** The poste of the model, as the module names it ('Disponibilites'). */
  line: string
  /** The column of the model ('Brut', 'AmortissementsEtDepreciations', 'Passif'; 'Produits', 'Charges'). */
  column: string
}

/** The column of the balance sheet for the amortissements et dépréciations. */
export const DEPRECIATION_COLUMN = 'AmortissementsEtDepreciations' satisfies Pcg_821_1.Colonne['tag'] & Pcg_822_1.Colonne['tag']

/**
 * The numbers formed by the first digits of an account number, from the
 * first digit to the whole number ('512' gives 5, 51, 512), as the
 * `posteDuCompte` scopes read it (the table's "51" names every account that
 * starts with 51); null when the code is not an account number (letters,
 * leading 0).
 */
function startsOf(code: string): bigint[] | null {
  if (!/^[1-9]\d{0,17}$/.test(code)) return null
  return Array.from({ length: code.length }, (_, k) => BigInt(code.slice(0, k + 1)))
}

function placementsOf(kind: Kind, variant: StatementVariant, code: string, asOf: string, balance: Balance): Placement[] | null {
  const starts = startsOf(code)
  // Not an account number: the tables name no such account.
  if (starts === null) return []
  const day = date(asOf)
  const sheet = { dateAppreciationIn: day, debutsDuNumeroIn: starts, soldeDebiteurIn: balance === 'debit' }
  const income = { dateAppreciationIn: day, debutsDuNumeroIn: starts }
  const r =
    kind === 'balance-sheet'
      ? variant === 'complete' ? Pcg_821_1.posteDuCompte(sheet) : Pcg_822_1.posteDuCompte(sheet)
      : variant === 'complete' ? Pcg_821_2.posteDuCompte(income) : Pcg_822_2.posteDuCompte(income)
  return r.applicable ? r.affectations.map((a) => ({ line: a.poste.tag, column: a.colonne.tag })) : null
}

const cache = new Map<string, Placement[] | null>()

/** Where the table of the model puts the balance of an account (PCG art. 821-1, 821-2, 822-1, 822-2, `posteDuCompte`, commentaries IR4): its postes, none when it does not name it, null when no table applies on `asOf`. */
export function placements(kind: Kind, variant: StatementVariant, code: string, asOf: string, balance: Balance): Placement[] | null {
  const key = `${kind}:${variant}:${asOf}:${balance}:${code}`
  if (!cache.has(key)) cache.set(key, placementsOf(kind, variant, code, asOf, balance))
  return cache.get(key)!
}

/**
 * - by-sign: the table sends a debit and a credit balance to different
 *   postes ("(D)" / "(C)": 44, 45, 51, 52...); the balance goes to a line of
 *   its sign;
 * - fixed: the same poste whatever the sign; a balance of the other sign is
 *   shown there as a negative amount;
 * - unnamed: the table does not name the account; Kledg routes the balance
 *   by its sign, as before the tables were read (Kledg choice);
 * - not-applicable: no table for that date (fiscal years opened before
 *   1 January 2025); Kledg routes by sign and the statement says so.
 */
export type SignRule = 'by-sign' | 'fixed' | 'unnamed' | 'not-applicable'

const key = (p: Placement[]) => p.map((x) => `${x.line}:${x.column}`).sort().join('|')

/** How the balance of an account goes to the balance sheet, by its sign (PCG art. 821-1, 822-1, IR4). */
export function balanceSignRule(variant: StatementVariant, code: string, asOf: string): SignRule {
  const debit = placements('balance-sheet', variant, code, asOf, 'debit')
  const credit = placements('balance-sheet', variant, code, asOf, 'credit')
  if (debit === null || credit === null) return 'not-applicable'
  if (debit.length === 0 && credit.length === 0) return 'unnamed'
  return key(debit) === key(credit) ? 'fixed' : 'by-sign'
}

/** Whether the IR4 tables apply to a fiscal year opened on `asOf`. */
export function placementTablesApply(asOf: string): boolean {
  return placements('balance-sheet', 'complete', '512', asOf, 'debit') !== null
}

/** The postes of the model a line of a Kledg layout shows. */
export interface LawLine {
  /** Postes of the models (`Pcg_821_1.Poste` tags and the like). */
  postes: readonly string[]
  /**
   * Only the accounts starting with one of these numbers: the form splits a
   * poste of the model on several lines (En-cours de biens / de services on
   * the 2050, the autres dettes of the 2033-A...).
   */
  within?: readonly string[]
  /** Not the accounts starting with one of these numbers (an account the table puts on several postes, shown on another line). */
  except?: readonly string[]
}

const charts = new Map<string, { codes: string[]; set: Set<string> }>()

function chart(kind: Kind, asOf: string) {
  const k = `${kind}:${asOf}`
  if (!charts.has(k)) {
    const classes = kind === 'balance-sheet' ? /^[1-5]/ : /^[67]/
    const codes = Pcg_1121_1.planDeComptes({ dateAppreciationIn: date(asOf) }).comptes.map(String).filter((c) => classes.test(c))
    charts.set(k, { codes, set: new Set(codes) })
  }
  return charts.get(k)!
}

/**
 * The account numbers of a line, as the prefixes of a layout: every account
 * of the chart (PCG art. 1121-1) the table places on one of the postes, in
 * either sign, keeping only the shortest number of each branch (its
 * subdivisions follow it, the longest prefix wins in allocation.ts).
 * `column`: the main column, or the Amortissements et dépréciations column
 * of the balance sheet.
 */
export function lawAccountCodes(
  kind: Kind,
  variant: StatementVariant,
  line: LawLine,
  column: 'main' | 'depreciation' = 'main',
  asOf: string = DEFAULT_LAYOUT_AS_OF
): string[] {
  const { codes, set } = chart(kind, asOf)
  if (codes.length === 0) throw new Error(`No chart of accounts in @kledg/law for fiscal years opened on ${asOf}`)
  const postes = new Set(line.postes)
  const inLine = (code: string): boolean => {
    if (line.within && !line.within.some((w) => code.startsWith(w))) return false
    if (line.except?.some((e) => code.startsWith(e))) return false
    const signs: Balance[] = kind === 'balance-sheet' ? ['debit', 'credit'] : ['debit']
    return signs.some((s) =>
      (placements(kind, variant, code, asOf, s) ?? []).some(
        (p) => postes.has(p.line) && (column === 'depreciation') === (p.column === DEPRECIATION_COLUMN)
      )
    )
  }
  const parentOf = (code: string): string | null => {
    for (let n = code.length - 1; n >= 1; n--) if (set.has(code.slice(0, n))) return code.slice(0, n)
    return null
  }
  return codes.filter((code) => {
    if (!inLine(code)) return false
    const parent = parentOf(code)
    return !(parent && inLine(parent))
  })
}
