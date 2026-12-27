/**
 * Transfer of an investment grant to the result (pure module): the part of
 * the grant that should have been transferred by the end of a fiscal year.
 * The share of a year is the difference between two consecutive cumulative
 * amounts, each rounded to the cent, so the shares add up to the grant.
 *
 * Sources:
 * - PCG art. 312-1 (ANC 2014-03): a grant recorded in equity is transferred
 *   to the result:
 *   - when it finances a depreciable asset, over the same period and at the
 *     same rhythm as the depreciation of that asset;
 *   - when it finances a non-depreciable asset with an inalienability
 *     clause, over the number of years the asset is inalienable;
 *   - when it finances a non-depreciable asset without such a clause, by a
 *     tenth of its amount each year.
 *   The article does not say from which year the tenths run: Kledg counts
 *   the year of the grant as the first (as Pcg_312_1.repriseDeSubvention of
 *   @kledg/law). `LINEAR` is not a modality of its own: it is modality 1
 *   for a depreciable asset Kledg does not follow in its register, on the
 *   assumption that the asset is depreciated linearly over that duration
 *   from the day of the grant; any other use is a derogation of the last
 *   paragraph ("circonstances particulières"), a judgment of the company.
 *   A grant whose asset is in the register uses `ASSET`.
 * - CGI art. 42 septies, 1 (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000046868472),
 *   on option of the company: the same spreading for a depreciable asset
 *   and for an inalienable one, but without an inalienability clause the
 *   grant is added "au bénéfice des dix années suivant celle de
 *   l'attribution de la subvention": the tax tenths start the year AFTER
 *   the grant, one year later than the accounting ones
 *   (taxCumulativeTransferCents, taxTransferGapCents: the gap to carry to
 *   the tax result). When the asset is sold, the part not yet added back is
 *   taxed in the exercice of the sale (fifth paragraph, first sentence);
 *   in the books, the balance of the grant goes to the result once the
 *   asset has left them, whatever the spreading.
 * - Chart of accounts (ANC 2022-06, fiscal years from 2025): 131 grant
 *   received, 139 subventions d'investissement inscrites au compte de
 *   résultat, 747 quote-part des subventions d'investissement virée au
 *   résultat de l'exercice, their labels read by Pcg_1131_1.compteDivisionnaire of
 *   @kledg/law. The former chart used 777 in exceptional income; the
 *   account can be changed per grant.
 */

import * as Pcg_1131_1 from '@kledg/law/Pcg_1131_1'
import * as Pcg_1211_13 from '@kledg/law/Pcg_1211_13'
import * as Pcg_312_1 from '@kledg/law/Pcg_312_1'
import * as Cgi_42_septies from '@kledg/law/Cgi_42_septies'
import { absent, cents, date, integer, money, present, textInForce, UNIT } from '@kledg/law/valeurs'
import { listedOrNull, listLabel, subdivisionIn } from '@/lib/accounting/pcg-labels'
// Kept: the linear plan of a grant whose asset is not in the register is lib/fixed-assets' (another agent's area)
import { buildDepreciationPlan, sumPlanCentsForPeriod } from '@/lib/fixed-assets/depreciation-plan'
import { isoDateToUtc } from '@/lib/utils/date'
import { fromCents } from '@/lib/utils/money'

export const GRANT_SPREADINGS = ['ASSET', 'LINEAR', 'INALIENABILITY', 'TENTHS'] as const
export type GrantSpreading = (typeof GRANT_SPREADINGS)[number]

export const SPREADING_LABELS: Record<GrantSpreading, string> = {
  ASSET: 'Au rythme de l\'amortissement de l\'immobilisation',
  LINEAR: 'Linéaire sur la durée d\'amortissement (bien non suivi dans Kledg)',
  INALIENABILITY: 'Sur la durée d\'inaliénabilité',
  TENTHS: 'Par dixièmes (bien non amortissable)',
}

export interface GrantTerms {
  amountCents: number
  spreading: GrantSpreading
  /** yyyy-mm-dd */
  grantedOn: string
  /** LINEAR: years of depreciation; INALIENABILITY: years of inalienability. */
  durationYears: number | null
}

export interface ScheduleYear {
  /** Number of the fiscal year (FiscalYear.year). */
  year: number
  /** yyyy-mm-dd */
  startDate: string
  /** yyyy-mm-dd */
  endDate: string
}

/** The financed asset at the end of the fiscal year (ASSET spreading; any spreading for its disposal). */
export interface FinancedAsset {
  depreciable: boolean
  /** Depreciable base, in cents. */
  baseCents: number
  /** Depreciation accumulated at the end of the fiscal year (lib/fixed-assets/cumulative-depreciation.ts). */
  depreciatedCents: number
  /** Sold or scrapped on or before the end of the fiscal year. */
  disposed: boolean
  /** Day it left the books (yyyy-mm-dd), when it did. */
  disposedOn?: string | null
}

export interface ScheduleContext {
  /** Number of the fiscal year containing grantedOn (its calendar year when the company has no such year). */
  grantYear: number
  /** The financed asset at the end of the fiscal year, when the grant is linked to it (any spreading). */
  asset?: FinancedAsset | null
  /** Number of the fiscal year in which the financed asset was sold or scrapped, when it left the books. */
  disposalYear?: number | null
}

/**
 * The depreciable base and the depreciation accumulated at the end of the
 * fiscal year of the asset a grant spread at its rhythm finances: the asset
 * of the register (ASSET), or a linear depreciation of the grant's own
 * amount from the day it was awarded (LINEAR, prorata temporis); null when
 * nothing is depreciated.
 */
function depreciationOf(terms: GrantTerms, year: ScheduleYear, context: ScheduleContext): { baseCents: number; depreciatedCents: number } | null {
  if (terms.spreading === 'ASSET') {
    const asset = context.asset
    if (!asset || !asset.depreciable || asset.baseCents <= 0) return null
    return { baseCents: asset.baseCents, depreciatedCents: Math.max(0, asset.depreciatedCents) }
  }
  const years = terms.durationYears ?? 0
  if (years <= 0) return null
  const plan = buildDepreciationPlan({
    acquisitionValue: fromCents(terms.amountCents),
    amortizableAmount: null,
    depreciationMethod: 'linear',
    depreciationRate: null,
    depreciationDuration: years,
    decliningCoefficient: null,
    depreciationStartDate: isoDateToUtc(terms.grantedOn),
  })
  return { baseCents: terms.amountCents, depreciatedCents: Math.min(terms.amountCents, sumPlanCentsForPeriod(plan, plan.start, isoDateToUtc(year.endDate))) }
}

/**
 * Part of the grant that should be in the result at the end of the fiscal
 * year (cumulative, in cents): Pcg_312_1.repriseDeSubvention of @kledg/law (PCG
 * art. 312-1). Nothing before the year the grant is awarded; the whole
 * grant once the financed asset has left the books, whatever the spreading
 * (the tax side, CGI art. 42 septies, fifth paragraph, is
 * taxCumulativeTransferCents).
 */
export function cumulativeTransferCents(terms: GrantTerms, year: ScheduleYear, context: ScheduleContext): number {
  const amount = terms.amountCents
  if (amount <= 0 || terms.grantedOn > year.endDate) return 0
  // Not in the texts: PCG art. 312-1 spreads the grant and says nothing of the asset leaving the books (Pcg_1211_13.solde
  // of @kledg/law: "The PCG says nothing of the balance"); taking the balance into the result then is the reading of the ANC's
  // IR3 commentary, not regulatory. The tax side has its rule (CGI art. 42 septies, 5th paragraph): taxCumulativeTransferCents
  if (context.asset?.disposed && (context.disposalYear == null || context.disposalYear <= year.year)) return amount
  switch (terms.spreading) {
    case 'ASSET':
    case 'LINEAR': {
      const asset = depreciationOf(terms, year, context)
      if (!asset) return 0
      return cents(Pcg_312_1.repriseDeSubvention({ montantIn: money(amount, 'amountCents'), immobilisationAmortissableIn: true, baseAmortissableIn: money(asset.baseCents, 'baseCents'), amortissementsCumulesIn: money(asset.depreciatedCents, 'depreciatedCents'), dureeDInalienabiliteIn: absent, exercicesEcoulesIn: integer(0) }).repriseCumulee)
    }
    case 'INALIENABILITY':
    case 'TENTHS': {
      const inalienabilityYears = terms.spreading === 'TENTHS' ? null : (terms.durationYears ?? 0)
      if (inalienabilityYears !== null && inalienabilityYears <= 0) return 0
      const yearsElapsed = year.year - context.grantYear + 1
      if (yearsElapsed <= 0) return 0
      return cents(Pcg_312_1.repriseDeSubvention({ montantIn: money(amount, 'amountCents'), immobilisationAmortissableIn: false, baseAmortissableIn: money(0), amortissementsCumulesIn: money(0), dureeDInalienabiliteIn: inalienabilityYears === null ? absent : present(integer(inalienabilityYears, 'inalienabilityYears')), exercicesEcoulesIn: integer(yearsElapsed, 'yearsElapsed') }).repriseCumulee)
    }
  }
}

/**
 * Part of the grant added back to the taxable results by the end of the
 * fiscal year under the option of CGI art. 42 septies, 1 (cumulative, in
 * cents). The same as the accounting schedule, except:
 * - the tenths of a non-depreciable asset without an inalienability clause:
 *   "dix années suivant celle de l'attribution", nothing in the year of the
 *   grant;
 * - the sale of the asset (fifth paragraph): the part not yet added back is
 *   taxed in the exercice of the sale, as the accounting schedule takes the
 *   balance into the result once the asset has left the books.
 * Every figure is Cgi_42_septies.subventionRapportee of @kledg/law: the share of the
 * depreciation accumulated for a depreciable asset (ASSET, LINEAR), the
 * tenths and the balance on a sale added up from the year of the grant
 * under the version in force at this closing; a closing before the first
 * version it holds throws.
 */
export function taxCumulativeTransferCents(terms: GrantTerms, year: ScheduleYear, context: ScheduleContext): number {
  if (terms.amountCents <= 0 || terms.grantedOn > year.endDate) return 0
  if (terms.spreading === 'ASSET' || terms.spreading === 'LINEAR') return taxDepreciableCumulativeCents(terms, year, context)
  if (terms.spreading === 'INALIENABILITY' && (terms.durationYears ?? 0) <= 0) return 0
  const asset = terms.spreading === 'INALIENABILITY' ? Cgi_42_septies.Immobilisation.NonAmortissableInalienable(positiveCount(terms.durationYears as number, 'asset.years')) : Cgi_42_septies.Immobilisation.NonAmortissableSansClause(UNIT)
  // The year of the sale; a disposal known only by the flag is taken in the year closed
  const disposalYear = context.disposalYear ?? (context.asset?.disposed ? year.year : null)
  let taxed = 0
  for (let exerciceYear = context.grantYear; exerciceYear <= year.year; exerciceYear++) {
    const disposedDuringExercice = disposalYear === exerciceYear
    taxed += grantShareOf(year.endDate, {
      grantCents: terms.amountCents,
      asset,
      costCents: 0,
      depreciationCents: 0,
      grantYear: context.grantYear,
      exerciceYear,
      disposedDuringExercice,
      alreadyTaxedCents: taxed,
    })
    if (disposedDuringExercice) break
  }
  return taxed
}

/**
 * What the tax result of the fiscal year takes beside the accounting
 * transfer (CGI art. 42 septies, 1): the taxable share of the year less the
 * share transferred in the books by the schedule. Negative: to deduct
 * (2058-A); positive: to add back. Zero outside the tenths.
 */
export function taxTransferGapCents(terms: GrantTerms, year: ScheduleYear, previousYear: ScheduleYear | null, context: ScheduleContext): number {
  const share = (cumulative: (t: GrantTerms, y: ScheduleYear, c: ScheduleContext) => number) =>
    cumulative(terms, year, context) - (previousYear ? cumulative(terms, previousYear, context) : 0)
  return share(taxCumulativeTransferCents) - share(cumulativeTransferCents)
}

/**
 * Share of the fiscal year still to transfer: what should be in the result
 * at its end, less what already is (`transferredCents`: carried over from
 * before Kledg and booked in Kledg). Never negative: a share booked too
 * early is not taken back, it only reduces the next ones.
 */
export function transferDueCents(terms: GrantTerms, year: ScheduleYear, context: ScheduleContext, transferredCents: number): number {
  return Math.max(0, cumulativeTransferCents(terms, year, context) - transferredCents)
}

/** Lines of the transfer entry: debit 139, credit 747 (or the grant's accounts). */
export function transferLines(
  cents: number,
  accounts: { transfer: { code: string; label: string }; income: { code: string; label: string } },
): Array<{ code: string; label: string; debitCents: number; creditCents: number }> {
  if (cents <= 0) return []
  return [
    { code: accounts.transfer.code, label: accounts.transfer.label, debitCents: cents, creditCents: 0 },
    { code: accounts.income.code, label: accounts.income.label, debitCents: 0, creditCents: cents },
  ]
}

/**
 * Default accounts of a grant (the schema's defaults), those of PCG art.
 * 1211-13 (@kledg/law `Pcg_1211_13.octroi` and `reprise`): 131 credited when granted,
 * each share taken into the result debiting 139 and crediting 747. The user
 * can change them per grant.
 */
export const GRANT_ACCOUNT_CODES = (() => {
  const share = Pcg_1211_13.reprise({ quotePartIn: money(0) })
  return { grant: String(Pcg_1211_13.octroi({}).compteCredite), transfer: String(share.compteDebite), income: String(share.compteCredite) } as const
})()

/**
 * Label of an account of a grant in the list of accounts of the PCG (art.
 * 1121-1, `Pcg_1131_1.compteDivisionnaire` of @kledg/law) for the fiscal year opened on
 * `fiscalYearStart`: its own label, else the label of the account of the
 * list it subdivides. Before the list Kledg holds (fiscal years opened
 * before 2025) or for a number outside it, "Compte n".
 */
export function grantAccountLabel(code: string, fiscalYearStart: string): string {
  const account = Pcg_1131_1.compteDivisionnaire(subdivisionIn(code, fiscalYearStart))
  if (!account.applicable) return `Compte ${code}`
  return (account.dansLaListe ? listLabel(code) : null) ?? listedOrNull(account.compteSubdivise)?.label ?? `Compte ${code}`
}

/**
 * The part of a grant financing a depreciable asset added back by the end
 * of the fiscal year (CGI art. 42 septies, 1, first paragraph, and fifth
 * paragraph on a sale), from Cgi_42_septies.subventionRapportee of @kledg/law: the shares
 * are proportional to the depreciation, so the share of the depreciation
 * accumulated is their sum; once the asset has left the books, the whole
 * grant (the share of the year of the sale is what remains).
 */
function taxDepreciableCumulativeCents(terms: GrantTerms, year: ScheduleYear, context: ScheduleContext): number {
  const disposed = context.asset?.disposed === true && (context.disposalYear == null || context.disposalYear <= year.year)
  const asset = depreciationOf(terms, year, context)
  if (!disposed && !asset) return 0
  return grantShareOf(year.endDate, {
    grantCents: terms.amountCents,
    asset: Cgi_42_septies.Immobilisation.Amortissable(UNIT),
    costCents: asset?.baseCents ?? terms.amountCents,
    depreciationCents: disposed ? 0 : (asset?.depreciatedCents ?? 0),
    grantYear: context.grantYear,
    exerciceYear: disposed ? (context.disposalYear ?? year.year) : year.year,
    disposedDuringExercice: disposed,
    alreadyTaxedCents: 0,
  })
}

/** What one exercice takes of a grant (Cgi_42_septies.subventionRapportee), in cents; a closing before the text throws. */
function grantShareOf(
  asOf: string,
  g: { grantCents: number; asset: Cgi_42_septies.Immobilisation; costCents: number; depreciationCents: number; grantYear: number; exerciceYear: number; disposedDuringExercice: boolean; alreadyTaxedCents: number },
): number {
  if (textInForce(Cgi_42_septies, asOf) === null) throw new RangeError(`No rule of CGI art. 42 septies on ${asOf}`)
  return cents(
    Cgi_42_septies.subventionRapportee({
      dateAppreciationIn: date(asOf),
      subventionIn: positiveMoney(g.grantCents, 'grantCents'),
      immobilisationIn: g.asset,
      prixDeRevientIn: positiveMoney(g.costCents, 'costCents'),
      dotationExerciceIn: positiveMoney(g.depreciationCents, 'depreciationCents'),
      millesimeAttributionIn: positiveCount(g.grantYear, 'grantYear'),
      millesimeExerciceIn: positiveCount(g.exerciceYear, 'exerciceYear'),
      cedeePendantExerciceIn: g.disposedDuringExercice,
      dejaRapporteIn: positiveMoney(g.alreadyTaxedCents, 'alreadyTaxedCents'),
    }).partExercice,
  )
}

const positiveMoney = (amountCents: number, name: string) => {
  if (amountCents < 0) throw new RangeError(`${name} must not be negative, got ${amountCents}`)
  return money(amountCents, name)
}

const positiveCount = (n: number, name: string) => {
  if (!Number.isSafeInteger(n) || n <= 0) throw new RangeError(`${name} must be a positive whole number, got ${n}`)
  return integer(n, name)
}
