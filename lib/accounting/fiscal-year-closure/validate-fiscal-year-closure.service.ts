/**
 * Checks before closing a fiscal year. Errors block the closing; warnings
 * are shown to the user, who decides.
 */

import type { Prisma } from '@prisma/client'
import * as Pcg_1111_1 from '@kledg/law/Pcg_1111_1'
import { accountClassIn, classAccounts, classDigit } from '../pcg-labels'
import * as Ccom_l123_12 from '@kledg/law/Ccom_l123_12'
import { date, isoDate, textInForce } from '@kledg/law/valeurs'
import { entryBalance } from '../entry-balance'
import { prisma } from '@/lib/prisma'
import { transactionOfCompany } from '@/lib/api/resources'
import { addIsoDays, calendarDayOf, endOfDay, formatIsoDateFr, formatTransactionDate, normalizeDate, startOfDay, todayUtc } from '@/lib/utils/date'
import { CLOSING_JOURNAL, OPENING_JOURNAL } from './constants'
import { applyLines, computeClosingEntry, computeOpeningEntry, OpeningEntryImbalanceError, type ClosingLine } from './closing-entries'
import { findNextFiscalYear, loadYearBalances, nextFiscalYearConflict, nextFiscalYearDates, type Tx } from './ledger'
import { loadRecordedOpening, openingDifferences, openingDifferencesMessage, openingUncheckedMessage } from './recorded-opening'
import { GUARDED_FISCAL_YEAR_SELECT, isFiscalYearClosed } from '../entry-guards'
import { findUnpostedDepreciation } from '@/lib/fixed-assets/depreciation-entries'
import { getYearEndInventory } from '@/lib/year-end/get-year-end-inventory.service'
import { parseCents } from '@/lib/utils/money'
import { plural, pluralWord } from '@/lib/utils/plural'

export interface ClosureValidationResult {
  canClose: boolean
  errors: string[]
  warnings: string[]
}

type Client = Prisma.TransactionClient | typeof prisma

const formatAmount = (cents: number) =>
  (cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Most unbalanced entries named in the error. */
const MAX_UNBALANCED_SHOWN = 20

/** Validated entries of the year whose debits and credits differ (Pcg_1031_1.ecriture of @kledg/law, entry-balance.ts), the first MAX_UNBALANCED_SHOWN. */
async function unbalancedEntries(
  client: Client,
  companyId: string,
  fiscalYearId: string,
): Promise<Array<{ entryNumber: string; differenceCents: number }>> {
  const rows = await client.$queryRaw<Array<{ entryId: string; entryNumber: string; debit: string; credit: string }>>`
    SELECT e."id" AS "entryId", e."entryNumber", l."debit"::text AS debit, l."credit"::text AS credit
    FROM "accounting_entries" e
    JOIN "entry_lines" l ON l."accountingEntryId" = e."id"
    WHERE e."companyId" = ${companyId} AND e."fiscalYearId" = ${fiscalYearId} AND e."status" = 'validated'
    ORDER BY e."id"
  `
  const entries = new Map<string, { entryNumber: string; lines: Array<{ debitCents: number; creditCents: number }> }>()
  for (const row of rows) {
    const entry = entries.get(row.entryId) ?? { entryNumber: row.entryNumber, lines: [] }
    entry.lines.push({ debitCents: parseCents(row.debit) ?? 0, creditCents: parseCents(row.credit) ?? 0 })
    entries.set(row.entryId, entry)
  }
  const out: Array<{ entryNumber: string; differenceCents: number }> = []
  for (const entry of entries.values()) {
    const balance = entryBalance(entry.lines)
    if (balance.sidesEqual) continue
    out.push({ entryNumber: entry.entryNumber, differenceCents: Number(balance.totalDebitCents - balance.totalCreditCents) })
    if (out.length === MAX_UNBALANCED_SHOWN) break
  }
  return out
}

export async function validateFiscalYearClosure(
  companyId: string,
  fiscalYearId: string,
  client: Client = prisma,
  now: Date = new Date()
): Promise<ClosureValidationResult> {
  const errors: string[] = []
  const warnings: string[] = []

  const fiscalYear = await client.fiscalYear.findFirst({ where: { id: fiscalYearId, companyId } })
  if (!fiscalYear) return { canClose: false, errors: ['Exercice comptable non trouvé'], warnings }
  if (isFiscalYearClosed(fiscalYear)) return { canClose: false, errors: ['Cet exercice est déjà clôturé'], warnings }

  // A closed year is locked for good: it can only be closed once it is over.
  if (todayUtc(now) <= normalizeDate(fiscalYear.endDate)) {
    errors.push(
      `L'exercice ${fiscalYear.year} ne peut être clôturé qu'après sa date de fin (${formatTransactionDate(fiscalYear.endDate)}).`
    )
  }

  // Years are closed in order: the opening balances of this year come from
  // the closing of the previous one.
  const previousOpen = await client.fiscalYear.findFirst({
    where: { companyId, isClosed: false, endDate: { lt: fiscalYear.startDate } },
    orderBy: { endDate: 'asc' },
    select: { year: true },
  })
  if (previousOpen) {
    errors.push(`L'exercice ${previousOpen.year} doit être clôturé avant l'exercice ${fiscalYear.year}.`)
  }

  const drafts = await client.accountingEntry.count({
    where: { companyId, fiscalYearId, status: 'draft' },
  })
  if (drafts > 0) {
    errors.push(`${plural(drafts, 'écriture')} en brouillon ${pluralWord(drafts, 'doit être validée ou supprimée', 'doivent être validées ou supprimées')} avant la clôture.`)
  }

  const outside = await client.accountingEntry.count({
    where: {
      companyId,
      fiscalYearId,
      OR: [{ date: { lt: startOfDay(fiscalYear.startDate) } }, { date: { gt: endOfDay(fiscalYear.endDate) } }],
    },
  })
  if (outside > 0) {
    errors.push(`${plural(outside, 'écriture')} de l'exercice ${pluralWord(outside, 'est datée', 'sont datées')} hors de ses dates de début et de fin.`)
  }

  const closing = await client.accountingEntry.count({
    where: { companyId, fiscalYearId, journal: { code: CLOSING_JOURNAL.code } },
  })
  if (closing > 0) {
    errors.push(
      `L'exercice contient déjà ${plural(closing, 'écriture')} du journal de clôture (${CLOSING_JOURNAL.code})\u00a0: ${pluralWord(closing, 'supprimez-la', 'supprimez-les')} avant de clôturer.`
    )
  }

  // Unbalanced entries would make the opening balances unbalanced (Pcg_1031_1.ecriture, PCG art. 1031-1).
  const unbalanced = await unbalancedEntries(client, companyId, fiscalYearId)
  if (unbalanced.length > 0) {
    errors.push(
      `${pluralWord(unbalanced.length, 'Écriture déséquilibrée', 'Écritures déséquilibrées')}\u00a0: ${unbalanced
        .map((u) => `n° ${u.entryNumber} (écart ${formatAmount(u.differenceCents)} €)`)
        .join(', ')}.`
    )
  }

  // An inventory at least once every twelve months (Code de commerce art. L123-12, al. 2): a longer year needs one before its closing.
  const yearStart = calendarDayOf(fiscalYear.startDate)
  const yearEnd = calendarDayOf(fiscalYear.endDate)
  if (yearStart && yearEnd) {
    const inventoryCheck = textInForce(Ccom_l123_12, yearEnd)
      ? Ccom_l123_12.inventaire({ dateAppreciationIn: date(yearEnd), inventairePrecedentIn: date(addIsoDays(yearStart, -1)), dateDInventaireIn: date(yearEnd) })
      : null
    if (inventoryCheck && !inventoryCheck.dansLeDelai) {
      warnings.push(
        `L'exercice ${fiscalYear.year} est clos après le ${formatIsoDateFr(isoDate(inventoryCheck.dernierJour))}\u00a0: un inventaire est dû au plus tard ce jour-là (Code de commerce, art. L123-12).`
      )
    }
  }

  // The next year must still be open. Draft opening entries there are
  // deleted first; validated ones (an imported FEC, balances entered by
  // hand) are kept and must bring forward the closing balances
  // (recorded-opening.ts).
  const next = await findNextFiscalYear(client as Tx, companyId, fiscalYear.endDate, GUARDED_FISCAL_YEAR_SELECT)
  if (next && isFiscalYearClosed(next)) errors.push(`L'exercice suivant (${next.year}) est déjà clôturé.`)
  if (!next) {
    const conflict = await nextFiscalYearConflict(client as Tx, companyId, fiscalYear.year + 1, nextFiscalYearDates(fiscalYear.endDate))
    if (conflict) errors.push(conflict)
  }
  if (next) {
    const draftOpenings = await client.accountingEntry.count({
      where: { companyId, fiscalYearId: next.id, status: 'draft', journal: { code: OPENING_JOURNAL.code } },
    })
    if (draftOpenings > 0) {
      errors.push(
        `L'exercice ${next.year} contient ${plural(draftOpenings, 'brouillon')} d'à-nouveaux (journal ${OPENING_JOURNAL.code})\u00a0: ${pluralWord(draftOpenings, 'supprimez-le', 'supprimez-les')} pour que la clôture reporte les soldes.`
      )
    }
    const recorded = await loadRecordedOpening(client, companyId, next.id)
    if (recorded) {
      const balances = await loadYearBalances(client as Tx, companyId, fiscalYearId)
      let expected: ClosingLine[] | null = null
      try {
        expected = computeOpeningEntry(applyLines(balances, computeClosingEntry(balances).lines))
      } catch (error) {
        // An unbalanced ledger is already reported above.
        if (!(error instanceof OpeningEntryImbalanceError)) throw error
      }
      if (expected) {
        const nextStart = calendarDayOf(next.startDate)!
        const differences = openingDifferences(nextStart, expected, recorded)
        if (!differences) errors.push(openingUncheckedMessage(next.year, nextStart))
        else if (differences.length > 0) errors.push(openingDifferencesMessage(fiscalYear.year, next.year, differences))
        else warnings.push(`Les à-nouveaux déjà validés de l'exercice ${next.year} reprennent les soldes de clôture\u00a0: la clôture n'en passe pas d'autres.`)
      }
    }
  }

  // Special accounts (class 8, PCG art. 1111-1, the kind Pcg_1111_1.classeDeCompte gives) are outside the statements and are not carried forward.
  const balances = await client.$queryRaw<Array<{ code: string; balance: Prisma.Decimal }>>`
    SELECT a."code", SUM(l."debit") - SUM(l."credit") AS balance
    FROM "entry_lines" l
    JOIN "accounts" a ON a."id" = l."accountId"
    JOIN "accounting_entries" e ON e."id" = l."accountingEntryId"
    WHERE e."companyId" = ${companyId} AND e."fiscalYearId" = ${fiscalYearId} AND e."status" = 'validated'
    GROUP BY a."code"
    HAVING SUM(l."debit") <> SUM(l."credit")
  `
  for (const s of balances.filter((row) => classAccounts(Pcg_1111_1.classeDeCompte(accountClassIn(row.code))) === 'Speciaux')) {
    warnings.push(
      `Le compte ${s.code} (classe ${classDigit(s.code)}) a un solde de ${formatAmount((parseCents(s.balance) ?? 0))} €\u00a0: il n'est pas reporté sur l'exercice suivant.`
    )
  }

  // Bank operations posted, then declined or reversed by the bank: their entry stayed (#118).
  const rejectedPosted = await client.bankTransaction.count({
    where: {
      ...transactionOfCompany(companyId),
      reconciled: true,
      reconciledWith: { not: null },
      status: { in: ['declined', 'reversed'] },
      date: { gte: startOfDay(fiscalYear.startDate), lte: endOfDay(fiscalYear.endDate) },
    },
  })
  if (rejectedPosted > 0) {
    warnings.push(
      `${plural(rejectedPosted, 'opération bancaire comptabilisée', 'opérations bancaires comptabilisées')} puis ${pluralWord(rejectedPosted, 'refusée ou annulée', 'refusées ou annulées')} par la banque\u00a0: aucun argent n'a bougé, contre-passez ${pluralWord(rejectedPosted, 'son écriture', 'leurs écritures')} avant de clôturer.`
    )
  }

  const unposted = await findUnpostedDepreciation(companyId, fiscalYearId, client)
  if (unposted.length > 0) {
    const total = unposted.reduce((s, u) => s + u.amountCents, 0)
    warnings.push(
      `${plural(unposted.length, 'dotation')} aux amortissements (${formatAmount(total)} €) ${pluralWord(unposted.length, "n'est pas comptabilisée", 'ne sont pas comptabilisées')} pour cet exercice. Générez-les depuis le tableau des amortissements avant de clôturer si elles ne sont pas déjà passées manuellement.`
    )
  }

  // Year-end inventory (PCG art. 322-1 et seq., 214-15 et seq., 312-1): provisions,
  // impairments and grants are reviewed at each closing; their movements are
  // proposed as drafts, which block the closing until the user validates them.
  const inventory = await getYearEndInventory(companyId, fiscalYearId, client)
  const { toAssess, toCorrect, dotationsCents, reprisesCents, transfersCents } = inventory.totals
  if (toAssess > 0) {
    warnings.push(
      `${plural(toAssess, 'provision ou dépréciation', 'provisions ou dépréciations')} sans montant évalué à la clôture\u00a0: indiquez le montant requis ou la date de fin dans Saisie, Risques et charges ou Saisie, Dépréciations.`
    )
  }
  const pending = [
    dotationsCents > 0 ? `dotations aux provisions et dépréciations (${formatAmount(dotationsCents)} €)` : null,
    reprisesCents > 0 ? `reprises (${formatAmount(reprisesCents)} €)` : null,
    transfersCents > 0 ? `quotes-parts de subventions virées au résultat (${formatAmount(transfersCents)} €)` : null,
  ].filter((p): p is string => p !== null)
  if (pending.length > 0) {
    warnings.push(`Écritures d'inventaire à préparer\u00a0: ${pending.join(', ')}. Préparez-les en brouillon depuis Saisie, Travaux de clôture, puis validez-les.`)
  }
  if (toCorrect > 0) {
    warnings.push(
      `${plural(toCorrect, "écriture d'inventaire", "écritures d'inventaire")} ne ${pluralWord(toCorrect, 'correspond', 'correspondent')} plus au montant attendu\u00a0: voyez Saisie, Travaux de clôture.`
    )
  }

  // PCG art. 214-15, al. 2: goodwill with an unlimited useful life is tested every fiscal year
  const untested = inventory.goodwillTests.filter((g) => !g.tested)
  if (untested.length > 0) {
    warnings.push(
      `Fonds commercial non amorti (${untested.map((g) => g.label).join(', ')})\u00a0: le test de dépréciation annuel n'est pas enregistré pour cet exercice (PCG art. 214-15). Comparez la valeur nette comptable à la valeur actuelle et enregistrez le résultat dans Saisie, Dépréciations, même s'il est nul.`
    )
  }
  // PCG art. 420-5 and 420-7: receivables, debts and cash in a foreign currency are converted at the closing rate
  const toConvert = inventory.currencies.filter((c) => c.status === 'to_assess' || c.status === 'to_post' || c.status === 'to_correct').map((c) => c.currency)
  if (toConvert.length > 0) {
    warnings.push(
      `Créances, dettes ou liquidités en devises (${toConvert.join(', ')}) à convertir au cours de clôture (PCG art. 420-5 et 420-7)\u00a0: indiquez le cours dans Saisie, Travaux de clôture, puis préparez et validez les écritures.`
    )
  }
  if (inventory.conversionReversals.length > 0) {
    warnings.push(
      `Écarts de conversion de l'exercice précédent non contre-passés (${inventory.conversionReversals.map((r) => `${r.currency}, écriture n° ${r.entryNumber}`).join('\u00a0; ')})\u00a0: contre-passez-les au premier jour de l'exercice.`
    )
  }

  // C. com. L123-20, al. 3 and L123-21: invoices issued after the closing for deliveries made before it
  const accrualSides = inventory.accruals.sides.filter((a) => a.status === 'to_post' || a.status === 'to_correct')
  if (accrualSides.length > 0) {
    warnings.push(
      `${accrualSides.map((a) => (a.side === 'purchase' ? 'Charges à payer' : 'Produits à recevoir')).join(' et ')} à comptabiliser pour les factures émises après la clôture et livrées avant (C. com. art. L123-20 et L123-21)\u00a0: préparez les écritures depuis Saisie, Travaux de clôture, puis validez-les.`
    )
  }
  if (inventory.accruals.reversalsDue.length > 0) {
    warnings.push(
      `Charges à payer ou produits à recevoir de l'exercice précédent non contre-passés (${inventory.accruals.reversalsDue.map((r) => `écriture n° ${r.entryNumber}`).join(', ')})\u00a0: contre-passez-les au premier jour de l'exercice, la facture étant comptabilisée dans celui-ci.`
    )
  }

  return { canClose: errors.length === 0, errors, warnings }
}
