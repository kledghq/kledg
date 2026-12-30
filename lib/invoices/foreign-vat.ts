/**
 * VAT of another member state paid on a purchase (a hotel, a fair, fuel
 * abroad): it is not deducted on the French return, it is claimed back
 * from the state that charged it, through the portal of impots.gouv.fr
 * (CGI art. 289 D; Directive 2008/9/CE). The user flags it on the purchase
 * invoice (Invoice.vatCountry of a purchase: the member state, and the
 * lines at that state's rates); posting debits it to a receivable instead
 * of 44566 or the cost, and the refund claim lists it by state of refund.
 *
 * - The claim: CGI art. 289 D sends it through the French portal; its
 *   conditions are those of the member state of refund under Directive
 *   2008/9/CE (euVatRefundClaimOn): last day (30 September of the next
 *   year, art. 15), period (art. 16), least VAT of a claim (50 € for a year,
 *   art. 17), copy of the invoice the state of refund may ask for (base of
 *   1 000 € or more, 250 € for fuel, art. 10). CGI ann. II art. 242-0 R, T
 *   and U govern the claims made to France; Kledg reads the figures from
 *   them, as they transpose the same articles. Called per state of refund:
 *   each state takes its own claim.
 * - A company under the franchise en base, or that deducts nothing, claims
 *   nothing (Directive 2008/9/CE art. 3 and 6): the VAT is a cost, as the
 *   posting plan books it with its deduction percent.
 *
 * Nothing is filed: Kledg shows the claim.
 */

import * as Cgi_289_d from '@kledg/law/Cgi_289_d'
import * as Cgian2_242_0_r from '@kledg/law/Cgian2_242_0_r'
import * as Cgian2_242_0_t from '@kledg/law/Cgian2_242_0_t'
import * as Cgian2_242_0_u from '@kledg/law/Cgian2_242_0_u'
import * as Tue_52 from '@kledg/law/Tue_52'
import { cents, date, isoDate, money, textInForce } from '@kledg/law/valeurs'
import { isOssCountry, MAX_EU_VAT_RATE_BP, vatMemberStatesOn, type OperationNature } from './oss'
import { formatIsoDateFr } from '@/lib/utils/date'
import { formatCentsFr } from '@/lib/utils/money'
import type { TextSource } from '@/lib/law/text-source'

// PRODUCT: the account of the VAT of another member state to be refunded: the PCG list (art. 1121-1, 1214-44) names none (pcgAccount, vatAccountsFor); Kledg opens 4671 under 467 "Autres comptes débiteurs ou créditeurs" (PCG art. 1131-1), not a 445 account the VAT return reads
export const FOREIGN_VAT_ACCOUNT = { root: '4671', label: 'TVA payée dans un autre État membre à rembourser' } as const

/** Directive 2008/9/CE of 12 February 2008 on EUR-Lex. */
const DIRECTIVE_2008_9_URL = 'https://eur-lex.europa.eu/legal-content/FR/TXT/?uri=CELEX:32008L0009'

/** The claim for a refund of VAT paid in another member state (CGI art. 289 D; Directive 2008/9/CE art. 10, 15, 16 and 17). */
export interface EuVatRefundClaim {
  /** A company established in France claims through the French portal (289 D). */
  canClaim: boolean
  /** Last day to file the claim (Directive 2008/9/CE art. 15). */
  lastDay: string
  /** The period is allowed (Directive 2008/9/CE art. 16). */
  periodAllowed: boolean
  /** Least VAT of a claim and whether `vatCents` reaches it (Directive 2008/9/CE art. 17). */
  minimumCents: number
  minimumReached: boolean
  /** The state of refund may ask for the copy of the invoice (Directive 2008/9/CE art. 10); null without `invoiceBaseCents`. */
  copyRequired: boolean | null
  sources: TextSource[]
}

/**
 * The claim for a refund of VAT paid in another member state, filed through
 * the French portal, for a period ending on `asOf`; null before 2018-10-10.
 */
export function euVatRefundClaimOn(input: { asOf: string; periodStart: string; vatCents: number; establishedInFrance?: boolean; invoiceBaseCents?: number; fuel?: boolean }): EuVatRefundClaim | null {
  // LAW-IN-KLEDG: the claim of a refund of foreign VAT through the French portal, CGI art. 289 D with the conditions of the state of refund (Directive 2008/9/CE art. 10, 15, 16 and 17): no Catala module holds the directive; the figures are those of CGI ann. II art. 242-0 R, T and U, which transpose the same articles for the claims made to France
  const asOf = date(input.asOf)
  const tD = textInForce(Cgi_289_d, asOf)
  const tR = textInForce(Cgian2_242_0_r, asOf)
  const tT = textInForce(Cgian2_242_0_t, asOf)
  const tU = textInForce(Cgian2_242_0_u, asOf)
  if (!tD || !tR || !tT || !tU) return null
  const d = Cgi_289_d.demande({ dateAppreciationIn: asOf, etabliEnFranceIn: input.establishedInFrance ?? true })
  const r = Cgian2_242_0_r.demande({ dateAppreciationIn: asOf, baseDImpositionIn: money(input.invoiceBaseCents ?? 0, 'invoiceBaseCents'), carburantIn: input.fuel ?? false })
  const t = Cgian2_242_0_t.periode({ dateAppreciationIn: asOf, debutIn: date(input.periodStart) })
  const u = Cgian2_242_0_u.montant({ dateAppreciationIn: asOf, taxeIn: money(input.vatCents, 'vatCents') })
  return {
    canClaim: d.peutDemander,
    lastDay: isoDate(r.dateLimite),
    periodAllowed: t.admise,
    minimumCents: cents(u.seuil),
    minimumReached: u.atteint,
    copyRequired: input.invoiceBaseCents === undefined ? null : r.copieJointe,
    sources: [
      { label: 'CGI, art. 289 D', url: tD.text?.url ?? '' },
      { label: 'Directive 2008/9/CE, art. 10, 15, 16 et 17', url: DIRECTIVE_2008_9_URL },
      { label: 'CGI, annexe II, art. 242-0 R (demandes adressées à la France, mêmes règles)', url: tR.text?.url ?? '' },
      { label: 'CGI, annexe II, art. 242-0 T (demandes adressées à la France, mêmes règles)', url: tT.text?.url ?? '' },
      { label: 'CGI, annexe II, art. 242-0 U (demandes adressées à la France, mêmes règles)', url: tU.text?.url ?? '' },
    ],
  }
}

/** A member state whose VAT a French company claims back on `asOf` for a purchase of `nature`: any of the law of VAT other than France (isVatMemberState; Directive 2008/9/CE applies to Northern Ireland for goods). */
export const isForeignVatCountry = (country: string | null | undefined, asOf: string, nature: OperationNature): boolean => isOssCountry(country, asOf, nature)

/** The other member states on `asOf` for an operation of `nature` (isVatMemberState), by ISO code, for a form; none for a day that is not one or that @kledg/law holds no version of TUE art. 52 for. A form that does not know the nature yet asks for GOODS, the wider list (natureOfLines), and the server checks the lines. */
export function foreignVatCountriesOn(asOf: string, nature: OperationNature): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || !textInForce(Tue_52, asOf)) return []
  return vatMemberStatesOn(asOf, nature).filter((country) => country !== 'FR')
}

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
  sources: TextSource[]
}

/**
 * The claims of a calendar year, one per state of refund (euVatRefundClaimOn
 * with the VAT of that state); null on a year the law holds no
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
  const year0 = euVatRefundClaimOn({ asOf, periodStart, vatCents: 0 })
  if (!year0) return null
  const countries = [...byCountry.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([country, list]) => {
      const vatCents = list.reduce((t, i) => t + (i.creditNote ? -1 : 1) * i.vatCents, 0)
      const law = euVatRefundClaimOn({ asOf, periodStart, vatCents: Math.max(vatCents, 0) })
      return {
        country,
        vatCents,
        minimumCents: law ? law.minimumCents : year0.minimumCents,
        minimumReached: law ? law.minimumReached : false,
        invoices: list.map((i) => {
          const copy = euVatRefundClaimOn({ asOf, periodStart, vatCents: Math.max(vatCents, 0), invoiceBaseCents: i.baseCents, fuel: i.fuel ?? false })
          return { ...i, copyRequired: copy ? copy.copyRequired : null }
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
  const law = euVatRefundClaimOn({ asOf: `${year}-12-31`, periodStart: `${year}-01-01`, vatCents: input.vatCents, invoiceBaseCents: input.baseCents, fuel: input.fuel ?? false })
  const booked = `TVA de ${input.country} (${formatCentsFr(input.vatCents)}) : elle ne se déduit pas sur la déclaration française. Kledg la comptabilise au compte ${FOREIGN_VAT_ACCOUNT.root} « ${FOREIGN_VAT_ACCOUNT.label} », à demander à cet État.`
  if (!law) return `${booked} Kledg ne connaît pas les règles de la demande de remboursement en ${year}.`
  if (!law.canClaim) return `${booked} Une société qui n’est pas établie en France ne la demande pas sur le portail français (${law.sources.map((s) => s.label).join(', ')}).`
  const copy = law.copyRequired ? ' Joignez la copie de la facture à la demande, vu sa base.' : ''
  return `${booked} Demande de remboursement sur le portail de l’espace professionnel d’impots.gouv.fr au plus tard le ${formatIsoDateFr(law.lastDay)}, au moins ${formatCentsFr(law.minimumCents)} de TVA pour une demande annuelle (${law.sources.map((s) => s.label).join(', ')}).${copy}`
}
