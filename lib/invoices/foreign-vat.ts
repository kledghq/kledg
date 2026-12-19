/**
 * VAT of another member state paid on a purchase (a hotel, a fair, fuel
 * abroad): it is not deducted on the French return, it is claimed back
 * from the state that charged it, through the portal of impots.gouv.fr
 * (CGI art. 289 D; Directive 2008/9/CE). The user flags it on the purchase
 * invoice (Invoice.vatCountry of a purchase: the member state, and the
 * lines at that state's rates); posting debits it to a receivable instead
 * of 44566 or the cost, and the refund claim lists it by state of refund.
 *
 * - The claim: `euVatRefundClaim` of @kledg/law (CGI ann. II art. 242-0 R,
 *   T and U): last day (30 September of the next year), least VAT of a
 *   claim (50 € for a year), copy of the invoice to attach (base of 1 000 €
 *   or more, 250 € for fuel). Called per state of refund: each state takes
 *   its own claim.
 * - A company under the franchise en base, or that deducts nothing, claims
 *   nothing (Directive 2008/9/CE art. 3 and 6): the VAT is a cost, as the
 *   posting plan books it with its deduction percent.
 *
 * Nothing is filed: Kledg shows the claim.
 */

import { euVatRefundClaim, type LawSource } from '@kledg/law'
import { isOssCountry, MAX_EU_VAT_RATE_BP } from './oss'
import { formatIsoDateFr } from '@/lib/utils/date'
import { formatCentsFr } from '@/lib/utils/money'

// LAW-MISSING: the account of the VAT of another member state to be refunded: the PCG list (art. 1121-1, 1214-44) names none (pcgAccount, vatAccountsFor); Kledg opens 4671 under 467 "Autres comptes débiteurs ou créditeurs" (PCG art. 1131-1), not a 445 account the VAT return reads
export const FOREIGN_VAT_ACCOUNT = { root: '4671', label: 'TVA payée dans un autre État membre à rembourser' } as const

/** A member state whose VAT a French company claims back: any of the Union other than France. */
export const isForeignVatCountry = isOssCountry

/** A rate of another member state: up to the highest in the Union. */
export const isEuVatRate = (rateBp: number) => Number.isInteger(rateBp) && rateBp >= 0 && rateBp <= MAX_EU_VAT_RATE_BP

export interface ForeignVatInvoice {
  id: string
  number: string
  supplier: string
  day: string
  country: string
  baseCents: number
  vatCents: number
  /** A credit note (381): its VAT comes off the claim. */
  creditNote: boolean
  /** Fuel: the copy of the invoice is attached from 250 € of base. */
  fuel?: boolean
}

export interface EuVatRefundCountryClaim {
  country: string
  vatCents: number
  minimumCents: number
  minimumReached: boolean
  invoices: Array<ForeignVatInvoice & { copyRequired: boolean | null }>
}

export interface EuVatRefundYear {
  year: number
  /** The company claims through the French portal (CGI art. 289 D). */
  canClaim: boolean
  lastDay: string
  vatCents: number
  countries: EuVatRefundCountryClaim[]
  sources: LawSource[]
}

/**
 * The claims of a calendar year, one per state of refund (euVatRefundClaim
 * of @kledg/law with the VAT of that state); null on a year the law holds no
 * version for (before 2018-10-10), which the caller shows as such.
 */
export function euVatRefundYear(year: number, invoices: readonly ForeignVatInvoice[]): EuVatRefundYear | null {
  const asOf = `${year}-12-31`
  const periodStart = `${year}-01-01`
  const byCountry = new Map<string, ForeignVatInvoice[]>()
  for (const invoice of invoices) {
    if (Number(invoice.day.slice(0, 4)) !== year) continue
    byCountry.set(invoice.country, [...(byCountry.get(invoice.country) ?? []), invoice])
  }
  const year0 = euVatRefundClaim({ asOf, periodStart, vatCents: 0 })
  if (!year0.applicable) return null
  const countries = [...byCountry.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([country, list]) => {
      const vatCents = list.reduce((t, i) => t + (i.creditNote ? -1 : 1) * i.vatCents, 0)
      const law = euVatRefundClaim({ asOf, periodStart, vatCents: Math.max(vatCents, 0) })
      return {
        country,
        vatCents,
        minimumCents: law.applicable ? law.minimumCents : year0.minimumCents,
        minimumReached: law.applicable ? law.minimumReached : false,
        invoices: list.map((i) => {
          const copy = euVatRefundClaim({ asOf, periodStart, vatCents: Math.max(vatCents, 0), invoiceBaseCents: i.baseCents, fuel: i.fuel ?? false })
          return { ...i, copyRequired: copy.applicable ? copy.copyRequired : null }
        }),
      }
    })
  return {
    year,
    canClaim: year0.canClaim,
    lastDay: year0.lastDay,
    vatCents: countries.reduce((t, c) => t + c.vatCents, 0),
    countries,
    sources: year0.sources,
  }
}

/** What the invoice page says of a purchase bearing another state's VAT: where it is booked, and its claim. */
export function foreignVatNote(input: { country: string; day: string; baseCents: number; vatCents: number; fuel?: boolean }): string {
  const year = Number(input.day.slice(0, 4))
  const law = euVatRefundClaim({ asOf: `${year}-12-31`, periodStart: `${year}-01-01`, vatCents: input.vatCents, invoiceBaseCents: input.baseCents, fuel: input.fuel ?? false })
  const booked = `TVA de ${input.country} (${formatCentsFr(input.vatCents)}) : elle ne se déduit pas sur la déclaration française. Kledg la comptabilise au compte ${FOREIGN_VAT_ACCOUNT.root} « ${FOREIGN_VAT_ACCOUNT.label} », à demander à cet État.`
  if (!law.applicable) return `${booked} Kledg ne connaît pas les règles de la demande de remboursement en ${year}.`
  if (!law.canClaim) return `${booked} Une société qui n’est pas établie en France ne la demande pas sur le portail français (${law.sources.map((s) => s.label).join(', ')}).`
  const copy = law.copyRequired ? ' Joignez la copie de la facture à la demande, vu sa base.' : ''
  return `${booked} Demande de remboursement sur le portail de l’espace professionnel d’impots.gouv.fr au plus tard le ${formatIsoDateFr(law.lastDay)}, au moins ${formatCentsFr(law.minimumCents)} de TVA pour une demande annuelle (${law.sources.map((s) => s.label).join(', ')}).${copy}`
}
