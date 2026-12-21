/**
 * Tables of the régime réel normal (lib/liasse/form-2056.ts, form-2057.ts,
 * form-2058b.ts, form-2058c.ts, and the 2059-E, 2059-F, 2059-G codes).
 * Sources: forms n° 2056-SD, 2057-SD, 2058-B-SD, 2058-C-SD, 2059-E-SD to
 * 2059-G-SD 2026 (liasse 2050) and notice n° 2032-NOT-SD (gross amounts
 * before impairment on 2057, K4 to YK, "le total I doit être égal au total
 * II" on 2058-C); CGI art. 39, 1-5° and 39, 2 (non deductible provisions);
 * C. com. art. L232-10 and L232-11 (allocation of the result).
 */

import { describe, expect, it } from 'vitest'
import type { AccountYear } from '@/lib/annexe/build-annexe'
import { buildCapitalForm, CAPITAL_CODES_2059F } from '../capital'
import { cellByBox, eurosOf, type LiasseForm } from '../cells'
import { buildForm2056 } from '../form-2056'
import { buildForm2057 } from '../form-2057'
import { buildForm2058B } from '../form-2058b'
import { buildForm2058C } from '../form-2058c'
import { incomeStatementProvisions, provisionMovements, type ProvisionRegisterItem } from '../provisions'
import { buildValueAddedForm, VALUE_ADDED_CODES_2059E } from '../value-added'
import { vatTotals } from '../vat'

/** The box, in whole euros on the form, written in cents like the fixtures. */
const inCents = (euros: number | null) => (euros === null ? null : euros * 100)
const v = (form: LiasseForm, box: string) => inCents(eurosOf(cellByBox(form, box)))
const year = (code: string, openingCents: number, debitCents: number, creditCents: number): AccountYear => ({ code, label: code, openingCents, debitCents, creditCents })

describe('form 2056-SD, provisions inscrites au bilan', () => {
  const lines = [
    { entryId: 'an', reversalOfId: null, opening: true, code: '151100', debitCents: 0, creditCents: 100_000 },
    { entryId: 'e1', reversalOfId: null, opening: false, code: '151400', debitCents: 0, creditCents: 20_000 },
    { entryId: 'e2', reversalOfId: null, opening: false, code: '296100', debitCents: 0, creditCents: 50_000 },
    { entryId: 'e3', reversalOfId: null, opening: false, code: '151800', debitCents: 0, creditCents: 5_000 },
  ]
  const accounts = [
    { code: '681500', debitCents: 25_000, creditCents: 0 },
    { code: '686600', debitCents: 50_000, creditCents: 0 },
    { code: '681120', debitCents: 90_000, creditCents: 0 },
  ]
  const form = buildForm2056({
    movements: provisionMovements(lines),
    register: [],
    balanceSheet: { regulated: { box: 'DK', cents: 0 }, riskCharges: { box: 'DR', cents: 125_000 } },
    incomeStatement: incomeStatementProvisions(accounts),
    statementAccounts: accounts,
  }, 2026)

  it('reads each line of the form from its accounts', () => {
    expect([v(form, '4A'), v(form, '4D')]).toEqual([100_000, 100_000])
    expect([v(form, '4P'), v(form, '4S')]).toEqual([20_000, 20_000])
    expect([v(form, '9V'), v(form, '9X')]).toEqual([50_000, 50_000])
    expect([v(form, '5W'), v(form, 'TV'), v(form, 'TX'), v(form, 'UB'), v(form, 'UD')]).toEqual([5_000, 25_000, 125_000, 75_000, 175_000])
  })

  it('asks to split a line without an account of its own when the account holding it moved', () => {
    // 151800 moved: the congés payés line (5R) cannot be told apart from the other provisions
    expect(cellByBox(form, '5S')).toMatchObject({ source: 'manual', value: null })
    // 14 did not move: gisements, investissement, prêts d'installation are zero
    expect(cellByBox(form, 'TA')).toMatchObject({ source: 'books', value: { kind: 'amount', euros: 0 } })
  })

  it('takes the lines, boxes and accounts of the millésime from liasseTableLines: the 2025 form has the futures line 4J to 4M, shared with the other provisions', () => {
    const form2025 = buildForm2056({ movements: provisionMovements(lines), register: [], balanceSheet: { regulated: null, riskCharges: null }, incomeStatement: null, statementAccounts: null }, 2025)
    expect(cellByBox(form2025, '4K')).toMatchObject({ source: 'manual', value: null })
    expect(cellByBox(form, '4K')).toBeUndefined()
    // Dont majorations exceptionnelles de 30 % (D3 to D6): zero without account 145
    expect(cellByBox(form, 'D4')).toMatchObject({ source: 'books', value: { kind: 'amount', euros: 0 } })
  })

  it('lists a provision account no line takes', () => {
    const other = buildForm2056({ movements: provisionMovements([{ entryId: 'x', reversalOfId: null, opening: false, code: '142000', debitCents: 0, creditCents: 1_000 }]), register: [], balanceSheet: { regulated: null, riskCharges: null }, incomeStatement: null, statementAccounts: null }, 2026)
    expect(other.warnings.some((w) => w.includes('142000'))).toBe(true)
  })

  it('splits dotations by nature from the income statement and ties them to the relevé', () => {
    expect([v(form, 'UE'), v(form, 'UG'), v(form, 'UJ')]).toEqual([25_000, 50_000, 0])
    // The accounts of each "dont" line come from liasseTableLines: allowances (class 6) in the first box, reversals (class 7) in the second
    expect(cellByBox(form, 'UE')?.accounts).toEqual(['6815', '6816', '6817'])
    expect(cellByBox(form, 'UF')?.accounts).toEqual(['7815', '7816', '7817'])
    const reversed = buildForm2056({ movements: provisionMovements([]), register: [], balanceSheet: { regulated: null, riskCharges: null }, incomeStatement: null, statementAccounts: [{ code: '781500', debitCents: 0, creditCents: 12_000 }, { code: '787250', debitCents: 0, creditCents: 3_000 }] }, 2026)
    expect([v(reversed, 'UF'), v(reversed, 'UK'), v(reversed, 'UE')]).toEqual([12_000, 3_000, 0])
    expect(form.checks.find((c) => c.id === 'income-statement-dotations')).toMatchObject({ ok: true })
    expect(form.checks.find((c) => c.id === 'balance-sheet-risk-charges')).toMatchObject({ ok: true })
  })
})

describe('form 2056-SD of the millésime 2025', () => {
  const movements = provisionMovements([
    { entryId: 'an', reversalOfId: null, opening: true, code: '151100', debitCents: 0, creditCents: 100_000 },
    { entryId: 'e1', reversalOfId: null, opening: false, code: '151800', debitCents: 0, creditCents: 5_000 },
  ])
  const input = { movements, register: [], balanceSheet: { regulated: null, riskCharges: null }, incomeStatement: null, statementAccounts: null }

  it('has the line of the provisions for losses on futures markets (4J to 4M), in total II', () => {
    const form = buildForm2056(input, 2025)
    // 151800 moved: the line has no account of its own in the chart, to split by hand like the congés payés
    expect(cellByBox(form, '4K')).toMatchObject({ source: 'manual', value: null })
    expect([v(form, '4A'), v(form, '5W'), v(form, '5Z'), v(form, 'TV'), v(form, 'TX')]).toEqual([100_000, 5_000, 100_000, 5_000, 105_000])
    expect(cellByBox(buildForm2056({ ...input, movements: provisionMovements([]) }, 2025), '4M')).toMatchObject({ source: 'books', value: { kind: 'amount', euros: 0 } })
    expect(cellByBox(buildForm2056(input, 2026), '4J')).toBeUndefined()
  })
})

describe('form 2057-SD, échéances des créances et des dettes', () => {
  it('keeps the securities of account 27 out of the receivables: UT is the line BH of the balance sheet (275, 276)', () => {
    // PCG art. 1121-1: 271 and 272 autres titres immobilisés, 273 TIAP, 277 actions propres are not receivables
    const form = buildForm2057({
      accounts: [year('271100', 0, 500_000, 0), year('272100', 0, 400_000, 0), year('273000', 0, 300_000, 0), year('277100', 0, 200_000, 0), year('275000', 0, 80_000, 0), year('276100', 0, 90_000, 0), year('274000', 0, 70_000, 0)],
      receivableMaturities: null,
      debtMaturities: null,
      balanceSheetDebtsCents: 0,
    }, 2026)
    expect(cellByBox(form, 'UT')).toMatchObject({ value: { kind: 'amount', euros: 1700 }, accounts: ['275000', '276100'] })
    expect([v(form, 'UP'), v(form, 'VT')]).toEqual([70_000, 240_000])
  })

  it('puts the credit balances of 51 on VG, as liasseTableLines does (the heading of the overdrafts and bank loans at one year at most)', () => {
    const form = buildForm2057({ accounts: [year('512000', 0, 0, 10_000), year('514000', 0, 0, 20_000), year('519000', 0, 0, 30_000)], receivableMaturities: null, debtMaturities: null, balanceSheetDebtsCents: 60_000 }, 2026)
    expect(cellByBox(form, 'VG')).toMatchObject({ value: { kind: 'amount', euros: 600 }, accounts: ['512000', '514000', '519000'] })
  })

  it('reads PCG art. 821-1: a supplier in debit lowers 8B, a customer in credit lowers UX; 167 and 4191 go on no line', () => {
    const form = buildForm2057({
      accounts: [year('401000', 0, 0, 50_000), year('401200', 0, 8_000, 0), year('411000', 0, 90_000, 0), year('411200', 0, 0, 4_000), year('167400', 0, 0, 30_000), year('101000', -100_000, 0, 0), year('606000', 0, 7_000, 0)],
      receivableMaturities: null,
      debtMaturities: null,
      balanceSheetDebtsCents: 42_000,
    }, 2026)
    expect(cellByBox(form, '8B')).toMatchObject({ value: { kind: 'amount', euros: 420 }, accounts: ['401000', '401200'] })
    expect(cellByBox(form, 'UX')).toMatchObject({ value: { kind: 'amount', euros: 860 }, accounts: ['411000', '411200'] })
    expect(form.checks[0]).toMatchObject({ id: 'balance-sheet-debts', ok: true })
    // 167 (autres fonds propres) is listed; the capital and the charges are not receivables nor debts
    expect(form.warnings).toHaveLength(1)
    expect(form.warnings[0]).toContain('167400 (créditeur)')
    expect(form.warnings[0]).not.toContain('101000')
  })

  it('asks where 4088 goes (Fournisseurs or Dettes sur immobilisations), then takes the split typed and checks it', () => {
    const accounts = [year('401000', 0, 0, 10_000), year('408800', 0, 0, 6_000), year('404000', 0, 0, 20_000)]
    const asked = buildForm2057({ accounts, receivableMaturities: null, debtMaturities: null, balanceSheetDebtsCents: null }, 2026)
    expect(cellByBox(asked, '8B')).toMatchObject({ source: 'manual', hint: { kind: 'amount', euros: 100 } })
    expect(cellByBox(asked, '8J')).toMatchObject({ source: 'manual', hint: { kind: 'amount', euros: 200 } })
    expect(cellByBox(asked, '8J')?.note).toContain('4088')
    const split = buildForm2057({ accounts, receivableMaturities: null, debtMaturities: null, balanceSheetDebtsCents: null, answers: { relatedTo2057: { Fournisseurs: { '4088': 1_000 }, DettesSurImmobilisations: { '4088': 5_000 } } } }, 2026)
    expect([v(split, '8B'), v(split, '8J'), v(split, 'VY')]).toEqual([11_000, 25_000, 36_000])
    expect(split.checks.find((c) => c.id === 'related-4088')).toMatchObject({ ok: true })
    const wrong = buildForm2057({ accounts, receivableMaturities: null, debtMaturities: null, balanceSheetDebtsCents: null, answers: { relatedTo2057: { Fournisseurs: { '4088': 1_000 } } } }, 2026)
    expect(wrong.checks.find((c) => c.id === 'related-4088')).toMatchObject({ ok: false })
  })

  it('fills the renvois from form2057Footnotes: borrowings without accrued interest (1688) and overdrafts (51)', () => {
    const accounts = [year('164000', -800_000, 200_000, 300_000), year('168800', 0, 1_000, 2_000), year('512000', 0, 90_000, 95_000), year('167400', 0, 0, 50_000), year('455000', 0, 0, 70_000)]
    const form = buildForm2057({ accounts, receivableMaturities: null, debtMaturities: null, balanceSheetDebtsCents: null, partners: { naturalPersons: 1, legalPersons: 0 } }, 2026)
    expect([v(form, 'VJ'), v(form, 'VK')]).toEqual([300_000, 200_000])
    expect(cellByBox(form, 'VJ')?.note).toContain('1688, 51')
    // 8A holds 168800 too: VL asks for the part of the partners who are natural persons
    expect(cellByBox(form, 'VL')).toMatchObject({ source: 'manual', hint: { kind: 'amount', euros: 710 } })
    // The partners' current account alone, and only natural persons among the shareholders: the books say it
    const alone = buildForm2057({ accounts: [year('455000', 0, 0, 70_000)], receivableMaturities: null, debtMaturities: null, balanceSheetDebtsCents: null, partners: { naturalPersons: 1, legalPersons: 0 } }, 2026)
    expect(cellByBox(alone, 'VL')).toMatchObject({ source: 'books', value: { kind: 'amount', euros: 700 }, accounts: ['455000'] })
    const companies = buildForm2057({ accounts: [year('455000', 0, 0, 70_000)], receivableMaturities: null, debtMaturities: null, balanceSheetDebtsCents: null, partners: { naturalPersons: 0, legalPersons: 1 } }, 2026)
    expect(cellByBox(companies, 'VL')).toMatchObject({ source: 'record', value: { kind: 'amount', euros: 0 } })
    expect(cellByBox(alone, 'VF')).toMatchObject({ source: 'books', value: { kind: 'amount', euros: 0 } })
  })

  it('leaves out and lists the accounts no line takes (an advance received on 4191, a suspense account)', () => {
    const form = buildForm2057({ accounts: [year('419100', 0, 0, 10_000), year('471000', 0, 5_000, 0), year('401000', 0, 0, 20_000)], receivableMaturities: null, debtMaturities: null, balanceSheetDebtsCents: 30_000 }, 2026)
    expect(cellByBox(form, '8B')).toMatchObject({ value: { kind: 'amount', euros: 200 }, accounts: ['401000'] })
    expect(form.warnings.find((w) => w.includes('419100 (créditeur)'))).toContain('471000 (débiteur)')
  })

  const accounts = [
    year('274000', 300_000, 100_000, 50_000),
    year('411000', 0, 500_000, 380_000),
    year('416000', 0, 20_000, 0),
    year('445660', 0, 10_000, 0),
    year('486000', 0, 4_000, 0),
    year('401000', 0, 100_000, 160_000),
    year('404000', 0, 0, 30_000),
    year('421000', 0, 0, 25_000),
    year('512000', 0, 10_000, 15_000),
    year('164000', -800_000, 200_000, 0),
    year('455000', 0, 0, 70_000),
  ]
  const build = (over: Partial<Parameters<typeof buildForm2057>[0]> = {}) =>
    buildForm2057({ accounts, receivableMaturities: { overOneYearCents: 0 }, debtMaturities: null, balanceSheetDebtsCents: 1_330_000, ...over }, 2026)

  it('reads the gross amounts at the closing, receivables on the debit side and debts on the credit side', () => {
    const form = build()
    expect([v(form, 'UP'), v(form, 'VA'), v(form, 'UX'), v(form, 'VB'), v(form, 'VS')]).toEqual([350_000, 20_000, 120_000, 10_000, 4_000])
    expect([v(form, '8B'), v(form, '8J'), v(form, '8C'), v(form, 'VI')]).toEqual([60_000, 30_000, 25_000, 70_000])
    expect([v(form, 'VD'), v(form, 'VE')]).toEqual([100_000, 50_000])
    expect(cellByBox(form, 'VT')?.pending).toEqual(['Z1'])
  })

  it('splits the receivables when the annexe says none is due after a year, and asks otherwise', () => {
    const form = build()
    expect([v(form, 'UR'), v(form, 'US'), v(form, 'VV')]).toEqual([350_000, 0, 0])
    expect(cellByBox(build({ receivableMaturities: { overOneYearCents: 300_000 } }), 'UR')).toMatchObject({ source: 'manual' })
    expect(v(build({ receivableMaturities: { overOneYearCents: 300_000 } }), 'VV')).toBe(300_000)
    expect(cellByBox(build({ receivableMaturities: null }), 'VU')).toMatchObject({ source: 'manual' })
  })

  it('cannot tell the term at origin of the 164 loans: VG and VH by hand, with hints', () => {
    const form = build()
    expect(cellByBox(form, 'VG')).toMatchObject({ source: 'manual', hint: { kind: 'amount', euros: 50 } })
    expect(cellByBox(form, 'VH')).toMatchObject({ source: 'manual', hint: { kind: 'amount', euros: 6000 } })
    expect(cellByBox(form, 'VL')).toMatchObject({ source: 'manual', hint: { kind: 'amount', euros: 700 } })
  })

  it('ties the total of the debts to the balance sheet (EC)', () => {
    // VG and VH are by hand: the total covers the other lines (60 000 + 30 000 + 25 000 + 70 000)
    expect(v(build(), 'VY')).toBe(185_000)
    expect(build({ balanceSheetDebtsCents: 185_000 }).checks[0]).toMatchObject({ id: 'balance-sheet-debts', ok: true })
    expect(build().checks[0].ok).toBe(false)
  })
})

describe('form 2058-B-SD', () => {
  const register: ProvisionRegisterItem[] = [
    { label: 'Amende', category: 'RISK_CHARGE', accountCode: '151400', taxDeductible: false, movementCents: 20_000, closingCents: 20_000 },
    { label: 'Litige', category: 'RISK_CHARGE', accountCode: '151100', taxDeductible: true, movementCents: 50_000, closingCents: 50_000 },
    { label: 'Titres', category: 'FIXED_ASSET', accountCode: '296100', taxDeductible: false, movementCents: -8_000, closingCents: 0 },
  ]
  const form = buildForm2058B({ deficits: { known: true, openingCents: 500_000, imputedCents: 200_000, createdCents: 0 }, deficitsWhy: '', register }, 2026)

  it('follows the deficits in K4 to YK', () => {
    expect([v(form, 'K4'), v(form, 'K5'), v(form, 'K6'), v(form, 'YJ'), v(form, 'YK')]).toEqual([500_000, 200_000, 300_000, 0, 300_000])
  })

  it('puts the non deductible provisions of the register in the slots, totals YN and YO', () => {
    expect(v(form, '8X')).toBe(20_000)
    expect(v(form, '9E')).toBe(8_000)
    expect(v(form, 'YN')).toBe(20_000)
    expect(v(form, 'YO')).toBe(8_000)
    expect(cellByBox(form, 'YN')?.pending).toContain('ZV')
    expect(form.warnings).toHaveLength(2)
  })

  it('reads ZT in the paid-leave dotations of the year (4282, 4382), rounded to the euro; L1 stays to fill', () => {
    // Above 2^31 cents: 30 000 000,50 € of rights and 1 000 € of charges, the opening balance left out
    const accounts = [year('428200', -5_000_000, 5_000_000, 3_000_000_050), year('438200', 0, 0, 100_000), year('421000', 0, 0, 900_000)]
    const withBooks = buildForm2058B({ deficits: null, deficitsWhy: '', register: [], accounts }, 2026)
    expect(v(withBooks, 'ZT')).toBe(3_000_100_100)
    expect(cellByBox(withBooks, 'ZT')).toMatchObject({ source: 'books', accounts: ['428200', '438200'] })
    expect(cellByBox(withBooks, 'L1')?.source).toBe('manual')
    expect(cellByBox(form, 'ZT')?.source).toBe('manual')
  })

  it('fills L1 and the net amount of the components table from what the user typed (form2058BLeaveAndComponents)', () => {
    // 3 000 000 012,40 € to reintegrate at the opening, 1 000 000 004,10 € imputed: L1 3 000 000 012 €, 2 000 000 008 € left (above 2^31 cents)
    const answers = { components2058B: { components: { opening: 300_000_001_240, imputations: 100_000_000_410 } } }
    const typed = buildForm2058B({ deficits: null, deficitsWhy: '', register: [], answers }, 2026)
    expect(cellByBox(typed, 'L1')).toMatchObject({ source: 'answer', value: { kind: 'amount', euros: 3_000_000_012 } })
    const cells = typed.sections.find((s) => s.id === 'components')!.rows.flatMap((r) => r.cells)
    expect(cells.map((c) => [c.label, c.value && 'euros' in c.value ? c.value.euros : null])).toEqual([
      [expect.stringContaining('méthode par composants'), 3_000_000_012],
      ["Imputations de l'exercice", 1_000_000_004],
      ["Montant net à la fin de l'exercice", 2_000_000_008],
    ])
    // A deduction (negative) at the opening
    const deduction = buildForm2058B({ deficits: null, deficitsWhy: '', register: [], answers: { components2058B: { components: { opening: -500_000 } } } }, 2026)
    expect(v(deduction, 'L1')).toBe(-500_000)
  })
})

describe('form 2058-C-SD', () => {
  // Result 2025 of 10 000 €, allocated in 2026: 500 € legal reserve, 6 000 € dividends, the rest to report à nouveau
  const accounts = [
    year('110000', -20_000, 0, 350_000),
    year('120000', -1_000_000, 1_000_000, 0),
    year('106100', -100_000, 0, 50_000),
    year('457000', 0, 600_000, 600_000),
    year('611000', 0, 120_000, 0),
    year('613200', 0, 240_000, 0),
    year('622600', 0, 80_000, 0),
    year('622400', 0, 10_000, 0),
    year('626000', 0, 30_000, 0),
    year('635110', 0, 45_000, 0),
    year('637000', 0, 5_000, 0),
  ]
  const build = (approved: { year: number; dividendsCents: number; otherReservesCents: number } | null, over: Partial<Parameters<typeof buildForm2058C>[0]> = {}) =>
    buildForm2058C({ accounts, vat: vatTotals([]), approvedAllocation: approved, leasingCommitmentsCents: null, subsidiaries: { listed: 1, unreachable: 0 }, ...over }, 2026)

  it('reads the allocation of the previous result in the entries of the year; total I equals total II', () => {
    const form = build({ year: 2025, dividendsCents: 600_000, otherReservesCents: 0 })
    expect([v(form, '0C'), v(form, '0D'), v(form, '0F')]).toEqual([20_000, 1_000_000, 1_020_000])
    expect([v(form, 'ZB'), v(form, 'ZE'), v(form, 'ZG'), v(form, 'ZH')]).toEqual([50_000, 600_000, 370_000, 1_020_000])
    expect(form.checks.every((c) => c.ok)).toBe(true)
  })

  it('compares the dividends with the allocation voted', () => {
    expect(build({ year: 2025, dividendsCents: 500_000, otherReservesCents: 0 }).checks.find((c) => c.id === 'approved-dividends')).toMatchObject({ ok: false })
    expect(build(null).warnings.some((w) => w.includes('Aucune affectation votée'))).toBe(true)
  })

  it('details the external charges and taxes', () => {
    const form = build(null)
    // 6224 (rémunérations des transitaires) is a subdivision of 622, on SS (liasseTableLines); YV has no account of its own
    expect([v(form, 'YT'), v(form, 'XQ'), v(form, 'SS'), v(form, 'YV'), v(form, 'ST'), v(form, 'ZJ')]).toEqual([120_000, 240_000, 90_000, 0, 30_000, 480_000])
    expect([v(form, 'YW'), v(form, '9Z'), v(form, 'YX')]).toEqual([45_000, 5_000, 50_000])
    expect(cellByBox(form, 'ZR')?.value).toEqual({ kind: 'count', value: 1 })
    expect(cellByBox(form, 'ZK')).toMatchObject({ source: 'manual' })
  })

  it('gives ZK, the highest rate of the associés current accounts and loans of the register (form2058CMiscellaneous, partnerSums)', () => {
    expect(cellByBox(build(null, { partnerLoanRatesBp: [250, 375, null] }), 'ZK')).toMatchObject({ source: 'record', value: { kind: 'percent', hundredths: 375 } })
    expect(cellByBox(build(null, { partnerLoanRatesBp: [null] }), 'ZK')).toMatchObject({ source: 'record', value: { kind: 'percent', hundredths: 0 } })
    expect(cellByBox(build(null, { partnerLoanRatesBp: null }), 'ZK')).toMatchObject({ source: 'manual' })
  })

  it('reads ES on 6281 under condition: zero without it, asked, then the part typed', () => {
    expect(cellByBox(build(null), 'ES')).toMatchObject({ source: 'books', value: { kind: 'amount', euros: 0 } })
    const dues = [...accounts, year('628100', 0, 40_000, 0)]
    expect(cellByBox(build(null, { accounts: dues }), 'ES')).toMatchObject({ source: 'manual', hint: { kind: 'amount', euros: 400 } })
    const typed = build(null, { accounts: dues, answers: { conditional2058C: { CotisationsSyndicales: { '6281': 15_000 } } } })
    expect(cellByBox(typed, 'ES')).toMatchObject({ source: 'answer', value: { kind: 'amount', euros: 150 } })
    // The whole 6281 stays in ST, ES is a "dont" of it
    expect(v(typed, 'ST')).toBe(70_000)
  })

  it('reads ØB in the payslips of the exercice (the DSN), the 641 account being only a hint', () => {
    expect(cellByBox(build(null, { payroll: { grossCents: 3_600_000, payslips: 12 } }), '0B')).toMatchObject({ source: 'record', value: { kind: 'amount', euros: 36_000 } })
    expect(cellByBox(build(null), '0B')).toMatchObject({ source: 'books', value: { kind: 'amount', euros: 0 } })
    expect(cellByBox(build(null, { accounts: [...accounts, year('641100', 0, 500_000, 0)] }), '0B')).toMatchObject({ source: 'manual', hint: { kind: 'amount', euros: 5_000 } })
  })
})

describe('forms 2059-E-SD and 2059-F-SD', () => {
  it('use the codes of the régime normal and name its notice', () => {
    const e = buildValueAddedForm({
      form: { id: '2059-E', number: '2059-E-SD' },
      notice: '2032-NOT-SD',
      millesime: 2026,
      codes: VALUE_ADDED_CODES_2059E,
      fiscalYear: { startDate: '2026-01-01', endDate: '2026-12-31' },
      duration: { months: 12, days: 365 },
      accounts: [{ code: '706000', debitCents: 0, creditCents: 100_000 }],
      employees: null,
    })
    expect(v(e, 'OA')).toBe(100_000)
    expect(cellByBox(e, 'YP')?.note).toContain('2032-NOT-SD')
    expect(e.required.reason).toContain('2032-NOT-SD')
    const f = buildCapitalForm({
      form: { id: '2059-F', number: '2059-F-SD', title: 'Composition du capital social' },
      codes: CAPITAL_CODES_2059F,
      identifier: 'siret',
      company: { name: 'A', siren: '111111111', siret: null, legalType: 'SAS', address: null, endDate: '2026-12-31' },
      holders: [],
      compositionChecks: [],
    }, 2026)
    expect(cellByBox(f, 'P5')?.value).toEqual({ kind: 'count', value: 0 })
    expect(f.sections[0].rows.find((r) => r.label === 'N° SIRET')?.cells[0]).toMatchObject({ source: 'manual' })
  })
})
