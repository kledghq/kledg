/**
 * Accounts of the list of PCG art. 1121-1 as Kledg shows them: the numbers
 * the compiled PCG modules of @kledg/law return (`Pcg_1121_1`,
 * `Pcg_1131_1`, the posting schemes `Pcg_1214_44`...), with their label in
 * the list. Client-safe, so client code and pure rule modules can import it
 * (lib/accounting/pcg-data.ts holds the whole chart Kledg seeds).
 *
 * The compiled modules hold numbers only: the labels of the list
 * (`PCG_ACCOUNT_LIST`, `PCG_2019_ACCOUNT_LIST`) are the one table Kledg
 * still reads from the accounting domain of @kledg/law, here and in
 * pcg-data.ts.
 *
 * The label of the list is the text of the PDF: typographic apostrophes and
 * dashes are made plain, the notes that are not part of the label are left
 * out ("(même ventilation que celle du compte 211)"), and an account the
 * text names inside a note (36, 38, 608, 672, 772) gets the name the note
 * says.
 */

import { PCG_2019_ACCOUNT_LIST, PCG_ACCOUNT_LIST } from '@kledg/law/plan-comptable'
import * as Pcg_1121_1 from '@kledg/law/Pcg_1121_1'
import * as Pcg2019_932_1 from '@kledg/law/Pcg2019_932_1'
import * as Pcg_1131_1 from '@kledg/law/Pcg_1131_1'
import type * as Pcg_1111_1 from '@kledg/law/Pcg_1111_1'
import { UNIT, date, optional, type Integer, type Option } from '@kledg/law/valeurs'

const PARIS_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })

/**
 * The first day of the fiscal year a chart is read for when the caller has
 * none (the chart Kledg seeds, default accounts of a posting): a fiscal year
 * opened today. Which list applies on that day (PCG art. 1121-1, or art.
 * 932-1 for fiscal years opened before 2025, règlement ANC n° 2022-06 art.
 * 27) is for @kledg/law (`Pcg_1121_1.compteDuPlan` answers `applicable:
 * false` before the list of art. 1121-1 holds), never a date written here.
 */
export function currentChartDay(now: Date = new Date()): string {
  // The calendar day in France, as lib/accounting/entry-date.ts todayParis (not imported: this module stays client-safe).
  return PARIS_DAY.format(now)
}

/** An account of the list: its number and its label as the text gives it. */
export interface AccountRef {
  number: string
  label: string
}

export interface ChartAccountRef {
  code: string
  label: string
}

const LABELS: ReadonlyMap<string, string> = new Map(PCG_ACCOUNT_LIST)
const LABELS_2019: ReadonlyMap<string, string> = new Map(PCG_2019_ACCOUNT_LIST.map((a) => [a.account, a.label]))

/** The label of an account in the list of PCG art. 1121-1 (consolidation of 1 January 2026), as the text gives it; null when not in it. */
export function listLabel(number: string): string | null {
  return LABELS.get(number) ?? null
}

/** The label of an account in the list of PCG art. 932-1 (consolidation of 2019); null when not in it. */
export function listLabelBefore2025(number: string): string | null {
  return LABELS_2019.get(number) ?? null
}

/** An account number a compiled PCG scope returns, with its label in the list of art. 1121-1; throws when the list does not hold it (a bug). */
export function listed(n: Integer | number | string): AccountRef {
  const number = String(n)
  const label = LABELS.get(number)
  if (label === undefined) throw new Error(`account ${number} is not in the list of PCG art. 1121-1`)
  return { number, label }
}

/** An optional account number of a compiled PCG scope, as `listed`, or null. */
export function listedOrNull(o: Option<Integer>): AccountRef | null {
  const n = optional(o)
  return n === null ? null : listed(n)
}

/**
 * The account of a role of the list (`Pcg_1121_1.compteDuRole`, `answer`),
 * or, where @kledg/law says the list of art. 1121-1 does not hold yet, of
 * the list of art. 932-1 (`Pcg2019_932_1.compteDuRole`, `before2025`), with
 * its label; null when neither holds on that day.
 */
export function roleAccount(answer: { applicable: boolean; numero: Integer }, before2025: () => { applicable: boolean; numero: Integer }): AccountRef | null {
  if (answer.applicable) return listed(answer.numero)
  const before = before2025()
  return before.applicable ? listedBefore2025(before.numero) : null
}

/** The account that records `role` on `asOf` (`compteDuRole` of PCG art. 1121-1, else of art. 932-1 before 2025), as `roleAccount`. */
export function roleAccountOn(role: Pcg_1121_1.Role['tag'], asOf: string): AccountRef | null {
  const d = date(asOf)
  const now = (Pcg_1121_1.Role as unknown as Record<string, (u: typeof UNIT) => Pcg_1121_1.Role>)[role](UNIT)
  const before = (Pcg2019_932_1.Role as unknown as Record<string, (u: typeof UNIT) => Pcg2019_932_1.Role>)[role]
  return roleAccount(Pcg_1121_1.compteDuRole({ dateAppreciationIn: d, roleIn: now }), () => (before ? Pcg2019_932_1.compteDuRole({ dateAppreciationIn: d, roleIn: before(UNIT) }) : { applicable: false, numero: BigInt(0) }))
}

/** The class of an account code as `Pcg_1111_1.classeDeCompte` takes it: its first digit, -1 when it does not start with one (outside the framework). */
export function accountClassIn(code: string): Pcg_1111_1.ClasseDeCompteIn {
  const first = code.charCodeAt(0) - 48
  return { classeIn: BigInt(first >= 0 && first <= 9 ? first : -1) }
}

/** The kind of accounts of a class (`Pcg_1111_1.classeDeCompte`): Bilan (1 to 5), Gestion (6, 7), Speciaux (8); null outside the framework. */
export function classAccounts(r: Pcg_1111_1.ClasseDeCompte): Pcg_1111_1.Comptes['tag'] | null {
  return optional(r.comptes)?.tag ?? null
}

/** The first digit of an account code, its class number; null when it does not start with a digit. */
export function classDigit(code: string): number | null {
  const first = code.charCodeAt(0) - 48
  return first >= 0 && first <= 9 ? first : null
}

/** A side of a posting scheme of @kledg/law (its `Sens`): debit, credit, or null when the article gives none (NonPrecise). */
export function sideOf(s: { tag: string }): 'debit' | 'credit' | null {
  return s.tag === 'Debit' ? 'debit' : s.tag === 'Credit' ? 'credit' : null
}

/** An optional side of a posting scheme, as `sideOf`, or null. */
export function optionalSideOf(o: Option<{ tag: string }>): 'debit' | 'credit' | null {
  const s = optional(o)
  return s === null ? null : sideOf(s)
}

/** An account number of the list of art. 932-1 (fiscal years opened from 2019 to 2024), with its label there. */
export function listedBefore2025(n: Integer | number | string): AccountRef {
  const number = String(n)
  return { number, label: LABELS_2019.get(number) ?? '' }
}

/** An account number as the compiled PCG scopes take it: -1 when it is not all digits or starts with 0 (never in the list). */
export function accountNumberIn(number: string): bigint {
  return /^[1-9]\d*$/.test(number) ? BigInt(number) : BigInt(-1)
}

/**
 * The input of `Pcg_1131_1.compteDivisionnaire` for an account number: the
 * number, and its leading digits from the longest (shorter than the number)
 * to two digits, the accounts of the list it may subdivide.
 */
export function subdivisionIn(number: string, asOf: string): { dateAppreciationIn: ReturnType<typeof date>; numeroIn: bigint; debutsDuNumeroIn: bigint[] } {
  const digits = /^\d*/.exec(number)?.[0] ?? ''
  const numeric = /^[1-9]\d*$/.test(number)
  const longest = numeric ? digits.length - 1 : digits.length
  const starts: bigint[] = []
  if (digits[0] !== '0') for (let k = longest; k >= 2; k--) starts.push(BigInt(digits.slice(0, k)))
  return { dateAppreciationIn: date(asOf), numeroIn: accountNumberIn(number), debutsDuNumeroIn: starts }
}

/**
 * An account code as `Pcg_1131_1.subdivision` reads it: one integer per
 * character, digits by their value, letters from 10 (A) to 35 (Z), anything
 * else from 100.
 */
export function accountCharacters(code: string): bigint[] {
  return [...code].map((c) => {
    if (c >= '0' && c <= '9') return BigInt(c.charCodeAt(0) - 48)
    if (c >= 'A' && c <= 'Z') return BigInt(c.charCodeAt(0) - 55)
    return BigInt(100 + c.codePointAt(0)!)
  })
}

/** Whether `account` may be a subdivision of `parent` (PCG art. 1131-1, `Pcg_1131_1.subdivision`): the input of the scope. */
export function subdivisionOfIn(account: string, parent: string): { compteIn: bigint[]; compteSubdiviseIn: bigint[] } {
  return { compteIn: accountCharacters(account), compteSubdiviseIn: accountCharacters(parent) }
}

/** The label of an account of the list as a chart shows it (see the header). */
export function chartLabel(text: string): string {
  let label = text.replace(/[\u2018\u2019]/g, "'").replace(/\u2013/g, '-').replace(/(\p{L})- (\p{L})/gu, '$1-$2')
  label = label.replace(/ \(même ventilation que celle du compte \d+\)$/, '')
  const note = /^\((.*)\)$/.exec(label)
  if (note) {
    const named = /« (.*) »/.exec(note[1])
    label = named ? named[1] : note[1].replace(/^Le compte \d+ peut être utilisé pour comptabiliser les (.)/, (_, first: string) => first.toUpperCase())
  }
  return label
}

/** An account a posting scheme of @kledg/law names ({ number, label }), with its chart label. */
export function chartAccount(ref: { number: string; label: string }): ChartAccountRef {
  return { code: ref.number, label: chartLabel(ref.label) }
}

/**
 * An account of the list in force for the fiscal year opened on `asOf`
 * (default `currentChartDay`): PCG art. 1121-1 (`Pcg_1121_1.compteDuPlan`),
 * or art. 932-1 where @kledg/law says art. 1121-1 does not hold yet
 * (`listedAccountBefore2025`), with its chart label; throws when the list
 * does not hold it (a bug) or @kledg/law holds no list for that day.
 */
export function listedAccount(code: string, asOf: string = currentChartDay()): ChartAccountRef {
  const account = Pcg_1121_1.compteDuPlan({ dateAppreciationIn: date(asOf), numeroIn: accountNumberIn(code) })
  if (!account.applicable) return listedAccountBefore2025(code, asOf)
  const label = LABELS.get(code)
  if (!account.dansLaListe || label === undefined) throw new Error(`Account ${code} is not in the list of PCG art. 1121-1`)
  return { code, label: chartLabel(label) }
}

/**
 * Whether `code` is an account of the list in force for the fiscal year
 * opened on `asOf` (`Pcg_1121_1.compteDuPlan`, else
 * `Pcg2019_932_1.compteDuPlan` on a year art. 1121-1 does not hold for);
 * false on a day @kledg/law holds no list for.
 */
export function isListedOn(code: string, asOf: string): boolean {
  const account = Pcg_1121_1.compteDuPlan({ dateAppreciationIn: date(asOf), numeroIn: accountNumberIn(code) })
  if (account.applicable) return account.dansLaListe
  const before = Pcg2019_932_1.compteDuPlan({ dateAppreciationIn: date(asOf), numeroIn: accountNumberIn(code) })
  return before.applicable && before.dansLeSystemeDeveloppe
}

/**
 * An account of the list of PCG art. 932-1 that fiscal years opened before
 * 2025 use (consolidation of 2019 and its amendments,
 * `Pcg2019_932_1.compteDuPlan` read on `asOf`, a day of such a year), with
 * its chart label; throws when that list does not hold it (a bug).
 */
export function listedAccountBefore2025(code: string, asOf: string): ChartAccountRef {
  const account = Pcg2019_932_1.compteDuPlan({ dateAppreciationIn: date(asOf), numeroIn: accountNumberIn(code) })
  const label = LABELS_2019.get(code)
  if (!account.applicable || !account.dansLeSystemeDeveloppe || label === undefined) throw new Error(`Account ${code} is not in the list of PCG art. 932-1 on ${asOf}`)
  return { code, label: chartLabel(label) }
}

/**
 * An account of the list that subdivides `root` (an account a posting scheme
 * of @kledg/law names, 681 for 6815): the scheme gives the account, the
 * list its subdivision (PCG art. 1131-1). Throws when it does not.
 */
export function listedSubdivision(code: string, root: { number: string }): ChartAccountRef {
  if (!code.startsWith(root.number)) throw new Error(`Account ${code} does not subdivide ${root.number}`)
  return listedAccount(code)
}

/**
 * The account of the list `number` subdivides on the first day of a fiscal
 * year (PCG art. 1131-1, `Pcg_1131_1.compteDivisionnaire`), with its label;
 * null for a two-digit account, a number no account of the list starts, or
 * a day the list of art. 1121-1 does not hold.
 */
export function listedParent(number: string, asOf: string): AccountRef | null {
  const r = Pcg_1131_1.compteDivisionnaire(subdivisionIn(number, asOf))
  return r.applicable ? listedOrNull(r.compteSubdivise) : null
}

const PCG_PDF = 'https://www.anc.gouv.fr/files/anc/files/1_Normes_fran%C3%A7aises/recueil/2026/PCG--1er-janvier-2026.pdf'

/**
 * A citation of an article of the PCG (règlement ANC n° 2014-03,
 * consolidation of 1 January 2026, page of the ANC's PDF). The compiled PCG
 * modules carry no `versions` (the PCG is held in one consolidation): a
 * citation only, never a rule.
 */
export function pcgCitation(article: string, page: number): { label: string; url: string } {
  return { label: `PCG, art. ${article}`, url: `${PCG_PDF}#page=${page}` }
}
