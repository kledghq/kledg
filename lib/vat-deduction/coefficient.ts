/**
 * The share of its deductible VAT a company recovers on a day, for the
 * postings Kledg prepares (simple mode, assignment rules, purchase
 * invoices), and the coefficients of a calendar year
 * (docs/organisme-de-formation.md, lib/vat-deduction/rules.ts).
 *
 * - Subject to VAT on all its operations (neither exempt nor partial): full
 *   deduction (null), the behaviour of every other company.
 * - Franchise en base (CGI art. 293 B; CIBS art. L233-21 from 2027), read
 *   from the VAT regime of the day: no deduction at all (0).
 * - Exempt (isVatExempt) or partly exempt (partialVatDeduction): the
 *   provisional coefficient de déduction of the year of the day, the
 *   coefficient d'assujettissement times the provisional coefficient de
 *   taxation, rounded up to the whole percent (CGI ann. II art. 206).
 *
 * Every query is scoped by the company.
 */

import * as Cgi_293_e from '@kledg/law/Cgi_293_e'
import * as Cibs_l233_21 from '@kledg/law/Cibs_l233_21'
import { UNIT, date, textInForce } from '@kledg/law/valeurs'
import { prisma } from '@/lib/prisma'
import { calendarDayOf } from '@/lib/utils/date'
import { vatRegimeOn } from '@/lib/companies/vat-regime-on'
import { loadRevenueRows } from './load-revenue'
import { summarizeRevenue, type AccountSetting, type RevenueSummary, type VatTreatment } from './revenue'
import { deductionPercent, provisionalTaxation, taxationPercent, type ProvisionalSource } from './rules'

export type DeductionMode = 'full' | 'franchise' | 'coefficient'

/** Settings rows read at most (a chart has a few hundred revenue accounts at most). */
const MAX_SETTINGS = 1_000

interface CompanyVat {
  isVatExempt: boolean
  partialVatDeduction: boolean
  vatRegime: string | null
}

/**
 * How the company deducts on `day`. The franchise is read from the VAT
 * regime of the day for every company (lib/companies/vat-regime-on.ts),
 * whatever the flags: a company created as "franchise" (isVatExempt false)
 * deducts nothing (CGI art. 293 B until 2026-12-31; CIBS art. L233-21 and
 * L221-4, 1°, from 2027-01-01: the franchise is an "exonération
 * dérogatoire", which opens no right to deduct). A franchise ended by a
 * regime change deducts again from the change.
 */
/**
 * A company under the franchise deducts no VAT. From 2027 its operations are
 * an "exonération dérogatoire" that opens no right to deduct (CIBS art.
 * L233-21, @kledg/law `Cibs_l233_21.operationFranchisee`); before, CGI art.
 * 293 E, I (`Cgi_293_e.consequencesFranchise`, from 1999-03-31).
 */
function franchiseDeductsNothing(day: string): boolean {
  if (textInForce(Cibs_l233_21, day)) return Cibs_l233_21.operationFranchisee({ dateAppreciationIn: date(day), soumiseALaFranchiseFrancaiseIn: true }).exonerationDerogatoire
  if (textInForce(Cgi_293_e, day)) return Cgi_293_e.consequencesFranchise({ dateAppreciationIn: date(day), baseIn: Cgi_293_e.BaseDeLaFranchise.Article293B(UNIT) }).deductionInterdite
  // No rule held before 1999-03-31: the bar of the later versions
  return true
}

export async function deductionModeOn(companyId: string, day: string): Promise<{ mode: DeductionMode; company: CompanyVat | null }> {
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { isVatExempt: true, partialVatDeduction: true, vatRegime: true } })
  if (!company) return { mode: 'full', company }
  if ((await vatRegimeOn(companyId, day, { fallback: company.vatRegime })).franchise && franchiseDeductsNothing(day)) return { mode: 'franchise', company }
  if (!company.isVatExempt && !company.partialVatDeduction) return { mode: 'full', company }
  return { mode: 'coefficient', company }
}

export async function loadAccountSettings(companyId: string): Promise<Array<AccountSetting & { trainingOrigin: string | null }>> {
  const rows = await prisma.revenueAccountSetting.findMany({
    where: { companyId },
    select: { accountCode: true, vatTreatment: true, trainingOrigin: true },
    orderBy: { accountCode: 'asc' },
    take: MAX_SETTINGS,
  })
  return rows.map((r) => ({ accountCode: r.accountCode, vatTreatment: (r.vatTreatment as VatTreatment | null) ?? null, trainingOrigin: r.trainingOrigin }))
}

export interface TaxationOfPeriod {
  revenue: RevenueSummary
  /** Coefficient de taxation in whole percent, rounded up; null without turnover. */
  percent: number | null
}

export async function taxationOf(companyId: string, from: string, to: string, settings?: readonly AccountSetting[]): Promise<TaxationOfPeriod> {
  const [rows, accountSettings] = await Promise.all([loadRevenueRows(companyId, from, to), settings ? Promise.resolve(settings) : loadAccountSettings(companyId)])
  const revenue = summarizeRevenue(rows, accountSettings)
  return { revenue, percent: taxationPercent(revenue.numeratorCents, revenue.denominatorCents, to) }
}

export interface ProvisionalCoefficient {
  year: number
  taxationPercent: number
  source: ProvisionalSource
  assujettissementPercent: number
  /** Coefficient de déduction applied to the VAT of the year's expenses. */
  deductionPercent: number
}

/** The provisional coefficient of a year (rules.ts, provisionalTaxation), computed from the books up to `asOf` for a first year. */
export async function provisionalCoefficientOf(companyId: string, year: number, asOf: string, settings?: readonly AccountSetting[]): Promise<ProvisionalCoefficient> {
  const [row, previous] = await Promise.all([
    prisma.vatDeductionYear.findUnique({ where: { companyId_year: { companyId, year } }, select: { estimatedTaxationPercent: true, assujettissementPercent: true } }),
    taxationOf(companyId, `${year - 1}-01-01`, `${year - 1}-12-31`, settings),
  ])
  const estimate = row?.estimatedTaxationPercent ?? null
  const needsToDate = previous.percent === null && estimate === null
  const toDate = needsToDate ? await taxationOf(companyId, `${year}-01-01`, asOf < `${year}-12-31` ? asOf : `${year}-12-31`, settings) : null
  const provisional = provisionalTaxation({ previousYearPercent: previous.percent, estimatePercent: estimate, yearToDatePercent: toDate?.percent ?? null })
  const assujettissement = row?.assujettissementPercent ?? 100
  return {
    year,
    taxationPercent: provisional.percent,
    source: provisional.source,
    assujettissementPercent: assujettissement,
    deductionPercent: deductionPercent(`${year}-12-31`, assujettissement, provisional.percent),
  }
}

/** What a posting needs on a day: whether the company is under the franchise, and the share of deductible VAT it recovers. */
export interface VatDeductionOnDay {
  /** Franchise en base (CGI art. 293 B): no VAT collected, none deducted. */
  franchise: boolean
  /** Share (0 to 1) of deductible VAT recovered, null when the company deducts all of it. */
  share: number | null
  /** The same in whole percent (the provisional coefficient de déduction), null when the company deducts all of it. */
  percent: number | null
}

/**
 * The deduction of a company on `day`. Collected VAT does not depend on it:
 * a partly exempt company collects VAT on its taxed sales like any other
 * (CGI art. 256); only the franchise collects none (art. 293 B).
 */
export async function vatDeductionOn(companyId: string, day: Date | string): Promise<VatDeductionOnDay> {
  const iso = typeof day === 'string' ? day : (calendarDayOf(day) as string)
  const { mode } = await deductionModeOn(companyId, iso)
  if (mode === 'full') return { franchise: false, share: null, percent: null }
  if (mode === 'franchise') return { franchise: true, share: 0, percent: 0 }
  const coefficient = await provisionalCoefficientOf(companyId, Number(iso.slice(0, 4)), iso)
  return { franchise: false, share: coefficient.deductionPercent / 100, percent: coefficient.deductionPercent }
}

/**
 * The share (0 to 1) of deductible VAT the company recovers on `day`, null
 * when it deducts all of it. Replaces the monthly ratio of revenue with VAT
 * Kledg used before (an approximation without legal basis).
 */
export async function vatDeductionShareOn(companyId: string, day: Date | string): Promise<number | null> {
  return (await vatDeductionOn(companyId, day)).share
}
