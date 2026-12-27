/**
 * Charges à payer and produits à recevoir of a closing, from the invoices
 * Kledg holds (pure module; get-year-end-inventory.service.ts loads them):
 * an invoice issued after the closing day for goods delivered or services
 * performed on or before it belongs to the closed year.
 * - Purchase: the debt is taken into the year when it arose on or before
 *   the closing and is known by the day the accounts are drawn up
 *   (Ccom_l123_20.passifARetenir of @kledg/law, C. com. L123-20, al. 3): charge
 *   accounts of the invoice and its VAT (44586) against 4081, factures non
 *   parvenues; a credit note goes to 4098, avoirs non encore reçus.
 * - Sale: income realised at the closing day (law-missing.ts,
 *   incomeRealisedAtClosing, C. com. L123-21, Ccom_l123_21.beneficesRealises): 4181, factures à établir,
 *   against the revenue accounts and the VAT (44587); a credit note goes to
 *   4198, avoirs à établir.
 * One entry per side, on the last day of the year, found again by its
 * reference (FNP-2026, FAE-2026); it is reversed on the first day of the
 * next year, when the invoice itself is booked (reversalsDue).
 *
 * Out of the simple case and only reported: an invoice without a delivery
 * day (Kledg cannot tell the year), a line without an account or on a
 * fixed asset (an acquisition, not a charge), an invoice in a foreign
 * currency.
 */

import * as Ccom_l123_20 from '@kledg/law/Ccom_l123_20'
import * as Ccom_l123_21 from '@kledg/law/Ccom_l123_21'
import { date, textInForce } from '@kledg/law/valeurs'
import { listedAccount, type ChartAccountRef } from '@/lib/accounting/pcg-labels'
import type { ClosingLine } from './foreign-currency'
import { textSourceIn, type TextSource } from '@/lib/law/text-source'

/**
 * "Seuls les bénéfices réalisés à la date de clôture d'un exercice peuvent
 * être inscrits dans les comptes annuels." (C. com. L123-21, al. 1,
 * `Ccom_l123_21.beneficesRealises`). A sale delivered (goods) or performed
 * (services) on or before the closing day is realised at that day: its
 * income belongs to the year even when the invoice is issued after it
 * (produit à recevoir, account 4181). The second alinéa (partially performed
 * operations) is not applied: a simple company records the income when the
 * delivery is done.
 */
export function incomeRealisedAtClosing(input: { closingDate: string; deliveredOn: string }): { recognise: boolean; sources: TextSource[] } {
  const r = Ccom_l123_21.beneficesRealises({ dateAppreciationIn: date(input.closingDate), realisationIn: date(input.deliveredOn), partiellementExecuteeIn: false, accepteeParLeCocontractantIn: false, realisationCertaineIn: false, beneficeGlobalEvaluableIn: false })
  return { recognise: r.peutEtreInscrit, sources: textSourceIn('C. com., art. L123-21', Ccom_l123_21, input.closingDate) }
}

export type AccrualSide = 'purchase' | 'sale'

export interface AccrualInvoice {
  id: string
  direction: 'PURCHASE' | 'SALE'
  number: string | null
  tiersName: string
  /** 381: credit note. */
  typeCode: string
  issueDate: string
  deliveryDate: string | null
  /** Day Kledg received or created it: when the company knew of the debt. */
  knownOn: string
  currency: string
  /** Reverse charge: the VAT is not on the invoice. */
  reverseCharge: boolean
  totalVatCents: number
  lines: Array<{ accountCode: string | null; accountLabel: string | null; exclTaxCents: number; fixedAsset: boolean }>
}

export interface AccrualItem {
  invoiceId: string
  side: AccrualSide
  creditNote: boolean
  number: string | null
  tiersName: string
  issueDate: string
  deliveryDate: string
  exclTaxCents: number
  vatCents: number
}

export interface AccrualSkip {
  invoiceId: string
  number: string | null
  tiersName: string
  reason: string
}

export interface AccrualsPlan {
  items: AccrualItem[]
  skipped: AccrualSkip[]
  /** Lines of the entry of each side (empty when nothing to book). */
  lines: Record<AccrualSide, ClosingLine[]>
  sources: TextSource[]
}

export const ACCRUAL_REFERENCE_PREFIX = { purchase: 'FNP-', sale: 'FAE-' } as const

/** Reference of the accrual entry of a side for a closing ("FNP-2026"). */
export function accrualReference(year: number, side: AccrualSide): string {
  return `${ACCRUAL_REFERENCE_PREFIX[side]}${year}`
}

/** The side of an accrual reference, null for any other. */
export function accrualSideOf(reference: string | null): AccrualSide | null {
  const match = reference ? /^(FNP|FAE)-\d{4}$/.exec(reference) : null
  return match ? (match[1] === 'FNP' ? 'purchase' : 'sale') : null
}

interface AccrualAccounts {
  /** Charges à payer or produits à recevoir: 4081 or 4181. */
  accrual: ChartAccountRef
  /** Credit notes to receive or to issue: 4098 or 4198. */
  creditNote: ChartAccountRef
  /** VAT on invoices not received or to issue: 44586 or 44587. */
  vat: ChartAccountRef
}

/** Accounts of the list of the fiscal year opened on `startDate` (PCG art. 1121-1; 4081 and 4181 are subdivisions ending 8, art. 1131-3). */
export function accrualAccounts(side: AccrualSide, startDate: string): AccrualAccounts {
  if (side === 'purchase') {
    return {
      accrual: { code: '4081', label: listedAccount('408', startDate).label },
      creditNote: listedAccount('4098', startDate),
      vat: listedAccount('44586', startDate),
    }
  }
  return { accrual: listedAccount('4181', startDate), creditNote: listedAccount('4198', startDate), vat: listedAccount('44587', startDate) }
}

const sideOf = (invoice: AccrualInvoice): AccrualSide => (invoice.direction === 'PURCHASE' ? 'purchase' : 'sale')

export function planAccruals(
  invoices: ReadonlyArray<AccrualInvoice>,
  year: { year: number; startDate: string; endDate: string },
  accountsDrawnUpOn: string,
): AccrualsPlan {
  const items: AccrualItem[] = []
  const skipped: AccrualSkip[] = []
  const sources = new Map<string, TextSource>()
  // Amount per account of each side, signed as the entry books it (debit positive)
  const totals: Record<AccrualSide, Map<string, { label: string; cents: number }>> = { purchase: new Map(), sale: new Map() }
  const add = (side: AccrualSide, account: ChartAccountRef, cents: number) => {
    const slot = totals[side].get(account.code) ?? { label: account.label, cents: 0 }
    slot.cents += cents
    totals[side].set(account.code, slot)
  }

  for (const invoice of invoices) {
    // Invoices dated in the year are booked in the year; only those issued after the closing are accrued
    if (invoice.issueDate <= year.endDate) continue
    const skip = (reason: string) => skipped.push({ invoiceId: invoice.id, number: invoice.number, tiersName: invoice.tiersName, reason })
    if (invoice.deliveryDate === null) {
      skip('Date de livraison ou de prestation non renseignée : Kledg ne sait pas à quel exercice la facture se rattache.')
      continue
    }
    if (invoice.deliveryDate > year.endDate) continue
    const side = sideOf(invoice)
    if (side === 'purchase') {
      const inForce = textInForce(Ccom_l123_20, year.endDate)
      if (!inForce) continue
      const rule = Ccom_l123_20.passifARetenir({ dateAppreciationIn: date(year.endDate), naissanceDuPassifIn: date(invoice.deliveryDate), connaissanceDuPassifIn: date(invoice.knownOn), etablissementDesComptesIn: date(accountsDrawnUpOn) })
      if (!rule.aRetenir) continue
      const source = { label: 'Code de commerce, art. L123-20', url: inForce.text?.url ?? '' }
      sources.set(source.label, source)
    } else {
      const rule = incomeRealisedAtClosing({ closingDate: year.endDate, deliveredOn: invoice.deliveryDate })
      if (!rule.recognise) continue
      for (const s of rule.sources) sources.set(s.label, s)
    }
    if (invoice.currency !== 'EUR') {
      skip(`Facture en ${invoice.currency} : la charge à payer ou le produit à recevoir se calcule au cours de clôture, hors de Kledg.`)
      continue
    }
    const resultClass = side === 'purchase' ? '6' : '7'
    const odd = invoice.lines.filter((l) => l.exclTaxCents !== 0 && (l.fixedAsset || !l.accountCode || !l.accountCode.startsWith(resultClass)))
    if (odd.length > 0) {
      skip(
        odd.some((l) => l.fixedAsset)
          ? 'Acquisition d’immobilisation livrée avant la clôture : elle s’inscrit à l’actif de l’exercice, à saisir à part.'
          : `Ligne sans compte de ${side === 'purchase' ? 'charge' : 'produit'} : indiquez le compte de chaque ligne de la facture.`,
      )
      continue
    }
    const creditNote = invoice.typeCode === '381'
    const accounts = accrualAccounts(side, year.startDate)
    const exclTaxCents = invoice.lines.reduce((s, l) => s + l.exclTaxCents, 0)
    const vatCents = invoice.reverseCharge ? 0 : invoice.totalVatCents
    // Purchase: charge and VAT on the debit, 4081 on the credit; a sale the other way; a credit note reverses its side
    const sign = (side === 'purchase' ? 1 : -1) * (creditNote ? -1 : 1)
    for (const l of invoice.lines) if (l.exclTaxCents !== 0) add(side, { code: l.accountCode as string, label: l.accountLabel ?? (l.accountCode as string) }, sign * l.exclTaxCents)
    if (vatCents !== 0) add(side, accounts.vat, sign * vatCents)
    add(side, creditNote ? accounts.creditNote : accounts.accrual, -sign * (exclTaxCents + vatCents))
    items.push({
      invoiceId: invoice.id,
      side,
      creditNote,
      number: invoice.number,
      tiersName: invoice.tiersName,
      issueDate: invoice.issueDate,
      deliveryDate: invoice.deliveryDate,
      exclTaxCents,
      vatCents,
    })
  }

  const linesOf = (side: AccrualSide): ClosingLine[] =>
    [...totals[side].entries()]
      .filter(([, t]) => t.cents !== 0)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([code, t]) => ({ code, label: t.label, debitCents: Math.max(0, t.cents), creditCents: Math.max(0, -t.cents) }))
  return { items, skipped, lines: { purchase: linesOf('purchase'), sale: linesOf('sale') }, sources: [...sources.values()] }
}
