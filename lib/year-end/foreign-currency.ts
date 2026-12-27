/**
 * Receivables, debts and cash in a foreign currency at the closing, on plain
 * values (PCG art. 420-5 to 420-8, règlement ANC n° 2014-03, consolidation
 * of 1 January 2026, page 39). The service loads the lines
 * (load-foreign-currency.service.ts) and the closing rate the user recorded
 * for the fiscal year (set-closing-rate.service.ts); the conversion itself is `Pcg_420_5.conversionDeCloture` and
 * `Pcg_420_7.liquiditesEnDevises` of @kledg/law, so this module must stay out of client
 * bundles (components import its types only).
 *
 * - Art. 420-5: a receivable or a debt is converted at the last rate. The
 *   difference with the amount booked goes to a transitional account: 476
 *   on the asset side for an unrealised loss (4761 receivable worth less,
 *   4762 debt worth more), 477 on the liability side for an unrealised gain
 *   (4771, 4772). The unrealised losses call for a provision for risks of
 *   the same amount (1515, dotation 6865, reprise 7865).
 * - Art. 420-6, 3°: when the operations have terms close enough for their
 *   unrealised losses and gains to form an overall exchange position, "le
 *   montant de la dotation peut être limité à l'excédent des pertes sur les
 *   gains". The position is set currency by currency, holds realisable
 *   items only (receivables and debts here, never cash), leaves out hedges
 *   and hedged items, holds items falling due within the same fiscal year,
 *   and serves the provision alone: the differences 476 and 477 stay booked
 *   in full. Kledg knows neither the due dates nor the hedges, so it is an
 *   option the user ticks per currency and fiscal year (`globalPosition`),
 *   answering for these conditions. The hedging cases of 1° and 2° are not
 *   computed: the user edits the draft when one applies.
 * - Art. 420-7: cash in a foreign currency is converted at the last spot
 *   rate and the difference goes to the result (666 loss, 766 gain).
 * - Art. 420-8: the accounts 476 and 477 hold the differences from bringing
 *   the receivables and debts to the rate of the end of the year.
 *
 * What is converted is read from the entry lines that carry a foreign
 * amount (Montantdevise and Idevise of the FEC, LPF art. A47 A-1):
 * - receivables and debts: the lines of the fiscal year not lettered yet,
 *   per account and auxiliary account. An item still open from an earlier
 *   year is seen through the à-nouveaux, which carry its foreign amount and
 *   the euros it was booked for (`openingCurrencyLines`, written by the
 *   closing); à-nouveaux imported from a FEC without Montantdevise, or
 *   written before Kledg carried it, hold no foreign amount and are not;
 * - cash: every line of the account up to the closing, whatever its year,
 *   plus the exchange differences Kledg booked at earlier closings.
 * The foreign amount of a line takes the side of the line (debit positive),
 * whatever the sign it was stored with: a FEC writes it unsigned or signed,
 * and a contre-passation negates it while swapping the sides.
 *
 * Two entries per currency, drafts the user validates (PCG art. 1031-3):
 * - the conversion differences (reference ECART-year-currency), to be
 *   reversed on the first day of the next year so the items return to
 *   their booked amount;
 * - the provision and the differences on cash (CHANGE-year-currency),
 *   which stay.
 */

import * as Pcg_1121_1 from '@kledg/law/Pcg_1121_1'
import * as Pcg_420_5 from '@kledg/law/Pcg_420_5'
import * as Pcg_420_6 from '@kledg/law/Pcg_420_6'
import * as Pcg_420_7 from '@kledg/law/Pcg_420_7'
import * as Pcg_420_8 from '@kledg/law/Pcg_420_8'
import { cents, date, decimal, money, UNIT } from '@kledg/law/valeurs'
import { chartAccount, currentChartDay, listed, listedOrNull, type ChartAccountRef } from '@/lib/accounting/pcg-labels'
import { held } from '@/lib/corporate-tax/rules'

/** The subdivision of 476 or 477 of a conversion difference (Pcg_420_8.ecartDeConversion of @kledg/law, PCG art. 420-8). */
function conversionAccount(item: 'receivable' | 'debt', increase: boolean): ChartAccountRef {
  const r = Pcg_420_8.ecartDeConversion({ elementIn: item === 'receivable' ? Pcg_420_8.ElementEnDevises.Creance(UNIT) : Pcg_420_8.ElementEnDevises.Dette(UNIT), augmentationIn: increase })
  const ref = listedOrNull(r.subdivision) ?? listedOrNull(r.compte)
  if (!ref) throw new Error(`@kledg/law gives no conversion account for a ${item}`)
  return chartAccount(ref)
}

/** The account of the list of the PCG that records `role` (`Pcg_1121_1.compteDuRole`), with its label, on the chart of today. */
function roleAccount(role: Pcg_1121_1.Role): ChartAccountRef {
  const asOf = currentChartDay()
  const rule = Pcg_1121_1.compteDuRole({ dateAppreciationIn: date(asOf), roleIn: role })
  held(rule, 'les comptes de la liste du PCG (art. 1121-1)', asOf)
  return chartAccount(listed(rule.numero))
}

/**
 * Accounts of the closing in a foreign currency: the conversion differences
 * from @kledg/law; the provision (1515), its allowance and reversal (6865,
 * 7865) and the differences on cash (666, 766) are the accounts of the list
 * that record them (`Pcg_1121_1.compteDuRole`, PCG art. 420-6, 420-7), with their labels.
 */
export const CONVERSION_ACCOUNTS = {
  receivableLoss: conversionAccount('receivable', false),
  debtLoss: conversionAccount('debt', true),
  receivableGain: conversionAccount('receivable', true),
  debtGain: conversionAccount('debt', false),
  provision: roleAccount(Pcg_1121_1.Role.ProvisionsPourPertesDeChange(UNIT)),
  dotation: roleAccount(Pcg_1121_1.Role.DotationsAuxProvisionsFinancieres(UNIT)),
  reprise: roleAccount(Pcg_1121_1.Role.ReprisesSurProvisionsFinancieres(UNIT)),
  exchangeLoss: roleAccount(Pcg_1121_1.Role.PertesDeChangeFinancieres(UNIT)),
  exchangeGain: roleAccount(Pcg_1121_1.Role.GainsDeChangeFinanciers(UNIT)),
} as const

/** Reference of the entry of the conversion differences (476, 477) of a closing. */
export const conversionReference = (year: number, currency: string) => `ECART-${year}-${currency}`
/** Reference of the entry of the provision (1515) and of the differences on cash (666, 766) of a closing. */
export const resultReference = (year: number, currency: string) => `CHANGE-${year}-${currency}`
export const CONVERSION_REFERENCE_PREFIX = 'ECART-'
export const RESULT_REFERENCE_PREFIX = 'CHANGE-'

/** Currency of a reference built above, else null. */
export function currencyOfReference(reference: string | null): string | null {
  const match = reference ? /^(?:ECART|CHANGE)-\d+-([A-Z]{3})$/.exec(reference) : null
  return match ? match[1] : null
}

/** A closing rate: euros for one unit of the currency, an exact decimal written with a dot. */
export const CLOSING_RATE_PATTERN = /^\d{1,9}(?:\.\d{1,10})?$/

export function isClosingRate(rate: string): boolean {
  return CLOSING_RATE_PATTERN.test(rate) && /[1-9]/.test(rate)
}

/** ISO 4217 code of a line, upper case; null for no currency or the euro. */
export function foreignCurrencyOf(code: string | null | undefined): string | null {
  const currency = code?.trim().toUpperCase()
  return currency && /^[A-Z]{3}$/.test(currency) && currency !== 'EUR' ? currency : null
}

export type PositionKind = 'receivable' | 'debt' | 'cash'

// LAW-MISSING: which accounts are monetary items converted at the closing rate (cash 51 and 53; 16, 17, 267, 268, 27, 40 to 46; not the advances 4091 and 4191), PCG art. 420-5
const CASH_PREFIXES = ['51', '53'] as const
/** Loans and borrowings, receivables and debts attached to holdings, third parties. */
const MONETARY_PREFIXES = ['16', '17', '267', '268', '27', '40', '41', '42', '43', '44', '45', '46'] as const
/** Advances paid or received on orders are not claims on money: they keep their booked amount. */
const NOT_MONETARY_PREFIXES = ['4091', '4191'] as const

const starts = (code: string, prefixes: readonly string[]) => prefixes.some((p) => code.startsWith(p))

/** Whether the lines of an account are cash, a receivable or debt, or nothing this module converts. */
export function accountNature(accountCode: string): 'cash' | 'monetary' | null {
  if (starts(accountCode, CASH_PREFIXES)) return 'cash'
  if (starts(accountCode, NOT_MONETARY_PREFIXES)) return null
  return starts(accountCode, MONETARY_PREFIXES) ? 'monetary' : null
}

export interface CurrencyLine {
  accountCode: string
  accountLabel: string
  auxiliaryAccountNumber: string | null
  auxiliaryAccountLabel: string | null
  debitCents: number
  creditCents: number
  /** Foreign amount as stored, in hundredths; null on the lines of Kledg's own exchange differences. */
  currencyAmountCents: number | null
  /** Upper case ISO code (foreignCurrencyOf). */
  currency: string
  lettered: boolean
  /** The line belongs to the fiscal year of the closing. */
  inYear: boolean
}

export interface ForeignPosition {
  currency: string
  kind: PositionKind
  accountCode: string
  accountLabel: string
  auxiliaryAccountNumber: string | null
  auxiliaryAccountLabel: string | null
  /** Amount in the currency, in hundredths, positive. */
  foreignCents: number
  /** Amount booked in euros for it, positive; for cash, negative foreign cash (an overdraft) reads as a debt. */
  bookedCents: number
  /** Cash that is owed (an overdraft): a higher converted amount is a loss. */
  owed: boolean
}

export interface PositionsResult {
  positions: ForeignPosition[]
  /** Accounts left out because their foreign and euro amounts contradict each other, in French. */
  warnings: Array<{ currency: string; message: string }>
}

/** Foreign amount of a line with the side of the line: debit positive. */
export function signedForeignCents(line: Pick<CurrencyLine, 'debitCents' | 'creditCents' | 'currencyAmountCents'>): number {
  if (line.currencyAmountCents === null) return 0
  const side = Math.sign(line.debitCents - line.creditCents)
  return side * Math.abs(line.currencyAmountCents)
}

/**
 * Open positions per currency, account and auxiliary account. Lines of
 * other accounts (charges, products, fixed assets) are ignored.
 */
export function foreignPositions(lines: readonly CurrencyLine[]): PositionsResult {
  const groups = new Map<string, { first: CurrencyLine; nature: 'cash' | 'monetary'; foreign: number; booked: number }>()
  for (const line of lines) {
    const nature = accountNature(line.accountCode)
    if (!nature) continue
    if (nature === 'monetary' && (!line.inYear || line.lettered)) continue
    const aux = nature === 'monetary' ? (line.auxiliaryAccountNumber ?? '') : ''
    const key = `${line.currency}|${line.accountCode}|${aux}`
    const group = groups.get(key) ?? { first: line, nature, foreign: 0, booked: 0 }
    group.foreign += signedForeignCents(line)
    group.booked += line.debitCents - line.creditCents
    groups.set(key, group)
  }
  const positions: ForeignPosition[] = []
  const warnings: PositionsResult['warnings'] = []
  for (const { first, nature, foreign, booked } of groups.values()) {
    if (foreign === 0 && booked === 0) continue
    // A settled receivable or debt: what is left in euros is a realised difference, not a conversion
    if (nature === 'monetary' && foreign === 0) continue
    const side = foreign !== 0 ? Math.sign(foreign) : Math.sign(booked)
    const name = first.auxiliaryAccountNumber && nature === 'monetary' ? `${first.accountCode} ${first.auxiliaryAccountNumber}` : first.accountCode
    if (side * booked < 0) {
      warnings.push({
        currency: first.currency,
        message: `Compte ${name} en ${first.currency}\u00a0: le solde en devise et le solde en euros sont de sens contraire. Vérifiez les montants en devise de ses écritures\u00a0; Kledg ne propose pas de conversion pour ce compte.`,
      })
      continue
    }
    positions.push({
      currency: first.currency,
      kind: nature === 'cash' ? 'cash' : side > 0 ? 'receivable' : 'debt',
      accountCode: first.accountCode,
      accountLabel: first.accountLabel,
      auxiliaryAccountNumber: nature === 'monetary' ? first.auxiliaryAccountNumber : null,
      auxiliaryAccountLabel: nature === 'monetary' ? first.auxiliaryAccountLabel : null,
      foreignCents: Math.abs(foreign),
      bookedCents: Math.abs(booked),
      owed: nature === 'cash' && side < 0,
    })
  }
  positions.sort(
    (a, b) =>
      a.currency.localeCompare(b.currency) || a.accountCode.localeCompare(b.accountCode) || (a.auxiliaryAccountNumber ?? '').localeCompare(b.auxiliaryAccountNumber ?? ''),
  )
  return { positions, warnings }
}

/** Hundredths as an exact decimal written with a dot ("1000.50"), without Number formatting. */
export function decimalOfCents(cents: number): string {
  const text = String(Math.abs(cents)).padStart(3, '0')
  return `${text.slice(0, -2)}.${text.slice(-2)}`
}

export interface ClosingLine {
  code: string
  label: string
  debitCents: number
  creditCents: number
  auxiliaryAccountNumber?: string | null
  auxiliaryAccountLabel?: string | null
}

export interface PositionConversion extends ForeignPosition {
  convertedCents: number
  /** Unrealised loss on a receivable or debt (476), or exchange loss on cash (666). */
  lossCents: number
  /** Unrealised gain on a receivable or debt (477), or exchange gain on cash (766). */
  gainCents: number
}

export interface CurrencyConversion {
  currency: string
  rate: string
  positions: PositionConversion[]
  /** Lines of the entry of the conversion differences (476, 477 against the receivables and debts). */
  conversionLines: ClosingLine[]
  /** Lines of the entry of the provision (1515) and of the exchange differences on cash (666, 766). */
  resultLines: ClosingLine[]
  unrealisedLossCents: number
  unrealisedGainCents: number
  /** The losses and gains were netted as an overall exchange position (PCG art. 420-6, 3°). */
  globalPosition: boolean
  /** Balance the provision for exchange losses must show at the closing for this currency. */
  requiredProvisionCents: number
  /** Dotation (positive) or reprise (negative) bringing the provision booked so far to that balance. */
  provisionMovementCents: number
  exchangeLossCents: number
  exchangeGainCents: number
}

const tiersLine = (p: ForeignPosition, debitCents: number, creditCents: number): ClosingLine => ({
  code: p.accountCode,
  label: p.accountLabel,
  debitCents,
  creditCents,
  auxiliaryAccountNumber: p.auxiliaryAccountNumber,
  auxiliaryAccountLabel: p.auxiliaryAccountLabel,
})
const accountLine = (account: { code: string; label: string }, debitCents: number, creditCents: number): ClosingLine => ({ ...account, debitCents, creditCents })

/** Lines of the dotation (positive) or reprise (negative) of the provision for exchange losses. */
export function provisionLines(movementCents: number): ClosingLine[] {
  const A = CONVERSION_ACCOUNTS
  if (movementCents > 0) return [accountLine(A.dotation, movementCents, 0), accountLine(A.provision, 0, movementCents)]
  if (movementCents < 0) return [accountLine(A.provision, -movementCents, 0), accountLine(A.reprise, 0, -movementCents)]
  return []
}

export interface ConversionOptions {
  /**
   * PCG art. 420-6, 3°: the receivables and debts of the currency form an
   * overall exchange position, so the provision is limited to the excess of
   * the unrealised losses over the unrealised gains.
   */
  globalPosition?: boolean
}

/**
 * The positions of one currency converted at `rate`, with the lines of the
 * two entries. `bookedProvisionCents`: balance of the provision for exchange
 * losses Kledg booked for this currency at earlier closings.
 */
export function convertCurrency(
  currency: string,
  positions: readonly ForeignPosition[],
  rate: string,
  bookedProvisionCents: number,
  options: ConversionOptions = {},
): CurrencyConversion {
  const globalPosition = options.globalPosition === true
  const A = CONVERSION_ACCOUNTS
  const converted: PositionConversion[] = []
  const conversionLines: ClosingLine[] = []
  const cashLines: ClosingLine[] = []
  let unrealisedLossCents = 0
  let unrealisedGainCents = 0
  let requiredProvisionCents = 0
  let exchangeLossCents = 0
  let exchangeGainCents = 0
  for (const p of positions) {
    if (p.currency !== currency) continue
    if (p.kind === 'cash') {
      const r = Pcg_420_7.liquiditesEnDevises({ montantEnDevisesIn: decimal(decimalOfCents(p.foreignCents)), coursAuComptantIn: decimal(rate), montantComptabiliseIn: money(p.bookedCents, 'bookedCents'), couvertureIn: false })
      // Cash owed (an overdraft): a higher converted amount is a loss
      const lossCents = cents(p.owed ? r.gainDeChange : r.perteDeChange)
      const gainCents = cents(p.owed ? r.perteDeChange : r.gainDeChange)
      converted.push({ ...p, convertedCents: cents(r.montantConverti), lossCents, gainCents })
      exchangeLossCents += lossCents
      exchangeGainCents += gainCents
      // A loss lowers cash held and raises cash owed: both credit the account
      if (lossCents > 0) cashLines.push(accountLine(A.exchangeLoss, lossCents, 0), accountLine({ code: p.accountCode, label: p.accountLabel }, 0, lossCents))
      if (gainCents > 0) cashLines.push(accountLine({ code: p.accountCode, label: p.accountLabel }, gainCents, 0), accountLine(A.exchangeGain, 0, gainCents))
      continue
    }
    const law = Pcg_420_5.conversionDeCloture({ natureIn: p.kind === 'receivable' ? Pcg_420_5.Nature.Creance(UNIT) : Pcg_420_5.Nature.Dette(UNIT), montantEnMonnaieEtrangereIn: decimal(decimalOfCents(p.foreignCents)), coursDeClotureIn: decimal(rate), montantComptabiliseIn: money(p.bookedCents, 'bookedCents') })
    const r = { assetDifferenceCents: cents(law.ecartActif), liabilityDifferenceCents: cents(law.ecartPassif) }
    converted.push({ ...p, convertedCents: cents(law.montantConverti), lossCents: r.assetDifferenceCents, gainCents: r.liabilityDifferenceCents })
    unrealisedLossCents += r.assetDifferenceCents
    unrealisedGainCents += r.liabilityDifferenceCents
    requiredProvisionCents += cents(law.provisionPourRisques)
    if (r.assetDifferenceCents > 0) {
      // Unrealised loss: the receivable goes down or the debt goes up, both credits of the account
      conversionLines.push(accountLine(p.kind === 'receivable' ? A.receivableLoss : A.debtLoss, r.assetDifferenceCents, 0), tiersLine(p, 0, r.assetDifferenceCents))
    }
    if (r.liabilityDifferenceCents > 0) {
      conversionLines.push(tiersLine(p, r.liabilityDifferenceCents, 0), accountLine(p.kind === 'receivable' ? A.receivableGain : A.debtGain, 0, r.liabilityDifferenceCents))
    }
  }
  // Art. 420-6, 3°: the position serves the provision alone, the differences above stay in full
  if (globalPosition) {
    requiredProvisionCents = cents(Pcg_420_6.provisionPourPerteDeChange({
      devisesIn: [{ elements: [{ perteLatente: money(unrealisedLossCents), gainLatent: money(unrealisedGainCents), risqueCouvert: money(0), instrumentDeCouverture: false, dansLaPosition: true }] }],
      positionGlobaleRetenueIn: true,
    }).provision)
  }
  const provisionMovementCents = requiredProvisionCents - bookedProvisionCents
  return {
    currency,
    rate,
    positions: converted,
    conversionLines,
    resultLines: [...provisionLines(provisionMovementCents), ...cashLines],
    unrealisedLossCents,
    unrealisedGainCents,
    globalPosition,
    requiredProvisionCents,
    provisionMovementCents,
    exchangeLossCents,
    exchangeGainCents,
  }
}

/** A closing rate as the user types it ("0,925") in the exact form kept and computed with ("0.925"), or null. */
export function normalizeClosingRate(rate: string): string | null {
  const text = rate.trim().replace(',', '.')
  return isClosingRate(text) ? text : null
}

/** One open receivable or debt in a foreign currency at the closing, to bring forward (cents, debit positive). */
export interface OpenCurrencyItem {
  accountCode: string
  auxiliaryAccountNumber: string | null
  auxiliaryAccountLabel: string | null
  /** Upper case ISO code (foreignCurrencyOf). */
  currency: string
  /** Euros the item is booked for: debit minus credit of its line. */
  bookedCents: number
  /** Foreign amount with the side of the line: debit positive (signedForeignCents). */
  foreignCents: number
}

export interface OpeningCurrencyLine {
  code: string
  debitCents: number
  creditCents: number
  auxiliaryAccountNumber?: string
  auxiliaryAccountLabel?: string | null
  /** Foreign amount of the open item, positive, and its currency: absent on a line that holds no foreign item. */
  currencyAmountCents?: number
  currencyCode?: string
}

/** Above this number of open items for one account, tiers and currency, they are brought forward as one line. */
export const MAX_OPENING_ITEMS = 50

/**
 * The opening lines (à-nouveaux) with the foreign amount of the receivables
 * and debts still open at the closing, so the next closing converts them
 * too (PCG art. 420-5: every receivable and debt in a foreign currency, not
 * only those of the year). `opening`: the lines already split per tiers,
 * balances after the closing. For each account and tiers holding open
 * foreign items:
 * - one line per open item, with its foreign amount, its currency and the
 *   euros it was booked for, so it can be lettered with its payment in the
 *   next year; beyond MAX_OPENING_ITEMS items for a currency, one line for
 *   their total;
 * - one line without currency for the rest of the balance: the euro items,
 *   and the conversion differences of the closing (476, 477), which their
 *   contre-passation on the first day of the next year cancels.
 * The total per account and tiers is unchanged. An item is left in the rest
 * when its foreign amount cannot be carried: no euros, or euros and foreign
 * amount on opposite sides.
 */
export function openingCurrencyLines(opening: readonly OpeningCurrencyLine[], items: readonly OpenCurrencyItem[]): OpeningCurrencyLine[] {
  const key = (code: string, aux: string | null | undefined) => `${code}|${aux ?? ''}`
  const byLine = new Map<string, Map<string, OpenCurrencyItem[]>>()
  for (const item of items) {
    if (item.foreignCents === 0 || item.bookedCents === 0 || Math.sign(item.foreignCents) !== Math.sign(item.bookedCents)) continue
    const currencies = byLine.get(key(item.accountCode, item.auxiliaryAccountNumber)) ?? new Map<string, OpenCurrencyItem[]>()
    currencies.set(item.currency, [...(currencies.get(item.currency) ?? []), item])
    byLine.set(key(item.accountCode, item.auxiliaryAccountNumber), currencies)
  }
  const out: OpeningCurrencyLine[] = []
  for (const line of opening) {
    const currencies = line.currencyCode ? undefined : byLine.get(key(line.code, line.auxiliaryAccountNumber))
    if (!currencies) {
      out.push(line)
      continue
    }
    let rest = line.debitCents - line.creditCents
    const tiers = line.auxiliaryAccountNumber ? { auxiliaryAccountNumber: line.auxiliaryAccountNumber, auxiliaryAccountLabel: line.auxiliaryAccountLabel ?? null } : {}
    for (const currency of [...currencies.keys()].sort()) {
      const open = currencies.get(currency) as OpenCurrencyItem[]
      let carried = open.map((i) => ({ bookedCents: i.bookedCents, foreignCents: i.foreignCents }))
      if (carried.length > MAX_OPENING_ITEMS) {
        const total = { bookedCents: open.reduce((s, i) => s + i.bookedCents, 0), foreignCents: open.reduce((s, i) => s + i.foreignCents, 0) }
        // A total whose sides contradict each other, or that is settled, carries no foreign amount
        carried = total.foreignCents !== 0 && Math.sign(total.foreignCents) === Math.sign(total.bookedCents) ? [total] : []
      }
      for (const item of carried) {
        rest -= item.bookedCents
        out.push({
          code: line.code,
          debitCents: Math.max(item.bookedCents, 0),
          creditCents: Math.max(-item.bookedCents, 0),
          ...tiers,
          currencyAmountCents: Math.abs(item.foreignCents),
          currencyCode: currency,
        })
      }
    }
    if (rest !== 0) out.push({ code: line.code, debitCents: Math.max(rest, 0), creditCents: Math.max(-rest, 0), ...tiers })
  }
  return out
}

/** Order-free signature of entry lines, to tell whether a booked entry still matches what is expected. */
export function linesSignature(lines: ReadonlyArray<{ code: string; debitCents: number; creditCents: number; auxiliaryAccountNumber?: string | null }>): string {
  const totals = new Map<string, number>()
  for (const l of lines) {
    const key = `${l.code}|${l.auxiliaryAccountNumber ?? ''}`
    totals.set(key, (totals.get(key) ?? 0) + l.debitCents - l.creditCents)
  }
  return [...totals.entries()]
    .filter(([, cents]) => cents !== 0)
    .map(([key, cents]) => `${key}=${cents}`)
    .sort()
    .join(';')
}
