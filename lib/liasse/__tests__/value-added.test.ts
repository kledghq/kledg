/**
 * Form 2033-E-SD 2026, "Détermination des effectifs et de la valeur
 * ajoutée" (lib/liasse/value-added.ts). Sources: form n° 2033-E-SD 2026 and
 * notice 2033-NOT-SD, through F2033_<millésime>_2033_e of @kledg/law (accounts of
 * each line: 701 to 709, 751, 752 to 758 except 755, 741, 603 and 713, 601
 * to 609 except 603, 651 to 658 except 655; 757, 613, 742, 63... under a
 * condition); the form is due above the CVAE threshold of CGI art. 1586 ter
 * (152 500 € of chiffre d'affaires ramené à douze mois, cvaeLiability);
 * BOI-CVAE-BASE-20.
 */

import { describe, expect, it } from 'vitest'
import { cellByBox, eurosOf } from '../cells'
import { buildValueAddedForm, quarterEndHeadcounts, VALUE_ADDED_CODES_2033E, type ValueAddedInput } from '../value-added'

const acc = (code: string, debitCents: number, creditCents: number) => ({ code, debitCents, creditCents })

const ACCOUNTS = [
  acc('706000', 0, 30_000_000),
  acc('709000', 500_000, 0),
  acc('751000', 0, 200_000),
  acc('758000', 0, 100_000),
  acc('755000', 0, 900_000),
  acc('740000', 0, 300_000),
  acc('603700', 400_000, 0),
  acc('713000', 0, 100_000),
  acc('607000', 6_000_000, 0),
  acc('603100', 0, 0),
  acc('613200', 1_200_000, 0),
  acc('622600', 800_000, 0),
  acc('626000', 100_000, 0),
  acc('635110', 150_000, 0),
  acc('651000', 50_000, 0),
  acc('655000', 70_000, 0),
  acc('641000', 9_000_000, 0),
]

const input = (overrides: Partial<ValueAddedInput> = {}): ValueAddedInput => ({
  form: { id: '2033-E', number: '2033-E-SD' },
  notice: '2033-NOT-SD',
  millesime: 2026,
  codes: VALUE_ADDED_CODES_2033E,
  fiscalYear: { startDate: '2026-01-01', endDate: '2026-12-31' },
  duration: { months: 12, days: 365 },
  accounts: ACCOUNTS,
  employees: { value: 3, from: 'approval' },
  ...overrides,
})

describe('form 2033-E-SD, valeur ajoutée', () => {
  const form = buildValueAddedForm(input())
  /** The box, in whole euros on the form, written in cents like the fixtures. */
  const inCents = (euros: number | null) => (euros === null ? null : euros * 100)
  const v = (box: string) => inCents(eurosOf(cellByBox(form, box)))

  it('reads each line from the accounts the notice names', () => {
    expect(v('108')).toBe(29_500_000) // 706 less the rabais of 709
    expect(v('118')).toBe(200_000)
    expect(v('115')).toBe(100_000) // 758, not 755 (quotes-parts de résultat sur opérations faites en commun)
    expect(v('113')).toBe(300_000)
    expect(v('121')).toBe(6_000_000)
    expect(v('125')).toBe(900_000) // 622 and 626; the rent of 613 has its own line
    expect(v('148')).toBe(50_000) // 651, not 655
  })

  it('never adds an account the notice gives under a condition, and names it on each box it may go to', () => {
    const conditional = buildValueAddedForm(input({ accounts: [...ACCOUNTS, acc('757000', 0, 400_000)] }))
    // 757: plus-value of a disposal, in 119 when the disposal is part of the normal activity, else in 115
    expect(eurosOf(cellByBox(conditional, '115'))).toBe(1_000)
    expect(cellByBox(conditional, '115')?.note).toContain('757000')
    expect(cellByBox(conditional, '119')).toMatchObject({ source: 'manual', hint: { kind: 'amount', euros: 4_000 } })
    // 613: in 125 or 310 depending on the lease
    expect(cellByBox(form, '125')?.note).toContain('613200')
  })

  it('nets 603 and 713 into one variation of stocks', () => {
    expect(v('111')).toBe(0)
    expect(v('145')).toBe(300_000)
  })

  it('leaves what the accounts do not say to fill by hand, with a hint from the books', () => {
    expect(cellByBox(form, '119')).toMatchObject({ source: 'manual', value: null })
    expect(cellByBox(form, '310')).toMatchObject({ source: 'manual', hint: { kind: 'amount', euros: 12_000 } })
    expect(cellByBox(form, '133')).toMatchObject({ source: 'manual', hint: { kind: 'amount', euros: 1500 } })
  })

  it('computes the totals and the value added, saying which boxes are still to add', () => {
    expect(v('106')).toBe(29_700_000)
    expect(cellByBox(form, '106')?.pending).toEqual(['119'])
    expect(v('144')).toBe(400_000)
    expect(v('152')).toBe(7_250_000) // 607, variation of stocks, 622 and 626, 651
    expect(v('137')).toBe(29_700_000 + 400_000 - 7_250_000)
    expect(cellByBox(form, '137')?.pending).toEqual(['119', '143', '153', '310', '133', '128', '135', '150'])
    expect(cellByBox(form, '022')).toMatchObject({ value: { kind: 'amount', euros: 297_000 } })
  })

  it('takes the headcount answered on the approval, and asks for it otherwise', () => {
    expect(cellByBox(form, '376')).toMatchObject({ source: 'answer', value: { kind: 'count', value: 3 } })
    expect(cellByBox(buildValueAddedForm(input({ employees: null })), '376')).toMatchObject({ source: 'manual' })
    expect(cellByBox(form, '657')).toMatchObject({ source: 'manual' })
  })

  it('is due above 152 500 € of chiffre d\'affaires ramené à douze mois', () => {
    expect(form.required.value).toBe(true)
    const small = buildValueAddedForm(input({ accounts: [acc('706000', 0, 7_000_000)], duration: { months: 6, days: 181 } }))
    // 70 000 € over six months is 140 000 € for twelve: not due
    expect(small.required).toMatchObject({ value: false })
    expect(small.required.reason).toContain('140')
    expect(cellByBox(small, '022')).toMatchObject({ value: { kind: 'amount', euros: 140_000 } })
  })
})

describe('form 2033-E-SD of the millésime 2025', () => {
  const accounts = [...ACCOUNTS, acc('791000', 0, 250_000)]
  const form2025 = buildValueAddedForm(input({ millesime: 2025, accounts, fiscalYear: { startDate: '2024-07-01', endDate: '2025-06-30' } }))
  const form2026 = buildValueAddedForm(input({ accounts }))

  it('has the lines 105 (total 1) and 116 (total 2) of the transfers of charges, to fill by hand with the balance of 79', () => {
    expect(cellByBox(form2025, '105')).toMatchObject({ source: 'manual', value: null, hint: { kind: 'amount', euros: 2_500 } })
    expect(cellByBox(form2025, '116')).toMatchObject({ source: 'manual', value: null, hint: { kind: 'amount', euros: 2_500 } })
    expect(cellByBox(form2025, '106')?.pending).toEqual(['119', '105'])
    expect(cellByBox(form2025, '144')?.pending).toEqual(['143', '116', '153'])
    // The totals of the form of 2025 (form2033EValueAdded, millésime 2025): the same amounts as 2026 while 105 and 116 are blank
    expect(eurosOf(cellByBox(form2025, '137'))).toBe(eurosOf(cellByBox(form2026, '137')))
  })

  it('has no such line on the millésime 2026', () => {
    expect(cellByBox(form2026, '105')).toBeUndefined()
    expect(cellByBox(form2026, '116')).toBeUndefined()
  })
})

describe('form 2033-E-SD of a year closing after the CVAE (GAPS 182)', () => {
  it('leaves the CVAE cadre out for an exercice closed in 2030, without throwing', () => {
    const form = buildValueAddedForm(input({ fiscalYear: { startDate: '2030-01-01', endDate: '2030-12-31' } }))
    expect(form.sections.map((s) => s.id)).not.toContain('cvae')
    expect(form.warnings.join('\n')).toContain('La CVAE n’existe plus pour 2030')
    expect(eurosOf(cellByBox(form, '137'))).not.toBeNull()
  })
})

describe('form 2033-E-SD, déclaration des effectifs from the payroll contracts', () => {
  const contracts = [
    { kind: 'permanent', startDate: '2025-06-01', endDate: null },
    { kind: 'fixed_term', startDate: '2026-02-01', endDate: '2026-07-31' },
    { kind: 'corporate_officer', startDate: '2020-01-01', endDate: null },
  ]

  it('counts the contrats de travail at the end of each quarter, officers left out', () => {
    expect(quarterEndHeadcounts({ startDate: '2026-01-01', endDate: '2026-12-31' }, contracts, true)).toEqual({ days: ['2026-03-31', '2026-06-30', '2026-09-30', '2026-12-31'], headcounts: [2, 2, 1, 1] })
    // A short exercice: its closing day
    expect(quarterEndHeadcounts({ startDate: '2026-11-01', endDate: '2026-12-31' }, contracts, true)?.days).toEqual(['2026-12-31'])
    // Salaries booked without a contract: not known
    expect(quarterEndHeadcounts({ startDate: '2026-01-01', endDate: '2026-12-31' }, [], true)).toBeNull()
  })

  it('takes 376 as the average form2033EValueAdded computes, and 022 from its workforce declaration', () => {
    const quarterEnds = quarterEndHeadcounts({ startDate: '2026-01-01', endDate: '2026-12-31' }, contracts, true)
    const form = buildValueAddedForm(input({ quarterEnds }))
    expect(cellByBox(form, '376')).toMatchObject({ source: 'record', value: { kind: 'count', value: 1.5 } })
    expect(form.warnings.some((w) => w.includes('(3)') && w.includes('(1,5)'))).toBe(true)
    expect(eurosOf(cellByBox(form, '022'))).toBe(eurosOf(cellByBox(buildValueAddedForm(input()), '022')))
  })
})
