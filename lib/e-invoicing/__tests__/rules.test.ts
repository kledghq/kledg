/**
 * Pure rules of the e-invoicing reform: category, reference year and
 * calendar (eInvoicingCategory, Loi_2022_1157_26.exerciceDeReference and
 * Decret_2022_1299_3.datesDApplication, Loi_2022_1157_26.calendrierDeLaReforme of @kledg/law, through law-missing.ts), channel of a
 * sale, e-reporting periods (CGI ann. II art. 242 nonies O and P), the
 * aggregation of the e-reporting data, the receipts of services (290 A),
 * the statuses and the readiness checks, the deadlines.
 */

import { describe, expect, it } from 'vitest'
import { billingFrameworkCode, eInvoiceDataOn, eInvoiceFormats, eInvoicingCalendar, eInvoicingCategory, eReportingSchedule, lifecycleStatuses, LIFECYCLE_STATUSES, referenceFiscalYear, reformMentions, transactionCategories } from '../law-missing'
import { customerKind, invoiceChannel } from '../scope'
import { buildEReport, eReportCsv, periodOf, periodsBetween, reportingRegime, type ReportableInvoice } from '../e-reporting'
import { derivedReceipts, statusRefusal } from '../lifecycle'
import { pickReferenceYear, readiness, type ReadinessFacts } from '../readiness'
import { parseEInvoicingSettings } from '../settings'
import { computeDeadlines, type DeadlineInput } from '@/lib/deadlines/engine'
import { DEFAULT_DEADLINE_SETTINGS } from '@/lib/deadlines/settings'

const M = 100_000_000 // 1 M€ in cents

describe('category and calendar', () => {
  it('classes a company by headcount and turnover or balance sheet (eInvoicingCategory), an unknown headcount as exceeding', () => {
    const asOf = '2024-12-31'
    expect(eInvoicingCategory({ employees: 3, revenueCents: 1 * M, totalAssetsCents: 5 * M }, asOf).category).toBe('micro')
    expect(eInvoicingCategory({ employees: 3, revenueCents: 3 * M, totalAssetsCents: 3 * M }, asOf).category).toBe('pme')
    expect(eInvoicingCategory({ employees: 300, revenueCents: 3 * M, totalAssetsCents: 3 * M }, asOf).category).toBe('eti')
    expect(eInvoicingCategory({ employees: 6000, revenueCents: 3 * M, totalAssetsCents: 3 * M }, asOf).category).toBe('ge')
    expect(eInvoicingCategory({ employees: 200, revenueCents: 60 * M, totalAssetsCents: 44 * M }, asOf).category).toBe('eti')
    expect(eInvoicingCategory({ employees: 3, revenueCents: 1 * M, totalAssetsCents: 5 * M }, asOf).sources.map((s) => s.label)).toContain('Décret n° 2008-1354 du 18 décembre 2008, art. 3')
    // Kledg's prudent reading, not the text's
    expect(eInvoicingCategory({ employees: null, revenueCents: 0, totalAssetsCents: 0 }, asOf).category).toBe('ge')
  })

  it('takes the last fiscal year closed before 1 January 2025, else the first closed from it (eInvoicingReferenceFiscalYear)', () => {
    expect(referenceFiscalYear({ asOf: '2026-12-14', closingDates: ['2023-12-31', '2024-12-31', '2025-12-31'] })).toMatchObject({ assessedOn: '2025-01-01', referenceClosing: '2024-12-31' })
    expect(referenceFiscalYear({ asOf: '2026-12-14', closingDates: ['2025-06-30', '2026-06-30'] }).referenceClosing).toBe('2025-06-30')
    expect(referenceFiscalYear({ asOf: '2026-12-14', closingDates: [] }).referenceClosing).toBeNull()
    const years = [{ id: 'a', endDate: new Date('2024-12-31T00:00:00Z') }, { id: 'b', endDate: new Date('2025-12-31T00:00:00Z') }, { id: 'c', endDate: new Date('2026-12-31T00:00:00Z') }]
    expect(pickReferenceYear(years, '2026-12-14')?.id).toBe('a')
    expect(pickReferenceYear(years.slice(1), '2026-12-14')?.id).toBe('b')
    expect(pickReferenceYear(years.slice(2), '2026-12-14')).toBeNull()
  })

  it('gives reception to all on 1 September 2026, issuance to GE and ETI then, to PME and micro a year later', () => {
    const asOf = '2026-12-14'
    expect(eInvoicingCalendar({ asOf, category: 'micro' })).toMatchObject({ receptionFrom: '2026-09-01', issuanceFrom: '2027-09-01', eReportingFrom: '2027-09-01', receptionApplies: true, issuanceApplies: false, eReportingApplies: false })
    expect(eInvoicingCalendar({ asOf, category: 'micro' }).sources.map((s) => s.label)).toContain('Loi n° 2022-1157 du 16 août 2022, art. 26, III')
    expect(eInvoicingCalendar({ asOf, category: 'eti' }).issuanceFrom).toBe('2026-09-01')
    expect(eInvoicingCalendar({ asOf, category: 'ge' }).eReportingFrom).toBe('2026-09-01')
    expect(eInvoicingCalendar({ asOf, category: 'pme', singleTaxableMember: true }).issuanceFrom).toBe('2026-09-01')
    expect(eInvoicingCalendar({ asOf, category: 'pme' }).sources.map((s) => s.label)).toContain('Décret n° 2022-1299 du 7 octobre 2022, art. 3')
    // No version of art. 3 held before décret n° 2024-266
    expect(() => eInvoicingCalendar({ asOf: '2020-01-01', category: 'pme' })).toThrow(RangeError)
  })

  it('lists the mentions of the reform due by the facts of the invoice, the cadre de facturation and the mandatory statuses', () => {
    const all = reformMentions({ issueDate: '2027-09-15', category: 'micro', goods: true, services: true, deliveryAddressDiffers: true, debitsOption: true })
    expect(all?.mentions.map((m) => m.paragraph)).toEqual(['1°', '7° bis', '8° bis', '11° bis'])
    expect(all?.mentions.map((m) => m.businessTerms)).toEqual(['BT-47 (schéma 0002)', 'BG-15 (BT-75 à BT-80)', 'BT-23 (cadre de facturation B1, S1 ou M1)', 'BT-8 et note BT-22'])
    expect(all).toMatchObject({ required: true, issuanceFrom: '2027-09-01', operationCategory: 'both' })
    // A SASU selling services, delivered nowhere, VAT on receipts: SIREN and nature of the operations only, not due before its date
    const simple = reformMentions({ issueDate: '2026-12-14', category: 'micro', goods: false, services: true })
    expect(simple).toMatchObject({ required: false, operationCategory: 'services' })
    expect(simple?.mentions.map((m) => m.id)).toEqual(['customerSiren', 'operationCategory'])
    expect(reformMentions({ issueDate: '2020-01-01', category: 'micro', goods: false, services: true })).toBeNull()
    const issueDate = '2027-09-15'
    expect(billingFrameworkCode({ issueDate, goods: true, services: false, deposit: false })).toBe('B1')
    expect(billingFrameworkCode({ issueDate, goods: false, services: true, deposit: true })).toBe('S4')
    expect(billingFrameworkCode({ issueDate, goods: true, services: true, deposit: false })).toBe('M1')
    expect(billingFrameworkCode({ issueDate, goods: false, services: false, deposit: false })).toBe('S1')
    // Before CGI ann. IV art. 41 septies D: the same reading
    expect(billingFrameworkCode({ issueDate: '2021-03-01', goods: true, services: true, deposit: false })).toBe('M1')
    // 41 septies G: encaissée only for services whose VAT is due on receipt (CGI art. 290 A)
    const mandatory = (cashBasisServices: boolean) => lifecycleStatuses({ asOf: '2027-09-15', cashBasisServices }).statuses.filter((s) => s.mandatory).map((s) => s.status)
    expect(mandatory(true)).toEqual(['deposee', 'refusee', 'encaissee', 'rejetee'])
    expect(mandatory(false)).toEqual(['deposee', 'refusee', 'rejetee'])
    expect(lifecycleStatuses({ asOf: '2022-01-01', cashBasisServices: true }).statuses.some((s) => s.mandatory)).toBe(false)
    expect(lifecycleStatuses({ asOf: '2027-09-15', cashBasisServices: true }).statuses.find((s) => s.status === 'refusee')).toMatchObject({ code: 210, setBy: 'buyer' })
    expect(LIFECYCLE_STATUSES).toHaveLength(14)
  })

  it('lists the formats of 41 septies C on the day with those Kledg writes, and the data of 41 septies D', () => {
    expect(eInvoiceFormats({ asOf: '2026-01-15' }).formats.map((f) => [f.id, f.writtenByKledg])).toEqual([
      ['cii', true],
      ['ubl', true],
      ['mixed-cii16b-pdfa3', true],
    ])
    expect(eInvoiceFormats({ asOf: '2027-09-15' }).formats.map((f) => [f.id, f.writtenByKledg])).toEqual([
      ['cii-en16931', true],
      ['cii-extended-ctc-fr', false],
      ['ubl-en16931', true],
      ['ubl-extended-ctc-fr', false],
      ['mixed-cii-pdfa3', true],
    ])
    expect(eInvoiceFormats({ asOf: '2020-01-01' }).formats).toEqual([])
    const data = eInvoiceDataOn('2026-12-14')
    expect(data).toMatchObject({ baseDataFrom: '2026-09-01', additionalDataFrom: '2027-09-01' })
    expect(data?.base.map((d) => d.id)).toEqual(expect.arrayContaining(['sellerSiren', 'buyerSiren', 'operationCategory', 'debitsOption']))
    expect(data?.additional.map((d) => d.id)).toContain('deliveryAddress')
  })
})

describe('channel of a sale', () => {
  it('e-invoices a French business, reports a consumer or a foreign customer, leaves out an exempt consumer sale', () => {
    expect(customerKind({ siren: '930000104', vatNumber: null, country: 'FR' })).toBe('domestic-business')
    expect(customerKind({ siren: null, vatNumber: 'FR91930000104', country: null })).toBe('domestic-business')
    expect(customerKind({ siren: null, vatNumber: 'DE123456789', country: 'DE' })).toBe('foreign-business')
    expect(customerKind({ siren: null, vatNumber: null, country: 'FR' })).toBe('consumer')
    expect(customerKind({ siren: null, vatNumber: null, country: 'BE' })).toBe('foreign-consumer')
    expect(invoiceChannel({ customer: { siren: '930000104', vatNumber: null, country: 'FR' }, allLinesExempt: true })).toBe('e-invoice')
    expect(invoiceChannel({ customer: { siren: null, vatNumber: null, country: 'FR' }, allLinesExempt: false })).toBe('e-reporting')
    expect(invoiceChannel({ customer: { siren: null, vatNumber: null, country: 'FR' }, allLinesExempt: true })).toBe('none')
  })
})

describe('e-reporting periods', () => {
  it('cuts decades, months and bimesters, with the transmission days of 41 septies M and P', () => {
    // Réel normal mensuel: decades within the ten days after the period
    expect(periodOf('2027-02-25', 'normal-monthly', 'transactions')).toEqual({ start: '2027-02-21', end: '2027-02-28', earliest: '2027-03-01', dueOn: '2027-03-10', opensLater: false })
    expect(periodOf('2027-02-25', 'normal-monthly', 'payments')).toMatchObject({ start: '2027-02-01', end: '2027-02-28', dueOn: '2027-03-10' })
    // Régime simplifié: between the 25th and the 30th of the next month, February's last day for January
    expect(periodOf('2028-02-05', 'simplified', 'transactions')).toEqual({ start: '2028-02-01', end: '2028-02-29', earliest: '2028-03-25', dueOn: '2028-03-30', opensLater: true })
    expect(periodOf('2027-01-15', 'simplified', 'transactions')).toMatchObject({ earliest: '2027-02-25', dueOn: '2027-02-28' })
    // Franchise: calendar bimesters
    expect(periodOf('2027-04-15', 'franchise', 'payments')).toMatchObject({ start: '2027-03-01', end: '2027-04-30', earliest: '2027-05-25', dueOn: '2027-05-30' })
    expect(periodsBetween('2027-09-05', '2027-10-02', 'normal-monthly', 'transactions').map((p) => p.start)).toEqual(['2027-09-01', '2027-09-11', '2027-09-21', '2027-10-01'])
  })

  it('derives the regime from the VAT regime and the CA3 frequency', () => {
    expect(reportingRegime({ vatRegime: 'normal', quarterlyCa3: false })).toBe('normal-monthly')
    expect(reportingRegime({ vatRegime: 'normal', quarterlyCa3: true })).toBe('normal-quarterly')
    expect(reportingRegime({ vatRegime: 'simplified', quarterlyCa3: false })).toBe('simplified')
    expect(reportingRegime({ vatRegime: 'franchise', quarterlyCa3: false })).toBe('franchise')
    const asOf = '2027-09-01'
    expect(eReportingSchedule({ asOf, regime: 'franchise' })).toMatchObject({ transactions: 'bimester', payments: 'bimester' })
    expect(eReportingSchedule({ asOf, regime: 'normal-monthly' })).toMatchObject({ transactions: 'decade', payments: 'month' })
    expect(eReportingSchedule({ asOf, regime: 'normal-quarterly' })).toMatchObject({ transactions: 'month', payments: 'month' })
    expect(eReportingSchedule({ asOf, regime: 'simplified' })).toMatchObject({ transactions: 'month', payments: 'month' })
    // 242 nonies O and P in force from 2026-07-29
    expect(eReportingSchedule({ asOf: '2026-07-28', regime: 'simplified' })).toBeNull()
  })

  it('names the categories of 242 nonies M with their codes, and the option for debits in the data', () => {
    const data = transactionCategories({ asOf: '2027-09-01' })
    expect(data?.categories.map((c) => [c.id, c.code])).toEqual([
      ['goods', 'TLB1'],
      ['services', 'TPS1'],
      ['notLocatedInFrance', 'TNT1'],
      ['margin', 'TMA1'],
    ])
    expect(data?.fields).not.toContain('debitsOption')
    expect(transactionCategories({ asOf: '2027-09-01', debitsOption: true })?.fields).toContain('debitsOption')
  })
})

const invoice = (over: Partial<ReportableInvoice>): ReportableInvoice => ({
  id: 'i',
  number: 'F-1',
  typeCode: '380',
  issueDate: '2027-09-05',
  customer: { name: 'Jeanne Petit', siren: null, vatNumber: null, country: 'FR' },
  lines: [{ nature: 'GOODS', vatRateBp: 2000, totalExclTaxCents: 10_000, vatExemption: null }],
  breakdown: [{ vatRateBp: 2000, baseCents: 10_000, vatCents: 2_000 }],
  totalExclTaxCents: 10_000,
  totalVatCents: 2_000,
  totalInclTaxCents: 12_000,
  payments: [],
  ...over,
})

describe('e-reporting data', () => {
  it('totals the consumer sales of a day by category and rate, a credit note negative, and leaves out exempt and e-invoiced ones', () => {
    const report = buildEReport({
      regime: 'simplified',
      from: '2027-09-01',
      to: '2027-09-30',
      debitsOption: false,
      invoices: [
        invoice({ id: 'a' }),
        invoice({ id: 'b', number: 'F-2' }),
        invoice({ id: 'c', number: 'AV-1', typeCode: '381', totalExclTaxCents: 5_000, totalVatCents: 1_000, totalInclTaxCents: 6_000, lines: [{ nature: 'GOODS', vatRateBp: 2000, totalExclTaxCents: 5_000, vatExemption: null }], breakdown: [{ vatRateBp: 2000, baseCents: 5_000, vatCents: 1_000 }] }),
        invoice({ id: 'd', lines: [{ nature: 'SERVICES', vatRateBp: 0, totalExclTaxCents: 3_000, vatExemption: 'training' }], breakdown: [{ vatRateBp: 0, baseCents: 3_000, vatCents: 0 }] }),
        invoice({ id: 'e', customer: { name: 'Durand', siren: '930000104', vatNumber: null, country: 'FR' } }),
      ],
    })
    expect(report.transactionPeriods).toHaveLength(1)
    expect(report.transactionPeriods[0].transactions).toEqual([{ day: '2027-09-05', category: 'TLB1', vatRateBp: 2000, baseCents: 15_000, vatCents: 3_000, count: 3 }])
    expect(eReportCsv(report).split('\n')[1]).toBe('10.3;2027-09-01;2027-09-30;2027-09-05;;;TLB1;20,00;150,00;30,00;;3')
    expect(report.debitsOption).toBe(false)
    expect(report.categories.map((c) => c.code)).toEqual(['TLB1', 'TPS1', 'TNT1', 'TMA1'])
    expect(() => buildEReport({ regime: 'simplified', from: '2026-07-01', to: '2026-07-28', debitsOption: false, invoices: [] })).toThrow(RangeError)
  })

  it('reports the receipts of services by day and rate, none with the option for debits', () => {
    const services = invoice({
      lines: [{ nature: 'SERVICES', vatRateBp: 2000, totalExclTaxCents: 10_000, vatExemption: null }],
      payments: [{ paidOn: '2027-09-20', amountCents: 6_000 }],
      customer: { name: 'Durand', siren: '930000104', vatNumber: null, country: 'FR' },
    })
    const report = buildEReport({ regime: 'normal-monthly', from: '2027-09-01', to: '2027-09-30', debitsOption: false, invoices: [services] })
    expect(report.paymentPeriods[0].payments).toEqual([{ day: '2027-09-20', invoiceId: 'i', number: 'F-1', vatRateBp: 2000, amountCents: 6_000 }])
    const debits = buildEReport({ regime: 'normal-monthly', from: '2027-09-01', to: '2027-09-30', debitsOption: true, invoices: [services] })
    expect(debits.paymentPeriods).toEqual([])
    expect(debits.debitsOption).toBe(true)
  })
})

describe('receipts and statuses', () => {
  it('splits a payment over the services at each rate and the goods', () => {
    const receipts = derivedReceipts({
      payments: [{ paidOn: '2027-09-20', amountCents: 10_000 }],
      lines: [
        { nature: 'SERVICES', vatRateBp: 2000, totalExclTaxCents: 10_000 },
        { nature: 'GOODS', vatRateBp: 2000, totalExclTaxCents: 10_000 },
      ],
      breakdown: [{ vatRateBp: 2000, baseCents: 20_000, vatCents: 4_000 }],
      totalInclTaxCents: 24_000,
      debitsOption: false,
    })
    expect(receipts).toEqual([{ paidOn: '2027-09-20', byRate: [{ vatRateBp: 2000, amountCents: 5_000 }], amountCents: 5_000 }])
    expect(derivedReceipts({ payments: [{ paidOn: '2027-09-20', amountCents: 100 }], lines: [{ nature: 'GOODS', vatRateBp: 2000, totalExclTaxCents: 100 }], breakdown: [{ vatRateBp: 2000, baseCents: 100, vatCents: 20 }], totalInclTaxCents: 120, debitsOption: false })).toEqual([])
  })

  it('asks a reason for a refusal and an amount for a receipt, and keeps the seller’s statuses off a purchase', () => {
    expect(statusRefusal({ direction: 'SALE', status: 'refusee', reason: null, amountCents: null })).toMatch(/motif/)
    expect(statusRefusal({ direction: 'SALE', status: 'encaissee', reason: null, amountCents: null })).toMatch(/montant/)
    expect(statusRefusal({ direction: 'SALE', status: 'deposee', reason: null, amountCents: 100 })).toMatch(/Encaissée/)
    expect(statusRefusal({ direction: 'PURCHASE', status: 'encaissee', reason: null, amountCents: 100 })).toMatch(/fournisseur/)
    expect(statusRefusal({ direction: 'PURCHASE', status: 'approuvee', reason: null, amountCents: null })).toBeNull()
  })
})

describe('readiness', () => {
  const facts = (over: Partial<ReadinessFacts> = {}): ReadinessFacts => ({
    today: '2026-10-01',
    figures: { employees: 2, revenueCents: 30_000_000, totalAssetsCents: 20_000_000 },
    referenceYear: { start: '2025-01-01', end: '2025-12-31' },
    chosenCategory: null,
    singleTaxableMember: false,
    franchise: false,
    debitsOption: false,
    company: { siren: '930000120', vatNumber: 'FR42930000120', hasAddress: true, identityMissing: [] },
    domesticCustomersWithoutSiren: 0,
    zeroRateLinesWithoutReason: 0,
    hasConsumerOrForeignSales: true,
    hasServiceSales: true,
    platformName: 'X',
    ...over,
  })

  it('puts reception in force and issuance later for a micro company, everything ready', () => {
    const r = readiness(facts())
    expect(r.category).toBe('micro')
    expect(r.obligations.map((o) => [o.id, o.from, o.inForce, o.applies])).toEqual([
      ['reception', '2026-09-01', true, true],
      ['issuance', '2027-09-01', false, true],
      ['e-reporting-transactions', '2027-09-01', false, true],
      ['e-reporting-payments', '2027-09-01', false, true],
    ])
    expect(r.checks.every((c) => c.ok)).toBe(true)
  })

  it('drops the payment data with the option for debits, flags what is missing, and defaults to PME without a reference year', () => {
    const r = readiness(facts({ debitsOption: true, figures: null, referenceYear: null, domesticCustomersWithoutSiren: 2, platformName: null }))
    expect(r.category).toBe('pme')
    expect(r.categorySource).toBe('default')
    expect(r.obligations.find((o) => o.id === 'e-reporting-payments')?.applies).toBe(false)
    expect(r.checks.filter((c) => !c.ok).map((c) => c.id)).toEqual(['customer-siren', 'category', 'platform'])
  })

  it('reads stored settings, defaults on anything unreadable', () => {
    expect(parseEInvoicingSettings({ headcount: 4, category: 'eti', platformName: '' })).toEqual({ headcount: 4, category: 'eti', singleTaxableMember: false, platformName: null })
    expect(parseEInvoicingSettings({ headcount: -1 })).toEqual({ headcount: null, category: null, singleTaxableMember: false, platformName: null })
  })
})

describe('deadlines', () => {
  it('dates the reform and each e-reporting period from the start of the obligation', () => {
    const input: DeadlineInput = {
      company: { legalType: 'SAS', vatRegime: null, isVatExempt: true, corporateTaxRegime: null, foundationDate: null, regimeHistory: [] },
      fiscalYears: [],
      settings: DEFAULT_DEADLINE_SETTINGS,
      eInvoicing: { receptionFrom: '2026-09-01', issuanceFrom: '2027-09-01', eReportingFrom: '2027-09-01', regime: 'simplified', transactions: true, payments: false },
      from: '2027-08-01',
      to: '2027-11-30',
    }
    const deadlines = computeDeadlines(input).filter((d) => d.category === 'facturation')
    expect(deadlines.map((d) => [d.ruleId, d.legalDate])).toEqual([
      ['facturation-emission', '2027-09-01'],
      ['facturation-e-reporting', '2027-10-30'],
      ['facturation-e-reporting', '2027-11-30'],
    ])
  })
})
