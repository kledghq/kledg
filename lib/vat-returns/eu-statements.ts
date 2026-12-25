/**
 * The états récapitulatifs of operations with other member states (CGI art.
 * 289 B; CGI ann. III art. 96 K and 96 N), on plain values: the statement of
 * intra-EU supplies of goods (former fiscal part of the DEB) and the
 * déclaration européenne de services (DES), per month, with the customer's
 * VAT number and the amount, as the customs online service asks them. Kledg
 * lists them from the sales invoices; filing them is the user's act.
 *
 * - Which invoices: sales invoices not taxed through the one-stop shop
 *   (vatCountry null), to a customer of another member state (its VAT number
 *   or, without one, its address), lines at 0 % that are not an exempt
 *   supply (vat-exemptions.ts).
 * - Goods: an exempt intra-EU supply (CGI art. 262 ter, I) needs the
 *   customer's VAT number; a goods line at 0 % to a customer without one is
 *   listed apart, to check.
 * - Services: the customer owes the VAT in its member state
 *   (euCustomerOwesServiceVat, lib/invoices/reverse-charge.ts: CGI art.
 *   259-0 and 259, 1°).
 * - Month: CGI art. 289 B (`etatRecapitulatif` of @kledg/law) declares the amount for
 *   the month the VAT became chargeable in the other member state, and an
 *   adjustment (a credit note, 381) for the month it was notified (its issue
 *   date). Chargeable: goods on the 15th of the month after the delivery, or
 *   on the invoice when it comes first (Directive 2006/112/CE art. 69, the
 *   rule France applies to its acquisitions, CGI art. 269, 2, d); services
 *   when performed (Directive art. 63 and 196, CGI art. 269, 2, b bis for
 *   reverse-charged services), the delivery date of the invoice, else its
 *   issue date.
 * - Due date, paper filing and the six years the goods documents are kept
 *   come from CGI art. 289 B and ann. III art. 96 K and 96 N; the fines of a
 *   statement filed late or with omissions from CGI art. 1788 A (1 and
 *   2).
 */

import * as Cgi289B from '@kledg/law/Cgi_289_b'
import * as Cgian396K from '@kledg/law/Cgian3_96_k'
import * as Cgian396N from '@kledg/law/Cgian3_96_n'
import * as Cgi1788A from '@kledg/law/Cgi_1788_a'
import { UNIT, cents, date, isoDate, money, optional, textInForce } from '@kledg/law/valeurs'
import { isVatExemption } from '@/lib/invoices/vat-exemptions'
import { euCustomerOwesServiceVat, selfAssessedVatDueDay } from '@/lib/invoices/reverse-charge'
import { supplierInOtherMemberState } from '@/lib/invoices/self-assessed-accounts'

/** An article and its page on Légifrance. */
export interface LawSource {
  label: string
  url: string
}

/**
 * An operation as CGI art. 289 B, I sorts it: an exempt intra-EU supply of
 * goods (art. 262 ter, I), goods under call-off stock (art. 256, III bis), a
 * service whose customer owes the VAT in another member state (Directive
 * 2006/112/CE art. 196), any other.
 */
export type EuStatementOperation = 'intraEuSupply' | 'callOffStock' | 'serviceTaxedAtCustomer' | 'other'

export interface EuStatementInvoice {
  id: string
  number: string | null
  issueDate: string
  /** Day the goods were delivered or the service performed, null when the issue date. */
  deliveryDate: string | null
  /** 381: a credit note, an adjustment of the month it is issued. */
  typeCode: string
  customer: { name: string; vatNumber: string | null; country: string | null }
  /** Taxed in another member state through the one-stop shop: not on these statements. */
  vatCountry: string | null
  lines: Array<{ nature: 'GOODS' | 'SERVICES'; vatRateBp: number; vatExemption: string | null; baseCents: number }>
}

export interface EuStatementCompany {
  /** The company holds a VAT number (Company.vatNumber). */
  vatIdentified: boolean
  /** Under the franchise en base (CGI art. 293 B). */
  franchise293B: boolean
}

export interface EuStatementCustomer {
  /** The customer's VAT number, as the statement asks it (no spaces, upper case). */
  vatNumber: string
  name: string
  amountCents: number
  invoices: string[]
}

export type EuStatementKind = 'goods' | 'services'

export interface EuMonthStatement {
  statement: EuStatementKind
  /** "2026-03": the month declared. */
  month: string
  /** Last day to file it (tenth working day of the next month), null when the law gives none. */
  dueDate: string | null
  paperAllowed: boolean
  /** Goods: keep the documents until this day (CGI art. 289 B, IV, B). */
  keepDocumentsUntil: string | null
  customers: EuStatementCustomer[]
  totalCents: number
  sources: LawSource[]
}

/** An invoice line to an EU customer Kledg cannot place on a statement. */
export interface EuStatementIssue {
  invoiceId: string
  number: string | null
  customer: string
  reason: 'goods-without-vat-number' | 'no-rule'
}

const normalizeVat = (vat: string) => vat.replace(/[\s.-]/g, '').toUpperCase()

/** The operation of art. 289 B a line is, null when it goes on no statement; 'missing-vat' for goods at 0 % to a customer without a VAT number. */
function operationOf(invoice: EuStatementInvoice, line: EuStatementInvoice['lines'][number], day: string): EuStatementOperation | 'missing-vat' | 'no-rule' | null {
  if (invoice.vatCountry !== null || line.vatRateBp !== 0 || isVatExemption(line.vatExemption)) return null
  if (!supplierInOtherMemberState(invoice.customer)) return null
  if (line.nature === 'GOODS') return invoice.customer.vatNumber?.trim() ? 'intraEuSupply' : 'missing-vat'
  const owes = euCustomerOwesServiceVat(invoice.customer, day)
  if (owes === null) return 'no-rule'
  return owes ? 'serviceTaxedAtCustomer' : null
}

/** The day the VAT became chargeable in the other member state (see the header), null when the law holds no rule for it. */
function chargeableDay(operation: EuStatementOperation, invoice: EuStatementInvoice): string | null {
  const supplyDay = invoice.deliveryDate ?? invoice.issueDate
  if (operation === 'intraEuSupply') return selfAssessedVatDueDay({ kind: 'INTRA_EU_ACQUISITION', invoiceDay: invoice.issueDate, supplyDay })
  return selfAssessedVatDueDay({ kind: 'FOREIGN_SERVICES', invoiceDay: invoice.issueDate, supplyDay })
}

const O = Cgi289B.Operation
const OPERATIONS = { intraEuSupply: O.LivraisonIntracommunautaireExoneree, callOffStock: O.BiensSousContratDeDepot, serviceTaxedAtCustomer: O.PrestationTaxeeChezLePreneur, other: O.AutreOperation }

/**
 * The état récapitulatif of an operation (CGI art. 289 B): the statement, the
 * month declared, its deadline and the articles; null before 2022.
 */
function statementOf(input: { asOf: string; operation: EuStatementOperation; vatIdentified: boolean; franchise293B: boolean; monthDay: string; adjustment: boolean }) {
  const asOf = date(input.asOf)
  const text = textInForce(Cgi289B, asOf)
  if (!text) return null
  const r = Cgi289B.etatRecapitulatif({
    dateAppreciationIn: asOf,
    operationIn: OPERATIONS[input.operation](UNIT),
    identifieIn: input.vatIdentified,
    franchise293BIn: input.franchise293B,
    franchise293BBisIn: false,
    montantIn: (input.adjustment ? Cgi289B.Montant.Regularisation : Cgi289B.Montant.MontantDeLOperation)(UNIT),
    dateDuMoisDeclareIn: date(input.monthDay),
  })
  const sources: LawSource[] = [{ label: 'CGI, art. 289 B', url: text.text?.url ?? '' }]
  const statement: EuStatementKind | null = r.etatADeposer.tag === 'EtatDesLivraisonsDeBiens' ? 'goods' : r.etatADeposer.tag === 'EtatDesPrestationsDeServices' ? 'services' : null
  // LAW-IN-KLEDG: the deadline of the statement of CGI art. 289 B, CGI ann. III art. 96 K (goods) and 96 N (services), on the month declared.
  let dueDate: string | null = null
  if (statement === 'goods') {
    const k = Cgian396K.delaiDeTransmission({ dateAppreciationIn: r.moisDeclare })
    if (k.applicable) {
      dueDate = isoDate(k.dateLimite)
      sources.push({ label: 'CGI, annexe III, art. 96 K', url: Cgian396K.versions.Cgian396k2022_01_01.url })
    }
  } else if (statement === 'services') {
    const n = Cgian396N.etatDesServices({ dateAppreciationIn: r.moisDeclare, identifieEnFranceIn: true, preneurRedevableDansUnAutreEtatIn: true, franchise293BIn: false })
    if (n.du) {
      dueDate = isoDate(n.dateLimite)
      sources.push({ label: 'CGI, annexe III, art. 96 N', url: Cgian396N.versions.Cgian396n2010_07_15.url })
    }
  }
  const keep = optional(r.conservationJusquAu)
  return { statement, declaredMonth: isoDate(r.moisDeclare), dueDate, paperAllowed: r.papierAdmis, keepDocumentsUntil: keep === null ? null : isoDate(keep), sources }
}

/**
 * The statements of the invoices, one per kind and month declared, each
 * customer once with the total of its invoices; the lines Kledg cannot
 * place apart. Months in order, goods first.
 */
export function euStatementsOf(invoices: readonly EuStatementInvoice[], company: EuStatementCompany): { statements: EuMonthStatement[]; issues: EuStatementIssue[] } {
  const statements = new Map<string, EuMonthStatement>()
  const issues: EuStatementIssue[] = []
  const issue = (invoice: EuStatementInvoice, reason: EuStatementIssue['reason']) => {
    if (!issues.some((i) => i.invoiceId === invoice.id && i.reason === reason)) issues.push({ invoiceId: invoice.id, number: invoice.number, customer: invoice.customer.name, reason })
  }
  for (const invoice of invoices) {
    const adjustment = invoice.typeCode === '381'
    const sign = adjustment ? -1 : 1
    const operationDay = invoice.deliveryDate ?? invoice.issueDate
    const byOperation = new Map<EuStatementOperation, number>()
    for (const line of invoice.lines) {
      const operation = operationOf(invoice, line, operationDay)
      if (operation === null) continue
      if (operation === 'missing-vat' || operation === 'no-rule') {
        issue(invoice, operation === 'missing-vat' ? 'goods-without-vat-number' : 'no-rule')
        continue
      }
      byOperation.set(operation, (byOperation.get(operation) ?? 0) + line.baseCents)
    }
    for (const [operation, baseCents] of byOperation) {
      const monthDay = adjustment ? invoice.issueDate : chargeableDay(operation, invoice)
      if (monthDay === null) {
        issue(invoice, 'no-rule')
        continue
      }
      const law = statementOf({ asOf: operationDay, operation, vatIdentified: company.vatIdentified, franchise293B: company.franchise293B, monthDay, adjustment })
      if (!law) {
        issue(invoice, 'no-rule')
        continue
      }
      if (law.statement === null) continue
      const month = law.declaredMonth.slice(0, 7)
      const key = `${month}|${law.statement}`
      const statement: EuMonthStatement = statements.get(key) ?? { statement: law.statement, month, dueDate: law.dueDate, paperAllowed: law.paperAllowed, keepDocumentsUntil: null, customers: [], totalCents: 0, sources: law.sources }
      // The documents of the month are kept until six years after its last operation
      if (law.keepDocumentsUntil && (statement.keepDocumentsUntil === null || law.keepDocumentsUntil > statement.keepDocumentsUntil)) statement.keepDocumentsUntil = law.keepDocumentsUntil
      const vatNumber = normalizeVat(invoice.customer.vatNumber ?? '')
      let customer = statement.customers.find((c) => c.vatNumber === vatNumber)
      if (!customer) {
        customer = { vatNumber, name: invoice.customer.name, amountCents: 0, invoices: [] }
        statement.customers.push(customer)
      }
      customer.amountCents += sign * baseCents
      if (!customer.invoices.includes(invoice.number ?? 'sans numéro')) customer.invoices.push(invoice.number ?? 'sans numéro')
      statement.totalCents += sign * baseCents
      statements.set(key, statement)
    }
  }
  const sorted = [...statements.values()].sort((a, b) => a.month.localeCompare(b.month) || a.statement.localeCompare(b.statement))
  for (const s of sorted) s.customers.sort((a, b) => a.vatNumber.localeCompare(b.vatNumber))
  return { statements: sorted, issues }
}

export interface EuStatementFines {
  /** Statement not filed in time (CGI art. 1788 A, 1), and after a formal notice left without effect. */
  lateCents: number
  lateAfterNoticeCents: number
  /** Each omission or error (2), and the most the omissions of one statement cost. */
  perOmissionCents: number
  omissionsCapCents: number
  sources: LawSource[]
}

/** Enough omissions to reach any cap of CGI art. 1788 A, 2. */
const MANY_OMISSIONS = 1_000_000

/**
 * The fines of CGI art. 1788 A for the statements of a month whose day is
 * `asOf` (`amende` of @kledg/law); null when the version of that
 * day provides none (from 2030-07-01, its 1, a and 2, a are repealed) or the
 * law holds no version.
 */
export function euStatementFines(asOf: string): EuStatementFines | null {
  const day = date(asOf)
  const text = textInForce(Cgi1788A, day)
  if (!text) return null
  const fine = (manquement: Cgi1788A.Manquement, count: number, formalNoticeIgnored = false) =>
    Cgi1788A.amende({ dateAppreciationIn: day, manquementIn: manquement, miseEnDemeureSansEffetIn: formalNoticeIgnored, nombreDeManquementsIn: BigInt(count), taxeCalculeeIn: money(0), sommeDeductibleIn: money(0), livraisonASoiMemeIn: false, coutsNonGrevesIn: money(0), baseDImpositionIn: money(0) })
  const M = Cgi1788A.Manquement
  const late = fine(M.EtatNonProduit(UNIT), 0)
  const notice = fine(M.EtatNonProduit(UNIT), 0, true)
  const one = fine(M.OmissionDansLesEtats(UNIT), 1)
  const cap = fine(M.OmissionDansLesEtats(UNIT), MANY_OMISSIONS)
  if (!late.prevue || !one.prevue) return null
  return { lateCents: cents(late.amende), lateAfterNoticeCents: cents(notice.amende), perOmissionCents: cents(one.amende), omissionsCapCents: cents(cap.amende), sources: [{ label: 'CGI, art. 1788 A', url: text.text?.url ?? '' }] }
}

/** The months ("2026-03") whose statements the deadline calendar shows, from the statements of the invoices. */
export function euStatementDeadlineFacts(statements: readonly EuMonthStatement[]): Array<{ statement: EuStatementKind; month: string; dueDate: string; customers: number }> {
  return statements.flatMap((s) => (s.dueDate === null ? [] : [{ statement: s.statement, month: s.month, dueDate: s.dueDate, customers: s.customers.length }]))
}
