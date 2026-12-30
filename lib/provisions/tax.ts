/**
 * Tax deductibility of provisions (pure module, usable by the client; it
 * calls @kledg/law by named imports).
 *
 * Sources:
 * - CGI art. 39, 1, 5°: a provision is deductible when it covers losses or
 *   charges nettement précisées that events in progress make probable and is
 *   booked in the accounts of the year. Never deductible: allowances on the
 *   retirement of staff or corporate officers, costs not yet incurred to
 *   sell products in stock, securities lent, under repurchase agreement or
 *   pledged, redundancy payments for economic reasons, exchange risk on
 *   loans under the option of art. 38, 4. Partly deductible: a loss on
 *   operations in progress, up to the excess of the cost of the work done
 *   at the closing over its price; the impairment of a work of art costing
 *   more than 7 600 €, only when an approved expert finds it; the
 *   impairments of investment property and of shares of sociétés à
 *   prépondérance immobilière, not up to the latent gains of the whole set.
 *   The reversal of a provision is not taxed for the part that was not
 *   deducted when it was allowed.
 * - CGI art. 39, 2: fines and penalties are not deductible, nor their
 *   provision.
 * The rules are `Cgi_39.provisionDeductible` and `Cgi_39.repriseDeProvision` of
 * @kledg/law; this module gives them what Kledg knows of each provision
 * and says what it does not know.
 */

import * as Cgi_39 from '@kledg/law/Cgi_39'
import { cents, date, money, textInForce, UNIT } from '@kledg/law/valeurs'
import type { ProvisionCategory } from './rules'
import { parisIsoDay } from '@/lib/utils/date'

export const PROVISION_TAX_NATURES = [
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
  'FINES_AND_PENALTIES',
] as const
export type ProvisionTaxNature = (typeof PROVISION_TAX_NATURES)[number]

export const TAX_NATURE_LABELS: Record<ProvisionTaxNature, string> = {
  PROBABLE_LOSS_OR_CHARGE: 'Perte ou charge probable (cas général)',
  RETIREMENT: 'Départ à la retraite ou préretraite (non déductible)',
  LOSS_ON_CONTRACT_IN_PROGRESS: 'Perte sur opérations en cours',
  UNSOLD_STOCK_MARKETING: 'Frais de commercialisation de produits en stock (non déductible)',
  ARTWORK: 'Dépréciation d’une œuvre d’art',
  LENT_PLEDGED_OR_REPO_SECURITIES: 'Titres prêtés, mis en pension ou en garantie (non déductible)',
  REAL_ESTATE_COMPANY_SHARES: 'Titres de sociétés à prépondérance immobilière',
  ECONOMIC_REDUNDANCY: 'Licenciement pour motif économique (non déductible)',
  EXCHANGE_RISK_ON_OPTED_LOANS: 'Risque de change des prêts sur option (non déductible)',
  INVESTMENT_PROPERTY_IMPAIRMENT: 'Dépréciation d’immeubles de placement',
  FINES_AND_PENALTIES: 'Amendes et pénalités (non déductible)',
}

const LAW_NATURE: Record<ProvisionTaxNature, () => Cgi_39.NatureProvision> = {
  PROBABLE_LOSS_OR_CHARGE: () => Cgi_39.NatureProvision.PertesOuChargesProbables(UNIT),
  RETIREMENT: () => Cgi_39.NatureProvision.DepartALaRetraite(UNIT),
  LOSS_ON_CONTRACT_IN_PROGRESS: () => Cgi_39.NatureProvision.PertesSurOperationsEnCours(UNIT),
  UNSOLD_STOCK_MARKETING: () => Cgi_39.NatureProvision.CommercialisationDeProduitsEnStock(UNIT),
  ARTWORK: () => Cgi_39.NatureProvision.DepreciationOeuvreDArt(UNIT),
  LENT_PLEDGED_OR_REPO_SECURITIES: () => Cgi_39.NatureProvision.DepreciationTitresPretesEnPensionOuEnGarantie(UNIT),
  REAL_ESTATE_COMPANY_SHARES: () => Cgi_39.NatureProvision.DepreciationTitresDeSocietesAPreponderanceImmobiliere(UNIT),
  ECONOMIC_REDUNDANCY: () => Cgi_39.NatureProvision.LicenciementPourMotifEconomique(UNIT),
  EXCHANGE_RISK_ON_OPTED_LOANS: () => Cgi_39.NatureProvision.RisqueDeChangeDesPretsSurOption(UNIT),
  INVESTMENT_PROPERTY_IMPAIRMENT: () => Cgi_39.NatureProvision.DepreciationImmeublesDePlacement(UNIT),
  FINES_AND_PENALTIES: () => Cgi_39.NatureProvision.SanctionsEtPenalites(UNIT),
}

/** What Kledg knows of one allowance, as Cgi_39.provisionDeductible takes it (amounts in cents, 0 when not known). */
interface Allowance {
  allowanceCents: number
  preciseAndProbable?: boolean
  workCostCents?: number
  workPriceCents?: number
  artworkCostCents?: number
  realValueCents?: number
  correctedCostCents?: number
  earlierNonDeductibleCents?: number
}

const positiveMoney = (amountCents: number, name: string) => {
  if (amountCents < 0) throw new RangeError(`${name} must not be negative, got ${amountCents}`)
  return money(amountCents, name)
}

/** Cgi_39.provisionDeductible on `asOf`: the deductible and non-deductible parts of the allowance, in cents. */
function deductibleOf(asOf: string, nature: ProvisionTaxNature, a: Allowance): { deductibleCents: number; nonDeductibleCents: number } {
  inForce39(asOf)
  const r = Cgi_39.provisionDeductible({
    dateAppreciationIn: date(asOf),
    natureIn: LAW_NATURE[nature](),
    dotationIn: positiveMoney(a.allowanceCents, 'allowanceCents'),
    nettementPreciseeEtProbableIn: a.preciseAndProbable ?? true,
    constateeDansLesEcrituresIn: true,
    coutDeRevientDesTravauxIn: positiveMoney(a.workCostCents ?? 0, 'workCostCents'),
    prixDeVenteDesTravauxIn: positiveMoney(a.workPriceCents ?? 0, 'workPriceCents'),
    coutAcquisitionOeuvreIn: positiveMoney(a.artworkCostCents ?? 0, 'artworkCostCents'),
    constateeParUnExpertIn: false,
    valeurReelleEnsembleIn: positiveMoney(a.realValueCents ?? 0, 'realValueCents'),
    prixDeRevientEnsembleIn: positiveMoney(a.correctedCostCents ?? 0, 'correctedCostCents'),
    provisionsNonAdmisesAnterieuresIn: positiveMoney(a.earlierNonDeductibleCents ?? 0, 'earlierNonDeductibleCents'),
  })
  return { deductibleCents: cents(r.dotationDeductible), nonDeductibleCents: cents(r.dotationNonDeductible) }
}

/**
 * How much of a provision the text admits: all (when the conditions are
 * met), none, or a part Kledg computes at the closing (operations in
 * progress, works of art, investment property, real-estate shares). The
 * law (Cgi_39.provisionDeductible of @kledg/law, CGI art. 39, 1, 5° and 2) is
 * asked about an allowance with amounts under which every admitted nature
 * keeps a deductible part: a nature that keeps none is never deductible.
 */
export function deductibilityOf(nature: ProvisionTaxNature, conditionsMet: boolean, asOf: string = parisIsoDay(new Date())): 'full' | 'none' | 'partial' {
  if (!conditionsMet) return 'none'
  const law = deductibleOf(asOf, nature, { allowanceCents: 100, workCostCents: 200, workPriceCents: 100, artworkCostCents: 0, realValueCents: 0, correctedCostCents: 100 })
  if (law.deductibleCents === 0) return 'none'
  return nature === 'PROBABLE_LOSS_OR_CHARGE' ? 'full' : 'partial'
}

/** Natures the law judges on the whole set of the company at the closing (latent gains of the set). */
const SET_NATURES: readonly ProvisionTaxNature[] = ['INVESTMENT_PROPERTY_IMPAIRMENT', 'REAL_ESTATE_COMPANY_SHARES']

/**
 * Nature suggested for a new provision on this account; the user picks
 * another one when the account says too little. 1514 amendes et pénalités:
 * art. 39, 2. 1521 pensions et obligations similaires: the usual content is
 * the retirement allowances, but the account also takes other obligations
 * (médailles du travail, for instance), so the user can change it. 1516
 * pertes sur contrats: the losses on contracts in progress.
 */
export function defaultTaxNature(category: ProvisionCategory, accountCode: string): ProvisionTaxNature {
  if (category !== 'RISK_CHARGE') return 'PROBABLE_LOSS_OR_CHARGE'
  if (accountCode.startsWith('1514')) return 'FINES_AND_PENALTIES'
  if (accountCode.startsWith('1521')) return 'RETIREMENT'
  if (accountCode.startsWith('1516')) return 'LOSS_ON_CONTRACT_IN_PROGRESS'
  return 'PROBABLE_LOSS_OR_CHARGE'
}

/** A provision and its validated movements up to the closing being prepared. */
export interface ProvisionTaxRecord {
  id: string
  label: string
  nature: ProvisionTaxNature
  /** The conditions of art. 39, 1, 5° are met (nettement précisée, probable, booked); false makes every dotation non-deductible. */
  conditionsMet: boolean
  /** Balance booked before Kledg followed the provision, taken as allowed at its first closing in Kledg. */
  carriedCents: number
  /** Acquisition cost of the linked fixed asset (work of art, building, shares), null when none is linked. */
  assetCostCents: number | null
  movements: Array<{
    /** Closing day of the fiscal year. */
    closing: string
    dotationCents: number
    repriseCents: number
    /** Current value (valeur actuelle) the impairment was computed from, if any. */
    currentValueCents: number | null
  }>
}

export interface ProvisionTaxLine {
  label: string
  dotationCents: number
  repriseCents: number
  /** Part of the dotation added back to the taxable result. */
  nonDeductibleCents: number
  /** Part of the reprise already taxed, deducted from the taxable result. */
  nonTaxableCents: number
}

export interface ProvisionTaxYear {
  lines: ProvisionTaxLine[]
  /** What Kledg could not know (French), for the user to check. */
  notices: string[]
}

function inForce39(asOf: string): void {
  if (textInForce(Cgi_39, asOf) === null) throw new RangeError(`No rule on the deductibility of provisions on ${asOf}`)
}

/** Non-deductible part of one allowance of a provision whose nature is not judged on a set. */
function nonDeductibleOf(record: ProvisionTaxRecord, closing: string, allowanceCents: number): number {
  if (allowanceCents <= 0) return 0
  // A work of art whose cost Kledg does not know: the threshold of art. 39, 1, 5° cannot be applied, the allowance is added back (the notice says so)
  if (record.nature === 'ARTWORK' && record.conditionsMet && record.assetCostCents === null) return allowanceCents
  const law = deductibleOf(closing, record.nature, { allowanceCents, preciseAndProbable: record.conditionsMet, ...(record.assetCostCents !== null && { artworkCostCents: record.assetCostCents }) })
  return law.nonDeductibleCents
}

/** Splits `total` in proportion of `weights`, the remainder on the last one. */
function prorata(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0)
  if (sum === 0) return weights.map(() => 0)
  let left = total
  return weights.map((w, i) => {
    if (i === weights.length - 1) return left
    const share = Math.round((total * w) / sum)
    left -= share
    return share
  })
}

/**
 * The tax side of the provisions for the fiscal year closed on `closing`:
 * the non-deductible part of each dotation (added back, 2033-B 322,
 * 2058-A WI) and the part of each reprise already taxed (deducted, 2033-B
 * 350, 2058-A WU). The earlier closings are replayed to know, for each
 * provision, the non-deductible part still in its balance (art. 39, 1, 5°:
 * the reversal is not taxed up to it).
 */
export function provisionTaxOfYear(records: readonly ProvisionTaxRecord[], closing: string): ProvisionTaxYear {
  const outstanding = new Map<string, number>()
  for (const r of records) {
    const first = r.movements.map((m) => m.closing).sort()[0] ?? closing
    // The set natures need the set at that closing, unknown before Kledg: the carried balance is taken as deducted
    outstanding.set(r.id, SET_NATURES.includes(r.nature) || r.carriedCents <= 0 ? 0 : nonDeductibleOf(r, first, r.carriedCents))
  }
  const closings = [...new Set(records.flatMap((r) => r.movements.map((m) => m.closing)))].filter((c) => c <= closing).sort()
  const lines: ProvisionTaxLine[] = []
  const notices = new Set<string>()
  for (const c of closings) {
    const moved = records.flatMap((r) => r.movements.filter((m) => m.closing === c).map((m) => ({ r, m })))
    const nonDeductible = new Map<string, number>()
    // Dotations judged one by one
    for (const { r, m } of moved) {
      if (m.dotationCents <= 0) continue
      if (SET_NATURES.includes(r.nature) && r.conditionsMet) continue
      nonDeductible.set(r.id, (nonDeductible.get(r.id) ?? 0) + nonDeductibleOf(r, c, m.dotationCents))
      if (c !== closing) continue
      if (r.nature === 'LOSS_ON_CONTRACT_IN_PROGRESS' && r.conditionsMet) {
        notices.add(`${r.label} : perte sur opérations en cours, déductible à hauteur de l’excédent du coût de revient des travaux exécutés à la clôture sur leur prix de vente. Kledg ne connaît pas ces montants et réintègre toute la dotation ; déduisez à la main la part admise.`)
      }
      if (r.nature === 'ARTWORK' && r.conditionsMet) {
        if (r.assetCostCents === null) notices.add(`${r.label} : rattachez l’œuvre d’art à son immobilisation. Sans son coût d’acquisition, Kledg ne peut pas appliquer le seuil de coût de l’article 39, 1, 5° du CGI et réintègre la dotation ; si l’œuvre a coûté moins que ce seuil, déduisez-la à la main.`)
        else if (nonDeductibleOf(r, c, m.dotationCents) > 0) notices.add(`${r.label} : œuvre dont le coût dépasse le seuil de l’article 39, 1, 5° du CGI, la dépréciation n’est déductible que si un expert agréé l’a constatée. Kledg la réintègre ; si l’expert l’a constatée, déduisez-la à la main.`)
      }
    }
    // Dotations judged on the set: investment property, shares of sociétés à prépondérance immobilière
    for (const nature of SET_NATURES) {
      const set = moved.filter(({ r, m }) => r.nature === nature && r.conditionsMet && m.dotationCents > 0)
      if (set.length === 0) continue
      const allowance = set.reduce((s, { m }) => s + m.dotationCents, 0)
      const assessed = moved.filter(({ r }) => r.nature === nature)
      const law = deductibleOf(c, nature, {
          allowanceCents: allowance,
          realValueCents: assessed.reduce((s, { m }) => s + Math.max(m.currentValueCents ?? 0, 0), 0),
          correctedCostCents: assessed.reduce((s, { r }) => s + Math.max(r.assetCostCents ?? 0, 0), 0),
          earlierNonDeductibleCents: records.filter((r) => r.nature === nature).reduce((s, r) => s + (outstanding.get(r.id) ?? 0), 0),
        })
      // The non-admitted part is shared out in proportion of the dotations, as art. 39, 1, 5° does for the participations
      prorata(law.nonDeductibleCents, set.map(({ m }) => m.dotationCents)).forEach((share, i) => {
        const id = set[i].r.id
        nonDeductible.set(id, (nonDeductible.get(id) ?? 0) + share)
      })
      if (c === closing) {
        notices.add(
          nature === 'INVESTMENT_PROPERTY_IMPAIRMENT'
            ? 'Immeubles de placement : la dotation n’est pas déductible à hauteur des plus-values latentes de l’ensemble des immeubles de placement. Kledg ne connaît que les immeubles dépréciés (valeur actuelle et coût de l’immobilisation rattachée) ; ajoutez à la main la réintégration due aux plus-values latentes des autres.'
            : 'Titres de sociétés à prépondérance immobilière : la dotation n’est pas déductible à hauteur des plus-values latentes de l’ensemble de ces titres. Kledg ne connaît que les titres dépréciés ; ajoutez à la main la réintégration due aux plus-values latentes des autres.',
        )
      }
    }
    for (const { r, m } of moved) {
      const before = outstanding.get(r.id) ?? 0
      let nonTaxable = 0
      if (m.repriseCents > 0) {
        inForce39(c)
        nonTaxable = cents(Cgi_39.repriseDeProvision({ dateAppreciationIn: date(c), repriseIn: positiveMoney(m.repriseCents, 'reversalCents'), partNonAdmiseIn: positiveMoney(before, 'nonDeductibleCents') }).repriseNonImposable)
      }
      const added = nonDeductible.get(r.id) ?? 0
      outstanding.set(r.id, before - nonTaxable + added)
      if (c === closing && (m.dotationCents > 0 || m.repriseCents > 0)) {
        lines.push({ label: r.label, dotationCents: Math.max(m.dotationCents, 0), repriseCents: Math.max(m.repriseCents, 0), nonDeductibleCents: added, nonTaxableCents: nonTaxable })
      }
    }
  }
  return { lines, notices: [...notices] }
}
