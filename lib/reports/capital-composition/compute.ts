/**
 * Capital composition (répartition du capital) on plain values: who holds
 * the shares, how many, which part of the capital and for which nominal
 * amount, with the checks a closing, the annexe or a general meeting needs.
 * Pure module: the service loads the company and its shareholders.
 *
 * Integers only: shares are counts, percentages are hundredths of a percent
 * (lib/companies/shareholder-values.ts), amounts are cents.
 *
 * Sources:
 * - Notices of forms 2033-F-SD and 2059-F-SD (composition du capital
 *   social): the shareholders, legal persons and natural persons, holding
 *   directly at least 10 % of the capital are listed, with their number of
 *   shares and their percentage.
 * - Code de commerce art. L223-2 (SARL: the capital is divided into equal
 *   parts sociales) and art. L228-1 (sociétés par actions issue actions):
 *   share capital = number of shares x nominal value.
 * - 2033-F lists only the shareholders above the 10 % threshold and needs
 *   no birth data or addresses; this report keeps the
 *   threshold and leaves personal data out (they stay on the shareholder's
 *   record).
 */

import { nearestHeldMillesime } from '@/lib/forms/millesime'
import * as F2059F2025 from '@kledg/law/F2050_2025_2059_f'
import * as F2059F2026 from '@kledg/law/F2050_2026_2059_f'
import { decimal, integer, date, textInForce } from '@kledg/law/valeurs'
import * as Ccom_l233_1 from '@kledg/law/Ccom_l233_1'
import { bpRate } from '@/lib/law/numbers'

// LAW-IN-KLEDG: the millésimes of the 2059-F-SD held (2025 and 2026), each to its module
const F2059F = { 2025: { compositionDuCapital: F2059F2025.compositionDuCapital }, 2026: { compositionDuCapital: F2059F2026.compositionDuCapital } }
import { centsToDecimal, formatCentsFr } from '@/lib/utils/money'

/**
 * Who forms 2033-F and 2059-F list (10 % of the capital at least, held
 * directly) and their totals of associates and shares, as the 2059-F
 * module of `millesime` reads them (`compositionDuCapital`; the 2033-F has the same
 * rule). When that millésime is not held, the nearest one held is read and
 * returned, so the page can say so; null when none is.
 */
function capitalForm(millesime: number, holdings: { kind: 'PHYSICAL' | 'LEGAL'; shares: number; hundredths: number }[]) {
  const held = nearestHeldMillesime(millesime, (m) => m in F2059F)
  if (!held) return null
  const legal = holdings.filter((h) => h.kind === 'LEGAL')
  const natural = holdings.filter((h) => h.kind === 'PHYSICAL')
  const r = F2059F[held.millesime as keyof typeof F2059F].compositionDuCapital({
    ligneP1In: integer(legal.length),
    ligneP3In: integer(legal.reduce((t, h) => t + h.shares, 0)),
    ligneP2In: integer(natural.length),
    ligneP4In: integer(natural.reduce((t, h) => t + h.shares, 0)),
    detentionsIn: holdings.map((h) => {
      if (!Number.isSafeInteger(h.hundredths) || h.hundredths < 0) throw new RangeError(`a holding must be a whole number of hundredths of a percent, got ${h.hundredths}`)
      return decimal(`${h.hundredths}/10000`)
    }),
  })
  return { ...held, totalHolders: Number(r.ligneP5), totalShares: Number(r.ligneP6), listed: [...r.aLister] }
}

const SHARE_WORDS: Record<string, { singular: string; plural: string }> = {
  parts: { singular: 'part sociale', plural: 'parts sociales' },
  actions: { singular: 'action', plural: 'actions' },
}

/** Sociétés par actions issue actions; the other forms parts sociales (SARL, EURL, SNC, SCS, SCI, SELARL). */
export function shareKind(legalType: string | null): 'parts' | 'actions' {
  return legalType && ['SA', 'SAS', 'SASU', 'SCA', 'SELAS'].includes(legalType) ? 'actions' : 'parts'
}

export function shareWord(legalType: string | null, count = 2): string {
  const words = SHARE_WORDS[shareKind(legalType)]
  return Math.abs(count) >= 2 ? words.plural : words.singular
}

export interface CapitalCompanyInput {
  legalType: string | null
  shareCapitalCents: number | null
  totalShares: number | null
  nominalCents: number | null
}

export interface ShareholderInput {
  id: string
  kind: 'PHYSICAL' | 'LEGAL'
  name: string
  /** Photo of a natural person (Person.photo, an image data URL), shown next to the name. */
  photo?: string | null
  /** SIREN of a legal person (company of the instance or SIRET entered). */
  siren: string | null
  shares: number | null
  /** Stored percentage, hundredths of a percent. */
  percentHundredths: number
  /** Stored capital held, cents. */
  capitalCents: number | null
}

export interface CapitalRow extends ShareholderInput {
  /** Percentage from the number of shares, when both counts are known. */
  sharesPercentHundredths: number | null
  /** Shares x nominal value, when both are known. */
  nominalAmountCents: number | null
  /** At least 10 % of the capital: listed on forms 2033-F and 2059-F; null when Kledg holds no millésime of the forms. */
  declared: boolean | null
  /** More than half of the capital. */
  majority: boolean
}

export interface CapitalComposition {
  shareKind: 'parts' | 'actions'
  rows: CapitalRow[]
  totals: {
    holders: number
    physical: { holders: number; shares: number }
    legal: { holders: number; shares: number }
    shares: number
    percentHundredths: number
    nominalAmountCents: number | null
  }
  capital: CapitalCompanyInput & { sharesTimesNominalCents: number | null }
  /** Millésime of the forms 2033-F and 2059-F read for the 10 % rule, null when none is held. */
  formMillesime: number | null
  /** Inconsistencies to fix, in French. */
  checks: string[]
}

const euros = formatCentsFr
/** A count with French thousands separators (non-breaking spaces). */
const int = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')
/** Hundredths of a percent as "33,33 %" (two decimals at most, exact). */
const percent = (hundredths: number) => `${centsToDecimal(hundredths).replace(/\.?0+$/, '').replace('.', ',')}\u00a0%`

/** Percentage of `shares` among `total`, in hundredths, rounded half up. */
export function sharePercentHundredths(shares: number, total: number): number {
  return total > 0 ? Math.round((shares * 10_000) / total) : 0
}

/**
 * `millesime`: the year of the forms 2033-F and 2059-F the composition is
 * filed with (the year the liasse of the fiscal year is filed). `asOf`: the
 * day the composition is read on (the closing of the fiscal year), for the
 * holder of more than half of the capital (C. com. L233-1, @kledg/law
 * `Ccom_l233_1.filiale`); the last day of the year before the millésime when left out.
 */
export function buildCapitalComposition(company: CapitalCompanyInput, holders: ShareholderInput[], millesime: number, asOf: string = `${millesime - 1}-12-31`): CapitalComposition {
  const moreThanHalf = (hundredths: number) => {
    if (!textInForce(Ccom_l233_1, asOf)) throw new Error(`No version of C. com. art. L233-1 held on ${asOf}`)
    return Ccom_l233_1.filiale({ dateAppreciationIn: date(asOf), fractionDuCapitalIn: bpRate(hundredths, 'capitalBasisPoints') }).filiale
  }
  const total = company.totalShares && company.totalShares > 0 ? company.totalShares : null
  const nominal = company.nominalCents && company.nominalCents > 0 ? company.nominalCents : null
  const references = holders.map((h) => (total !== null && h.shares !== null ? sharePercentHundredths(h.shares, total) : null) ?? h.percentHundredths)
  const form = capitalForm(
    millesime,
    holders.map((h, i) => ({ kind: h.kind, shares: h.shares ?? 0, hundredths: references[i] })),
  )
  const rows: CapitalRow[] = holders
    .map((h, i) => {
      const sharesPercentHundredths = total !== null && h.shares !== null ? sharePercentHundredths(h.shares, total) : null
      const reference = references[i]
      return {
        ...h,
        sharesPercentHundredths,
        nominalAmountCents: nominal !== null && h.shares !== null ? h.shares * nominal : null,
        declared: form ? form.listed[i] : null,
        majority: moreThanHalf(reference),
      }
    })
    .sort((a, b) => (b.sharesPercentHundredths ?? b.percentHundredths) - (a.sharesPercentHundredths ?? a.percentHundredths) || a.name.localeCompare(b.name, 'fr'))

  const sumShares = (list: CapitalRow[]) => list.reduce((s, r) => s + (r.shares ?? 0), 0)
  const physical = rows.filter((r) => r.kind === 'PHYSICAL')
  const legal = rows.filter((r) => r.kind === 'LEGAL')
  const shares = sumShares(rows)
  const percentHundredths = rows.reduce((s, r) => s + r.percentHundredths, 0)
  const nominalAmountCents = rows.every((r) => r.nominalAmountCents !== null) && rows.length > 0 ? rows.reduce((s, r) => s + (r.nominalAmountCents ?? 0), 0) : null
  const sharesTimesNominalCents = total !== null && nominal !== null ? total * nominal : null
  const word = (count: number) => shareWord(company.legalType, count)
  const numberOf = shareKind(company.legalType) === 'actions' ? "nombre d'actions" : 'nombre de parts sociales'

  const checks: string[] = []
  if (!form) checks.push('Kledg ne connaît pas les formulaires 2033-F et 2059-F\u00a0: les associés à déclarer (10\u00a0% du capital au moins) ne sont pas signalés.')
  else if (form.millesime !== millesime) checks.push(`Les formulaires 2033-F et 2059-F de ${millesime} ne sont pas encore dans Kledg\u00a0: les associés à déclarer sont signalés selon ceux de ${form.millesime}.`)
  if (rows.length === 0) checks.push("Aucun actionnaire n'est enregistré\u00a0: ajoutez-les dans Société, Informations.")
  if (company.shareCapitalCents === null) checks.push('Le capital social n\'est pas renseigné dans les informations de la société.')
  if (sharesTimesNominalCents !== null && company.shareCapitalCents !== null && sharesTimesNominalCents !== company.shareCapitalCents) {
    checks.push(
      `Le capital social (${euros(company.shareCapitalCents)}) ne correspond pas au ${numberOf} multiplié par la valeur nominale (${int(total as number)} x ${euros(nominal as number)} = ${euros(sharesTimesNominalCents)}).`,
    )
  }
  if (total !== null && rows.length > 0 && rows.every((r) => r.shares !== null) && shares !== total) {
    checks.push(`Les actionnaires détiennent ${int(shares)} ${word(shares)} sur ${int(total)}\u00a0: complétez la répartition.`)
  }
  if (rows.some((r) => r.shares === null)) checks.push(`Le ${numberOf} manque pour certains actionnaires.`)
  if (rows.length > 0 && percentHundredths !== 10_000) checks.push(`Le total des pourcentages est de ${percent(percentHundredths)} au lieu de 100 %.`)
  for (const r of rows) {
    if (r.sharesPercentHundredths !== null && Math.abs(r.sharesPercentHundredths - r.percentHundredths) > 1) {
      checks.push(`${r.name}\u00a0: ${percent(r.percentHundredths)} enregistrés, mais ${int(r.shares ?? 0)} ${word(r.shares ?? 0)} sur ${int(total as number)} font ${percent(r.sharesPercentHundredths)}.`)
    }
  }
  return {
    shareKind: shareKind(company.legalType),
    rows,
    totals: {
      holders: rows.length,
      physical: { holders: physical.length, shares: sumShares(physical) },
      legal: { holders: legal.length, shares: sumShares(legal) },
      shares,
      percentHundredths,
      nominalAmountCents,
    },
    capital: { ...company, sharesTimesNominalCents },
    formMillesime: form?.millesime ?? null,
    checks,
  }
}
