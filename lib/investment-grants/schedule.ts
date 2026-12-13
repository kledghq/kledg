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
 *   the year of the grant as the first (as investmentGrantTransfer of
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
 *   the tax result). When the asset is sold, the part not yet transferred
 *   is taken into the result of the year of the sale.
 * - Chart of accounts (ANC 2022-06, fiscal years from 2025): 131 grant
 *   received, 139 subventions d'investissement inscrites au compte de
 *   résultat, 747 quote-part des subventions d'investissement virée au
 *   résultat de l'exercice. The former chart used 777 in exceptional
 *   income; the account can be changed per grant.
 */

import { investmentGrantShare, investmentGrantTransfer } from '@kledg/law'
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

/** The financed asset at the end of the fiscal year (ASSET spreading). */
export interface FinancedAsset {
  depreciable: boolean
  /** Depreciable base, in cents. */
  baseCents: number
  /** Depreciation accumulated at the end of the fiscal year (lib/fixed-assets/cumulative-depreciation.ts). */
  depreciatedCents: number
  /** Sold or scrapped on or before the end of the fiscal year. */
  disposed: boolean
}

export interface ScheduleContext {
  /** Number of the fiscal year containing grantedOn (its calendar year when the company has no such year). */
  grantYear: number
  asset?: FinancedAsset | null
}

/**
 * Part of the grant that should be in the result at the end of the fiscal
 * year (cumulative, in cents): investmentGrantTransfer of @kledg/law (PCG
 * art. 312-1). Nothing before the year the grant is awarded; the whole
 * grant once the financed asset is sold (CGI art. 42 septies).
 */
export function cumulativeTransferCents(terms: GrantTerms, year: ScheduleYear, context: ScheduleContext): number {
  const amount = terms.amountCents
  if (amount <= 0 || terms.grantedOn > year.endDate) return 0
  switch (terms.spreading) {
    case 'ASSET': {
      const asset = context.asset
      if (!asset) return 0
      // LAW-MISSING: the balance of the grant taken into the result when the financed asset leaves, PCG art. 312-1 and CGI art. 42 septies, 1 (accounting side)
      if (asset.disposed) return amount
      if (!asset.depreciable || asset.baseCents <= 0) return 0
      return investmentGrantTransfer({ amountCents: amount, asset: { depreciableBaseCents: asset.baseCents, depreciationCents: Math.max(0, asset.depreciatedCents) } }).cumulativeCents
    }
    case 'LINEAR': {
      const years = terms.durationYears ?? 0
      if (years <= 0) return 0
      // The grant spread like a linear depreciation of its own amount from the day it was awarded (prorata temporis)
      const plan = buildDepreciationPlan({
        acquisitionValue: fromCents(amount),
        amortizableAmount: null,
        depreciationMethod: 'linear',
        depreciationRate: null,
        depreciationDuration: years,
        decliningCoefficient: null,
        depreciationStartDate: isoDateToUtc(terms.grantedOn),
      })
      const depreciated = Math.min(amount, sumPlanCentsForPeriod(plan, plan.start, isoDateToUtc(year.endDate)))
      return investmentGrantTransfer({ amountCents: amount, asset: { depreciableBaseCents: amount, depreciationCents: depreciated } }).cumulativeCents
    }
    case 'INALIENABILITY':
    case 'TENTHS': {
      const inalienabilityYears = terms.spreading === 'TENTHS' ? null : (terms.durationYears ?? 0)
      if (inalienabilityYears !== null && inalienabilityYears <= 0) return 0
      const yearsElapsed = year.year - context.grantYear + 1
      if (yearsElapsed <= 0) return 0
      return investmentGrantTransfer({ amountCents: amount, asset: null, inalienabilityYears, yearsElapsed }).cumulativeCents
    }
  }
}

/**
 * Part of the grant added back to the taxable results by the end of the
 * fiscal year under the option of CGI art. 42 septies, 1 (cumulative, in
 * cents). The same as the accounting schedule, except the tenths of a
 * non-depreciable asset without an inalienability clause: "dix années
 * suivant celle de l'attribution", nothing in the year of the grant. The
 * tenths are the shares of investmentGrantShare of @kledg/law, added up
 * from the year of the grant under the version in force at this closing;
 * a closing before the first version it holds throws.
 */
export function taxCumulativeTransferCents(terms: GrantTerms, year: ScheduleYear, context: ScheduleContext): number {
  if (terms.spreading !== 'TENTHS') return cumulativeTransferCents(terms, year, context)
  if (terms.amountCents <= 0 || terms.grantedOn > year.endDate) return 0
  let taxed = 0
  for (let exerciceYear = context.grantYear; exerciceYear <= year.year; exerciceYear++) {
    const share = investmentGrantShare({
      asOf: year.endDate,
      grantCents: terms.amountCents,
      asset: { kind: 'nonDepreciable' },
      costCents: 0,
      depreciationCents: 0,
      grantYear: context.grantYear,
      exerciceYear,
      disposedDuringExercice: false,
      alreadyTaxedCents: taxed,
    })
    if (!share.applicable) throw new RangeError(`No rule of CGI art. 42 septies on ${year.endDate}`)
    taxed += share.shareCents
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

// LAW-MISSING: accounts 131, 139 and 747, PCG book IV (liste des comptes, ANC 2014-03 as amended by ANC 2022-06)
export const GRANT_ACCOUNTS = {
  grant: { code: '131', label: 'Subventions d\'investissement octroyées' },
  transfer: { code: '139', label: 'Subventions d\'investissement inscrites au compte de résultat' },
  income: { code: '747', label: 'Quote-part des subventions d\'investissement virée au résultat de l\'exercice' },
} as const
