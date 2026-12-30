import { describe, expect, it } from 'vitest'
import { euStatementDeadlineFacts, euStatementFines, euStatementsOf, type EuStatementInvoice } from '../eu-statements'
import { euTradeChecks } from '../checks'
import { formatCentsFr } from '@/lib/utils/money'

const COMPANY = { vatIdentified: true, franchise293B: false }
const BIG = 300_000_000_000 // 3 000 000 000,00 €, above 2^31 cents

function invoice(overrides: Partial<EuStatementInvoice> & Pick<EuStatementInvoice, 'id'>): EuStatementInvoice {
  return {
    number: overrides.id.toUpperCase(),
    issueDate: '2026-03-05',
    deliveryDate: null,
    typeCode: '380',
    customer: { name: 'Müller GmbH', vatNumber: 'DE123456789', country: 'DE' },
    vatCountry: null,
    lines: [{ nature: 'GOODS', vatRateBp: 0, vatExemption: null, baseCents: 100_000 }],
    ...overrides,
  }
}

describe('euStatementsOf (CGI art. 289 B)', () => {
  it('dates the statement of a company under the franchise of CGI art. 293 B (delaiDeDepot), which may file the services one on paper', () => {
    const service = invoice({ id: 'fr1', customer: { name: 'Janssens BV', vatNumber: 'BE0123456789', country: 'BE' }, lines: [{ nature: 'SERVICES', vatRateBp: 0, vatExemption: null, baseCents: 10_000 }] })
    const { statements } = euStatementsOf([service], { vatIdentified: true, franchise293B: true })
    expect(statements.map((s) => [s.statement, s.month, s.dueDate, s.paperAllowed])).toEqual([['services', '2026-03', '2026-04-13', true]])
    expect(statements[0].sources.map((s) => s.label)).toEqual(['CGI, art. 289 B', 'CGI, annexe III, art. 96 N'])
  })

  it('lists intra-EU supplies of goods per customer and VAT number, for the month the VAT became chargeable in the other state', () => {
    const { statements, issues } = euStatementsOf(
      [
        // Invoiced before the 15th of the month after the delivery: chargeable on the invoice, March
        invoice({ id: 'f1', deliveryDate: '2026-02-20', lines: [{ nature: 'GOODS', vatRateBp: 0, vatExemption: null, baseCents: BIG }] }),
        invoice({ id: 'f2', customer: { name: 'Müller GmbH', vatNumber: 'de 123 456 789', country: 'DE' } }),
        // Delivered in January, invoiced in March: chargeable on 15 February
        invoice({ id: 'f3', deliveryDate: '2026-01-20', customer: { name: 'Rossi Srl', vatNumber: 'IT01234567890', country: 'IT' } }),
      ],
      COMPANY,
    )
    expect(issues).toEqual([])
    expect(statements.map((s) => [s.statement, s.month, s.dueDate])).toEqual([
      ['goods', '2026-02', '2026-03-12'],
      ['goods', '2026-03', '2026-04-13'],
    ])
    const march = statements[1]
    expect(march.customers).toEqual([{ vatNumber: 'DE123456789', name: 'Müller GmbH', amountCents: BIG + 100_000, invoices: ['F1', 'F2'] }])
    expect(march.totalCents).toBe(BIG + 100_000)
    expect(march.keepDocumentsUntil).toBe('2032-03-05')
    expect(march.sources.map((s) => s.label)).toEqual(['CGI, art. 289 B', 'CGI, annexe III, art. 96 K'])
    expect(statements[0].customers[0]).toMatchObject({ vatNumber: 'IT01234567890', amountCents: 100_000 })
  })

  it('lists services whose customer owes the VAT in its member state on the déclaration européenne de services, and credit notes in the month they are issued', () => {
    const { statements } = euStatementsOf(
      [
        invoice({ id: 's1', deliveryDate: '2026-03-31', issueDate: '2026-04-02', customer: { name: 'Janssens BV', vatNumber: 'BE0123456789', country: 'BE' }, lines: [{ nature: 'SERVICES', vatRateBp: 0, vatExemption: null, baseCents: BIG }] }),
        invoice({ id: 'a1', typeCode: '381', issueDate: '2026-04-10', customer: { name: 'Janssens BV', vatNumber: 'BE0123456789', country: 'BE' }, lines: [{ nature: 'SERVICES', vatRateBp: 0, vatExemption: null, baseCents: 20_000 }] }),
      ],
      COMPANY,
    )
    expect(statements.map((s) => [s.statement, s.month, s.totalCents])).toEqual([
      ['services', '2026-03', BIG],
      ['services', '2026-04', -20_000],
    ])
    expect(statements[0].sources.map((s) => s.label)).toEqual(['CGI, art. 289 B', 'CGI, annexe III, art. 96 N'])
    expect(euStatementDeadlineFacts(statements)).toEqual([
      { statement: 'services', month: '2026-03', dueDate: '2026-04-13', customers: 1 },
      { statement: 'services', month: '2026-04', dueDate: '2026-05-15', customers: 1 },
    ])
  })

  it('leaves out French customers, taxed lines, exempt supplies, one-stop shop sales and services to customers without a VAT number; flags goods without one', () => {
    const { statements, issues } = euStatementsOf(
      [
        invoice({ id: 'fr', customer: { name: 'Dupont', vatNumber: 'FR40303265045', country: 'FR' } }),
        invoice({ id: 'taxed', lines: [{ nature: 'GOODS', vatRateBp: 2000, vatExemption: null, baseCents: 100 }] }),
        invoice({ id: 'training', lines: [{ nature: 'SERVICES', vatRateBp: 0, vatExemption: 'training', baseCents: 100 }] }),
        invoice({ id: 'oss', vatCountry: 'DE', customer: { name: 'Herr Schmidt', vatNumber: null, country: 'DE' } }),
        invoice({ id: 'b2c', customer: { name: 'Herr Schmidt', vatNumber: null, country: 'DE' }, lines: [{ nature: 'SERVICES', vatRateBp: 0, vatExemption: null, baseCents: 100 }] }),
        invoice({ id: 'novat', customer: { name: 'García', vatNumber: null, country: 'ES' } }),
        invoice({ id: 'swiss', customer: { name: 'Huber AG', vatNumber: 'CHE123456789', country: 'CH' } }),
      ],
      COMPANY,
    )
    expect(statements).toEqual([])
    expect(issues).toEqual([{ invoiceId: 'novat', number: 'NOVAT', customer: 'García', reason: 'goods-without-vat-number' }])
  })

  it('lists the goods to a customer of Northern Ireland (XI) from 2021-01-01, not its services (Protocol on Ireland and Northern Ireland art. 8 and 13)', () => {
    const customer = { name: 'Belfast Ltd', vatNumber: 'XI123456789', country: 'GB' }
    const { statements } = euStatementsOf(
      [
        invoice({ id: 'g', customer }),
        invoice({ id: 's', customer, lines: [{ nature: 'SERVICES', vatRateBp: 0, vatExemption: null, baseCents: 50_000 }] }),
      ],
      COMPANY,
    )
    expect(statements.map((s) => [s.statement, s.month])).toEqual([['goods', '2026-03']])
    expect(statements[0].customers).toEqual([{ vatNumber: 'XI123456789', name: 'Belfast Ltd', amountCents: 100_000, invoices: ['G'] }])
  })

  it('gives the fines of CGI art. 1788 A, 1 and 2 for a statement filed late or with omissions', () => {
    expect(euStatementFines('2026-03-31')).toMatchObject({ lateCents: 75_000, lateAfterNoticeCents: 150_000, perOmissionCents: 1_500, omissionsCapCents: 150_000 })
  })
})

describe('euTradeChecks', () => {
  const none = { notSelfAssessed: [], foreignVat: [], statements: [], goodsTrade: false, periodEnd: '2026-03-31' }

  it('says nothing without trade with other member states', () => {
    expect(euTradeChecks(none)).toEqual([])
  })

  it('warns of a purchase from a supplier of another member state neither taxed nor self-assessed, with the fine of 5 % of the VAT left off (CGI art. 1788 A, 4)', () => {
    const [check] = euTradeChecks({ ...none, notSelfAssessed: [{ number: 'A-1', supplier: 'Software GmbH', day: '2026-03-10', baseCents: 5 * BIG }] })
    expect(check).toMatchObject({ id: 'reverse-charge-missing', severity: 'warning' })
    // 20 % of 15 000 000 000 € = 3 000 000 000 €, fined 5 %: 150 000 000 €
    expect(check.detail).toContain(`${formatCentsFr(15_000_000_000)} ici pour ${formatCentsFr(BIG)} de TVA`)
    expect(check.detail).toContain('CGI, art. 1788 A')
    expect(check.items).toEqual([`A-1 (Software GmbH) du 10/03/2026\u00a0: ${formatCentsFr(5 * BIG)} hors taxe`])
  })

  it('sends the VAT paid in another member state to a refund claim by 30 September of the next year (CGI art. 289 D)', () => {
    const [check] = euTradeChecks({ ...none, foreignVat: [{ number: 'H-7', supplier: 'Hotel Adlon', vatCents: BIG }] })
    expect(check).toMatchObject({ id: 'eu-vat-refund', severity: 'warning' })
    expect(check.detail).toContain('au plus tard le 30/09/2027 pour l’année 2026')
    expect(check.detail).toContain('CGI, art. 289 D')
  })

  it('lists the états récapitulatifs of the period with their fines, and the registers of goods moved between member states', () => {
    const { statements } = euStatementsOf([invoice({ id: 'f1' })], COMPANY)
    const checks = euTradeChecks({ ...none, statements, goodsTrade: true })
    expect(checks.map((c) => c.id)).toEqual(['eu-statements', 'eu-registers'])
    expect(checks[0].items).toEqual([`État récapitulatif des livraisons intracommunautaires de biens, mars 2026\u00a0: 1 client, ${formatCentsFr(100_000)}, à déposer au plus tard le 13/04/2026`])
    expect(checks[0].detail).toContain(formatCentsFr(75_000))
    expect(checks[1].items).toHaveLength(5)
    expect(checks[1].detail).toContain('CGI, art. 286 quater')
  })
})
