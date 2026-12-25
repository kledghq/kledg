/**
 * The dividends page (docs/dividendes.md): the distributions voted with
 * the share of each associé, what was paid and withheld, the 2777-SD of
 * each month with a withholding, the IFU of each year with payments, and
 * their deadlines with the status of the tracker (lib/declarations). Every
 * query is scoped by the company the route resolved, and bounded.
 */

import { z } from 'zod'
import { dividendWithholding, withholdingExemptionDeadline, type LawSource } from '@kledg/law'
import { dividendesAPayer, Origine } from '@kledg/law/Pcg_1214_45'
import { UNIT } from '@kledg/law/valeurs'
import { soldesBancaires } from '@kledg/law/Pcg_1215_51'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { profitTaxationOf } from '@/lib/companies/profit-taxation'
import { computeDeadlines } from '@/lib/deadlines/engine'
import { loadDeadlineContext } from '@/lib/deadlines/load-deadlines.service'
import { trackDeadlines } from '@/lib/declarations/load-declaration-statuses.service'
import type { TrackedDeadline } from '@/lib/declarations/status'
import { calendarDayOf } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { withholdingAccounts } from './law-missing'
import { form2777Months, ifuOf, paymentDeadlineOf, remainingByBeneficiary, socialLeviesOn, type DividendBeneficiary, type Form2777, type Ifu, type RecordedPayment } from './rules'
import { MAX_DISTRIBUTIONS, MAX_PAYMENTS, PAYMENT_SELECT, paymentOf } from './rows'
import { parseBeneficiaries } from './schemas'

export const DividendsQuerySchema = z.object({}).optional()

const DIVIDEND_RULES = new Set(['dividendes-paiement', 'dividendes-2777', 'dividendes-ifu'])
const day = (value: Date) => calendarDayOf(value) as string
const MAX_FISCAL_YEARS = 100
const MAX_SHAREHOLDERS = 200

export interface DividendEntry {
  id: string
  number: string
  status: string
}

export interface DividendPaymentView extends RecordedPayment {
  reference: string
  beneficiaryName: string
  entry: DividendEntry | null
}

export interface DistributionView {
  id: string
  fiscalYear: { id: string; year: number; endDate: string }
  decidedOn: string
  totalCents: number
  paidCents: number
  remainingCents: number
  note: string | null
  beneficiaries: Array<DividendBeneficiary & { paidCents: number; remainingCents: number }>
  payments: DividendPaymentView[]
  /** Last day to pay (C. com. L232-13, dividendPaymentDeadline); null before the first version held. */
  paymentDeadline: string | null
  /** What the allocation of the result of the exercice credited to 457 (entry AFF-<year>); null when not booked. */
  allocatedCents: number | null
}

export interface DividendsView {
  today: string
  /** The company is at the impôt sur les sociétés: its dividends are eligible to the 40 % abatement. */
  corporateTax: boolean
  fiscalYears: Array<{ id: string; year: number; startDate: string; endDate: string; isClosed: boolean }>
  /** Associés of the company record, to fill a distribution. */
  shareholders: Array<{ id: string; name: string; kind: 'natural' | 'legal'; sharePercent: number }>
  distributions: DistributionView[]
  forms2777: Array<Form2777 & { deadline: TrackedDeadline | null }>
  ifus: Array<Ifu & { deadline: TrackedDeadline | null }>
  /** The dividend deadlines of the calendar, with their status. */
  deadlines: TrackedDeadline[]
  /** Figures of today for the page: rates withheld, and the exemption from the prélèvement forfaitaire for the next payments still in time. */
  law: {
    flatTaxRateBp: number | null
    socialBp: { csg: number; crds: number; solidarity: number } | null
    dispense: { paymentYear: number; singleCents: number; jointCents: number; referenceYear: number; requestBy: string } | null
  }
  accounts: { payable: string; incomeTax: string; socialLevies: string; bank: string }
  sources: LawSource[]
}

const bpOf = (rate: number) => Math.round(rate * 10_000)

/**
 * The exemption from the prélèvement forfaitaire for the first payment year
 * whose request is still in time (dividendWithholding,
 * withholdingExemptionDeadline: CGI art. 117 quater, I, 1; art. 242 quater).
 */
function exemptionFigures(today: string): DividendsView['law']['dispense'] {
  const year = Number(today.slice(0, 4))
  for (const paymentYear of [year + 1, year + 2]) {
    const asOf = `${paymentYear}-01-01`
    const deadline = withholdingExemptionDeadline({ asOf })
    if (!deadline.applicable || deadline.deadline < today) continue
    const threshold = (jointTaxation: boolean) => {
      const law = dividendWithholding({ asOf, residentInFrance: true, referenceIncomeCents: 0, jointTaxation, grossCents: 0 })
      return law.applicable ? law.exemptionThresholdCents : null
    }
    const single = threshold(false)
    const joint = threshold(true)
    if (single === null || joint === null) return null
    return { paymentYear, singleCents: single, jointCents: joint, referenceYear: deadline.referenceIncomeYear, requestBy: deadline.deadline }
  }
  return null
}

function lawFigures(today: string): DividendsView['law'] {
  const flat = dividendWithholding({ asOf: today, residentInFrance: true, referenceIncomeCents: 0, jointTaxation: false, grossCents: 0 })
  let socialBp: DividendsView['law']['socialBp'] = null
  try {
    const social = socialLeviesOn(today, 0)
    socialBp = { csg: bpOf(social.csgRate), crds: bpOf(social.crdsRate), solidarity: bpOf(social.solidarityRate) }
  } catch {
    // Not held on this day: the page says so
  }
  return {
    flatTaxRateBp: flat.applicable ? bpOf(flat.rate) : null,
    socialBp,
    dispense: exemptionFigures(today),
  }
}

/** What the allocation entry of each exercice (reference AFF-<year>) credited to 457, by year. */
async function allocatedByYear(companyId: string, years: number[]): Promise<Map<number, number>> {
  if (years.length === 0) return new Map()
  const payable = String(dividendesAPayer({ origineIn: Origine.ResultatDeLExercice(UNIT), distributionInterditeIn: false }).compteCredite)
  const lines = await prisma.entryLine.findMany({
    where: { accountingEntry: { companyId, reference: { in: years.map((y) => `AFF-${y}`) } }, account: { code: { startsWith: payable } } },
    select: { credit: true, debit: true, accountingEntry: { select: { reference: true } } },
    take: 1_000,
  })
  const out = new Map<number, number>()
  for (const l of lines) {
    const year = Number(l.accountingEntry.reference?.slice(4))
    out.set(year, (out.get(year) ?? 0) + (parseCents(l.credit.toString()) ?? 0) - (parseCents(l.debit.toString()) ?? 0))
  }
  return out
}

export async function loadDividends(companyId: string, options: { now?: Date } = {}): Promise<DividendsView> {
  const today = todayParis(options.now)
  const [company, fiscalYears, shareholders, distributions, paymentRows] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true, corporateTaxRegime: true } }),
    prisma.fiscalYear.findMany({ where: { companyId }, orderBy: { startDate: 'asc' }, take: MAX_FISCAL_YEARS, select: { id: true, year: true, startDate: true, endDate: true, isClosed: true } }),
    prisma.shareholder.findMany({
      where: { companyId },
      orderBy: { createdAt: 'asc' },
      take: MAX_SHAREHOLDERS,
      select: { id: true, type: true, name: true, sharePercentage: true, person: { select: { firstName: true, name: true } }, companyShareholder: { select: { name: true } } },
    }),
    prisma.dividendDistribution.findMany({
      where: { companyId },
      orderBy: { decidedOn: 'desc' },
      take: MAX_DISTRIBUTIONS,
      select: { id: true, decidedOn: true, beneficiaries: true, totalAmount: true, note: true, fiscalYear: { select: { id: true, year: true, endDate: true } } },
    }),
    prisma.dividendPayment.findMany({ where: { companyId }, orderBy: { paidOn: 'asc' }, take: MAX_PAYMENTS, select: PAYMENT_SELECT }),
  ])
  if (!company) throw new NotFoundError('Société non trouvée')
  const shareholderRows = shareholders.map((s) => ({
    id: s.id,
    name: s.type === 'PHYSICAL' ? [s.person?.firstName, s.person?.name].filter(Boolean).join(' ') : (s.companyShareholder?.name ?? s.name ?? ''),
    kind: s.type === 'PHYSICAL' ? ('natural' as const) : ('legal' as const),
    sharePercent: Number(s.sharePercentage.toString()),
  }))
  const corporateTax = profitTaxationOf({ legalType: company.legalType, regime: company.corporateTaxRegime, shareholders: shareholders.map((s) => ({ type: s.type })) }).taxation === 'IS'

  const payments = paymentRows.map(paymentOf)
  const entries = await prisma.accountingEntry.findMany({
    where: { companyId, reference: { in: payments.map((p) => p.reference) } },
    select: { id: true, entryNumber: true, status: true, reference: true },
    take: MAX_PAYMENTS,
  })
  const entryOf = new Map(entries.map((e) => [e.reference, { id: e.id, number: e.entryNumber, status: e.status }]))
  const allocated = await allocatedByYear(companyId, [...new Set(distributions.map((d) => d.fiscalYear.year))])

  const beneficiaryMap = new Map<string, DividendBeneficiary>()
  const views: DistributionView[] = distributions.map((d) => {
    const beneficiaries = parseBeneficiaries(d.beneficiaries)
    for (const b of beneficiaries) beneficiaryMap.set(`${d.id}:${b.id}`, b)
    const own = payments.filter((p) => p.distributionId === d.id)
    const remaining = remainingByBeneficiary(beneficiaries, own)
    const totalCents = parseCents(d.totalAmount.toString()) ?? 0
    const paidCents = own.reduce((s, p) => s + p.grossCents, 0)
    const closing = day(d.fiscalYear.endDate)
    return {
      id: d.id,
      fiscalYear: { id: d.fiscalYear.id, year: d.fiscalYear.year, endDate: closing },
      decidedOn: day(d.decidedOn),
      totalCents,
      paidCents,
      remainingCents: totalCents - paidCents,
      note: d.note,
      beneficiaries: beneficiaries.map((b) => ({ ...b, remainingCents: remaining.get(b.id) ?? b.grossCents, paidCents: b.grossCents - (remaining.get(b.id) ?? b.grossCents) })),
      payments: own.map((p) => ({ ...p, beneficiaryName: beneficiaries.find((b) => b.id === p.beneficiaryId)?.name ?? '', entry: entryOf.get(p.reference) ?? null })),
      paymentDeadline: paymentDeadlineOf(closing)?.deadline ?? null,
      allocatedCents: allocated.has(d.fiscalYear.year) ? (allocated.get(d.fiscalYear.year) as number) : null,
    }
  })

  // The dividend deadlines of every year with a distribution or a payment, with their status
  const context = await loadDeadlineContext(companyId)
  const days = [...views.map((v) => v.decidedOn), ...payments.map((p) => p.paidOn)].sort()
  const computed = days.length
    ? computeDeadlines({ ...context, from: `${days[0].slice(0, 4)}-01-01`, to: `${Number(days[days.length - 1].slice(0, 4)) + 2}-12-31` }).filter((d) => DIVIDEND_RULES.has(d.ruleId))
    : []
  const deadlines = await trackDeadlines(companyId, context, computed, today)
  const byId = new Map(deadlines.map((d) => [d.id, d]))

  const years = [...new Set(payments.map((p) => Number(p.paidOn.slice(0, 4))))].sort((a, b) => b - a)
  const accounts = withholdingAccounts(today)
  return {
    today,
    corporateTax,
    fiscalYears: fiscalYears.map((fy) => ({ id: fy.id, year: fy.year, startDate: day(fy.startDate), endDate: day(fy.endDate), isClosed: fy.isClosed })),
    shareholders: shareholderRows,
    distributions: views,
    forms2777: form2777Months(payments, beneficiaryMap)
      .reverse()
      .map((f) => ({ ...f, deadline: byId.get(`dividendes-2777:${f.month}`) ?? null })),
    ifus: years.flatMap((y) => {
      const ifu = ifuOf(y, payments, beneficiaryMap, corporateTax)
      return ifu ? [{ ...ifu, deadline: byId.get(`dividendes-ifu:${y}`) ?? null }] : []
    }),
    deadlines,
    law: lawFigures(today),
    accounts: {
      payable: String(dividendesAPayer({ origineIn: Origine.ResultatDeLExercice(UNIT), distributionInterditeIn: false }).compteCredite),
      incomeTax: accounts.incomeTax.number,
      socialLevies: accounts.socialLevies.number,
      bank: String(soldesBancaires({ soldesIn: [] }).compte),
    },
    sources: [...(paymentDeadlineOf(today)?.sources ?? []), ...flatWithholdingSources(today)],
  }
}

function flatWithholdingSources(today: string): LawSource[] {
  const flat = dividendWithholding({ asOf: today, residentInFrance: true, referenceIncomeCents: 0, jointTaxation: false, grossCents: 0 })
  return flat.applicable ? flat.sources : []
}

/** The beneficiaries of a distribution by `<distributionId>:<beneficiaryId>`, for the IFU of an export. */
export function beneficiariesOf(view: DividendsView): Map<string, DividendBeneficiary> {
  const map = new Map<string, DividendBeneficiary>()
  for (const d of view.distributions) for (const b of d.beneficiaries) map.set(`${d.id}:${b.id}`, b)
  return map
}

/**
 * The IFU of the dividends paid in `year` alone (ifuOf), for the late
 * obligations: the sums it declares are the base of the fine of CGI 1736, I.
 * Null when nothing was paid in the year or the law holds no IFU for it.
 */
export async function loadIfuOfYear(companyId: string, year: number): Promise<Ifu | null> {
  const from = new Date(`${year}-01-01T00:00:00.000Z`)
  const to = new Date(`${year + 1}-01-01T00:00:00.000Z`)
  const [company, shareholders, paymentRows] = await Promise.all([
    prisma.company.findUnique({ where: { id: companyId }, select: { legalType: true, corporateTaxRegime: true } }),
    prisma.shareholder.findMany({ where: { companyId }, take: MAX_SHAREHOLDERS, select: { type: true } }),
    prisma.dividendPayment.findMany({ where: { companyId, paidOn: { gte: from, lt: to } }, orderBy: { paidOn: 'asc' }, take: MAX_PAYMENTS, select: PAYMENT_SELECT }),
  ])
  if (!company || paymentRows.length === 0) return null
  const payments = paymentRows.map(paymentOf)
  const distributions = await prisma.dividendDistribution.findMany({
    where: { companyId, id: { in: [...new Set(payments.map((p) => p.distributionId))] } },
    take: MAX_DISTRIBUTIONS,
    select: { id: true, beneficiaries: true },
  })
  const beneficiaryMap = new Map<string, DividendBeneficiary>()
  for (const d of distributions) for (const b of parseBeneficiaries(d.beneficiaries)) beneficiaryMap.set(`${d.id}:${b.id}`, b)
  const corporateTax = profitTaxationOf({ asOf: `${year}-12-31`, legalType: company.legalType, regime: company.corporateTaxRegime, shareholders }).taxation === 'IS'
  return ifuOf(year, payments, beneficiaryMap, corporateTax)
}
