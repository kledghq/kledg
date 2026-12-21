/**
 * The facts other modules hold about a deadline of the calendar, so the
 * tracker never asks for them twice (lib/declarations/status.ts). Pure:
 * the service loads the rows, this maps them to deadlines.
 *
 * | Deadline | Module | Fact | Locked in the tracker |
 * | --- | --- | --- | --- |
 * | CA3, CA12 (tva-ca3, tva-ca12) | VAT filing record (lib/vat-returns) | filed on the day recorded, paid the same day when an amount is due (CGI art. 1692, CIBS art. L171-2 from 1 January 2027: the VAT is paid with the return) | filed, paid |
 * | Liasse (2065) | Corporate tax filing (lib/corporate-tax) | filed | filed |
 * | IS acompte n | Acomptes paid of the exercice (lib/corporate-tax); not due when the filed return of its reference exercice shows an IS of 3 000 € or less (CGI art. 1668, 1) | paid, amount, not due | paid |
 * | Approval, filing of the accounts | Approval pack (lib/approval) | approved, filed with the greffe | filed |
 * | CFE, CFE acompte | Avis entered (lib/local-taxes) | not due when the avis says zero | nothing |
 * | Payment of the dividends (dividendes-paiement) | Payments recorded (lib/dividends) | paid on the last payment once the whole distribution is paid; the amount withheld of each 2777 | paid |
 * | Change of the beneficial owners (beneficiaires-effectifs) | Declaration recorded (lib/registers) | filed on the day recorded | filed |
 * | Change of the company (modification-societe) | Filing recorded (lib/company-changes) | filed on the day recorded | filed |
 * | Paying up of the cash capital (liberation-capital) | Calls and payments (lib/company-changes) | paid on the last payment once nothing is left unpaid | paid |
 */

import { vatPaymentDay } from '@kledg/law'
import type { Deadline } from '@/lib/deadlines/types'
import type { SourceFacts } from './status'

export interface VatFilingFact {
  filedOn: string
  amountDueCents: number
}

export interface CorporateTaxFact {
  fiscalYearId: string
  filedOn: string | null
  acomptesPaid: Array<{ number: number; paidOn: string; amountCents: number }>
  /** Numbers of the acomptes known not to be due from the filed returns (lib/corporate-tax/acomptes.ts, acomptesNotDue). */
  acomptesNotDue: number[]
}

export interface ApprovalFact {
  fiscalYearId: string
  approvedOn: string | null
  filedOn: string | null
}

export interface LocalTaxFact {
  cfeTotalCents: number | null
  cfeAcompteCents: number | null
}

export interface SourceData {
  /** By period key (2026-09, 2026-T3, 2026). */
  vatFilings: ReadonlyMap<string, VatFilingFact>
  /** By end of the fiscal year (yyyy-mm-dd), for the fiscal years in Kledg. */
  corporateTax: ReadonlyMap<string, CorporateTaxFact>
  /** By end of the fiscal year, for the fiscal years in Kledg (with or without an approval row). */
  approvals: ReadonlyMap<string, ApprovalFact>
  /** By calendar year. */
  localTaxes: ReadonlyMap<number, LocalTaxFact>
  /** By distribution id: the voted total, what was paid and the day of the last payment. */
  dividendDistributions?: ReadonlyMap<string, { totalCents: number; paidCents: number; lastPaidOn: string | null }>
  /** By month (yyyy-mm): the amount withheld that the 2777 declares. */
  dividend2777?: ReadonlyMap<string, number>
  /** By day of the change of the beneficial owners (lib/registers): the day its declaration was filed. */
  beneficialOwnerDeclarations?: ReadonlyMap<string, string>
  /** By change id (lib/company-changes): the day it was filed on the guichet unique. */
  companyChangeFilings?: ReadonlyMap<string, string | null>
  /** By subscription id (lib/company-changes): the day the capital was fully paid up, null while some is unpaid. */
  capitalPaidUp?: ReadonlyMap<string, string | null>
}

const keyOf = (id: string) => id.slice(id.indexOf(':') + 1)

export function sourceFactsOf(deadline: Pick<Deadline, 'id' | 'ruleId'>, data: SourceData): SourceFacts | null {
  const key = keyOf(deadline.id)
  switch (deadline.ruleId) {
    case 'tva-ca3':
    case 'tva-ca12': {
      const filing = data.vatFilings.get(key)
      // The VAT due is paid with the return (vatPaymentDay of @kledg/law: CGI art. 1692, CIBS art. L171-2 from 2027); unknown before the text Kledg holds
      const payment = filing && filing.amountDueCents > 0 ? vatPaymentDay({ asOf: filing.filedOn, filedOn: filing.filedOn }) : null
      return {
        source: 'vat-return',
        filedOn: filing?.filedOn ?? null,
        paidOn: payment?.applicable && payment.payOnFiling ? payment.payOn : null,
        amountCents: filing ? filing.amountDueCents : null,
        locked: ['filedOn', 'paidOn'],
        page: `declarations-tva?periode=${key}`,
        pageLabel: 'Déclarations de TVA',
      }
    }
    case 'liasse': {
      const row = data.corporateTax.get(key)
      if (!row) return null
      return { source: 'corporate-tax', filedOn: row.filedOn, locked: ['filedOn'], page: `impot-societes?exercice=${row.fiscalYearId}`, pageLabel: 'Impôt sur les sociétés' }
    }
    case 'is-acompte': {
      const [end, n] = key.split(':')
      const row = data.corporateTax.get(end)
      if (!row) return null
      const paid = row.acomptesPaid.find((a) => a.number === Number(n))
      // An acompte paid all the same stays paid: it is imputed on the balance or refunded (CGI art. 1668, 2)
      const notDue = !paid && row.acomptesNotDue.includes(Number(n))
      return {
        source: 'corporate-tax',
        paidOn: paid?.paidOn ?? null,
        amountCents: paid?.amountCents ?? (notDue ? 0 : null),
        notDue,
        locked: ['paidOn'],
        page: `impot-societes?exercice=${row.fiscalYearId}`,
        pageLabel: 'Impôt sur les sociétés',
      }
    }
    case 'approbation':
    case 'depot-comptes': {
      const row = data.approvals.get(key)
      if (!row) return null
      return {
        source: 'approval',
        filedOn: deadline.ruleId === 'approbation' ? row.approvedOn : row.filedOn,
        locked: ['filedOn'],
        page: 'approval',
        pageLabel: 'Approbation des comptes',
      }
    }
    case 'cfe':
    case 'cfe-acompte': {
      const row = data.localTaxes.get(Number(key))
      const amount = deadline.ruleId === 'cfe' ? row?.cfeTotalCents : row?.cfeAcompteCents
      if (amount !== 0) return null
      // An avis of zero (exemption, or an acompte the avis does not ask): nothing to pay.
      return { source: 'local-taxes', notDue: true, amountCents: 0, locked: [], page: `impots-locaux?annee=${key}`, pageLabel: 'Impôts locaux' }
    }
    case 'dividendes-paiement': {
      const row = data.dividendDistributions?.get(key)
      if (!row) return null
      const paid = row.paidCents >= row.totalCents ? row.lastPaidOn : null
      return { source: 'dividends', paidOn: paid, amountCents: row.paidCents, locked: ['paidOn'], page: 'dividendes', pageLabel: 'Dividendes' }
    }
    case 'dividendes-2777': {
      const amount = data.dividend2777?.get(key)
      if (amount === undefined) return null
      // The amount to declare comes from the payments; filing and paying the 2777 stay the user's acts, recorded in the tracker
      return { source: 'dividends', amountCents: amount, locked: [], page: 'dividendes', pageLabel: 'Dividendes' }
    }
    case 'beneficiaires-effectifs': {
      if (!data.beneficialOwnerDeclarations) return null
      return { source: 'registers', filedOn: data.beneficialOwnerDeclarations.get(key) ?? null, locked: ['filedOn'], page: 'registres#beneficiaires', pageLabel: 'Registres légaux' }
    }
    case 'modification-societe': {
      if (!data.companyChangeFilings?.has(key)) return null
      return { source: 'company-changes', filedOn: data.companyChangeFilings.get(key) ?? null, locked: ['filedOn'], page: 'modifications', pageLabel: 'Modifications de la société' }
    }
    case 'liberation-capital': {
      if (!data.capitalPaidUp?.has(key)) return null
      return { source: 'company-changes', paidOn: data.capitalPaidUp.get(key) ?? null, locked: ['paidOn'], page: 'modifications#capital', pageLabel: 'Modifications de la société' }
    }
    default:
      return null
  }
}
