/**
 * Closes a fiscal year, in one database transaction:
 *
 * 1. locks the fiscal year row (SELECT ... FOR UPDATE): a second closing,
 *    concurrent or later, waits and then finds the year closed;
 * 2. checks the year can be closed (validate-fiscal-year-closure.service);
 * 3. books the closing entry (journal CL, last day of the year): classes 6
 *    and 7 to zero, result in 120 (bénéfice) or 129 (perte);
 * 4. gets or creates the next fiscal year and copies the chart of accounts;
 * 5. books the opening entry of the next year (journal AN, first day): the
 *    balance of every balance sheet account (classes 1 to 5). When the first
 *    days of the next year are already in a closed period, the entry is
 *    dated on the first open day with the first day of the year as its date
 *    of document (PCG art. 1031-4, BOI-BIC-DECLA-30-10-20-40 § 140;
 *    BOI-CF-IOR-60-40-20 § 110 admits à-nouveaux booked during the year);
 * 6. marks the year closed (closedAt, closedById) and writes the audit log.
 *
 * From then on the database refuses any change in the closed year (see
 * lock.ts). The statements of the closed year exclude its closing entry and
 * show its real result. Allocating the result (affectation to 106, 11, 457)
 * is a separate entry of the next year, voted by the shareholders.
 */

import * as Pcg_1111_1 from '@kledg/law/Pcg_1111_1'
import { accountClassIn, classAccounts } from '../pcg-labels'
import { sealFiscalYearInTx } from '@/lib/accounting/integrity/ledger-integrity.service'
import { prisma } from '@/lib/prisma'
import { logger } from '@/lib/logger'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { validateFiscalYearClosure } from './validate-fiscal-year-closure.service'
import {
  applyLines,
  computeClosingEntry,
  computeOpeningEntry,
  LOSS_ACCOUNT,
  OpeningEntryImbalanceError,
  PROFIT_ACCOUNT,
  splitOpeningByTiers,
} from './closing-entries'
import {
  CLOSING_JOURNAL,
  OPENING_JOURNAL,
  closingReference,
  openingReference,
} from './constants'
import {
  copyChartOfAccounts,
  createValidatedEntry,
  ensureAccounts,
  ensureJournal,
  findNextFiscalYear,
  loadAuxiliaryBalances,
  loadYearBalances,
  nextFiscalYearConflict,
  nextFiscalYearDates,
} from './ledger'
import { lockFiscalYearRow } from './lock'
import { openingCurrencyLines } from '@/lib/year-end/foreign-currency'
import { loadOpenCurrencyItems } from '@/lib/year-end/load-foreign-currency.service'
import { loadRecordedOpening, openingDifferences, openingDifferencesMessage, openingUncheckedMessage } from './recorded-opening'
import { bookingDayInTx } from '@/lib/accounting/period-lock/booking-day'
import { calendarDayOf } from '@/lib/utils/date'

export interface CloseFiscalYearResult {
  success: boolean
  /** True when the year was already closed (nothing done). */
  alreadyClosed?: boolean
  nextFiscalYearId?: string
  /** Result of the year in euros (positive: bénéfice). */
  result?: number
  closingEntryId?: string | null
  openingEntryId?: string | null
  errors?: string[]
  warnings?: string[]
}

class ClosingRefused extends Error {
  constructor(public errors: string[], public alreadyClosed = false) {
    super(errors.join(' '))
  }
}

export async function closeFiscalYear(
  companyId: string,
  fiscalYearId: string,
  options: { userId?: string | null } = {}
): Promise<CloseFiscalYearResult> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        const fiscalYear = await lockFiscalYearRow(tx, fiscalYearId, companyId)
        if (!fiscalYear) throw new NotFoundError('Exercice comptable non trouvé')
        if (fiscalYear.closed) throw new ClosingRefused(['Cet exercice est déjà clôturé'], true)

        const validation = await validateFiscalYearClosure(companyId, fiscalYearId, tx)
        if (!validation.canClose) throw new ClosingRefused(validation.errors)

        // 3. Closing entry
        const balances = await loadYearBalances(tx, companyId, fiscalYearId)
        const closing = computeClosingEntry(balances)
        let closingEntryId: string | null = null
        if (closing.lines.length > 0) {
          const journal = await ensureJournal(tx, companyId, CLOSING_JOURNAL)
          const accountIds = await ensureAccounts(tx, companyId, fiscalYearId, [PROFIT_ACCOUNT, LOSS_ACCOUNT])
          const labels = new Map(balances.map((b) => [b.code, b.label ?? '']))
          const entry = await createValidatedEntry(tx, {
            companyId,
            fiscalYearId,
            journalId: journal.id,
            date: fiscalYear.endDate,
            description: `Clôture de l'exercice ${fiscalYear.year} : détermination du résultat`,
            reference: closingReference(fiscalYear.year),
            lines: closing.lines,
            lineDescription: (line) =>
              line.code === PROFIT_ACCOUNT.code || line.code === LOSS_ACCOUNT.code
                ? `Résultat de l'exercice ${fiscalYear.year}`
                : `Solde du compte ${line.code} ${labels.get(line.code) ?? ''}`.trim(),
            accountIds,
          })
          closingEntryId = entry.id
        }

        // 4. Next fiscal year and its chart of accounts
        const dates = nextFiscalYearDates(fiscalYear.endDate)
        const company = await tx.company.findUnique({
          where: { id: companyId },
          select: { closingDay: true, closingMonth: true },
        })
        // The year starting the next day, whatever its number; created when missing, never over another year (#125).
        // Same advisory lock as the creations of fiscal years (manage-fiscal-years.service.ts).
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`kledg:fiscal-years:${companyId}`}))`
        const found = await findNextFiscalYear(tx, companyId, fiscalYear.endDate, { id: true, year: true, startDate: true })
        if (!found) {
          const conflict = await nextFiscalYearConflict(tx, companyId, fiscalYear.year + 1, dates)
          if (conflict) throw new ClosingRefused([conflict])
        }
        const next = found ?? await tx.fiscalYear.create({
          data: {
            companyId,
            year: fiscalYear.year + 1,
            closingDay: company?.closingDay ?? dates.endDate.getUTCDate(),
            closingMonth: company?.closingMonth ?? dates.endDate.getUTCMonth() + 1,
            startDate: dates.startDate,
            endDate: dates.endDate,
          },
        })
        const lockedNext = await lockFiscalYearRow(tx, next.id)
        if (lockedNext?.closed) throw new ClosingRefused([`L'exercice suivant (${next.year}) est déjà clôturé.`])
        await copyChartOfAccounts(tx, companyId, fiscalYearId, next.id)

        // 5. Opening entry of the next year, from the balances after closing
        const opening = computeOpeningEntry(applyLines(balances, closing.lines))
        let openingEntryId: string | null = null
        // Validated à-nouveaux already in the next year (an imported FEC) stay:
        // the validation checked they bring forward these balances.
        const recorded = await loadRecordedOpening(tx, companyId, next.id)
        if (recorded) {
          const nextStart = calendarDayOf(next.startDate)!
          const differences = openingDifferences(nextStart, opening, recorded)
          if (!differences) throw new ClosingRefused([openingUncheckedMessage(next.year, nextStart)])
          if (differences.length > 0) throw new ClosingRefused([openingDifferencesMessage(fiscalYear.year, next.year, differences)])
        } else if (opening.length > 0) {
          // The opening balance sheet is the closing one (L123-19, Ccom_l123_19.bilanDOuverture of @kledg/law): the computed lines against the balances after closing
          const nextStart = calendarDayOf(next.startDate)!
          const closingSheet = applyLines(balances, closing.lines).filter((b) => classAccounts(Pcg_1111_1.classeDeCompte(accountClassIn(b.code))) === 'Bilan')
          const openingByAccount = new Map<string, number>()
          for (const line of opening) openingByAccount.set(line.code, (openingByAccount.get(line.code) ?? 0) + line.debitCents - line.creditCents)
          const differences = openingDifferences(nextStart, closingSheet, openingByAccount)
          if (!differences) throw new ClosingRefused([openingUncheckedMessage(next.year, nextStart)])
          if (differences.length > 0) throw new ClosingRefused([openingDifferencesMessage(fiscalYear.year, next.year, differences)])
          const journal = await ensureJournal(tx, companyId, OPENING_JOURNAL)
          const labels = new Map(balances.map((b) => [b.code, b.label ?? '']))
          labels.set(PROFIT_ACCOUNT.code, PROFIT_ACCOUNT.label)
          labels.set(LOSS_ACCOUNT.code, LOSS_ACCOUNT.label)
          const accountIds = await ensureAccounts(
            tx,
            companyId,
            next.id,
            opening.map((l) => ({ code: l.code, label: labels.get(l.code) ?? l.code }))
          )
          const booking = await bookingDayInTx(tx, next.id, calendarDayOf(next.startDate)!)
          const entry = await createValidatedEntry(tx, {
            companyId,
            fiscalYearId: next.id,
            journalId: journal.id,
            date: booking.date,
            pieceDate: booking.pieceDate,
            description: `À-nouveaux de l'exercice ${next.year} (soldes de clôture ${fiscalYear.year})`,
            reference: openingReference(next.year),
            // One line per tiers on the customer and supplier accounts (#140), and one per receivable or debt
            // in a foreign currency still open, with its foreign amount (PCG art. 420-5)
            lines: openingCurrencyLines(
              splitOpeningByTiers(opening, await loadAuxiliaryBalances(tx, companyId, fiscalYearId)),
              await loadOpenCurrencyItems(companyId, fiscalYearId, tx),
            ),
            lineDescription: (line) => `À-nouveau ${line.code} ${line.auxiliaryAccountLabel || labels.get(line.code) || ''}`.trim(),
            accountIds,
          })
          openingEntryId = entry.id
        }

        // 6. Lock the year, seal its validated entries (#147) and keep a trace of the closing
        await sealFiscalYearInTx(tx, { companyId, fiscalYearId, reason: 'closing', userId: options.userId ?? null })
        const closedAt = new Date()
        await tx.fiscalYear.update({
          where: { id: fiscalYearId },
          data: { isClosed: true, closedAt, closedById: options.userId ?? null },
        })
        await tx.auditLog.create({
          data: {
            userId: options.userId ?? null,
            companyId,
            action: 'CLOSE_FISCAL_YEAR',
            level: 'INFO',
            message: `Exercice ${fiscalYear.year} clôturé`,
            metadata: {
              fiscalYearId,
              year: fiscalYear.year,
              nextFiscalYearId: next.id,
              resultCents: closing.resultCents,
              closingEntryId,
              openingEntryId,
              warnings: validation.warnings,
            },
          },
        })

        return {
          success: true,
          nextFiscalYearId: next.id,
          result: closing.resultCents / 100,
          closingEntryId,
          openingEntryId,
          warnings: validation.warnings,
        }
      },
      { maxWait: 15_000, timeout: 120_000 }
    )
  } catch (error) {
    if (error instanceof ClosingRefused) {
      return { success: false, alreadyClosed: error.alreadyClosed, errors: error.errors }
    }
    if (
      error instanceof NotFoundError ||
      error instanceof ConflictError ||
      error instanceof ValidationError ||
      error instanceof OpeningEntryImbalanceError
    ) {
      return { success: false, errors: [error.message] }
    }
    logger.error('Error closing fiscal year:', error)
    return {
      success: false,
      errors: ["Erreur interne lors de la clôture : rien n'a été modifié. Réessayez ou contactez votre administrateur."],
    }
  }
}
