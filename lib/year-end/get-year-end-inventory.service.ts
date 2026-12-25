/**
 * Year-end inventory of a fiscal year (inventaire de clôture): every
 * provision, impairment and investment grant of the company with what it
 * needs at this closing (lib/year-end/inventory.ts for the rules), the
 * goodwill whose yearly impairment test is due (lib/year-end/goodwill.ts)
 * and the positions in foreign currencies to convert
 * (lib/year-end/foreign-currency.ts), and the charges à payer and produits
 * à recevoir of the invoices issued after the closing for deliveries made
 * before it (lib/year-end/accruals.ts). Read only; the entries are prepared
 * by prepare-year-end-entries.service.ts.
 *
 * Every query is scoped by company; the fiscal year of another company is
 * a 404. Takes a client so the closing checks and the preparation read it
 * inside their transaction.
 */

import type { ProvisionTaxNature } from '@/lib/provisions/tax'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { calendarDayOf } from '@/lib/utils/date'
import { parseCents, toCents } from '@/lib/utils/money'
import { buildDepreciationPlan, closingMonthOf } from '@/lib/fixed-assets/depreciation-plan'
import { cumulativeDepreciationCents, type CumulativeDepreciationInput } from '@/lib/fixed-assets/cumulative-depreciation'
import { allowanceAccountLabel, type ProvisionCategory, type ProvisionNature } from '@/lib/provisions/rules'
import type { FinancedAsset, GrantSpreading } from '@/lib/investment-grants/schedule'
import { grantYear, provisionYear, type GrantYear, type LinkedEntry, type ProvisionYear, type YearRef } from './inventory'
import { goodwillAccount, goodwillTests, type GoodwillTest } from './goodwill'
import { loadForeignCurrencyClosing, type ConversionReversalDue, type CurrencyClosingView } from './load-foreign-currency.service'
import { linesSignature, type ClosingLine } from './foreign-currency'
import { accrualReference, accrualSideOf, planAccruals, type AccrualItem, type AccrualSide, type AccrualSkip } from './accruals'
import { todayParis } from '@/lib/accounting/entry-date'
import type { TextSource } from '@/lib/law/text-source'
import * as Ccom_l123_22 from '@kledg/law/Ccom_l123_22'
import * as Ccom_r123_177 from '@kledg/law/Ccom_r123_177'
import { date, isoDate, textInForce } from '@kledg/law/valeurs'

type Client = Prisma.TransactionClient | typeof prisma

export const FISCAL_YEAR_NOT_FOUND = 'Exercice introuvable pour cette société.'

const ENTRY_SELECT = {
  id: true,
  entryNumber: true,
  status: true,
  fiscalYearId: true,
  reversedBy: { select: { id: true } },
  lines: { select: { debit: true, credit: true, account: { select: { code: true } } } },
} as const

type EntryRow = Prisma.AccountingEntryGetPayload<{ select: typeof ENTRY_SELECT }>

const cents = (value: Prisma.Decimal | null | undefined) => (value == null ? 0 : (parseCents(value) ?? 0))
const day = (value: Date) => calendarDayOf(value) as string

function linkedEntry(row: EntryRow | null): LinkedEntry | null {
  if (!row) return null
  return {
    id: row.id,
    entryNumber: row.entryNumber,
    status: row.status === 'validated' ? 'validated' : 'draft',
    fiscalYearId: row.fiscalYearId,
    reversed: row.reversedBy !== null,
    lines: row.lines.map((l) => ({ accountCode: l.account.code, debitCents: cents(l.debit), creditCents: cents(l.credit) })),
  }
}

export interface AssetRef {
  id: string
  label: string
  /** Net book value at the end of the fiscal year, in cents (gross value less accumulated depreciation). */
  netBookValueCents: number
}

export interface ProvisionView extends ProvisionYear {
  id: string
  category: ProvisionCategory
  label: string
  justification: string
  accountCode: string
  accountLabel: string
  nature: ProvisionNature
  taxDeductible: boolean
  /** What the provision covers for its deductibility (CGI art. 39, 1, 5° and 2, lib/provisions/tax.ts). */
  taxNature: ProvisionTaxNature
  reversible: boolean
  fixedAsset: AssetRef | null
  tiersCode: string | null
  openedOn: string
  closedOn: string | null
  carriedCents: number
}

export interface GrantView extends GrantYear {
  id: string
  label: string
  grantor: string | null
  amountCents: number
  grantedOn: string
  spreading: GrantSpreading
  durationYears: number | null
  fixedAsset: AssetRef | null
  accountCode: string
  transferAccountCode: string
  incomeAccountCode: string
  carriedCents: number
  notes: string | null
}

export interface AccrualEntryRef {
  id: string
  entryNumber: string
  status: 'draft' | 'validated'
}

export interface AccrualSideView {
  side: AccrualSide
  reference: string
  /** Lines of the entry to book (empty: nothing to accrue). */
  lines: ClosingLine[]
  /** Amount of the accrual account (4081 or 4181) less credit notes (4098 or 4198), in cents. */
  totalCents: number
  entry: AccrualEntryRef | null
  status: 'up_to_date' | 'to_post' | 'draft' | 'validated' | 'to_correct'
}

export interface AccrualsView {
  items: AccrualItem[]
  skipped: AccrualSkip[]
  sides: AccrualSideView[]
  /** Accrual entries of earlier closings, validated and not yet reversed on the first day of this year. */
  reversalsDue: Array<AccrualEntryRef & { side: AccrualSide; year: number }>
  sources: TextSource[]
}

export interface YearEndInventory {
  fiscalYear: YearRef
  /** Every fiscal year of the company, oldest first. */
  years: YearRef[]
  provisions: ProvisionView[]
  grants: GrantView[]
  /** Goodwill with an unlimited useful life held at the closing: its impairment test is due every year (PCG art. 214-15, al. 2). */
  goodwillTests: GoodwillTest[]
  /** Receivables, debts and cash in a foreign currency to convert at the closing rate (PCG art. 420-5, 420-7). */
  currencies: CurrencyClosingView[]
  /** Conversion differences of earlier closings to reverse at the opening of this year. */
  conversionReversals: ConversionReversalDue[]
  /** Charges à payer and produits à recevoir from the invoices issued after the closing (C. com. L123-20, al. 3, L123-21). */
  accruals: AccrualsView
  /**
   * The inventory of this page is taken at the closing date and its data are kept until `keepUntil`
   * (Ccom_r123_177.inventaire of @kledg/law, C. com. R123-177, L123-22); null when the law holds no rule for that day.
   */
  record: { atClosingDate: boolean; keepUntil: string; sources: TextSource[] } | null
  totals: {
    /** Dotations still to book (cents). */
    dotationsCents: number
    /** Reprises still to book (cents, positive). */
    reprisesCents: number
    /** Grant shares still to transfer (cents). */
    transfersCents: number
    /** Items without the balance required at this closing. */
    toAssess: number
    /** Items whose linked entry no longer matches. */
    toCorrect: number
    /** Goodwill whose yearly impairment test is not recorded for this closing. */
    goodwillToTest: number
    /** Foreign currencies whose closing rate is expected, whose entries are to prepare or to correct, or whose earlier provision is to reverse. */
    currenciesToConvert: number
    /** Accrual entries to prepare or to correct (one per side). */
    accrualsToPost: number
  }
}

const MAX_ACCRUAL_INVOICES = 500

/** Every amount of the page is read at the last day of the year: the inventory is taken at the closing date. */
function inventoryRecord(closingDate: string): YearEndInventory['record'] {
  const inForce = textInForce(Ccom_r123_177, closingDate)
  if (!inForce) return null
  const rule = Ccom_r123_177.inventaire({ dateAppreciationIn: date(closingDate), dateDInventaireIn: date(closingDate) })
  // The articles: R123-177 (Ccom_r123_177) and the ten years of L123-22 it refers to (Ccom_l123_22)
  const sources = [
    { label: 'Code de commerce, art. R123-177', url: inForce.text?.url ?? '' },
    { label: 'Code de commerce, art. L123-22', url: textInForce(Ccom_l123_22, closingDate)?.text?.url ?? 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006219327' },
  ]
  return { atClosingDate: rule.aLaDateDeCloture, keepUntil: isoDate(rule.finDeConservation), sources }
}

/** The accruals of the closing of `year`, with the entries already prepared and those of earlier closings to reverse. */
async function loadAccruals(companyId: string, year: YearRef, years: YearRef[], client: Client): Promise<AccrualsView> {
  const end = new Date(`${year.endDate}T00:00:00Z`)
  const invoices = await client.invoice.findMany({
    where: { companyId, issueDate: { gt: end }, OR: [{ deliveryDate: { lte: end } }, { deliveryDate: null }] },
    select: {
      id: true,
      direction: true,
      number: true,
      typeCode: true,
      issueDate: true,
      deliveryDate: true,
      createdAt: true,
      currency: true,
      reverseCharge: true,
      totalVat: true,
      tiers: { select: { name: true } },
      lines: { select: { accountCode: true, totalExclTax: true, fixedAsset: true }, orderBy: { position: 'asc' } },
    },
    orderBy: [{ issueDate: 'asc' }, { createdAt: 'asc' }],
    take: MAX_ACCRUAL_INVOICES,
  })
  const codes = [...new Set(invoices.flatMap((i) => i.lines.flatMap((l) => (l.accountCode ? [l.accountCode] : []))))]
  const accounts = codes.length > 0 ? await client.account.findMany({ where: { companyId, code: { in: codes } }, select: { code: true, label: true, fiscalYearId: true } }) : []
  // The label of the closed year when it holds the account, else the one of the invoice's year
  const labels = new Map<string, string>()
  for (const a of accounts) if (!labels.has(a.code) || a.fiscalYearId === year.id) labels.set(a.code, a.label)
  const plan = planAccruals(
    invoices.map((i) => ({
      id: i.id,
      direction: i.direction,
      number: i.number,
      tiersName: i.tiers.name,
      typeCode: i.typeCode,
      issueDate: day(i.issueDate),
      deliveryDate: i.deliveryDate ? day(i.deliveryDate) : null,
      knownOn: todayParis(i.createdAt),
      currency: i.currency,
      reverseCharge: i.reverseCharge !== null,
      totalVatCents: cents(i.totalVat),
      lines: i.lines.map((l) => ({ accountCode: l.accountCode, accountLabel: l.accountCode ? (labels.get(l.accountCode) ?? null) : null, exclTaxCents: cents(l.totalExclTax), fixedAsset: l.fixedAsset })),
    })),
    year,
    todayParis(),
  )

  const entries = await client.accountingEntry.findMany({
    where: { companyId, reversalOfId: null, OR: [{ reference: { startsWith: 'FNP-' } }, { reference: { startsWith: 'FAE-' } }] },
    select: { ...ENTRY_SELECT, reference: true, reversedBy: { select: { id: true, fiscalYearId: true } } },
    orderBy: { createdAt: 'asc' },
  })
  const startOf = new Map(years.map((y) => [y.id, y]))
  const own = new Map<AccrualSide, (typeof entries)[number]>()
  const reversalsDue: AccrualsView['reversalsDue'] = []
  for (const e of entries) {
    const side = accrualSideOf(e.reference)
    const of = startOf.get(e.fiscalYearId)
    if (!side || !of) continue
    if (e.fiscalYearId === year.id) {
      // Reversed within the year: cancelled; the reversal of a later year is the one the rule expects
      if (e.reference !== accrualReference(year.year, side) || (e.reversedBy && e.reversedBy.fiscalYearId === year.id)) continue
      if (!own.has(side)) own.set(side, e)
    } else if (of.startDate < year.startDate && e.status === 'validated' && e.reversedBy === null) {
      reversalsDue.push({ id: e.id, entryNumber: e.entryNumber, status: 'validated', side, year: of.year })
    }
  }
  const sides: AccrualSideView[] = (['purchase', 'sale'] as const).map((side) => {
    const lines = plan.lines[side]
    const row = own.get(side) ?? null
    const entry = row ? { id: row.id, entryNumber: row.entryNumber, status: (row.status === 'validated' ? 'validated' : 'draft') as 'draft' | 'validated' } : null
    const booked = row ? row.lines.map((l) => ({ code: l.account.code, debitCents: cents(l.debit), creditCents: cents(l.credit) })) : []
    const status: AccrualSideView['status'] = row
      ? linesSignature(booked) === linesSignature(lines)
        ? entry!.status
        : 'to_correct'
      : lines.length > 0
        ? 'to_post'
        : 'up_to_date'
    const totalCents = lines.filter((l) => /^(4081|4181|4098|4198)/.test(l.code)).reduce((s, l) => s + Math.abs(l.debitCents - l.creditCents) * (/^(4081|4181)/.test(l.code) ? 1 : -1), 0)
    return { side, reference: accrualReference(year.year, side), lines, totalCents, entry, status }
  })
  return { items: plan.items, skipped: plan.skipped, sides, reversalsDue, sources: plan.sources }
}

/** The financed or impaired asset at the end of the year: depreciation, net book value, disposal. */
function assetAtYearEnd(
  asset: Prisma.FixedAssetGetPayload<{ include: { depreciations: { select: { fiscalYearId: true; amount: true } } } }>,
  years: Array<{ id: string; startDate: Date; endDate: Date }>,
  year: YearRef,
  endDate: Date,
): { financed: FinancedAsset; ref: AssetRef } {
  const plan = buildDepreciationPlan({
    acquisitionValue: asset.acquisitionValue,
    amortizableAmount: asset.amortizableAmount,
    depreciationMethod: asset.depreciationMethod,
    depreciationRate: asset.depreciationRate,
    depreciationDuration: asset.depreciationDuration,
    decliningCoefficient: asset.decliningCoefficient,
    depreciationStartDate: asset.depreciationStartDate,
    openingDepreciation: asset.openingDepreciation,
    openingDepreciationDate: asset.openingDepreciationDate,
    fiscalYearClosingMonth: closingMonthOf(endDate),
    fiscalYears: years,
  })
  const recorded = new Map<string, number>()
  for (const r of asset.depreciations) recorded.set(r.fiscalYearId, (recorded.get(r.fiscalYearId) ?? 0) + cents(r.amount))
  const input: CumulativeDepreciationInput = { plan, fiscalYears: years, recordedByFiscalYear: recorded, until: endDate, disposalDate: asset.disposalDate }
  const depreciatedCents = cumulativeDepreciationCents(input)
  const grossCents = toCents(asset.acquisitionValue) ?? 0
  const disposalDay = asset.disposalDate ? day(asset.disposalDate) : null
  return {
    financed: {
      depreciable: plan.method !== 'none' && plan.byMonth.size > 0,
      baseCents: toCents(plan.baseAmount) ?? 0,
      depreciatedCents,
      disposed: disposalDay !== null && disposalDay <= year.endDate,
      disposedOn: disposalDay,
    },
    ref: { id: asset.id, label: asset.label, netBookValueCents: Math.max(0, grossCents - depreciatedCents) },
  }
}

export async function getYearEndInventory(companyId: string, fiscalYearId: string, client: Client = prisma): Promise<YearEndInventory> {
  const yearRows = await client.fiscalYear.findMany({
    where: { companyId },
    select: { id: true, year: true, startDate: true, endDate: true, isClosed: true },
    orderBy: { startDate: 'asc' },
  })
  const row = yearRows.find((y) => y.id === fiscalYearId)
  if (!row) throw new NotFoundError(FISCAL_YEAR_NOT_FOUND)
  const years: YearRef[] = yearRows.map((y) => ({ id: y.id, year: y.year, startDate: day(y.startDate), endDate: day(y.endDate), isClosed: y.isClosed }))
  const year = years.find((y) => y.id === fiscalYearId)!

  // Sequential: the client may be the closing's transaction
  const provisions = await client.provision.findMany({
    where: { companyId },
    include: { assessments: { include: { entry: { select: ENTRY_SELECT } } } },
    orderBy: [{ category: 'asc' }, { openedOn: 'asc' }, { createdAt: 'asc' }],
  })
  const grants = await client.investmentGrant.findMany({
    where: { companyId },
    include: { transfers: { include: { entry: { select: ENTRY_SELECT } } } },
    orderBy: [{ grantedOn: 'asc' }, { createdAt: 'asc' }],
  })
  const assetIds = [...new Set([...provisions, ...grants].flatMap((p) => (p.fixedAssetId ? [p.fixedAssetId] : [])))]
  // The assets followed by a provision or a grant, and every goodwill (its yearly test, PCG art. 214-15)
  const assets = await client.fixedAsset.findMany({
    where: { companyId, OR: [{ id: { in: assetIds } }, { assetAccount: { code: { startsWith: goodwillAccount(year.endDate) } } }] },
    include: { depreciations: { select: { fiscalYearId: true, amount: true } }, assetAccount: { select: { code: true } } },
  })
  const assetsAtEnd = new Map(assets.map((a) => [a.id, assetAtYearEnd(a, yearRows, year, row.endDate)]))
  const goodwill = goodwillTests(
    assets.map((a) => {
      const atEnd = assetsAtEnd.get(a.id)!
      return {
        id: a.id,
        label: a.label,
        accountCode: a.assetAccount.code,
        acquiredOn: day(a.acquisitionDate),
        disposedOn: a.disposalDate ? day(a.disposalDate) : null,
        depreciated: atEnd.financed.depreciable,
        netBookValueCents: atEnd.ref.netBookValueCents,
        assessedFiscalYearIds: provisions.filter((p) => p.category === 'FIXED_ASSET' && p.fixedAssetId === a.id).flatMap((p) => p.assessments.map((s) => s.fiscalYearId)),
      }
    }),
    year,
  )
  const foreign = await loadForeignCurrencyClosing(companyId, year, years, client)
  const accruals = await loadAccruals(companyId, year, years, client)
  // A currency converted without any difference stays listed with its rate: it reads as evaluated
  const currencies = foreign.currencies.filter((c) => c.status !== 'up_to_date' || c.warnings.length > 0 || c.positions.length > 0)

  const provisionViews: ProvisionView[] = provisions.map((p) => {
    const computed = provisionYear(
      {
        id: p.id,
        category: p.category,
        label: p.label,
        accountCode: p.accountCode,
        nature: p.nature,
        reversible: p.reversible,
        openedOn: day(p.openedOn),
        closedOn: p.closedOn ? day(p.closedOn) : null,
        carriedCents: cents(p.carriedAmount),
        assessments: p.assessments.map((a) => ({
          fiscalYearId: a.fiscalYearId,
          amountCents: cents(a.amount),
          currentValueCents: a.currentValue === null ? null : cents(a.currentValue),
          basis: a.basis,
          entry: linkedEntry(a.entry),
        })),
      },
      year,
      years,
    )
    return {
      ...computed,
      id: p.id,
      category: p.category,
      label: p.label,
      justification: p.justification,
      accountCode: p.accountCode,
      accountLabel: allowanceAccountLabel(p.category, p.accountCode),
      nature: p.nature,
      taxDeductible: p.taxDeductible,
      taxNature: p.taxNature,
      reversible: p.reversible,
      fixedAsset: p.fixedAssetId ? (assetsAtEnd.get(p.fixedAssetId)?.ref ?? null) : null,
      tiersCode: p.tiersCode,
      openedOn: day(p.openedOn),
      closedOn: p.closedOn ? day(p.closedOn) : null,
      carriedCents: cents(p.carriedAmount),
    }
  })

  const grantViews: GrantView[] = grants.map((g) => {
    const asset = g.fixedAssetId ? (assetsAtEnd.get(g.fixedAssetId) ?? null) : null
    const computed = grantYear(
      {
        id: g.id,
        label: g.label,
        amountCents: cents(g.amount),
        spreading: g.spreading,
        grantedOn: day(g.grantedOn),
        durationYears: g.durationYears,
        transferAccountCode: g.transferAccountCode,
        carriedCents: cents(g.carriedAmount),
        transfers: g.transfers.map((t) => ({ fiscalYearId: t.fiscalYearId, entry: linkedEntry(t.entry) })),
      },
      year,
      years,
      asset?.financed ?? null,
    )
    return {
      ...computed,
      id: g.id,
      label: g.label,
      grantor: g.grantor,
      amountCents: cents(g.amount),
      grantedOn: day(g.grantedOn),
      spreading: g.spreading,
      durationYears: g.durationYears,
      fixedAsset: asset?.ref ?? null,
      accountCode: g.accountCode,
      transferAccountCode: g.transferAccountCode,
      incomeAccountCode: g.incomeAccountCode,
      carriedCents: cents(g.carriedAmount),
      notes: g.notes,
    }
  })

  const live = provisionViews.filter((p) => p.status !== 'not_in_year')
  return {
    fiscalYear: year,
    years,
    provisions: provisionViews,
    grants: grantViews,
    goodwillTests: goodwill,
    currencies,
    conversionReversals: foreign.reversalsDue,
    accruals,
    record: inventoryRecord(year.endDate),
    totals: {
      dotationsCents: live.filter((p) => p.status === 'to_post' && p.proposedCents > 0).reduce((s, p) => s + p.proposedCents, 0),
      reprisesCents: live.filter((p) => p.status === 'to_post' && p.proposedCents < 0).reduce((s, p) => s - p.proposedCents, 0),
      transfersCents: grantViews.filter((g) => g.status === 'to_post').reduce((s, g) => s + g.proposedCents, 0),
      toAssess: live.filter((p) => p.status === 'to_assess').length,
      toCorrect: live.filter((p) => p.status === 'to_correct').length + grantViews.filter((g) => g.status === 'to_correct').length,
      goodwillToTest: goodwill.filter((g) => !g.tested).length,
      currenciesToConvert: currencies.filter((c) => c.status === 'to_assess' || c.status === 'to_post' || c.status === 'to_correct').length,
      accrualsToPost: accruals.sides.filter((a) => a.status === 'to_post' || a.status === 'to_correct').length,
    },
  }
}
