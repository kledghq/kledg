/**
 * The corrective return of a filed return (corrective-return.ts), with the
 * real results of @kledg/law on 19 December 2026: CGI 1727 (0,20 % a month,
 * halved by a spontaneous corrective return, 1727 V; reduced by 30 % in an
 * audit, LPF L62; none within a twentieth of the base, 1727 II 4), CGI 1729
 * by conduct, CRPA L123-1, CGI 1729 B for the 1447, LPF L169, L174, L176
 * and R*196-1, R*196-2. Amounts above 2^31 cents where they matter.
 */

import { describe, expect, it } from 'vitest'
import { assessCorrection, type CorrectionFacts } from '../corrective-return'

const TODAY = '2026-12-19'
/** Above 2^31 cents. */
const BIG_SUMS = 3_000_000_000

const CA3: CorrectionFacts = {
  deadlineId: 'tva-ca3:2026-03',
  ruleId: 'tva-ca3',
  label: 'Déclaration de TVA de mars 2026',
  filingDueDate: '2026-04-21',
  dueDate: '2026-04-21',
  filedOn: '2026-04-20',
  paidOn: '2026-04-20',
  filedCents: 2_500_000_000,
  correctedCents: 2_600_000_000,
  periodEnd: '2026-03-31',
  conduct: 'good-faith',
  firstOffence: true,
  omissions: 0,
  correctionFiledOn: null,
}

const amounts = (a: ReturnType<typeof assessCorrection>) => a.lines.map((l) => [l.code, l.amountCents])

describe('assessCorrection', () => {
  it('a CA3 short by 1 000 000 €, in good faith: interest halved by the corrective return, no surcharge (droit à l’erreur), L62 for comparison, the limit of L176', () => {
    const a = assessCorrection(CA3, TODAY)
    expect(a).toMatchObject({ kind: 'vat', direction: 'more-duties', differenceCents: 100_000_000, complete: true, totalCents: 100_800_000 })
    // 8 months from May to December 2026 at 0,20 %: 16 000 €, halved by CGI 1727 V
    expect(amounts(a)).toEqual([
      ['duties', 100_000_000],
      ['interest', 800_000],
      ['surcharge', 0],
    ])
    expect(a.lines[1].law?.rule).toBe('lateInterest')
    expect(a.audit).toMatchObject({ interestCents: 1_120_000, reductionPercent: 30, law: { text: 'CGI, art. 1727, LPF, art. L62' } })
    expect(a.rightToError.applies).toBe(true)
    expect(a.correctBy).toMatchObject({ date: '2029-12-31', law: { text: 'LPF, art. L176' } })
    expect(a.claimBy).toBeNull()
    expect(a.steps[0]).toContain('1 000 000,00')
  })

  it('a deliberate failure, not a first error: the full interest and the 40 % of CGI 1729', () => {
    const a = assessCorrection({ ...CA3, conduct: 'deliberate', firstOffence: false }, TODAY)
    expect(amounts(a)).toEqual([
      ['duties', 100_000_000],
      ['interest', 1_600_000],
      ['surcharge', 40_000_000],
    ])
    expect(a.rightToError.applies).toBe(false)
  })

  it('a CA3 overpaid: no cost, the claim deadline of R*196-1 from the payment', () => {
    const a = assessCorrection({ ...CA3, correctedCents: 2_400_000_000 }, TODAY)
    expect(a).toMatchObject({ direction: 'less-duties', differenceCents: -100_000_000, lines: [] })
    expect(a.claimBy).toMatchObject({ date: '2028-12-31', law: { text: 'LPF, art. R*196-1' } })
  })

  it('the duties after correction not known: asked, nothing computed', () => {
    const a = assessCorrection({ ...CA3, correctedCents: null }, TODAY)
    expect(a.direction).toBe('unknown')
    expect(a.lines).toEqual([])
    expect(a.steps[0]).toContain('montant des droits après correction')
  })

  it('the IS short by less than a twentieth of the base: no interest (CGI 1727, II, 4), limit of L169', () => {
    const a = assessCorrection(
      { ...CA3, deadlineId: 'liasse:2025-12-31', ruleId: 'liasse', filingDueDate: '2026-05-20', dueDate: '2026-05-15', filedOn: '2026-05-10', filedCents: 1_000_000, correctedCents: 1_030_000, periodEnd: '2025-12-31', base: { filedCents: 4_000_000, correctedCents: 4_120_000 } },
      TODAY,
    )
    expect(amounts(a)).toEqual([
      ['duties', 30_000],
      ['interest', 0],
      ['surcharge', 0],
    ])
    expect(a.forms).toContain('2572')
    expect(a.correctBy).toMatchObject({ date: '2028-12-31', law: { text: 'LPF, art. L169' } })
  })

  it('a 1447-C: the fine of CGI 1729 B, none for a first error repaired, 15 € an omission with its minimum otherwise; the CFE claim of R*196-2', () => {
    const f = { ...CA3, deadlineId: 'cfe-1447c:2026', ruleId: 'cfe-1447c', filedCents: null, correctedCents: null, periodEnd: '2026-12-31', omissions: 3, rollCollectionDate: '2027-10-31' }
    const first = assessCorrection(f, TODAY)
    expect(first).toMatchObject({ direction: 'no-duties', correctBy: { date: '2030-12-31', law: { text: 'LPF, art. L174 (version June-December 2026)' } }, claimBy: { date: '2028-12-31', law: { text: 'LPF, art. R*196-2' } } })
    expect(amounts(first)).toEqual([['fine', 0]])
    expect(amounts(assessCorrection({ ...f, firstOffence: false }, TODAY))).toEqual([['fine', 6_000]])
  })

  it('a DAS2: 50 % of the sums left out (CGI 1736, I, 1), none for a first breach made good before the end of the year it was due', () => {
    const das2 = { ...CA3, deadlineId: 'das2:2025', ruleId: 'das2', filingDueDate: '2026-05-05', dueDate: '2026-05-05', filedOn: '2026-05-04', filedCents: null, correctedCents: BIG_SUMS, periodEnd: '2025-12-31' }
    const first = assessCorrection(das2, TODAY)
    expect(first).toMatchObject({ direction: 'no-duties', complete: true, correctBy: null })
    expect(first.lines[0]).toMatchObject({ code: 'fine', amountCents: 0, law: { available: true, rule: 'undeclaredSumsFine' } })
    expect(first.lines[0].detail).toContain('31/12/2026')
    expect(assessCorrection({ ...das2, firstOffence: false }, TODAY).lines[0]).toMatchObject({ amountCents: 1_500_000_000 })
    // Filed after the end of 2026: the first breach is no longer waived
    expect(assessCorrection({ ...das2, correctionFiledOn: '2027-01-04' }, '2027-01-05').lines[0]).toMatchObject({ amountCents: 1_500_000_000 })
    // The sums not given: no amount, the line asks for them
    expect(assessCorrection({ ...das2, correctedCents: null }, TODAY)).toMatchObject({ complete: false, lines: [{ amountCents: null }] })
  })

  it('a 2777: interest and surcharge apply; it can be corrected until the end of the third year (LPF L169 A)', () => {
    const a = assessCorrection({ ...CA3, deadlineId: 'dividendes-2777:2026-05', ruleId: 'dividendes-2777', dueDate: '2026-06-15', filingDueDate: '2026-06-15', filedOn: '2026-06-10', filedCents: 100_000, correctedCents: 150_000, periodEnd: '2026-06-15' }, TODAY)
    expect(amounts(a)).toEqual([
      ['duties', 50_000],
      ['interest', 300],
      ['surcharge', 0],
    ])
    expect(a.correctBy).toMatchObject({ date: '2029-12-31', law: { available: true, rule: 'reassessmentLimit', text: 'LPF, art. L169 A, LPF, art. L169' } })
  })

  it('the corrective return filed by the user: the interest stops at its day', () => {
    const a = assessCorrection({ ...CA3, correctionFiledOn: '2026-09-10' }, TODAY)
    // May to September: 5 months at 0,20 % on 1 000 000 €, halved
    expect(a.lines.find((l) => l.code === 'interest')?.amountCents).toBe(500_000)
  })
})
