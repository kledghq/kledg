/**
 * The entry an invoice posts (lib/invoices/posting-plan.ts), PCG art. 1121-1:
 * purchases 401 credit TTC, class 6 debit HT per line, 44566 (44562 for
 * fixed assets) debit VAT per rate; sales 411 debit TTC, class 7 credit HT,
 * 44571 credit VAT per rate, or 44574 for services under VAT on receipts
 * (CGI art. 269, 2, c); credit notes on the opposite sides; VAT franchise
 * (CGI art. 293 B) without deductible VAT; a sale taxed in another member
 * state through the one-stop shop with its VAT on 44579 (#190).
 */

import { describe, expect, it } from 'vitest'
import * as Pcg_1214_40 from '@kledg/law/Pcg_1214_40'
import * as Pcg_1214_41 from '@kledg/law/Pcg_1214_41'
import { UNIT } from '@kledg/law/valeurs'
import { computeInvoiceTotals, formatVatRate } from '../amounts'
import { fixedAssetsPartOfTransfer, invoiceSides, pendingPurchaseVatWeights, planInvoiceEntry, vatAccountsNeeded, vatWaitsForPayment, type PlanInput, type PlanLine } from '../posting-plan'

const VAT = { deductible: 'acc-44566', deductibleFixedAssets: 'acc-44562', deductiblePending: 'acc-44588', deductibleFixedAssetsPending: 'acc-44588', collected: 'acc-44571', collectedPending: 'acc-44574', collectedOss: 'acc-44579', selfAssessedDue: 'acc-4452', selfAssessedDomestic: 'acc-44526' }

function input(direction: 'SALE' | 'PURCHASE', lines: Array<Omit<PlanLine, 'totalExclTaxCents'> & { quantity: number; unitPriceCents: number }>, over: Partial<PlanInput> = {}): PlanInput {
  const totals = computeInvoiceTotals(lines.map((l) => ({ quantityThousandths: l.quantity * 1000, unitPriceCents: l.unitPriceCents, vatRateBp: l.vatRateBp })))
  return {
    direction,
    typeCode: '380',
    issueDate: '2026-06-15',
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

const sum = (lines: Array<{ debitCents: number; creditCents: number }>, side: 'debitCents' | 'creditCents') => lines.reduce((s, l) => s + l[side], 0)
const byAccount = (lines: Array<{ accountId: string; debitCents: number; creditCents: number }>) => {
  const map: Record<string, { debit: number; credit: number }> = {}
  for (const l of lines) {
    map[l.accountId] ??= { debit: 0, credit: 0 }
    map[l.accountId].debit += l.debitCents
    map[l.accountId].credit += l.creditCents
  }
  return map
}

describe('purchase invoice with several rates', () => {
  const plan = planInvoiceEntry(
    input('PURCHASE', [
      { label: 'Fournitures', quantity: 2, unitPriceCents: 4999, vatRateBp: 2000, accountId: 'acc-6064', nature: 'GOODS', fixedAsset: false },
      { label: 'Livres', quantity: 1, unitPriceCents: 1234, vatRateBp: 550, accountId: 'acc-6068', nature: 'GOODS', fixedAsset: false },
      { label: 'Transport', quantity: 1, unitPriceCents: 999, vatRateBp: 1000, accountId: 'acc-6241', nature: 'SERVICES', fixedAsset: false },
    ], { supplierVatOnDebits: true }),
  )

  it('credits 401 with the total including tax and the auxiliary account', () => {
    const tiers = plan.lines[0]
    expect(tiers).toMatchObject({ accountId: 'acc-401', debitCents: 0, creditCents: 9998 + 1234 + 999 + 2000 + 68 + 100, auxiliaryAccountNumber: 'C00001', auxiliaryAccountLabel: 'Martin' })
  })

  it('debits each expense line excluding tax and 44566 per rate', () => {
    const accounts = byAccount(plan.lines)
    expect(accounts['acc-6064']).toEqual({ debit: 9998, credit: 0 })
    expect(accounts['acc-6068']).toEqual({ debit: 1234, credit: 0 })
    expect(accounts['acc-6241']).toEqual({ debit: 999, credit: 0 })
    expect(plan.lines.filter((l) => l.vat === 'deductible').map((l) => l.debitCents)).toEqual([2000, 100, 68])
    expect(plan.lines.filter((l) => l.vat).every((l) => l.accountId === 'acc-44566')).toBe(true)
  })

  it('balances to the cent and leaves nothing pending', () => {
    expect(sum(plan.lines, 'debitCents')).toBe(sum(plan.lines, 'creditCents'))
    expect(plan.pendingVatCents).toBe(0)
  })
})

describe('purchased services: VAT deductible once paid (CGI art. 271, I-2; #120)', () => {
  const lines = [
    { label: 'Honoraires', quantity: 1, unitPriceCents: 1_000_000, vatRateBp: 2000, accountId: 'acc-6226', nature: 'SERVICES' as const, fixedAsset: false },
    { label: 'Fournitures', quantity: 1, unitPriceCents: 10_000, vatRateBp: 2000, accountId: 'acc-6064', nature: 'GOODS' as const, fixedAsset: false },
  ]

  it('debits the VAT of the services to 44588, waiting for the payment, and the VAT of the goods to 44566', () => {
    const plan = planInvoiceEntry(input('PURCHASE', lines))
    const accounts = byAccount(plan.lines)
    expect(accounts['acc-44588']).toEqual({ debit: 200_000, credit: 0 })
    expect(accounts['acc-44566']).toEqual({ debit: 2_000, credit: 0 })
    expect(plan.pendingVatCents).toBe(200_000)
    expect(plan.lines.find((l) => l.vat === 'deductiblePending')?.description).toContain('en attente de paiement')
    expect(vatAccountsNeeded({ ...input('PURCHASE', lines) }).sort()).toEqual(['deductible', 'deductiblePending'])
  })

  it('deducts it on the invoice when the supplier opted for debits', () => {
    const plan = planInvoiceEntry(input('PURCHASE', lines, { supplierVatOnDebits: true }))
    expect(byAccount(plan.lines)['acc-44566']).toEqual({ debit: 202_000, credit: 0 })
    expect(plan.pendingVatCents).toBe(0)
  })

  it('credits 44588 on a supplier credit note for services', () => {
    const plan = planInvoiceEntry(input('PURCHASE', [lines[0]], { typeCode: '381' }))
    expect(byAccount(plan.lines)['acc-44588']).toEqual({ debit: 0, credit: 200_000 })
  })
})

describe('fixed asset VAT (44562)', () => {
  it('splits one rate between 44562 and 44566 in proportion to the bases', () => {
    const plan = planInvoiceEntry(
      input('PURCHASE', [
        { label: 'Ordinateur', quantity: 1, unitPriceCents: 100000, vatRateBp: 2000, accountId: 'acc-2183', nature: 'GOODS', fixedAsset: true },
        { label: 'Câbles', quantity: 1, unitPriceCents: 3333, vatRateBp: 2000, accountId: 'acc-6063', nature: 'GOODS', fixedAsset: false },
      ]),
    )
    const accounts = byAccount(plan.lines)
    // VAT of the rate: 1 033,33 x 20 % = 206,666 -> 206,67 €, split 200,00 / 6,67 (remainder to the largest base)
    expect(accounts['acc-44562'].debit + accounts['acc-44566'].debit).toBe(20667)
    expect(accounts['acc-44562'].debit).toBe(20001)
    expect(accounts['acc-44566'].debit).toBe(666)
    expect(accounts['acc-2183'].debit).toBe(100000)
    expect(sum(plan.lines, 'debitCents')).toBe(sum(plan.lines, 'creditCents'))
  })

  it('asks only for the VAT accounts the invoice uses', () => {
    const data = input('PURCHASE', [{ label: 'Ordinateur', quantity: 1, unitPriceCents: 1000, vatRateBp: 2000, accountId: 'acc-2183', nature: 'GOODS', fixedAsset: true }])
    expect(vatAccountsNeeded(data)).toEqual(['deductibleFixedAssets'])
  })
  // CGI art. 271, I, 2 with 269, 2, c (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053545646,
  // https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044983827); CIBS art. L222-2 and L214-6 from 2027
  describe('a fixed asset that is a service', () => {
    const software = { label: 'Logiciel sur mesure', quantity: 1, unitPriceCents: 3_000_000_000, vatRateBp: 2000, accountId: 'acc-205', nature: 'SERVICES' as const, fixedAsset: true }
    const computer = { label: 'Ordinateur', quantity: 1, unitPriceCents: 100_000, vatRateBp: 2000, accountId: 'acc-2183', nature: 'GOODS' as const, fixedAsset: true }
    const fees = { label: 'Honoraires', quantity: 1, unitPriceCents: 50_000, vatRateBp: 2000, accountId: 'acc-6226', nature: 'SERVICES' as const, fixedAsset: false }

    it('a service is deductible on payment, on the invoice with the option for debits, a good on delivery, on both sides of 2027-01-01', () => {
      for (const issueDate of ['2026-12-31', '2027-01-01']) {
        expect(vatWaitsForPayment({ direction: 'PURCHASE', issueDate, deposit: false, servicesVatOnDebits: false }, 'SERVICES')).toBe(true)
        expect(vatWaitsForPayment({ direction: 'PURCHASE', issueDate, deposit: false, servicesVatOnDebits: false, supplierVatOnDebits: true }, 'SERVICES')).toBe(false)
        expect(vatWaitsForPayment({ direction: 'PURCHASE', issueDate, deposit: false, servicesVatOnDebits: false }, 'GOODS')).toBe(false)
      }
    })

    it('waits in 44588 until the payment, the good of the same invoice on 44562 at once (amounts above 2^31 cents)', () => {
      const data = input('PURCHASE', [software, computer, fees])
      expect(vatAccountsNeeded(data).sort()).toEqual(['deductibleFixedAssets', 'deductibleFixedAssetsPending', 'deductiblePending'])
      const plan = planInvoiceEntry(data)
      const accounts = byAccount(plan.lines)
      // 20 % of 30 001 500,00: 6 000 300,00, split by base
      expect(accounts['acc-44562'].debit).toBe(20_000)
      expect(accounts['acc-44588'].debit).toBe(600_000_000 + 10_000)
      expect(plan.pendingVatCents).toBe(600_010_000)
      expect(plan.pendingFixedAssetsVatCents).toBe(600_000_000)
      expect(plan.lines.find((l) => l.vat === 'deductibleFixedAssetsPending')?.description).toContain('sur immobilisations en attente de paiement')
      expect(sum(plan.lines, 'debitCents')).toBe(sum(plan.lines, 'creditCents'))
    })

    it('is deducted on the invoice, on 44562, when the supplier opted for debits', () => {
      const plan = planInvoiceEntry(input('PURCHASE', [software], { supplierVatOnDebits: true }))
      expect(byAccount(plan.lines)['acc-44562'].debit).toBe(600_000_000)
      expect(plan.pendingVatCents).toBe(0)
    })

    it('splits the VAT a payment moves between 44562 and 44566, the last payment taking the rest', () => {
      const lines = input('PURCHASE', [{ ...software, unitPriceCents: 100_000 }, computer, { ...fees, unitPriceCents: 33_333 }]).lines
      const weights = pendingPurchaseVatWeights(lines, { issueDate: '2026-06-15', deposit: false })
      // The good is not waiting: 200,00 of fixed assets, 66,67 of other services
      expect(weights).toEqual({ fixedAssets: 20_000, other: 6_667 })
      const pendingCents = 26_667
      const first = fixedAssetsPartOfTransfer({ weights, pendingCents, shareCents: 8_889, movedFixedAssetsCents: 0, last: false })
      const second = fixedAssetsPartOfTransfer({ weights, pendingCents, shareCents: 8_889, movedFixedAssetsCents: first, last: false })
      const last = fixedAssetsPartOfTransfer({ weights, pendingCents, shareCents: 8_889, movedFixedAssetsCents: first + second, last: true })
      expect(first + second + last).toBe(20_000)
      expect([first, second]).toEqual([6_667, 6_667])
      // A credit note moves the other way
      expect(fixedAssetsPartOfTransfer({ weights, pendingCents: -pendingCents, shareCents: -pendingCents, movedFixedAssetsCents: 0, last: true })).toBe(-20_000)
      // No fixed asset among the services: all of it to 44566
      expect(fixedAssetsPartOfTransfer({ weights: { fixedAssets: 0, other: 500 }, pendingCents: 500, shareCents: 500, movedFixedAssetsCents: 0, last: true })).toBe(0)
      // Above 2^31 cents
      expect(fixedAssetsPartOfTransfer({ weights: { fixedAssets: 600_000_000, other: 10_000 }, pendingCents: 600_010_000, shareCents: 600_010_000, movedFixedAssetsCents: 0, last: true })).toBe(600_000_000)
    })
  })
})

describe('reverse charged purchase: the company owes the VAT (CGI art. 283, 2, 2 bis and 2 sexies to 2 decies; CIBS art. L215-5 from 2027; GAPS 45)', () => {
  const goods = { label: 'Marchandises', quantity: 1, unitPriceCents: 100000, vatRateBp: 0, accountId: 'acc-607', nature: 'GOODS' as const, fixedAsset: false }
  const machine = { label: 'Machine', quantity: 1, unitPriceCents: 300000, vatRateBp: 0, accountId: 'acc-2154', nature: 'GOODS' as const, fixedAsset: true }
  const service = { label: 'Abonnement', quantity: 1, unitPriceCents: 100000, vatRateBp: 0, accountId: 'acc-6511', nature: 'SERVICES' as const, fixedAsset: false }
  const acquisition = { kind: 'INTRA_EU_ACQUISITION' as const, rateBp: 2000 }

  it('credits 4452 with the VAT due and deducts it in the same entry, 44562 for the fixed asset', () => {
    const data = input('PURCHASE', [goods, machine], { reverseCharge: acquisition })
    expect(vatAccountsNeeded(data)).toEqual(['deductible', 'deductibleFixedAssets', 'selfAssessedDue'])
    const plan = planInvoiceEntry(data)
    expect(byAccount(plan.lines)).toEqual({
      'acc-401': { debit: 0, credit: 400000 },
      'acc-607': { debit: 100000, credit: 0 },
      'acc-2154': { debit: 300000, credit: 0 },
      'acc-44566': { debit: 20000, credit: 0 },
      'acc-44562': { debit: 60000, credit: 0 },
      'acc-4452': { debit: 0, credit: 80000 },
    })
    expect(sum(plan.lines, 'debitCents')).toBe(sum(plan.lines, 'creditCents'))
    // Never waiting for the payment: the right to deduct arises when this VAT is due
    expect(plan.pendingVatCents).toBe(0)
    expect(plan.lines.find((l) => l.accountId === 'acc-4452')!.description).toMatch(/TVA autoliquidée 20\s%, acquisition intracommunautaire, due$/)
  })

  it('never waits for the payment of a service: 44566 at once, not 44588', () => {
    const data = input('PURCHASE', [service], { reverseCharge: { kind: 'FOREIGN_SERVICES', rateBp: 2000 } })
    expect(vatAccountsNeeded(data)).toEqual(['deductible', 'selfAssessedDue'])
    expect(byAccount(planInvoiceEntry(data).lines)).toEqual({
      'acc-401': { debit: 0, credit: 100000 },
      'acc-6511': { debit: 100000, credit: 0 },
      'acc-44566': { debit: 20000, credit: 0 },
      'acc-4452': { debit: 0, credit: 20000 },
    })
  })

  it('deducts the share of the coefficient de déduction, the rest is a cost', () => {
    const plan = planInvoiceEntry(input('PURCHASE', [service], { reverseCharge: { kind: 'DOMESTIC', rateBp: 2000 }, deductionPercent: 60 }))
    expect(byAccount(plan.lines)).toEqual({
      'acc-401': { debit: 0, credit: 100000 },
      'acc-6511': { debit: 108000, credit: 0 },
      'acc-44566': { debit: 12000, credit: 0 },
      // A French operation whose buyer is liable: on 44526, which the VAT return reads on line A2
      'acc-44526': { debit: 0, credit: 20000 },
    })
    expect(vatAccountsNeeded({ ...input('PURCHASE', [service], { reverseCharge: { kind: 'DOMESTIC', rateBp: 2000 } }) })).toEqual(['deductible', 'selfAssessedDomestic'])
  })

  it('is due without any deduction under the franchise (CGI art. 293 B covers the sales of the company only)', () => {
    const data = input('PURCHASE', [service], { reverseCharge: { kind: 'FOREIGN_SERVICES', rateBp: 2000 }, vatExempt: true })
    expect(vatAccountsNeeded(data)).toEqual(['selfAssessedDue'])
    expect(byAccount(planInvoiceEntry({ ...data, vatAccounts: { selfAssessedDue: 'acc-4452' } }).lines)).toEqual({
      'acc-401': { debit: 0, credit: 100000 },
      'acc-6511': { debit: 120000, credit: 0 },
      'acc-4452': { debit: 0, credit: 20000 },
    })
  })

  it('reverses both sides on a credit note', () => {
    const plan = planInvoiceEntry(input('PURCHASE', [goods], { reverseCharge: acquisition, typeCode: '381' }))
    expect(byAccount(plan.lines)).toEqual({
      'acc-401': { debit: 100000, credit: 0 },
      'acc-607': { debit: 0, credit: 100000 },
      'acc-44566': { debit: 0, credit: 20000 },
      'acc-4452': { debit: 20000, credit: 0 },
    })
  })

  it('balances above 2^31 cents', () => {
    const plan = planInvoiceEntry(input('PURCHASE', [{ ...goods, unitPriceCents: 3_000_000_001 }, { ...machine, unitPriceCents: 5_000_000_000 }], { reverseCharge: { kind: 'INTRA_EU_ACQUISITION', rateBp: 550 }, deductionPercent: 37 }))
    const totals = byAccount(plan.lines)
    // 8 000 000 001 at 5,5 %: 440 000 000,06 rounded half up
    expect(totals['acc-4452'].credit).toBe(440_000_000)
    expect(totals['acc-44566'].debit + totals['acc-44562'].debit).toBe(162_800_000)
    expect(sum(plan.lines, 'debitCents')).toBe(sum(plan.lines, 'creditCents'))
  })

  it('refuses a sale, an invoice that bears VAT, and a rate that is not one', () => {
    expect(() => planInvoiceEntry(input('SALE', [{ ...goods, accountId: 'acc-707' }], { reverseCharge: acquisition }))).toThrow(/facture d’achat/)
    expect(() => planInvoiceEntry(input('PURCHASE', [{ ...goods, vatRateBp: 2000 }], { reverseCharge: acquisition }))).toThrow(/ne porte pas de TVA/)
    expect(() => planInvoiceEntry(input('PURCHASE', [goods], { reverseCharge: { kind: 'INTRA_EU_ACQUISITION', rateBp: 0 } }))).toThrow(/taux de la TVA à autoliquider/)
  })
})

describe('sales invoice', () => {
  const lines = [
    { label: 'Conseil', quantity: 3, unitPriceCents: 50000, vatRateBp: 2000, accountId: 'acc-706', nature: 'SERVICES' as const, fixedAsset: false },
    { label: 'Livre', quantity: 2, unitPriceCents: 2000, vatRateBp: 550, accountId: 'acc-707', nature: 'GOODS' as const, fixedAsset: false },
  ]

  it('debits 411, credits revenue and collected VAT per rate (option for debits)', () => {
    const plan = planInvoiceEntry(input('SALE', lines, { servicesVatOnDebits: true }))
    const accounts = byAccount(plan.lines)
    expect(accounts['acc-411']).toEqual({ debit: 150000 + 4000 + 30000 + 220, credit: 0 })
    expect(accounts['acc-706']).toEqual({ debit: 0, credit: 150000 })
    expect(accounts['acc-707']).toEqual({ debit: 0, credit: 4000 })
    expect(accounts['acc-44571']).toEqual({ debit: 0, credit: 30220 })
    expect(accounts['acc-44574']).toBeUndefined()
    expect(plan.pendingVatCents).toBe(0)
  })

  it('keeps the VAT of services in 44574 under VAT on receipts (CGI art. 269, 2, c), goods in 44571', () => {
    const plan = planInvoiceEntry(input('SALE', lines))
    const accounts = byAccount(plan.lines)
    expect(accounts['acc-44574']).toEqual({ debit: 0, credit: 30000 })
    expect(accounts['acc-44571']).toEqual({ debit: 0, credit: 220 })
    expect(plan.pendingVatCents).toBe(30000)
    expect(vatAccountsNeeded(input('SALE', lines))).toEqual(expect.arrayContaining(['collected', 'collectedPending']))
  })

  it('posts a credit note (381) on the opposite sides', () => {
    const plan = planInvoiceEntry(input('SALE', lines, { typeCode: '381', servicesVatOnDebits: true }))
    const accounts = byAccount(plan.lines)
    expect(accounts['acc-411']).toEqual({ debit: 0, credit: 184220 })
    expect(accounts['acc-706']).toEqual({ debit: 150000, credit: 0 })
    expect(accounts['acc-44571']).toEqual({ debit: 30220, credit: 0 })
  })

  it('posts a purchase credit note with 401 on the debit side', () => {
    const plan = planInvoiceEntry(
      input('PURCHASE', [{ label: 'Retour', quantity: 1, unitPriceCents: 1000, vatRateBp: 2000, accountId: 'acc-607', nature: 'GOODS', fixedAsset: false }], { typeCode: '381' }),
    )
    expect(byAccount(plan.lines)['acc-401']).toEqual({ debit: 1200, credit: 0 })
    expect(byAccount(plan.lines)['acc-44566']).toEqual({ debit: 0, credit: 200 })
  })
})

describe('VAT franchise (CGI art. 293 B)', () => {
  it('charges the VAT of a purchase to the expense lines, nothing to 44566', () => {
    const data = input(
      'PURCHASE',
      [
        { label: 'A', quantity: 1, unitPriceCents: 1000, vatRateBp: 2000, accountId: 'acc-6061', nature: 'GOODS', fixedAsset: false },
        { label: 'B', quantity: 1, unitPriceCents: 2000, vatRateBp: 2000, accountId: 'acc-6063', nature: 'GOODS', fixedAsset: false },
      ],
      { vatExempt: true },
    )
    expect(vatAccountsNeeded(data)).toEqual([])
    const plan = planInvoiceEntry({ ...data, vatAccounts: {} })
    const accounts = byAccount(plan.lines)
    expect(accounts['acc-6061'].debit).toBe(1200)
    expect(accounts['acc-6063'].debit).toBe(2400)
    expect(accounts['acc-401'].credit).toBe(3600)
    expect(plan.lines.some((l) => l.vat)).toBe(false)
  })
})

describe('refusals', () => {
  it('refuses an invoice whose lines do not match its VAT breakdown', () => {
    const data = input('PURCHASE', [{ label: 'A', quantity: 1, unitPriceCents: 1000, vatRateBp: 2000, accountId: 'acc-6061', nature: 'GOODS', fixedAsset: false }])
    expect(() => planInvoiceEntry({ ...data, breakdown: [{ vatRateBp: 2000, baseCents: 999, vatCents: 200 }] })).toThrow(/hors taxe des lignes/)
    expect(() => planInvoiceEntry({ ...data, totalInclTaxCents: 1201 })).toThrow(/Le total TTC/)
    expect(() => planInvoiceEntry({ ...data, breakdown: [{ vatRateBp: 1000, baseCents: 1000, vatCents: 100 }], totalInclTaxCents: 1100 })).toThrow(/Aucune ligne au taux/)
    expect(() => planInvoiceEntry({ ...data, lines: [] })).toThrow(/aucune ligne/)
  })

  it('refuses a VAT account that was not resolved', () => {
    const data = input('PURCHASE', [{ label: 'A', quantity: 1, unitPriceCents: 1000, vatRateBp: 2000, accountId: 'acc-6061', nature: 'GOODS', fixedAsset: false }])
    expect(() => planInvoiceEntry({ ...data, vatAccounts: {} })).toThrow(/Compte de TVA introuvable/)
  })

  it('posts a 0 % line without any VAT line', () => {
    const plan = planInvoiceEntry(input('SALE', [{ label: 'Formation', quantity: 1, unitPriceCents: 5000, vatRateBp: 0, accountId: 'acc-706', nature: 'SERVICES', fixedAsset: false }]))
    expect(plan.lines).toHaveLength(2)
    expect(plan.pendingVatCents).toBe(0)
  })
})

describe('partly exempt buyer (coefficient de déduction, CGI ann. II art. 205 and 206)', () => {
  const lines = [
    { label: 'Fournitures', quantity: 1, unitPriceCents: 30_000, vatRateBp: 2000, accountId: 'acc-6064', nature: 'GOODS' as const, fixedAsset: false },
    { label: 'Logiciel', quantity: 1, unitPriceCents: 10_000, vatRateBp: 2000, accountId: 'acc-6068', nature: 'SERVICES' as const, fixedAsset: false },
  ]

  it('deducts 60 % of the VAT and charges the rest to the lines in proportion to their bases', () => {
    // VAT 80,00: 48,00 deducted, 32,00 split 24,00 / 8,00 on bases of 300 and 100
    const plan = planInvoiceEntry(input('PURCHASE', lines, { deductionPercent: 60, supplierVatOnDebits: true }))
    expect(byAccount(plan.lines)).toEqual({
      'acc-401': { debit: 0, credit: 48_000 },
      'acc-6064': { debit: 32_400, credit: 0 },
      'acc-6068': { debit: 10_800, credit: 0 },
      'acc-44566': { debit: 4_800, credit: 0 },
    })
    expect(sum(plan.lines, 'debitCents')).toBe(sum(plan.lines, 'creditCents'))
  })

  it('needs no VAT account and deducts nothing at 0 %, all of it at 100 %', () => {
    expect(vatAccountsNeeded(input('PURCHASE', lines, { deductionPercent: 0, supplierVatOnDebits: true }))).toEqual([])
    expect(byAccount(planInvoiceEntry(input('PURCHASE', lines, { deductionPercent: 0, supplierVatOnDebits: true })).lines)['acc-44566']).toBeUndefined()
    expect(byAccount(planInvoiceEntry(input('PURCHASE', lines, { deductionPercent: 100, supplierVatOnDebits: true })).lines)['acc-44566']).toEqual({ debit: 8_000, credit: 0 })
  })

  it('rounds the deductible VAT half up: 33 % of 0,10 € is 0,03 €', () => {
    const plan = planInvoiceEntry(input('PURCHASE', [{ ...lines[0], unitPriceCents: 50 }], { deductionPercent: 33, supplierVatOnDebits: true }))
    expect(byAccount(plan.lines)['acc-44566']).toEqual({ debit: 3, credit: 0 })
    expect(byAccount(plan.lines)['acc-6064']).toEqual({ debit: 57, credit: 0 })
  })

  it('never applies the coefficient to a sale', () => {
    const plan = planInvoiceEntry(input('SALE', lines.map((l) => ({ ...l, accountId: 'acc-706' })), { deductionPercent: 0, servicesVatOnDebits: true }))
    expect(byAccount(plan.lines)['acc-44571']).toEqual({ debit: 0, credit: 8_000 })
  })
})

describe('sale taxed in another member state (one-stop shop, #190)', () => {
  const lines = [
    { label: 'Abonnement', quantity: 1, unitPriceCents: 10000, vatRateBp: 1900, accountId: 'acc-706', nature: 'SERVICES' as const, fixedAsset: false },
    { label: 'Livre', quantity: 1, unitPriceCents: 2000, vatRateBp: 700, accountId: 'acc-707', nature: 'GOODS' as const, fixedAsset: false },
  ]

  it('credits 44579 with the VAT of each rate on the invoice, never 44574 for services', () => {
    const sale = input('SALE', lines, { ossCountry: 'DE' })
    expect(vatAccountsNeeded(sale)).toEqual(['collectedOss'])
    const plan = planInvoiceEntry(sale)
    expect(plan.pendingVatCents).toBe(0)
    const accounts = byAccount(plan.lines)
    expect(accounts['acc-44579']).toEqual({ debit: 0, credit: 1900 + 140 })
    expect(accounts['acc-44571']).toBeUndefined()
    expect(accounts['acc-44574']).toBeUndefined()
    expect(accounts['acc-411']).toEqual({ debit: 12000 + 2040, credit: 0 })
    expect(plan.lines.find((l) => l.accountId === 'acc-44579')!.description).toBe(`Facture F1 Martin, TVA DE ${formatVatRate(1900)} (guichet unique)`)
    expect(sum(plan.lines, 'debitCents')).toBe(sum(plan.lines, 'creditCents'))
  })

  it('debits 44579 on a credit note', () => {
    const plan = planInvoiceEntry(input('SALE', lines, { ossCountry: 'DE', typeCode: '381' }))
    expect(byAccount(plan.lines)['acc-44579']).toEqual({ debit: 2040, credit: 0 })
  })
})

describe('purchase bearing the VAT of another member state (foreign-vat.ts, CGI art. 289 D)', () => {
  const lines = [{ label: 'Hôtel à Berlin', quantity: 1, unitPriceCents: 20000, vatRateBp: 700, accountId: 'acc-6256', nature: 'SERVICES' as const, fixedAsset: false }]
  const vatAccounts = { ...VAT, foreignRefundable: 'acc-4671' }

  it('debits its VAT to the receivable 4671, never 44566 nor the cost', () => {
    const purchase = input('PURCHASE', lines, { ossCountry: 'DE', vatAccounts })
    expect(vatAccountsNeeded(purchase)).toEqual(['foreignRefundable'])
    const plan = planInvoiceEntry(purchase)
    const accounts = byAccount(plan.lines)
    expect(accounts['acc-4671']).toEqual({ debit: 1400, credit: 0 })
    expect(accounts['acc-44566']).toBeUndefined()
    expect(accounts['acc-6256']).toEqual({ debit: 20000, credit: 0 })
    expect(accounts['acc-401']).toEqual({ debit: 0, credit: 21400 })
    expect(plan.lines.find((l) => l.accountId === 'acc-4671')!.description).toBe(`Facture F1 Martin, TVA DE ${formatVatRate(700)} à rembourser par cet État`)
  })

  it('keeps it a cost under the franchise, credits 4671 on a credit note, and refuses it with a reverse charge', () => {
    expect(byAccount(planInvoiceEntry(input('PURCHASE', lines, { ossCountry: 'DE', vatAccounts, vatExempt: true })).lines)['acc-6256']).toEqual({ debit: 21400, credit: 0 })
    expect(byAccount(planInvoiceEntry(input('PURCHASE', lines, { ossCountry: 'DE', vatAccounts, typeCode: '381' })).lines)['acc-4671']).toEqual({ debit: 0, credit: 1400 })
    const zero = [{ ...lines[0], vatRateBp: 0 }]
    expect(() => planInvoiceEntry(input('PURCHASE', zero, { ossCountry: 'DE', vatAccounts, reverseCharge: { kind: 'FOREIGN_SERVICES', rateBp: 2000, outsideEu: false } }))).toThrow(/autoliquidation/)
  })
})

describe('sides of the lines (PCG art. 1214-40, 1214-41: Pcg_1214_40.sensDesLignes, Pcg_1214_41.sensDesLignes)', () => {
  it('reads the sides of an invoice and of a credit note from @kledg/law', () => {
    expect(invoiceSides('PURCHASE', false, false)).toEqual({ tiers: 'credit', counterpart: 'debit', taxes: 'debit' })
    expect(invoiceSides('PURCHASE', true, false)).toMatchObject({ tiers: 'debit', counterpart: 'credit' })
    expect(invoiceSides('SALE', false, false)).toEqual({ tiers: 'debit', counterpart: 'credit', taxes: 'credit' })
    expect(invoiceSides('SALE', true, false)).toMatchObject({ tiers: 'credit', counterpart: 'debit' })
    expect(Pcg_1214_40.sensDesLignes({ natureIn: Pcg_1214_40.NatureDeLAchat.BiensOuServices(UNIT), avoirIn: true })).toMatchObject({ sensDuCompteFournisseur: { tag: 'Present', value: { tag: 'Debit' } }, sensDeLaContrepartie: { tag: 'Present', value: { tag: 'Credit' } } })
    expect(Pcg_1214_41.sensDesLignes({ avoirIn: true })).toMatchObject({ sensDuCompteClient: { tag: 'Credit' }, sensDesVentes: { tag: 'Debit' } })
  })

  it('keeps Kledg reversing the sides where the article gives none (LAW-MISSING): taxes of a credit note, credit note on an asset', () => {
    expect(Pcg_1214_41.sensDesLignes({ avoirIn: true }).sensDesTaxesCollectees.tag).toBe('Absent')
    expect(Pcg_1214_40.sensDesLignes({ natureIn: Pcg_1214_40.NatureDeLAchat.ImmobilisationCorporelle(UNIT), avoirIn: true })).toMatchObject({ sensDuCompteFournisseur: { tag: 'Absent' }, sensDeLaContrepartie: { tag: 'Absent' }, sensDesTaxesRecuperables: { tag: 'Absent' } })
    expect(invoiceSides('SALE', true, false).taxes).toBe('debit')
    expect(invoiceSides('PURCHASE', true, true)).toEqual({ tiers: 'debit', counterpart: 'credit', taxes: 'credit' })
    const plan = planInvoiceEntry(input('PURCHASE', [{ label: 'Ordinateur rendu', quantity: 1, unitPriceCents: 100000, vatRateBp: 2000, accountId: 'acc-2183', nature: 'GOODS', fixedAsset: true }], { typeCode: '381' }))
    expect(byAccount(plan.lines)).toEqual({ 'acc-401': { debit: 120_000, credit: 0 }, 'acc-2183': { debit: 0, credit: 100_000 }, 'acc-44562': { debit: 0, credit: 20_000 } })
  })
})
