/**
 * Prepares the year-end entries of a fiscal year as drafts: the dotations
 * and reprises of the provisions and impairments, and the shares of the
 * investment grants transferred to the result, each one entry in the OD
 * journal on the last day of the year, linked to its assessment or
 * transfer; and, for each foreign currency whose closing rate is recorded
 * for the fiscal year (set-closing-rate.service.ts), the conversion
 * differences of the receivables and debts, the provision for exchange
 * losses and the exchange differences on cash (PCG art. 420-5 to 420-7,
 * lib/year-end/foreign-currency.ts), found again by their reference; and
 * the charges à payer and produits à recevoir of the invoices issued after
 * the closing for deliveries made before it, one entry per side
 * (lib/year-end/accruals.ts, references FNP-year and FAE-year). Nothing is validated: the user checks and validates the drafts
 * like any entry (PCG art. 1031-3), and the closing refuses a year that
 * still holds drafts.
 *
 * Idempotent: run twice, it creates nothing twice. A linked draft that no
 * longer matches (the assessment changed) is deleted and prepared again; a
 * validated entry that no longer matches is left alone and reported, since
 * only a contre-passation can cancel it. Runs under the lock of the fiscal
 * year row (lib/accounting/fiscal-year-closure/lock.ts), like the closing
 * and the depreciation entries, so two preparations never race; a closed
 * year is refused.
 */

import { prisma } from '@/lib/prisma'
import { ClosedFiscalYearError, NotFoundError } from '@/lib/accounting/errors'
import { createEntryInTx, deleteDraftEntryInTx } from '@/lib/accounting/services/entry-lifecycle.service'
import { ensureAccounts, ensureJournal } from '@/lib/accounting/fiscal-year-closure/ledger'
import { lockFiscalYearRow } from '@/lib/accounting/fiscal-year-closure/lock'
import { writeAuditLog } from '@/lib/audit'
import { centsToDecimal } from '@/lib/utils/money'
import { allowanceAccountLabel, movementLines, movementTo } from '@/lib/provisions/rules'
import { grantAccountLabel, transferLines } from '@/lib/investment-grants/schedule'
import { formatIsoDateFr } from '@/lib/utils/date'
import { FISCAL_YEAR_NOT_FOUND, getYearEndInventory } from './get-year-end-inventory.service'
import { conversionReference, linesSignature, resultReference, type ClosingLine } from './foreign-currency'
import { loadForeignCurrencyClosing, type ClosingEntry } from './load-foreign-currency.service'
import { saveClosingRateInTx } from './set-closing-rate.service'

const OD_JOURNAL = { code: 'OD', label: 'Opérations diverses' }
const TX_OPTIONS = { maxWait: 10_000, timeout: 60_000 }

export interface PreparedEntry {
  /** currency: itemId is the ISO code of the currency; accrual: purchase or sale. */
  kind: 'provision' | 'grant' | 'currency' | 'accrual'
  itemId: string
  label: string
  entryId: string
  /** Provision: positive dotation, negative reprise; grant: share transferred; currency: losses less gains of the entry; accrual: 4081 or 4181 less credit notes. */
  cents: number
}

export interface PrepareOptions {
  /**
   * Closing rate per currency (ISO code): euros for one unit ("0.925" or "0,925"). Recorded for the fiscal
   * year before the entries are prepared; without it the rates already recorded are used.
   */
  closingRates?: Record<string, string>
}

export interface PrepareResult {
  created: PreparedEntry[]
  /** Items left as they are, with the reason, in French. */
  skipped: Array<{ kind: 'provision' | 'grant' | 'currency' | 'accrual'; itemId: string; label: string; reason: string }>
}

type Line = ClosingLine

export async function prepareYearEndEntries(companyId: string, fiscalYearId: string, options: PrepareOptions = {}): Promise<PrepareResult> {
  const result = await prisma.$transaction(async (tx) => {
    const locked = await lockFiscalYearRow(tx, fiscalYearId, companyId)
    if (!locked) throw new NotFoundError(FISCAL_YEAR_NOT_FOUND)
    if (locked.closed) throw new ClosedFiscalYearError(locked.year)
    // Rates sent with the request are recorded like those typed in Travaux de clôture, then read below
    for (const [currency, rate] of Object.entries(options.closingRates ?? {})) {
      await saveClosingRateInTx(tx, companyId, fiscalYearId, { currency, rate })
    }

    const inventory = await getYearEndInventory(companyId, fiscalYearId, tx)
    const year = inventory.fiscalYear
    const created: PreparedEntry[] = []
    const skipped: PrepareResult['skipped'] = []

    // Drafts that no longer match are replaced; validated ones need a contre-passation
    for (const item of [...inventory.provisions, ...inventory.grants]) {
      if (item.status !== 'to_correct' || !item.entry) continue
      const kind = 'category' in item ? 'provision' : 'grant'
      if (item.entry.status === 'validated') {
        skipped.push({
          kind,
          itemId: item.id,
          label: item.label,
          reason: `L'écriture n° ${item.entry.entryNumber} est validée et ne correspond plus au montant attendu\u00a0: contre-passez-la depuis la fiche de l'écriture, puis préparez à nouveau les écritures.`,
        })
        continue
      }
      await deleteDraftEntryInTx(tx, companyId, item.entry.id)
    }

    const plans: Array<{ kind: 'provision' | 'grant' | 'currency' | 'accrual'; itemId: string; label: string; cents: number; description: string; reference: string; lines: Line[] }> = []
    for (const p of inventory.provisions) {
      const replaced = p.status === 'to_correct' && p.entry?.status === 'draft'
      if (p.status !== 'to_post' && !replaced) continue
      if (p.requiredCents === null) continue
      // After a draft is replaced, the whole movement of the year is booked again
      const cents = replaced ? movementTo(p.requiredCents, p.openingCents, p.reversible).cents : p.proposedCents
      if (cents === 0) continue
      const allowance = { code: p.accountCode, label: allowanceAccountLabel(p.category, p.accountCode) }
      const what = p.category === 'RISK_CHARGE' ? 'provision' : 'dépréciation'
      plans.push({
        kind: 'provision',
        itemId: p.id,
        label: p.label,
        cents,
        description: `${cents > 0 ? `Dotation ${what}` : `Reprise ${what}`} ${year.year} - ${p.label}`,
        reference: `PROV-${year.year}-${p.id.slice(-8)}`,
        lines: movementLines(cents, allowance, p.accounts),
      })
    }
    for (const g of inventory.grants) {
      const replaced = g.status === 'to_correct' && g.entry?.status === 'draft'
      if (g.status !== 'to_post' && !replaced) continue
      const cents = replaced ? Math.max(0, g.expectedCumulativeCents - g.transferredBeforeCents) : g.proposedCents
      if (cents <= 0) continue
      plans.push({
        kind: 'grant',
        itemId: g.id,
        label: g.label,
        cents,
        description: `Quote-part de subvention virée au résultat ${year.year} - ${g.label}`,
        reference: `SUBV-${year.year}-${g.id.slice(-8)}`,
        lines: transferLines(cents, {
          transfer: { code: g.transferAccountCode, label: grantAccountLabel(g.transferAccountCode, year.startDate) },
          income: { code: g.incomeAccountCode, label: grantAccountLabel(g.incomeAccountCode, year.startDate) },
        }),
      })
    }
    // Foreign currencies (PCG art. 420-5, 420-7): two entries per currency, found again by their reference
    const foreign = await loadForeignCurrencyClosing(companyId, year, inventory.years, tx)
    for (const view of foreign.currencies) {
      // Positions need the rate recorded for the closing; the reprise of an earlier provision with nothing left does not
      const conversion = foreign.expected.get(view.currency)
      if (!conversion) continue
      const label = `Devise ${view.currency}`
      const rateText = view.rate === null || view.positions.length === 0 ? '' : `, cours ${view.rate.replace('.', ',')}`
      const existing = foreign.entries.get(view.currency) ?? { conversion: null, result: null }
      const targets: Array<{ entry: ClosingEntry | null; lines: Line[]; cents: number; description: string; reference: string }> = [
        {
          entry: existing.conversion,
          lines: conversion.conversionLines,
          cents: conversion.unrealisedLossCents - conversion.unrealisedGainCents,
          description: `Écarts de conversion ${view.currency} au ${formatIsoDateFr(year.endDate)}${rateText}`,
          reference: conversionReference(year.year, view.currency),
        },
        {
          entry: existing.result,
          lines: conversion.resultLines,
          cents: conversion.provisionMovementCents + conversion.exchangeLossCents - conversion.exchangeGainCents,
          description: `Provision pour pertes de change et écarts sur liquidités ${view.currency} au ${formatIsoDateFr(year.endDate)}${rateText}`,
          reference: resultReference(year.year, view.currency),
        },
      ]
      for (const target of targets) {
        if (target.entry) {
          if (linesSignature(target.entry.lines) === linesSignature(target.lines)) continue
          if (target.entry.status === 'validated') {
            skipped.push({
              kind: 'currency',
              itemId: view.currency,
              label,
              reason: `L'écriture n° ${target.entry.entryNumber} est validée et ne correspond plus au cours indiqué\u00a0: contre-passez-la depuis la fiche de l'écriture, puis préparez à nouveau les écritures.`,
            })
            continue
          }
          await deleteDraftEntryInTx(tx, companyId, target.entry.id)
        }
        if (target.lines.length === 0) continue
        plans.push({ kind: 'currency', itemId: view.currency, label, cents: target.cents, description: target.description, reference: target.reference, lines: target.lines })
      }
    }
    // Charges à payer and produits à recevoir (C. com. L123-20, al. 3, L123-21): one entry per side, found again by its reference
    for (const side of inventory.accruals.sides) {
      if (side.status === 'up_to_date' || side.status === 'draft' || side.status === 'validated') continue
      const label = side.side === 'purchase' ? 'Charges à payer' : 'Produits à recevoir'
      if (side.entry) {
        if (side.entry.status === 'validated') {
          skipped.push({
            kind: 'accrual',
            itemId: side.side,
            label,
            reason: `L'écriture n° ${side.entry.entryNumber} est validée et ne correspond plus aux factures\u00a0: contre-passez-la depuis la fiche de l'écriture, puis préparez à nouveau les écritures.`,
          })
          continue
        }
        await deleteDraftEntryInTx(tx, companyId, side.entry.id)
      }
      if (side.lines.length === 0) continue
      plans.push({
        kind: 'accrual',
        itemId: side.side,
        label,
        cents: side.totalCents,
        description: `${side.side === 'purchase' ? 'Factures non parvenues' : 'Factures à établir'} au ${formatIsoDateFr(year.endDate)}`,
        reference: side.reference,
        lines: side.lines,
      })
    }
    if (plans.length === 0) return { created, skipped }

    const journal = await ensureJournal(tx, companyId, OD_JOURNAL)
    const accountIds = await ensureAccounts(tx, companyId, fiscalYearId, plans.flatMap((plan) => plan.lines.map(({ code, label }) => ({ code, label }))))
    const endDate = new Date(`${year.endDate}T00:00:00Z`)
    for (const plan of plans) {
      const entry = await createEntryInTx(tx, {
        companyId,
        fiscalYearId,
        journalId: journal.id,
        date: endDate,
        description: plan.description,
        reference: plan.reference,
        status: 'draft',
        lines: plan.lines.map((line) => ({
          accountId: accountIds.get(line.code) as string,
          debit: centsToDecimal(line.debitCents),
          credit: centsToDecimal(line.creditCents),
          description: plan.description,
          auxiliaryAccountNumber: line.auxiliaryAccountNumber ?? null,
          auxiliaryAccountLabel: line.auxiliaryAccountLabel ?? null,
        })),
      })
      if (plan.kind === 'provision') {
        const provision = inventory.provisions.find((p) => p.id === plan.itemId)!
        await tx.provisionAssessment.upsert({
          where: { provisionId_fiscalYearId: { provisionId: plan.itemId, fiscalYearId } },
          // No assessment: the risk ended (closedOn), the required balance is 0
          create: { companyId, provisionId: plan.itemId, fiscalYearId, amount: centsToDecimal(provision.requiredCents ?? 0), basis: 'Fin du risque ou sortie de l\'actif', entryId: entry.id },
          update: { entryId: entry.id },
        })
      } else if (plan.kind === 'grant') {
        await tx.investmentGrantTransfer.upsert({
          where: { grantId_fiscalYearId: { grantId: plan.itemId, fiscalYearId } },
          create: { companyId, grantId: plan.itemId, fiscalYearId, entryId: entry.id },
          update: { entryId: entry.id },
        })
      }
      created.push({ kind: plan.kind, itemId: plan.itemId, label: plan.label, entryId: entry.id, cents: plan.cents })
    }
    return { created, skipped }
  }, TX_OPTIONS)

  if (result.created.length > 0) {
    await writeAuditLog('info', 'Year-end entries prepared', {
      action: 'PREPARE_YEAR_END_ENTRIES',
      companyId,
      metadata: { fiscalYearId, entryIds: result.created.map((c) => c.entryId) },
    })
  }
  return result
}
