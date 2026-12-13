/**
 * Pure rules of GAPS 34, 36 and 37, compared with @kledg/law where it has
 * the rule:
 * - the day the self-assessed VAT of a reverse charged purchase is due once
 *   the delivery date is known (selfAssessedVatDueDay, earlierVatDueDay),
 *   with intraEuVatDueDate (CGI art. 269, 2, d; CIBS art. L214-3), and the
 *   VAT planned apart in an entry of its own (vatDueLines);
 * - a deposit invoice (type 386): no revenue or expense, its VAT due on
 *   receipt for goods since 2023 (CGI art. 269, 2, a; vatDueRule);
 * - the write-off of an unpaid sale (write-off.ts): loss, VAT taken back
 *   under lostReceivableVat (CGI art. 272, 1; CIBS art. L214-14), compared
 *   with vatRecoveryOnUnpaidSale;
 * - the status "passée en perte";
 * - the delivery date (BT-72) and the type 386 read from an e-invoice.
 */

import { describe, expect, it } from 'vitest'
import { intraEuVatDueDate, vatDueRule, vatRecoveryOnUnpaidSale } from '@kledg/law'
import { computeInvoiceTotals } from '../amounts'
import { parseEInvoice } from '../e-invoice/parse-e-invoice'
import { bytes, ciiXml, sampleInvoice, ublXml } from '../e-invoice/__tests__/fixtures'
import { DEPOSIT_INVOICE_TYPE, pendingPurchaseVatWeights, planInvoiceEntry, vatAccountsNeeded, type PlanInput, type PlanLine } from '../posting-plan'
import { earlierVatDueDay, reverseChargeNote, selfAssessedVatDueDay } from '../reverse-charge'
import { invoiceStatus, remainingCents } from '../status'
import { LOSS_ACCOUNTS, planWriteOff, unpaidVatCents, writeOffMention } from '../write-off'

const VAT = { deductible: 'acc-44566', deductibleFixedAssets: 'acc-44562', deductiblePending: 'acc-44588', deductibleFixedAssetsPending: 'acc-44588', collected: 'acc-44571', collectedPending: 'acc-44574', collectedOss: 'acc-44579', selfAssessedDue: 'acc-4452', selfAssessedDomestic: 'acc-44526' }

function input(direction: 'SALE' | 'PURCHASE', lines: Array<Omit<PlanLine, 'totalExclTaxCents'> & { quantity: number; unitPriceCents: number }>, over: Partial<PlanInput> = {}): PlanInput {
  const totals = computeInvoiceTotals(lines.map((l) => ({ quantityThousandths: l.quantity * 1000, unitPriceCents: l.unitPriceCents, vatRateBp: l.vatRateBp })))
  return {
    direction,
    typeCode: '380',
    description: 'Facture F1 Martin',
    lines: lines.map((l, i) => ({ label: l.label, totalExclTaxCents: totals.lineTotalsCents[i], vatRateBp: l.vatRateBp, accountId: l.accountId, nature: l.nature, fixedAsset: l.fixedAsset })),
    breakdown: totals.breakdown,
    totalInclTaxCents: totals.totalInclTaxCents,
    tiers: { accountId: direction === 'SALE' ? 'acc-411' : 'acc-401', auxiliaryAccountNumber: 'C00001', name: 'Martin' },
    vatAccounts: VAT,
    servicesVatOnDebits: false,
    vatExempt: false,
    ...over,
  }
}

const balance = (lines: Array<{ debitCents: number; creditCents: number }>) => lines.reduce((s, l) => s + l.debitCents - l.creditCents, 0)

describe('day the self-assessed VAT is due, from the delivery date (GAPS 35, 36)', () => {
  it.each([
    { supplyDay: '2026-03-20', invoiceDay: '2026-05-02' },
    { supplyDay: '2026-03-20', invoiceDay: '2026-04-10' },
    { supplyDay: '2026-12-10', invoiceDay: '2027-02-01' },
    { supplyDay: '2027-01-31', invoiceDay: '2027-03-03' },
  ])('an intra-Community acquisition: the day of intraEuVatDueDate (%o)', ({ supplyDay, invoiceDay }) => {
    const law = intraEuVatDueDate({ supplyDate: supplyDay, invoiceDate: invoiceDay })
    if (!law.applicable) throw new Error('no rule in force')
    expect(selfAssessedVatDueDay({ kind: 'INTRA_EU_ACQUISITION', invoiceDay, supplyDay })).toBe(law.dueDate)
  })

  it('a foreign service: the day it was performed (CGI art. 269, 2, b bis); nothing for a domestic reverse charge or without a date', () => {
    expect(selfAssessedVatDueDay({ kind: 'FOREIGN_SERVICES', invoiceDay: '2026-05-02', supplyDay: '2026-03-31' })).toBe('2026-03-31')
    expect(vatDueRule({ asOf: '2026-03-31', operation: 'reverse_charged_services' })).toMatchObject({ applicable: true, advancePaymentsDue: true })
    expect(selfAssessedVatDueDay({ kind: 'DOMESTIC', invoiceDay: '2026-05-02', supplyDay: '2026-03-31' })).toBeNull()
    expect(selfAssessedVatDueDay({ kind: 'FOREIGN_SERVICES', invoiceDay: '2026-05-02', supplyDay: null })).toBeNull()
  })

  it('is booked apart only when it falls in an earlier month than the booking day', () => {
    expect(earlierVatDueDay('2026-04-15', '2026-05-02')).toBe('2026-04-15')
    expect(earlierVatDueDay('2025-12-31', '2026-01-01')).toBe('2025-12-31')
    expect(earlierVatDueDay('2026-05-01', '2026-05-31')).toBeNull()
    expect(earlierVatDueDay('2026-06-01', '2026-05-31')).toBeNull()
    expect(earlierVatDueDay(null, '2026-05-31')).toBeNull()
  })

  it('the note gives the day the VAT was due and whether Kledg booked it on that day', () => {
    const base = { kind: 'INTRA_EU_ACQUISITION' as const, rateBp: 2000, totalExclTaxCents: 100_000, day: '2026-05-20', supplyDay: '2026-03-10' }
    expect(reverseChargeNote({ ...base, separateEntry: true })).toMatch(/exigible le 15\/04\/2026 \(livraison du 10\/03\/2026, CGI art\. 269, 2, d\)\. Kledg la comptabilise à cette date, dans une écriture distincte/)
    expect(reverseChargeNote({ ...base, separateEntry: false })).toContain('déclaration rectificative')
    // The delivery puts the VAT in the month of the invoice: nothing apart
    expect(reverseChargeNote({ ...base, supplyDay: '2026-04-25' })).toContain('la date de la facture tombe dans la bonne période')
    const services = reverseChargeNote({ kind: 'FOREIGN_SERVICES', rateBp: 2000, totalExclTaxCents: 100_000, day: '2027-02-03', supplyDay: '2026-12-20', separateEntry: true })
    expect(services).toContain('prestation réalisée le 20/12/2026, CGI art. 269, 2, b bis')
  })
})

describe('self-assessed VAT planned apart (vatDueLines)', () => {
  const goods = { label: 'Machines', quantity: 1, unitPriceCents: 1_000_000, vatRateBp: 0, accountId: 'acc-607', nature: 'GOODS' as const, fixedAsset: false }
  const machine = { label: 'Presse', quantity: 1, unitPriceCents: 500_000, vatRateBp: 0, accountId: 'acc-2154', nature: 'GOODS' as const, fixedAsset: true }

  it('leaves the purchase alone in the invoice entry and books the VAT due and deducted in a balanced set of its own', () => {
    const plan = planInvoiceEntry(input('PURCHASE', [goods, machine], { reverseCharge: { kind: 'INTRA_EU_ACQUISITION', rateBp: 2000, separate: true } }))
    expect(plan.lines.some((l) => l.accountId === 'acc-4452')).toBe(false)
    expect(balance(plan.lines)).toBe(0)
    expect(plan.vatDueLines.map((l) => [l.accountId, l.debitCents, l.creditCents])).toEqual([
      ['acc-44566', 200_000, 0],
      ['acc-44562', 100_000, 0],
      ['acc-4452', 0, 300_000],
    ])
    const together = planInvoiceEntry(input('PURCHASE', [goods, machine], { reverseCharge: { kind: 'INTRA_EU_ACQUISITION', rateBp: 2000 } }))
    expect(together.vatDueLines).toEqual([])
    expect(together.lines.find((l) => l.accountId === 'acc-4452')?.creditCents).toBe(300_000)
  })

  it('puts the part a partly exempt company cannot deduct on the lines of the purchase, in the entry of the VAT', () => {
    const service = { label: 'Conseil', quantity: 1, unitPriceCents: 1_000_000, vatRateBp: 0, accountId: 'acc-6226', nature: 'SERVICES' as const, fixedAsset: false }
    const plan = planInvoiceEntry(input('PURCHASE', [service], { reverseCharge: { kind: 'FOREIGN_SERVICES', rateBp: 2000, separate: true }, deductionPercent: 60 }))
    expect(plan.lines.find((l) => l.accountId === 'acc-6226')?.debitCents).toBe(1_000_000)
    expect(plan.vatDueLines.map((l) => [l.accountId, l.debitCents, l.creditCents])).toEqual([
      ['acc-44566', 120_000, 0],
      ['acc-6226', 80_000, 0],
      ['acc-4452', 0, 200_000],
    ])
    expect(balance(plan.vatDueLines)).toBe(0)
  })

  it('stays balanced above 2^31 cents', () => {
    const big = { ...goods, unitPriceCents: 3_000_000_000 }
    const plan = planInvoiceEntry(input('PURCHASE', [big], { reverseCharge: { kind: 'INTRA_EU_ACQUISITION', rateBp: 2000, separate: true } }))
    expect(plan.vatDueLines.find((l) => l.accountId === 'acc-4452')?.creditCents).toBe(600_000_000)
    expect(balance(plan.vatDueLines)).toBe(0)
  })
})

describe('deposit invoice (type 386, GAPS 34)', () => {
  it('the law: the VAT of goods is due on a deposit received since 2023-01-01, not before', () => {
    expect(vatDueRule({ asOf: '2023-01-01', operation: 'goods' })).toMatchObject({ applicable: true, advancePaymentsDue: true })
    expect(vatDueRule({ asOf: '2022-12-31', operation: 'goods' })).toMatchObject({ applicable: true, advancePaymentsDue: false })
    expect(vatDueRule({ asOf: '2027-01-01', operation: 'goods' })).toMatchObject({ applicable: true, advancePaymentsDue: true })
  })

  const goods = { label: 'Acompte 30 % sur commande', quantity: 1, unitPriceCents: 300_000, vatRateBp: 2000, accountId: 'acc-4191', nature: 'GOODS' as const, fixedAsset: false }

  it('a sale: the VAT of goods waits on 44574 and moves with the payment', () => {
    const plan = planInvoiceEntry(input('SALE', [goods], { typeCode: DEPOSIT_INVOICE_TYPE }))
    expect(plan.lines.map((l) => [l.accountId, l.debitCents, l.creditCents])).toEqual([
      ['acc-411', 360_000, 0],
      ['acc-4191', 0, 300_000],
      ['acc-44574', 0, 60_000],
    ])
    expect(plan.pendingVatCents).toBe(60_000)
    // The same goods on an invoice: due at once
    const invoice = planInvoiceEntry(input('SALE', [goods]))
    expect(invoice.lines.find((l) => l.vat)?.accountId).toBe('acc-44571')
    expect(vatAccountsNeeded({ ...input('SALE', [goods]), typeCode: DEPOSIT_INVOICE_TYPE })).toEqual(['collectedPending'])
  })

  it('a purchase: the VAT of goods is deductible once paid (44588), a fixed asset included', () => {
    const plan = planInvoiceEntry(input('PURCHASE', [{ ...goods, accountId: 'acc-4091' }, { ...goods, label: 'Acompte machine', accountId: 'acc-238', fixedAsset: true }], { typeCode: DEPOSIT_INVOICE_TYPE }))
    expect(plan.lines.filter((l) => l.vat).map((l) => l.vat)).toEqual(['deductiblePending', 'deductibleFixedAssetsPending'])
    expect(plan.pendingVatCents).toBe(120_000)
    expect(plan.pendingFixedAssetsVatCents).toBe(60_000)
    expect(pendingPurchaseVatWeights(plan.lines.length ? [{ totalExclTaxCents: 300_000, vatRateBp: 2000, nature: 'GOODS', fixedAsset: true }] : [], true)).toEqual({ fixedAssets: 60_000, other: 0 })
    expect(pendingPurchaseVatWeights([{ totalExclTaxCents: 300_000, vatRateBp: 2000, nature: 'GOODS', fixedAsset: true }])).toEqual({ fixedAssets: 0, other: 0 })
  })

  it('refuses a deposit invoice taxed in another member state (one-stop shop)', () => {
    expect(() => planInvoiceEntry(input('SALE', [goods], { typeCode: DEPOSIT_INVOICE_TYPE, ossCountry: 'DE' }))).toThrow(/facture d’acompte/)
  })
})

describe('write-off of an unpaid sale (GAPS 37)', () => {
  it('takes back the VAT of what is left, in proportion, rounded half up, above 2^31 cents', () => {
    expect(unpaidVatCents(20_000, 120_000, 120_000)).toBe(20_000)
    expect(unpaidVatCents(20_000, 120_000, 60_000)).toBe(10_000)
    // 20 000 x 1 / 3 = 6 666,67 cents
    expect(unpaidVatCents(20_000, 120_000, 40_000)).toBe(6_667)
    expect(unpaidVatCents(20_000, 120_000, 0)).toBe(0)
    expect(unpaidVatCents(1_000_000_000_000, 6_000_000_000_000, 3_000_000_000_001)).toBe(500_000_000_000)
  })

  it('until 2026, an irrecoverable receivable needs the corrected invoice, as vatRecoveryOnUnpaidSale says', () => {
    const base = { day: '2026-11-30', event: 'irrecoverable' as const, totalInclTaxCents: 120_000, totalVatCents: 20_000, remainingCents: 120_000, pendingVatCents: 0 }
    const refused = planWriteOff({ ...base, invoiceCorrected: false })
    const law = vatRecoveryOnUnpaidSale({ asOf: base.day, event: 'irrecoverable', invoiceCorrected: false, vatCents: 20_000 })
    expect(law).toMatchObject({ applicable: true, recoverable: false })
    expect(refused.refusal).not.toBeNull()
    expect(refused.correctionRequired).toBe(true)
    const done = planWriteOff({ ...base, invoiceCorrected: true })
    expect(done).toMatchObject({ receivableCents: 120_000, lossCents: 100_000, collectedVatCents: 20_000, pendingVatCents: 0, refusal: null, source: 'CGI art. 272, 1' })
    expect(done.mention).toBe(writeOffMention(100_000, 20_000))
    expect(done.mention).toMatch(/^Facture demeurée impayée pour la somme de 1\s000,00\s€ \(prix net\) et pour la somme de 200,00\s€ \(TVA correspondante\)/)
  })

  it('from 2027, an irrecoverable receivable needs no correction (CIBS art. L214-14), a liquidation still does', () => {
    const base = { day: '2027-02-01', totalInclTaxCents: 120_000, totalVatCents: 20_000, remainingCents: 60_000, pendingVatCents: 0, invoiceCorrected: false }
    expect(vatRecoveryOnUnpaidSale({ asOf: base.day, event: 'irrecoverable', invoiceCorrected: false, vatCents: 10_000 })).toMatchObject({ recoverable: true })
    expect(planWriteOff({ ...base, event: 'irrecoverable' })).toMatchObject({ receivableCents: 60_000, lossCents: 50_000, collectedVatCents: 10_000, refusal: null, correctionRequired: false, source: 'CIBS art. L214-14' })
    const liquidation = planWriteOff({ ...base, event: 'court_ordered_liquidation' })
    expect(vatRecoveryOnUnpaidSale({ asOf: base.day, event: 'court_ordered_liquidation', invoiceCorrected: false, vatCents: 10_000 })).toMatchObject({ recoverable: false })
    expect(liquidation.refusal).not.toBeNull()
    expect(liquidation.correctionRequired).toBe(true)
  })

  it('cancels the VAT of services still waiting for the payment instead of taking it back', () => {
    const plan = planWriteOff({ day: '2027-02-01', event: 'irrecoverable', invoiceCorrected: false, totalInclTaxCents: 120_000, totalVatCents: 20_000, remainingCents: 120_000, pendingVatCents: 20_000 })
    expect(plan).toMatchObject({ collectedVatCents: 0, pendingVatCents: 20_000, lossCents: 100_000, refusal: null, correctionRequired: false })
    // Nothing collected to take back: no correction needed, even before 2027
    expect(planWriteOff({ day: '2026-06-01', event: 'irrecoverable', invoiceCorrected: false, totalInclTaxCents: 120_000, totalVatCents: 20_000, remainingCents: 120_000, pendingVatCents: 20_000 }).refusal).toBeNull()
  })

  it('books the loss on 6541 or 6544 (PCG art. 1121-1)', () => {
    expect(LOSS_ACCOUNTS.sameYear.code).toBe('6541')
    expect(LOSS_ACCOUNTS.earlierYear.code).toBe('6544')
  })

  it('makes the invoice "passée en perte", with nothing left to collect', () => {
    expect(invoiceStatus({ posted: true, totalInclTaxCents: 120_000, paidCents: 20_000, lettered: false, writtenOffCents: 100_000 })).toBe('written_off')
    expect(remainingCents({ totalInclTaxCents: 120_000, paidCents: 20_000, lettered: false, writtenOffCents: 100_000 })).toBe(0)
    expect(invoiceStatus({ posted: true, totalInclTaxCents: 120_000, paidCents: 20_000, lettered: false, writtenOffCents: 0 })).toBe('partially_paid')
  })
})

describe('e-invoice: delivery date (BT-72) and deposit invoice (386)', () => {
  const ok = (result: ReturnType<typeof parseEInvoice>) => {
    if (result.kind === 'refused') throw new Error(result.reason)
    return result.invoice
  }
  const withDelivery = (xml: string, day: string, syntax: 'cii' | 'ubl') =>
    syntax === 'cii'
      ? xml.replace('<ram:ApplicableHeaderTradeDelivery/>', `<ram:ApplicableHeaderTradeDelivery><ram:ActualDeliverySupplyChainEvent><ram:OccurrenceDateTime><udt:DateTimeString format="102">${day.replace(/-/g, '')}</udt:DateTimeString></ram:OccurrenceDateTime></ram:ActualDeliverySupplyChainEvent></ram:ApplicableHeaderTradeDelivery>`)
      : xml.replace('<cac:TaxTotal>', `<cac:Delivery><cbc:ActualDeliveryDate>${day}</cbc:ActualDeliveryDate></cac:Delivery>\n  <cac:TaxTotal>`)

  it('reads the delivery date from CII and UBL; drops an implausible one', () => {
    expect(ok(parseEInvoice(bytes(withDelivery(ciiXml(), '2026-02-20', 'cii')))).deliveryDate).toBe('2026-02-20')
    expect(ok(parseEInvoice(bytes(withDelivery(ublXml(), '2026-02-21', 'ubl')))).deliveryDate).toBe('2026-02-21')
    expect(ok(parseEInvoice(bytes(ciiXml()))).deliveryDate).toBeNull()
    expect(ok(parseEInvoice(bytes(withDelivery(ciiXml(), '2010-01-01', 'cii')))).deliveryDate).toBeNull()
  })

  it('accepts a deposit invoice with a warning; on an intra-Community acquisition it self-assesses nothing (CGI art. 269, 2, d)', () => {
    const deposit = ok(parseEInvoice(bytes(ciiXml(sampleInvoice({ typeCode: '386' })))))
    expect(deposit.typeCode).toBe('386')
    expect(deposit.warnings).toEqual([expect.stringContaining('Facture d’acompte')])
    const acquisition = sampleInvoice({
      typeCode: '386',
      seller: { name: 'Maschinen GmbH', siren: null, vat: 'DE123456789' },
      lines: [{ name: 'Acompte', quantity: '1', price: '1000.00', net: '1000.00', category: 'K', rate: '0' }],
      vat: [{ category: 'K', rate: '0', base: '1000.00', amount: '0.00' }],
      taxBasis: '1000.00',
      taxTotal: '0.00',
      grandTotal: '1000.00',
    })
    const parsed = ok(parseEInvoice(bytes(ciiXml(acquisition).replace('<ram:CountryID>FR</ram:CountryID></ram:PostalTradeAddress>\n        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE', '<ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>\n        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE'))))
    expect(parsed.reverseCharge).toBeNull()
    expect(parsed.warnings.some((w) => w.includes('acquisition intracommunautaire') && w.includes('CGI art. 269, 2, d'))).toBe(true)
  })
})
