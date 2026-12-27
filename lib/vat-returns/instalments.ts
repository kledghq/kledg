/**
 * The VAT instalments of the réel simplifié for one calendar year (July and
 * December from 2015), from what Kledg knows of the year before. Pure and
 * client-safe: the deadline engine (lib/deadlines/engine.ts) and the
 * instalments page run it.
 *
 * - The base is line 57 of the CA12 of the previous exercice (CGI art. 287,
 *   3: "la taxe due au titre de l'exercice précédent avant déduction de la
 *   taxe sur la valeur ajoutée relative aux biens constituant des
 *   immobilisations"). Kledg holds it when that CA12 was recorded as filed
 *   in Kledg (vat_return_filings.instalmentBase, the line 57 it computed);
 *   otherwise the user types it once (vat_instalment_bases.previousVat). A
 *   typed amount wins.
 * - The shares and the 1 000 € exemption are those of @kledg/law
 *   (`acomptesRegimeSimplifie` of module Cgi_287): no instalment at all
 *   under it.
 * - Each 3514-SD (`avisDAcompte` of Avis3514_2015_avis through annexes.ts): line 02 of the
 *   first one takes the credit of line 52 of that CA12 (form 3516), each
 *   next one the surplus of the one before (BOI-TVA-DECLA-20-20-30-20, § 360
 *   to 370 and 440).
 * - A reduced instalment (modulation, CGI art. 287, 3, fourth paragraph):
 *   Kledg takes the amount typed and warns about the 5 % surcharge of CGI
 *   art. 1731 on the part left unpaid, should the tax of the half-year
 *   prove the reduction unjustified. It never decides the reduction.
 * - The suspension (3514-SD line 04, notice point D): when the company
 *   gives the VAT it estimates for the year, each notice compares it with
 *   the instalments already paid, those the books show on 44581 before the
 *   month of the notice (instalments.service.ts), else those declared on
 *   the notices before it. The estimate is the company's.
 */

import type { TextSource } from '@/lib/law/text-source'
import * as Cgi_287 from '@kledg/law/Cgi_287'
import * as Loi_2025_127_38 from '@kledg/law/Loi_2025_127_38'
import { absent, cents, date, money, optional, present, textInForce } from '@kledg/law/valeurs'
import { instalment3514Worksheets, type Instalment3514Worksheet } from './annexes'
import { instalmentReduction } from './law-missing'
import { roundEuros } from './round'
import { percentCut } from '@/lib/law/numbers'

/** What Kledg knows of the instalments of a year; amounts in cents. */
export interface VatInstalmentFacts {
  /** Line 57 of the CA12 of the previous exercice; null when Kledg does not know it. */
  previousVatCents: number | null
  /** 'entered': typed by the user; 'filed': the line 57 Kledg computed for the CA12 recorded as filed. */
  source: 'entered' | 'filed' | null
  /** Line 52 of that CA12: credit set against the instalments (form 3516). */
  creditCents: number | null
  /** Instalment the company declares instead of the one due, by month (7, 12). */
  reducedCents: Partial<Record<number, number | null>>
  /** VAT the company estimates for the year (3514-SD line 04); null or absent: none given. */
  estimatedYearVatCents?: number | null
  /** Instalments of the year the books show paid before the month of each notice (44581), by month; absent: not read. */
  paidBeforeCents?: Partial<Record<number, number>>
}

export interface VatInstalmentsOfYear {
  year: number
  /** Whole euros; null when Kledg does not know line 57. */
  previousVatEuros: number | null
  source: VatInstalmentFacts['source']
  /** @kledg/law provides instalments that year (none from 2027, the réel simplifié being abolished). */
  provided: boolean
  /** Line 57 under the threshold: no instalment (CGI art. 287, 3). */
  exempt: boolean
  thresholdEuros: number | null
  creditEuros: number
  notices: Instalment3514Worksheet[]
  /** The reductions typed: what the law asks and the surcharge risked. */
  warnings: string[]
  sources: TextSource[]
}

const MONTH_NAMES = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const euros = (value: number) => `${value.toLocaleString('fr-FR').replace(/\s/g, ' ')} €`

/** The instalments of `year` from the facts; no notice when line 57 is unknown or under the threshold. */
export function vatInstalmentsOfYear(year: number, facts: VatInstalmentFacts | undefined, options: { transitionalExerciceEnd?: string } = {}): VatInstalmentsOfYear {
  const previousVatCents = facts?.previousVatCents ?? null
  const asOf = date(`${year}-01-01`)
  const transitional = options.transitionalExerciceEnd === undefined ? absent : present(date(options.transitionalExerciceEnd))
  const version = Cgi_287.texteApplicableRegimeSimplifie({ dateAppreciationIn: asOf, finExerciceTransitoireIn: transitional }).texte.tag
  const law =
    version === 'AucunTexte'
      ? null
      : Cgi_287.acomptesRegimeSimplifie({ dateAppreciationIn: asOf, finExerciceTransitoireIn: transitional, taxeDueExercicePrecedentIn: money(previousVatCents ?? 0, 'previousVatCents') })
  const provided = law !== null && law.acomptesPrevus
  const known = previousVatCents !== null
  const exempt = provided && known && law.dispense
  const previousVatEuros = known ? roundEuros(previousVatCents) : null
  const creditEuros = roundEuros(Math.max(facts?.creditCents ?? 0, 0))
  const reducedEuros = Object.fromEntries(Object.entries(facts?.reducedCents ?? {}).flatMap(([month, cents]) => (cents === null || cents === undefined ? [] : [[Number(month), roundEuros(Math.max(cents, 0))]])))
  const instalments =
    law && provided && known && !exempt
      ? law.acomptes.map((a) => {
          const month = Number(a.moisAcompte)
          return { month, monthName: MONTH_NAMES[month - 1], percent: percentCut(a.partTaxe), euros: roundEuros(cents(a.montantAcompte)) }
        })
      : []
  const estimate = facts?.estimatedYearVatCents ?? null
  const paidBeforeEuros = Object.fromEntries(Object.entries(facts?.paidBeforeCents ?? {}).map(([month, cents]) => [Number(month), roundEuros(Math.max(cents ?? 0, 0))]))
  const notices =
    previousVatEuros === null
      ? []
      : instalment3514Worksheets(previousVatEuros, instalments, { creditEuros, reducedEuros, estimatedYearVatEuros: estimate === null ? null : roundEuros(Math.max(estimate, 0)), paidBeforeEuros })
  const reduction = instalmentReduction({ year })
  const warnings = notices
    .filter((n) => n.reducedEuros !== null)
    .map(
      (n) =>
        `Acompte de ${n.monthName} réduit à ${euros(n.reducedEuros as number)} au lieu de ${euros(n.dueEuros)} : la réduction n’est admise que si la TVA du semestre est inférieure d’au moins ${reduction?.marginPercent} % à l’acompte, par une déclaration datée et signée remise au plus tard à son échéance (CGI, art. 287, 3). Si la TVA de l’année la contredit, la part non versée (${euros(n.dueEuros - (n.reducedEuros as number))}) est majorée de ${euros(n.reductionSurchargeEuros)} (CGI, art. 1731), plus l’intérêt de retard (CGI, art. 1727).`,
    )
  return {
    year,
    previousVatEuros,
    source: known ? (facts?.source ?? null) : null,
    provided,
    exempt,
    thresholdEuros: law && optional(law.seuilDispense) !== null ? roundEuros(cents(optional(law.seuilDispense)!)) : null,
    creditEuros,
    notices,
    warnings,
    sources: [...(version === 'AucunTexte' ? [] : instalmentSources(version, asOf)), ...(warnings.length > 0 && reduction ? reduction.sources : [])],
  }
}

/** CGI art. 287 in the version that governs the simplified regime, and loi n° 2025-127, art. 38, VI (its end) once in force; links from the modules' versions. */
function instalmentSources(version: Exclude<Cgi_287.Texte['tag'], 'AucunTexte'>, asOf: ReturnType<typeof date>): TextSource[] {
  const loi = textInForce(Loi_2025_127_38, asOf)
  return [
    { label: 'CGI, art. 287', url: Cgi_287.versions[version].url },
    ...(loi?.text?.url ? [{ label: 'Loi n° 2025-127 du 14 février 2025, art. 38, VI', url: loi.text.url }] : []),
  ]
}
