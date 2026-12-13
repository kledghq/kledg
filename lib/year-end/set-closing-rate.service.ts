/**
 * Records the closing rate of a foreign currency for a fiscal year: the
 * last exchange rate its receivables, debts and cash are converted at (PCG
 * art. 420-5 and 420-7), and whether the unrealised losses and gains of the
 * currency form an overall exchange position (PCG art. 420-6, 3°). One row
 * per fiscal year and currency: the year-end inventory reads it and the
 * preparation of the year-end entries computes from it, so the rate is
 * typed once (lib/year-end/foreign-currency.ts for the rules).
 *
 * Changing a rate books nothing: the entries already prepared then read
 * "à corriger" and the next preparation replaces the drafts. Runs under the
 * lock of the fiscal year row, like the preparation and the closing; a
 * closed year is refused (409), by the service and by the database trigger.
 */

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ClosedFiscalYearError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { lockFiscalYearRow } from '@/lib/accounting/fiscal-year-closure/lock'
import { writeAuditLog } from '@/lib/audit'
import { foreignCurrencyOf, normalizeClosingRate } from './foreign-currency'
import { rateText } from './load-foreign-currency.service'

export const CLOSING_RATE_INVALID = "indiquez le nombre d'euros pour une unité de la devise, par exemple 0,925."
const FISCAL_YEAR_NOT_FOUND = 'Exercice introuvable pour cette société.'

export interface ClosingRateInput {
  /** ISO 4217 code of the foreign currency. */
  currency: string
  /** Euros for one unit, "0.925" or "0,925"; null removes the rate recorded. */
  rate: string | null
  /** PCG art. 420-6, 3°; left as recorded when absent. */
  globalPosition?: boolean
}

export interface ClosingRateView {
  currency: string
  /** Exact decimal written with a dot; null once removed. */
  rate: string | null
  globalPosition: boolean
}

/** Upper case ISO code of a foreign currency, or a French 400. */
function requireCurrency(code: string): string {
  if (code.trim().toUpperCase() === 'EUR') throw new ValidationError("L'euro n'a pas de cours de clôture : indiquez une devise étrangère.")
  const currency = foreignCurrencyOf(code)
  if (!currency) throw new ValidationError('Code de devise invalide (trois lettres, par exemple USD).')
  return currency
}

/** Writes the rate with the caller's transaction, which holds the lock of the fiscal year row. */
export async function saveClosingRateInTx(tx: Prisma.TransactionClient, companyId: string, fiscalYearId: string, input: ClosingRateInput): Promise<ClosingRateView> {
  const currency = requireCurrency(input.currency)
  if (input.rate === null) {
    await tx.closingExchangeRate.deleteMany({ where: { companyId, fiscalYearId, currency } })
    return { currency, rate: null, globalPosition: false }
  }
  const rate = normalizeClosingRate(input.rate)
  if (!rate) throw new ValidationError(`Cours de clôture ${currency} invalide : ${CLOSING_RATE_INVALID}`)
  const saved = await tx.closingExchangeRate.upsert({
    where: { fiscalYearId_currency: { fiscalYearId, currency } },
    create: { companyId, fiscalYearId, currency, rate, globalPosition: input.globalPosition ?? false },
    update: { rate, ...(input.globalPosition !== undefined && { globalPosition: input.globalPosition }) },
    select: { currency: true, rate: true, globalPosition: true },
  })
  return { currency: saved.currency, rate: rateText(saved.rate), globalPosition: saved.globalPosition }
}

export async function setClosingRate(companyId: string, fiscalYearId: string, input: ClosingRateInput): Promise<ClosingRateView> {
  const saved = await prisma.$transaction(async (tx) => {
    const locked = await lockFiscalYearRow(tx, fiscalYearId, companyId)
    if (!locked) throw new NotFoundError(FISCAL_YEAR_NOT_FOUND)
    if (locked.closed) throw new ClosedFiscalYearError(locked.year)
    return saveClosingRateInTx(tx, companyId, fiscalYearId, input)
  })
  await writeAuditLog('info', 'Closing exchange rate recorded', {
    action: 'SET_CLOSING_EXCHANGE_RATE',
    companyId,
    metadata: { fiscalYearId, currency: saved.currency, rate: saved.rate, globalPosition: saved.globalPosition },
  })
  return saved
}
