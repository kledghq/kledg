/**
 * Loads what the closing of a fiscal year needs about foreign currencies
 * (lib/year-end/foreign-currency.ts for the rules, PCG art. 420-5 to
 * 420-8): the open positions read from the entry lines carrying a foreign
 * amount, the closing rate recorded for the fiscal year
 * (set-closing-rate.service.ts) and what it gives, the provision for
 * exchange losses Kledg booked at earlier closings, the two entries of this
 * closing per currency, and the conversion differences of earlier closings
 * not reversed yet; and, for the closing itself, the receivables and debts
 * still open to bring forward with their foreign amount. Read only, scoped
 * by company; takes the client of the caller's transaction.
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { OPENING_JOURNAL } from '@/lib/accounting/fiscal-year-closure/constants'
import { calendarDayOf, isoDateToUtc } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import type { AdjustmentStatus, EntryRef, YearRef } from './inventory'
import {
  CONVERSION_ACCOUNTS,
  CONVERSION_REFERENCE_PREFIX,
  RESULT_REFERENCE_PREFIX,
  accountNature,
  conversionReference,
  convertCurrency,
  currencyOfReference,
  foreignCurrencyOf,
  foreignPositions,
  linesSignature,
  resultReference,
  signedForeignCents,
  type ClosingLine,
  type CurrencyConversion,
  type CurrencyLine,
  type ForeignPosition,
  type OpenCurrencyItem,
} from './foreign-currency'

type Client = Prisma.TransactionClient | typeof prisma

const cents = (value: Prisma.Decimal | null | undefined) => (value == null ? 0 : (parseCents(value) ?? 0))

export interface ClosingEntry extends EntryRef {
  lines: Array<{ code: string; debitCents: number; creditCents: number; auxiliaryAccountNumber: string | null }>
}

export interface CurrencyClosingView {
  /** ISO 4217 code. */
  currency: string
  /**
   * to_assess: positions to convert, the closing rate is expected;
   * to_post: the rate is recorded and an entry is still to prepare, or a provision of an earlier closing
   *   is to reverse with nothing left in the currency;
   * to_correct: an entry of this closing no longer matches the rate recorded;
   * draft, validated: the entries of this closing;
   * up_to_date: converted at the rate recorded, without any difference to book.
   */
  status: AdjustmentStatus
  /** Closing rate recorded for the fiscal year: euros for one unit, an exact decimal written with a dot; null when none. */
  rate: string | null
  /** The user set the losses and gains of the currency as an overall exchange position (PCG art. 420-6, 3°). */
  globalPosition: boolean
  /** What the rate recorded gives, in cents; null without a rate. */
  conversion: {
    unrealisedLossCents: number
    unrealisedGainCents: number
    /** Balance the provision for exchange losses must show at this closing. */
    requiredProvisionCents: number
    exchangeLossCents: number
    exchangeGainCents: number
  } | null
  positions: ForeignPosition[]
  /** Provision for exchange losses Kledg booked for this currency at earlier closings. */
  bookedProvisionCents: number
  /** Entry of the conversion differences; cents: unrealised losses less unrealised gains. */
  conversionEntry: EntryRef | null
  /** Entry of the provision and of the differences on cash; cents: charge less product. */
  resultEntry: EntryRef | null
  /** Accounts left out, in French. */
  warnings: string[]
}

/** A validated entry of conversion differences of an earlier closing, still to reverse. */
export interface ConversionReversalDue {
  entryId: string
  entryNumber: string
  currency: string
  /** Number of the fiscal year the differences were booked for. */
  year: number
}

export interface ForeignCurrencyClosingData {
  currencies: CurrencyClosingView[]
  reversalsDue: ConversionReversalDue[]
  /** Entries of this closing with their lines, per currency (the preparation compares them with what it expects). */
  entries: Map<string, { conversion: ClosingEntry | null; result: ClosingEntry | null }>
  /** The conversion at the rate recorded, per currency: the lines the two entries must hold. Absent while the rate is expected. */
  expected: Map<string, CurrencyConversion>
}

/** Plain decimal of a stored rate ("0.925"), never in exponent notation. */
export const rateText = (rate: Prisma.Decimal): string => rate.toFixed()

type EntryState = 'to_post' | 'to_correct' | 'draft' | 'validated' | null

/** Where an entry of the closing stands against the lines the rate gives. */
function entryState(entry: ClosingEntry | null, lines: readonly ClosingLine[]): EntryState {
  if (!entry) return lines.length > 0 ? 'to_post' : null
  return linesSignature(entry.lines) === linesSignature(lines) ? entry.status : 'to_correct'
}

const net = (entry: ClosingEntry, prefixes: readonly string[]) =>
  entry.lines.filter((l) => prefixes.some((p) => l.code.startsWith(p))).reduce((s, l) => s + l.debitCents - l.creditCents, 0)

export async function loadForeignCurrencyClosing(companyId: string, year: YearRef, years: YearRef[], client: Client = prisma): Promise<ForeignCurrencyClosingData> {
  const startOf = new Map(years.map((y) => [y.id, y.startDate]))
  const numberOf = new Map(years.map((y) => [y.id, y.year]))
  const A = CONVERSION_ACCOUNTS

  // Sequential: the client may be the closing's transaction
  const rows = await client.entryLine.findMany({
    where: { currencyCode: { not: null }, accountingEntry: { companyId, date: { lte: isoDateToUtc(year.endDate) } } },
    select: {
      debit: true,
      credit: true,
      currencyAmount: true,
      currencyCode: true,
      letteringCode: true,
      letteringDate: true,
      auxiliaryAccountNumber: true,
      auxiliaryAccountLabel: true,
      account: { select: { code: true, label: true } },
      accountingEntry: { select: { fiscalYearId: true, journal: { select: { code: true } } } },
    },
  })
  const own = await client.accountingEntry.findMany({
    where: { companyId, OR: [{ reference: { startsWith: CONVERSION_REFERENCE_PREFIX } }, { reference: { startsWith: RESULT_REFERENCE_PREFIX } }] },
    select: {
      id: true,
      entryNumber: true,
      status: true,
      fiscalYearId: true,
      reference: true,
      reversalOfId: true,
      reversedBy: { select: { fiscalYearId: true } },
      lines: { select: { debit: true, credit: true, auxiliaryAccountNumber: true, account: { select: { code: true, label: true } } } },
    },
    orderBy: { createdAt: 'asc' },
  })

  // Cash: the à-nouveaux of an imported FEC may carry the foreign amount again each year; only those of
  // the first year holding the account in that currency count, later ones repeat the lines before them
  const firstYearOf = new Map<string, string>()
  const candidates: Array<{ row: (typeof rows)[number]; currency: string; nature: 'cash' | 'monetary' }> = []
  for (const row of rows) {
    const currency = foreignCurrencyOf(row.currencyCode)
    const nature = accountNature(row.account.code)
    if (!currency || !nature) continue
    candidates.push({ row, currency, nature })
    if (nature !== 'cash') continue
    const key = `${currency}|${row.account.code}`
    const start = startOf.get(row.accountingEntry.fiscalYearId) ?? ''
    const known = firstYearOf.get(key)
    if (known === undefined || start < known) firstYearOf.set(key, start)
  }
  const lines: CurrencyLine[] = []
  for (const { row, currency, nature } of candidates) {
    const start = startOf.get(row.accountingEntry.fiscalYearId) ?? ''
    if (nature === 'cash' && row.accountingEntry.journal.code === OPENING_JOURNAL.code && start !== firstYearOf.get(`${currency}|${row.account.code}`)) continue
    const letteringDay = row.letteringDate ? calendarDayOf(row.letteringDate) : null
    lines.push({
      accountCode: row.account.code,
      accountLabel: row.account.label,
      auxiliaryAccountNumber: row.auxiliaryAccountNumber?.trim() || null,
      auxiliaryAccountLabel: row.auxiliaryAccountLabel,
      debitCents: cents(row.debit),
      creditCents: cents(row.credit),
      currencyAmountCents: row.currencyAmount === null ? 0 : cents(row.currencyAmount),
      currency,
      // Lettered after the closing: still open at the closing date
      lettered: row.letteringCode !== null && (letteringDay === null || letteringDay <= year.endDate),
      inYear: row.accountingEntry.fiscalYearId === year.id,
    })
  }

  const bookedProvision = new Map<string, number>()
  const entries: ForeignCurrencyClosingData['entries'] = new Map()
  const reversalsDue: ConversionReversalDue[] = []
  for (const entry of own) {
    const currency = currencyOfReference(entry.reference)
    // The contre-passation of one of these entries carries its reference too
    if (!currency || entry.reversalOfId !== null) continue
    const isConversion = (entry.reference as string).startsWith(CONVERSION_REFERENCE_PREFIX)
    const start = startOf.get(entry.fiscalYearId)
    if (start === undefined) continue
    const closing: ClosingEntry = {
      id: entry.id,
      entryNumber: entry.entryNumber,
      status: entry.status === 'validated' ? 'validated' : 'draft',
      cents: 0,
      lines: entry.lines.map((l) => ({ code: l.account.code, debitCents: cents(l.debit), creditCents: cents(l.credit), auxiliaryAccountNumber: l.auxiliaryAccountNumber })),
    }
    if (entry.fiscalYearId === year.id) {
      const expected = isConversion ? conversionReference(year.year, currency) : resultReference(year.year, currency)
      if (entry.reference !== expected) continue
      // Conversion differences reversed in a later year are the reversal the rule expects; any other reversal cancels the entry
      const cancelled = entry.reversedBy !== null && (!isConversion || entry.reversedBy.fiscalYearId === year.id)
      if (cancelled) continue
      const slot = entries.get(currency) ?? { conversion: null, result: null }
      if (isConversion) slot.conversion = { ...closing, cents: net(closing, ['476', '477']) }
      else slot.result = { ...closing, cents: net(closing, ['6', '7']) }
      entries.set(currency, slot)
    } else if (start < year.startDate) {
      if (isConversion) {
        if (entry.status === 'validated' && entry.reversedBy === null) {
          reversalsDue.push({ entryId: entry.id, entryNumber: entry.entryNumber, currency, year: numberOf.get(entry.fiscalYearId) ?? 0 })
        }
        continue
      }
      if (entry.reversedBy !== null) continue
      bookedProvision.set(currency, (bookedProvision.get(currency) ?? 0) - net(closing, [A.provision.code]))
      // Exchange differences booked on cash at earlier closings are part of what the account holds in euros
      for (const l of entry.lines) {
        if (accountNature(l.account.code) !== 'cash') continue
        lines.push({
          accountCode: l.account.code,
          accountLabel: l.account.label,
          auxiliaryAccountNumber: null,
          auxiliaryAccountLabel: null,
          debitCents: cents(l.debit),
          creditCents: cents(l.credit),
          currencyAmountCents: null,
          currency,
          lettered: false,
          inYear: false,
        })
      }
    }
  }

  const rateRows = await client.closingExchangeRate.findMany({
    where: { companyId, fiscalYearId: year.id },
    select: { currency: true, rate: true, globalPosition: true },
  })
  const rates = new Map(rateRows.map((r) => [r.currency, { rate: rateText(r.rate), globalPosition: r.globalPosition }]))

  const { positions, warnings } = foreignPositions(lines)
  const expected: ForeignCurrencyClosingData['expected'] = new Map()
  const codes = new Set<string>([...positions.map((p) => p.currency), ...warnings.map((w) => w.currency), ...entries.keys()])
  for (const [currency, booked] of bookedProvision) if (booked !== 0) codes.add(currency)
  const currencies: CurrencyClosingView[] = []
  for (const currency of [...codes].sort()) {
    const own = positions.filter((p) => p.currency === currency)
    const slot = entries.get(currency) ?? { conversion: null, result: null }
    const booked = bookedProvision.get(currency) ?? 0
    const recorded = rates.get(currency) ?? null
    let status: AdjustmentStatus
    let conversion: CurrencyConversion | null = null
    if (own.length > 0 && !recorded) {
      // No rate recorded: the entries of a closing prepared before rates were kept stand as they are
      const needsRate = (own.some((p) => p.kind !== 'cash') && !slot.conversion) || (own.some((p) => p.kind === 'cash') && !slot.result)
      if (needsRate) status = 'to_assess'
      else status = slot.conversion?.status === 'draft' || slot.result?.status === 'draft' ? 'draft' : 'validated'
    } else {
      // Nothing left in the currency: only the provision of earlier closings is taken back, whatever the rate
      conversion = convertCurrency(currency, own, recorded?.rate ?? '1', booked, { globalPosition: recorded?.globalPosition })
      expected.set(currency, conversion)
      const states = [entryState(slot.conversion, conversion.conversionLines), entryState(slot.result, conversion.resultLines)]
      if (states.includes('to_correct')) status = 'to_correct'
      else if (states.includes('to_post')) status = 'to_post'
      else if (states.includes('draft')) status = 'draft'
      // Converted without any difference to book: evaluated, nothing to prepare
      else status = states.includes('validated') ? 'validated' : 'up_to_date'
    }
    const ref = (e: ClosingEntry | null): EntryRef | null => (e ? { id: e.id, entryNumber: e.entryNumber, status: e.status, cents: e.cents } : null)
    currencies.push({
      currency,
      status,
      rate: recorded?.rate ?? null,
      globalPosition: recorded?.globalPosition ?? false,
      conversion:
        conversion && recorded
          ? {
              unrealisedLossCents: conversion.unrealisedLossCents,
              unrealisedGainCents: conversion.unrealisedGainCents,
              requiredProvisionCents: conversion.requiredProvisionCents,
              exchangeLossCents: conversion.exchangeLossCents,
              exchangeGainCents: conversion.exchangeGainCents,
            }
          : null,
      positions: own,
      bookedProvisionCents: booked,
      conversionEntry: ref(slot.conversion),
      resultEntry: ref(slot.result),
      warnings: warnings.filter((w) => w.currency === currency).map((w) => w.message),
    })
  }
  return { currencies, reversalsDue, entries, expected }
}

/**
 * The receivables and debts in a foreign currency still open when a fiscal
 * year closes, one per entry line: the validated lines of the year on a
 * monetary account that carry a foreign amount and no lettering. The
 * closing brings each forward with its foreign amount (openingCurrencyLines),
 * so the next closing converts it too. A line lettered, even with a payment
 * of the next year, is left to the euro balance: its payment is lettered too
 * and neither counts in the next year. Cash is not listed: its foreign
 * balance is read from every line of the account, whatever the year.
 */
export async function loadOpenCurrencyItems(companyId: string, fiscalYearId: string, client: Client = prisma): Promise<OpenCurrencyItem[]> {
  const rows = await client.entryLine.findMany({
    where: { currencyCode: { not: null }, currencyAmount: { not: null }, letteringCode: null, accountingEntry: { companyId, fiscalYearId, status: 'validated' } },
    select: {
      id: true,
      debit: true,
      credit: true,
      currencyAmount: true,
      currencyCode: true,
      auxiliaryAccountNumber: true,
      auxiliaryAccountLabel: true,
      account: { select: { code: true } },
    },
    orderBy: [{ accountingEntry: { date: 'asc' } }, { createdAt: 'asc' }, { id: 'asc' }],
  })
  const items: OpenCurrencyItem[] = []
  for (const row of rows) {
    const currency = foreignCurrencyOf(row.currencyCode)
    if (!currency || accountNature(row.account.code) !== 'monetary') continue
    const line = { debitCents: cents(row.debit), creditCents: cents(row.credit), currencyAmountCents: cents(row.currencyAmount) }
    items.push({
      accountCode: row.account.code,
      auxiliaryAccountNumber: row.auxiliaryAccountNumber?.trim() || null,
      auxiliaryAccountLabel: row.auxiliaryAccountLabel,
      currency,
      bookedCents: line.debitCents - line.creditCents,
      foreignCents: signedForeignCents(line),
    })
  }
  return items
}
