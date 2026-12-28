/**
 * Dividend rules (lib/dividends/rules.ts, law-missing.ts) and their
 * deadlines in the calendar, the figures as @kledg/law 0.16.0 gives them:
 * - withholding on a payment: prélèvement forfaitaire non libératoire of
 *   12,8 % (Cgi_1671_c.versement, Cgi_117_quater.prelevementRevenusDistribues, Cgi_242_quater.demandeDeDispense, CGI art. 117 quater, I) unless exempted
 *   (revenu fiscal de référence under 50 000 € or 75 000 €, request by
 *   30 November of the year before, art. 242 quater), prélèvements sociaux
 *   withheld by the paying company (investmentIncomeSocialLevies: 17,2 %
 *   until 2025, 18,6 % from 2026), retenue à la source of a non-resident
 *   (CGI art. 119 bis, 2, and 187), nothing for a resident legal person;
 * - the 2777-SD of the month (form2777Lines, millésime 2026: lines EA, QG or
 *   QI, QH, AAC, total QR, in whole euros), due the 15th of the month after
 *   the payment (form2777DueDate, CGI art. 1671 C);
 * - the IFU of the year (ifuObligation: 15 February of the year after;
 *   ifuBoxes: zones AY, AD, DQ for boxes 2DC, 2CK and 2BH of the 2042);
 * - the payment within nine months of the closing (C. com. L232-13).
 */

import { describe, expect, it } from 'vitest'
import { computeDeadlines, type DeadlineInput } from '@/lib/deadlines/engine'
import { DEFAULT_DEADLINE_SETTINGS } from '@/lib/deadlines/settings'
import { form2777EntryLines, paymentEntryLines } from '../entry-lines'
import { eligibleToDividendAllowance } from '../law'
import { withholdingAccounts } from '../law-missing'
import { form2777DueDateOf, form2777Months, form2777Of, ifuDueDateOf, ifuOf, nonResidentRateBp, paymentDeadlineOf, remainingByBeneficiary, withholdingOn, type DividendBeneficiary, type RecordedPayment } from '../rules'
import { DistributionBodySchema, parseBeneficiaries } from '../schemas'
import { LawNotHeldError } from '@/lib/law/held'

const noExemption = { withholdingExempt: false, referenceIncomeCents: null, jointTaxation: false, exemptionRequestedOn: null, nonCooperativeState: false }
const alice: DividendBeneficiary = { id: 'a', shareholderId: 'sh-a', name: 'Alice Martin', kind: 'natural', resident: true, ...noExemption, rateOverrideBp: null, treatyFormsHeld: false, grossCents: 1_000_000 }
const holding: DividendBeneficiary = { id: 'h', shareholderId: 'sh-h', name: 'Holding SAS', kind: 'legal', resident: true, ...noExemption, rateOverrideBp: null, treatyFormsHeld: false, grossCents: 500_000 }
/** Alice asked the exemption on 2025-11-20 with a revenu fiscal de référence 2024 of 30 000 €. */
/** The kinds of the beneficiaries of the tests, as form2777Of reads them. */
const kinds = (...list: Array<[string, DividendBeneficiary]>) => new Map(list.map(([id, b]) => [`d1:${id}`, b]))
const KINDS = kinds(['a', alice], ['h', holding], ['n', { ...alice, id: 'n' }], ['m', { ...holding, id: 'm' }])
const exempt = (over: Partial<DividendBeneficiary> = {}): DividendBeneficiary => ({ ...alice, withholdingExempt: true, referenceIncomeCents: 3_000_000, exemptionRequestedOn: '2025-11-20', ...over })

function recorded(id: string, beneficiary: DividendBeneficiary, paidOn: string, grossCents: number, distributionId = 'd1'): RecordedPayment {
  const w = withholdingOn({ paidOn, grossCents, beneficiary })
  return { id, distributionId, beneficiaryId: beneficiary.id, paidOn, regime: w.regime, incomeTaxRateBp: w.incomeTaxRateBp, grossCents, incomeTaxCents: w.incomeTaxCents, csgCents: w.csgCents, crdsCents: w.crdsCents, solidarityCents: w.solidarityCents, netCents: w.netCents }
}

describe('withholding on a payment', () => {
  it('withholds 12,8 % and the prélèvements sociaux of the day for a natural person domiciled in France', () => {
    const w = withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: alice })
    // 10 000 € paid in June 2026: 12,8 % (CGI art. 117 quater), CSG 10,6 %, CRDS 0,5 %, solidarité 7,5 %: 18,6 % from 2026
    expect(w).toMatchObject({ regime: 'pfnl', incomeTaxRateBp: 1_280, incomeTaxCents: 128_000, csgCents: 106_000, crdsCents: 5_000, solidarityCents: 75_000, socialCents: 186_000, netCents: 686_000, exemptionRefused: null })
    expect(w.sources.map((s) => s.label)).toEqual(expect.arrayContaining(['CGI, art. 117 quater', 'CGI, art. 242 quater', 'CSS, art. L136-7', 'CGI, art. 235 ter']))
  })

  it('withholds 17,2 % of prélèvements sociaux on a payment of 2025, CSG at 9,2 %', () => {
    const w = withholdingOn({ paidOn: '2025-06-15', grossCents: 1_000_000, beneficiary: alice })
    expect(w).toMatchObject({ csgCents: 92_000, crdsCents: 5_000, solidarityCents: 75_000, socialCents: 172_000, incomeTaxCents: 128_000, netCents: 700_000 })
  })

  it('drops the 12,8 % when the exemption was asked in time under the threshold, keeping the prélèvements sociaux (CGI art. 117 quater, I, 1; 242 quater)', () => {
    const w = withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: exempt() })
    expect(w).toMatchObject({ regime: 'pfnl-dispensed', incomeTaxCents: 0, socialCents: 186_000, netCents: 814_000, exemptionRefused: null })
    // A couple taxed together: 75 000 €
    expect(withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: exempt({ referenceIncomeCents: 7_000_000, jointTaxation: true }) }).regime).toBe('pfnl-dispensed')
  })

  it('keeps the 12,8 % when the exemption is asked above the threshold, late or without its figures, and says why', () => {
    const above = withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: exempt({ referenceIncomeCents: 5_000_100 }) })
    expect(above).toMatchObject({ regime: 'pfnl', incomeTaxCents: 128_000 })
    expect(above.exemptionRefused).toMatch(/dépasse 50\s000\s€/)
    const late = withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: exempt({ exemptionRequestedOn: '2025-12-01' }) })
    expect(late).toMatchObject({ regime: 'pfnl', incomeTaxCents: 128_000 })
    expect(late.exemptionRefused).toMatch(/30\/11\/2025/)
    expect(withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: exempt({ referenceIncomeCents: null }) }).exemptionRefused).toMatch(/sans revenu fiscal de référence/)
  })

  it('withholds nothing for a legal person domiciled in France', () => {
    expect(withholdingOn({ paidOn: '2026-06-15', grossCents: 500_000, beneficiary: holding })).toMatchObject({ regime: 'none', incomeTaxCents: 0, socialCents: 0, netCents: 500_000 })
  })

  it('withholds the retenue à la source of a non-resident at the rate of CGI art. 187, or the treaty rate entered, without prélèvements sociaux', () => {
    const law = nonResidentRateBp({ asOf: '2026-06-15', kind: 'natural' })
    expect(law?.rateBp).toBe(1_280)
    expect(law?.sources.map((s) => s.label)).toContain('CGI, art. 187')
    expect(nonResidentRateBp({ asOf: '2026-06-15', kind: 'legal' })?.rateBp).toBe(2_500)
    expect(nonResidentRateBp({ asOf: '2026-06-15', kind: 'legal', nonCooperativeState: true })?.rateBp).toBe(7_500)
    const w = withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: { ...alice, resident: false } })
    expect(w).toMatchObject({ regime: 'non-resident', incomeTaxRateBp: 1_280, incomeTaxCents: 128_000, socialCents: 0, netCents: 872_000 })
    // The treaty rate once the company holds the forms 5000 and 5001; the rate of art. 187 and a notice without them
    const treaty = withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: { ...alice, resident: false, rateOverrideBp: 1_500, treatyFormsHeld: true } })
    expect(treaty).toMatchObject({ incomeTaxRateBp: 1_500, incomeTaxCents: 150_000, netCents: 850_000, treatyNotice: null })
    const withoutForms = withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: { ...alice, resident: false, rateOverrideBp: 1_500 } })
    expect(withoutForms).toMatchObject({ incomeTaxRateBp: 1_280, incomeTaxCents: 128_000 })
    expect(withoutForms.treatyNotice).toMatch(/5000 et 5001/)
    expect(withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: { ...alice, resident: false, withholdingExempt: true } })).toMatchObject({ regime: 'non-resident-exempt', netCents: 1_000_000 })
    // A legal person abroad, above 2^31 cents: 25 % (the normal rate of art. 219), CGI art. 119 bis cited
    const company = withholdingOn({ paidOn: '2026-06-15', grossCents: 3_000_000_001, beneficiary: { ...holding, resident: false } })
    expect(company).toMatchObject({ regime: 'non-resident', incomeTaxRateBp: 2_500, incomeTaxCents: 750_000_000, netCents: 2_250_000_001 })
    expect(company.sources.map((s) => s.label)).toEqual(expect.arrayContaining(['CGI, art. 119 bis', 'CGI, art. 187']))
  })

  it('withholds 75 % on a payment the user says is made in a non-cooperative State (CGI art. 187, 2), from @kledg/law, and puts it on HF or HA', () => {
    // A legal person, above 2^31 cents: 75 % of 3 000 000 001 cents, rounded to the cent
    const etnc = withholdingOn({ paidOn: '2026-06-15', grossCents: 3_000_000_001, beneficiary: { ...holding, resident: false, nonCooperativeState: true } })
    expect(etnc).toMatchObject({ regime: 'non-resident', incomeTaxRateBp: 7_500, incomeTaxCents: 2_250_000_001, netCents: 750_000_000 })
    // A treaty rate typed by the user still prevails, the forms held
    expect(withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: { ...alice, resident: false, nonCooperativeState: true, rateOverrideBp: 1_000, treatyFormsHeld: true } })).toMatchObject({ incomeTaxRateBp: 1_000, incomeTaxCents: 100_000 })
    const natural = withholdingOn({ paidOn: '2026-08-05', grossCents: 100_000, beneficiary: { ...alice, resident: false, nonCooperativeState: true } })
    expect(natural).toMatchObject({ incomeTaxRateBp: 7_500, incomeTaxCents: 75_000 })
    const august = form2777Of('2026-08', [{ id: 'p', distributionId: 'd', beneficiaryId: 'n', paidOn: '2026-08-05', regime: natural.regime, incomeTaxRateBp: natural.incomeTaxRateBp, grossCents: 100_000, incomeTaxCents: natural.incomeTaxCents, csgCents: 0, crdsCents: 0, solidarityCents: 0, netCents: natural.netCents }], new Map([['d:n', { kind: 'natural' as const }]]))
    expect(august?.lines.find((l) => l.code === 'HF')).toBeDefined()
  })

  it('withholds 75 % on a resident paid outside France in a non-cooperative State (CGI art. 119 bis, 2), instead of the prélèvement forfaitaire, with the prélèvements sociaux', () => {
    const w = withholdingOn({ paidOn: '2026-08-05', grossCents: 100_000, beneficiary: { ...alice, nonCooperativeState: true } })
    expect(w).toMatchObject({ regime: 'non-resident', incomeTaxRateBp: 7_500, incomeTaxCents: 75_000 })
    expect(w.socialCents).toBeGreaterThan(0)
    expect(w.netCents).toBe(100_000 - 75_000 - w.socialCents)
    expect(withholdingOn({ paidOn: '2026-08-05', grossCents: 100_000, beneficiary: { ...holding, nonCooperativeState: true } })).toMatchObject({ regime: 'non-resident', incomeTaxCents: 75_000, socialCents: 0 })
    const august = form2777Of('2026-08', [{ id: 'p', distributionId: 'd', beneficiaryId: 'n', paidOn: '2026-08-05', regime: w.regime, incomeTaxRateBp: w.incomeTaxRateBp, grossCents: 100_000, incomeTaxCents: w.incomeTaxCents, csgCents: w.csgCents, crdsCents: w.crdsCents, solidarityCents: w.solidarityCents, netCents: w.netCents }], new Map([['d:n', { kind: 'natural' as const }]]))
    expect(august?.lines.find((l) => l.code === 'HF')).toBeDefined()
  })

  it('puts a non-resident on zones BN and BP of the IFU through ifuBoxes', () => {
    const bob: DividendBeneficiary = { ...alice, id: 'bob', name: 'Bob', resident: false }
    const p: RecordedPayment = { id: 'nr', distributionId: 'd', beneficiaryId: 'bob', paidOn: '2026-06-15', regime: 'non-resident', incomeTaxRateBp: 1_280, grossCents: 1_000_000, incomeTaxCents: 128_000, csgCents: 0, crdsCents: 0, solidarityCents: 0, netCents: 872_000 }
    const ifu = ifuOf(2026, [p], new Map([['d:bob', bob]]), true)
    expect(ifu?.beneficiaries[0].boxes).toEqual([
      expect.objectContaining({ zone: 'BN', box: null, amountCents: 1_000_000 }),
      expect.objectContaining({ zone: 'BP', box: null, amountCents: 128_000 }),
    ])
  })

  it('refuses a payment to a non-resident legal person on a day @kledg/law holds no rate of art. 219 for', () => {
    expect(() => withholdingOn({ paidOn: '2021-06-15', grossCents: 1_000_000, beneficiary: { ...holding, resident: false } })).toThrow(LawNotHeldError)
  })

  it('books gross to 457, the withholding to 4422 and 4423 and the net to 512', () => {
    const w = withholdingOn({ paidOn: '2026-06-15', grossCents: 1_000_000, beneficiary: alice })
    const lines = paymentEntryLines('2026-06-15', w, 1_000_000, w.netCents)
    expect(lines.map((l) => [l.code, l.debitCents, l.creditCents])).toEqual([
      ['457', 1_000_000, 0],
      ['4422', 0, 128_000],
      ['4423', 0, 186_000],
      ['512', 0, 686_000],
    ])
    expect(lines.reduce((s, l) => s + l.debitCents - l.creditCents, 0)).toBe(0)
    expect(withholdingAccounts('2026-06-15').nonResident.number).toBe('4423')
  })
})

describe('2777-SD', () => {
  it('is due the 15th of the month after the payments (form2777DueDate, CGI art. 1671 C)', () => {
    expect(form2777DueDateOf('2026-06')?.dueDate).toBe('2026-07-15')
    expect(form2777DueDateOf('2026-12')?.dueDate).toBe('2027-01-15')
  })

  it('adds the payments of the month on the lines of the form, in whole euros, and leaves out the months without withholding', () => {
    const payments = [recorded('p1', alice, '2026-06-15', 600_000), recorded('p2', alice, '2026-06-30', 400_050), recorded('p3', holding, '2026-07-01', 500_000)]
    const june = form2777Of('2026-06', payments, KINDS)
    // Bases 10 000,50 € rounded to 10 001 €; from 2026 the CSG goes on line QI (10,6 %)
    expect(june?.lines.map((l) => [l.code, l.baseCents, l.amountCents])).toEqual([
      ['EA', 1_000_100, 128_000],
      ['QI', 1_000_100, 106_000],
      ['QH', 1_000_100, 75_000],
      ['AAC', 1_000_100, 5_000],
    ])
    expect(june).toMatchObject({ month: '2026-06', dueDate: '2026-07-15', millesime: 2026, notice: null, totalCents: 314_000, paymentIds: ['p1', 'p2'] })
    // In the books, to the cent: 12,8 % of 4 000,50 € is 512,06 €
    expect(june?.withheld).toEqual({ incomeTaxCents: 128_006, socialCents: 186_009, nonResidentCents: 0 })
    expect(june?.sources.map((s) => s.label)).toEqual(expect.arrayContaining(['CGI, art. 1671 C', 'Formulaire 2777-SD (cerfa n° 10024*35), millésime 2026']))
    expect(form2777Of('2026-07', payments, KINDS)).toBeNull()
    expect(form2777Months(payments, KINDS).map((f) => f.month)).toEqual(['2026-06'])
    // Its payment on the due day: 4422 and 4423 debited with what was withheld, the bank credited with the form, the rounding to 758
    expect(form2777EntryLines(june!).map((l) => [l.code, l.debitCents, l.creditCents])).toEqual([
      ['4422', 128_006, 0],
      ['4423', 186_009, 0],
      ['758', 0, 15],
      ['512', 0, 314_000],
    ])
  })

  it('puts the CSG of a payment of 2025 on line QG (9,2 %), on the form of 2026 with a notice for the filing of 2025', () => {
    const may = form2777Of('2025-05', [recorded('p1', alice, '2025-05-10', 1_000_000)], KINDS)
    expect(may?.lines.map((l) => l.code)).toEqual(['EA', 'QG', 'QH', 'AAC'])
    expect(may?.lines.find((l) => l.code === 'QG')?.amountCents).toBe(92_000)
    expect(may).toMatchObject({ millesime: 2026, totalCents: 300_000 })
    expect(may?.notice).toBe('Formulaire 2777-SD du millésime 2026, Kledg ne tient pas celui de 2025\u00a0: vérifiez les cases sur le formulaire de l’année.')
  })

  it('declares only the prélèvements sociaux of an exempted associé, and the retenue of a non-resident on line HE of cadre 7', () => {
    const july = form2777Of('2026-07', [recorded('p1', exempt(), '2026-07-01', 1_000_000), recorded('p2', { ...alice, id: 'n', resident: false }, '2026-07-02', 100_000)], KINDS)
    expect(july?.lines.map((l) => [l.code, l.amountCents])).toEqual([
      ['QI', 106_000],
      ['QH', 75_000],
      ['AAC', 5_000],
      ['HE', 12_800],
    ])
    expect(july?.totalCents).toBe(198_800)
  })

  it('puts the retenue of non-residents on HE, HK, HF, HA or a conventional line of cadre 7, in the total QR, above 2^31 cents', () => {
    const nonResident = (b: DividendBeneficiary, rateOverrideBp: number | null) => ({ ...b, resident: false, rateOverrideBp, treatyFormsHeld: true })
    const payments = [
      recorded('p1', nonResident({ ...alice, id: 'n' }, null), '2026-08-03', 3_000_000_000),
      recorded('p2', nonResident({ ...holding, id: 'm' }, null), '2026-08-04', 1_000_000),
      recorded('p3', nonResident({ ...alice, id: 'n' }, 7_500), '2026-08-05', 100_000),
      recorded('p4', nonResident({ ...holding, id: 'm' }, 7_500), '2026-08-06', 200_000),
      recorded('p5', nonResident({ ...alice, id: 'n' }, 1_500), '2026-08-07', 100_000),
    ]
    const august = form2777Of('2026-08', payments, KINDS)
    expect(august?.lines.map((l) => [l.code, l.baseCents, l.amountCents])).toEqual([
      ['HE', 3_000_000_000, 384_000_000],
      ['HF', 100_000, 75_000],
      ['HK', 1_000_000, 250_000],
      ['HA', 200_000, 150_000],
      ['conventional', 100_000, 15_000],
    ])
    expect(august?.lines[4].label).toMatch(/personne physique, 15\u00a0%/)
    expect(august?.totalCents).toBe(384_490_000)
    expect(august?.withheld.nonResidentCents).toBe(384_490_000)
    expect(() => form2777Of('2026-08', payments, new Map())).toThrow()
  })
})

describe('IFU', () => {
  it('is due by 15 February of the year after the payments, online, with a copy to each beneficiary (ifuObligation)', () => {
    expect(ifuDueDateOf(2026)?.dueDate).toBe('2027-02-15')
  })

  it('gives each beneficiary of the year its amounts, and the zones of ifuBoxes for a natural person domiciled in France', () => {
    const payments = [recorded('p1', alice, '2026-06-15', 600_000), recorded('p2', { ...alice }, '2026-11-02', 400_000, 'd2'), recorded('p3', holding, '2026-07-01', 500_000), recorded('p4', alice, '2027-01-10', 1_000)]
    const map = new Map([
      ['d1:a', alice],
      ['d2:a', alice],
      ['d1:h', holding],
    ])
    const ifu = ifuOf(2026, payments, map, true)
    expect(ifu).toMatchObject({ dueDate: '2027-02-15', electronicFiling: true, beneficiaryCopy: true })
    // The IFU of 2026 is filed in 2027: Kledg holds the form of 2026 and says so
    expect(ifu?.millesime).toBe(2026)
    expect(ifu?.notice).toMatch(/millésime 2026, celui de 2027 n’est pas encore publié/)
    // The same associé in two distributions is one beneficiary (grouped by shareholder)
    expect(ifu?.beneficiaries.map((b) => [b.name, b.grossCents, b.incomeTaxCents, b.socialCents])).toEqual([
      ['Alice Martin', 1_000_000, 128_000, 186_000],
      ['Holding SAS', 500_000, 0, 0],
    ])
    expect(ifu?.beneficiaries[0].boxes.map((b) => [b.zone, b.box, b.amountCents])).toEqual([
      ['AY', '2DC', 1_000_000],
      ['AD', '2CK', 128_000],
      ['DQ', '2BH', 1_000_000],
    ])
    expect(ifu?.beneficiaries[1].boxes).toEqual([])
    // Not at the IS: no 40 % abatement, zone AZ (box 2TS)
    expect(ifuOf(2026, payments, map, false)?.beneficiaries[0].boxes.map((b) => [b.zone, b.box])).toEqual([
      ['AZ', '2TS'],
      ['AD', '2CK'],
      ['DQ', '2BH'],
    ])
    expect(ifuOf(2025, payments, map, true)).toBeNull()
    // Payments of 2025, filed in 2026: the form of 2026, no notice
    expect(ifuOf(2025, [recorded('p5', alice, '2025-06-15', 1_000_000)], map, true)).toMatchObject({ millesime: 2026, notice: null, dueDate: '2026-02-15' })
  })
})

describe('payment', () => {
  it('gives nine months after the closing to pay (C. com. L232-13)', () => {
    expect(paymentDeadlineOf('2025-12-31')?.deadline).toBe('2026-09-30')
  })

  it('computes what is left to pay each beneficiary', () => {
    expect(remainingByBeneficiary([alice, holding], [{ beneficiaryId: 'a', grossCents: 300_000 }])).toEqual(
      new Map([
        ['a', 700_000],
        ['h', 500_000],
      ]),
    )
  })
})

describe('distribution body', () => {
  it('refuses two beneficiaries with the same id and reads back the stored JSON', () => {
    const body = { fiscalYearId: 'fy', decidedOn: '2026-05-01', beneficiaries: [alice, alice] }
    expect(DistributionBodySchema.safeParse(body).success).toBe(false)
    expect(parseBeneficiaries([alice, { id: 'bad id!' }])).toEqual([alice])
    // A beneficiary stored before the exemption figures reads back without them
    const legacy = Object.fromEntries(Object.entries(alice).filter(([key]) => !['referenceIncomeCents', 'jointTaxation', 'exemptionRequestedOn', 'nonCooperativeState'].includes(key)))
    expect(parseBeneficiaries([legacy])).toEqual([alice])
  })

  it('asks the revenu fiscal de référence and the day of the request with the exemption', () => {
    const body = (b: DividendBeneficiary) => ({ fiscalYearId: 'fy', decidedOn: '2026-05-01', beneficiaries: [b] })
    expect(DistributionBodySchema.safeParse(body(exempt())).success).toBe(true)
    expect(DistributionBodySchema.safeParse(body(exempt({ exemptionRequestedOn: null }))).success).toBe(false)
    // A non-resident exempt from the retenue needs neither
    expect(DistributionBodySchema.safeParse(body({ ...alice, resident: false, withholdingExempt: true })).success).toBe(true)
  })
})

describe('deadlines of the calendar', () => {
  const base: DeadlineInput = {
    company: { legalType: 'SASU', vatRegime: null, isVatExempt: true, corporateTaxRegime: 'simplified', foundationDate: null, regimeHistory: [] },
    fiscalYears: [{ id: 'fy25', startDate: '2025-01-01', endDate: '2025-12-31' }],
    settings: DEFAULT_DEADLINE_SETTINGS,
    from: '2026-01-01',
    to: '2027-03-31',
  }
  const dividends = (input: DeadlineInput) => computeDeadlines(input).filter((d) => d.category === 'dividendes')

  it('lists nothing without dividends', () => {
    expect(dividends(base)).toEqual([])
  })

  it('lists the payment within nine months, the 2777 of each month with a withholding and the IFU of the year', () => {
    const list = dividends({
      ...base,
      dividends: {
        distributions: [{ id: 'd1', closing: '2025-12-31', decidedOn: '2026-05-20', totalCents: 1_000_000, paidCents: 600_000, lastPaidOn: '2026-06-15' }],
        forms2777: [{ month: '2026-06', totalCents: 188_400 }],
        ifuYears: [2026],
      },
    })
    expect(list.map((d) => [d.id, d.date, d.form])).toEqual([
      ['dividendes-2777:2026-06', '2026-07-15', '2777-SD'],
      ['dividendes-paiement:d1', '2026-09-30', 'Mise en paiement des dividendes'],
      ['dividendes-ifu:2026', '2027-02-15', 'IFU (2561)'],
    ])
    expect(list[1].note).toContain('Reste à payer')
    expect(list[1].ruleId).toBe('dividendes-paiement')
  })
})

describe('the 40 % allowance (CGI art. 158, 3, 2°, Cgi_158.beneficiaireDeLAbattement)', () => {
  it('opens it to a natural person domiciled in France, not to a legal person', () => {
    expect(eligibleToDividendAllowance({ kind: 'natural', resident: true }, '2026-06-30')).toBe(true)
    expect(eligibleToDividendAllowance({ kind: 'legal', resident: true }, '2026-06-30')).toBe(false)
  })

  it('refuses it to a non-resident natural person, discharged of income tax by the retenue of art. 119 bis, 2 (CGI art. 158, 3, 1° and 199 quater A; GAPS 292)', () => {
    expect(eligibleToDividendAllowance({ kind: 'natural', resident: false }, '2026-06-30')).toBe(false)
    expect(eligibleToDividendAllowance({ kind: 'legal', resident: false }, '2026-06-30')).toBe(false)
  })

  it('throws LawNotHeldError before the first version of art. 158 held', () => {
    expect(() => eligibleToDividendAllowance({ kind: 'natural', resident: true }, '2018-06-30')).toThrow(LawNotHeldError)
  })
})
