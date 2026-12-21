/**
 * The obligations that act on the payslip, computed through @kledg/law (no mock): the employer's sick pay (C. trav.
 * art. L1226-1, D1226-1 to D1226-5), the indemnity of rupture and its employer contribution (CSS art. L242-1, II, 7°;
 * L137-12, 40 % from 31 December 2025), the collective health cover (CSS art. L911-7, D911-2, R242-1-6, L911-8), the
 * forfait social (L137-15, L137-16), the transport passes (C. trav. art. R3261-1, R3261-4, R3261-9). Checked by hand
 * on March and April 2026: PASS 48 060 € a year.
 */

import { describe, expect, it } from 'vitest'
import { computePayslip, NO_ELEMENTS, type PayslipInput, type StoppageFacts } from '../compute-payslip'
import { payrollEntryLines } from '../payroll-entry'

const EMPLOYER: PayslipInput['employer'] = { headcount: 5, previousHeadcounts: [5, 5, 4, 3, 2], accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null }
const CADRE: PayslipInput['contract'] = { kind: 'permanent', executive: true, startDate: '2024-01-15', endDate: null, monthlyGrossCents: 600_000, workingTimeShare: 1, withholdingRateBp: 1_000 }
const NON_CADRE: PayslipInput['contract'] = { kind: 'permanent', executive: false, startDate: '2025-09-01', endDate: null, monthlyGrossCents: 250_000, workingTimeShare: 1, withholdingRateBp: null }
const OFFICER: PayslipInput['contract'] = { kind: 'corporate_officer', office: 'sas_officer', executive: true, startDate: '2024-01-01', endDate: null, monthlyGrossCents: 300_000, workingTimeShare: 1, withholdingRateBp: 0 }
const HEALTH = { monthlyCents: 6_000, employerCents: 3_000, act: 'agreement' as const }

const balanced = (p: ReturnType<typeof computePayslip>) => {
  const lines = payrollEntryLines([p])
  return lines.reduce((s, l) => s + l.debitCents - l.creditCents, 0)
}

describe('sick pay (maintien de salaire)', () => {
  // Off from 10 March to 15 April 2026, two years of service: 7 waiting days, then 90 % (D1226-1, D1226-2).
  const stoppage: StoppageFacts = { id: 's1', reason: '01', lastWorkedDay: '2026-03-09', expectedEndDate: '2026-04-15', returnDate: null, certifiedWithin48Hours: true, allowancesBeforeCents: 0 }
  // Daily pay of 6 000 € × 12 / 365 = 197,26 €.
  const march = computePayslip({ month: '2026-03', contract: CADRE, employer: EMPLOYER, elements: { ...NO_ELEMENTS, sickAllowancesCents: 100_000 }, stoppages: [stoppage] })

  it('pays 90 % of the days after the waiting period, less the daily allowances of the month', () => {
    // 22 days in March, 15 after the waiting period: 15 × 0,9 × 197,26 € = 2 663,01 €, less 1 000 €.
    expect(march.items.find((i) => i.key === 'maintien-salaire')?.amountCents).toBe(166_301)
    expect(march.grossCents).toBe(766_301)
    expect(march.notes.some((n) => n.includes('7 jours de carence'))).toBe(true)
  })

  it('continues the stoppage in the next month from what was paid', () => {
    const april = computePayslip({ month: '2026-04', contract: CADRE, employer: EMPLOYER, elements: { ...NO_ELEMENTS, sickAllowancesCents: 80_000 }, stoppages: [{ ...stoppage, allowancesBeforeCents: 100_000 }] })
    // 37 days to 15 April, 30 at 90 %: 5 326,02 € less 1 800 € of allowances, less the 1 663,01 € of March.
    expect(april.items.find((i) => i.key === 'maintien-salaire')?.amountCents).toBe(186_301)
  })

  it('pays nothing under one year of service', () => {
    const p = computePayslip({ month: '2026-03', contract: NON_CADRE, employer: EMPLOYER, stoppages: [stoppage] })
    expect(p.items.some((i) => i.key === 'maintien-salaire')).toBe(false)
    expect(p.notes.some((n) => n.includes('moins d’un an d’ancienneté'))).toBe(true)
  })

  it('leaves out a maternity leave and a corporate officer', () => {
    expect(computePayslip({ month: '2026-03', contract: CADRE, employer: EMPLOYER, stoppages: [{ ...stoppage, reason: '02' }] }).items.some((i) => i.key === 'maintien-salaire')).toBe(false)
    expect(computePayslip({ month: '2026-03', contract: OFFICER, employer: EMPLOYER, stoppages: [stoppage] }).items.some((i) => i.key === 'maintien-salaire')).toBe(false)
  })
})

describe('indemnity of rupture', () => {
  const ending = { ...CADRE, endDate: '2026-03-31' }

  it('pays the excluded part outside the gross and the employer contribution of 40 % on it (rupture conventionnelle)', () => {
    const p = computePayslip({ month: '2026-03', contract: ending, employer: EMPLOYER, elements: { ...NO_ELEMENTS, terminationIndemnityCents: 1_000_000, terminationConventionalCents: 800_000, terminationKind: 'agreed_termination' } })
    expect(p.items.find((i) => i.key === 'indemnite-rupture')?.amountCents).toBe(200_000)
    expect(p.exemptItems).toEqual([expect.objectContaining({ key: 'indemnite-rupture-exoneree', amountCents: 800_000, account: '6414' })])
    const c = p.lines.find((l) => l.key === 'contribution-patronale-rupture')
    expect([c?.baseCents, c?.employerRateBp, c?.employerCents]).toEqual([800_000, 4_000, 320_000])
    expect(p.netPayCents).toBe(p.netBeforeTaxCents - p.withholdingCents + 800_000)
    expect(balanced(p)).toBe(0)
  })

  it('bears no employer contribution on a dismissal', () => {
    const p = computePayslip({ month: '2026-03', contract: ending, employer: EMPLOYER, elements: { ...NO_ELEMENTS, terminationIndemnityCents: 1_000_000, terminationConventionalCents: 800_000, terminationKind: 'dismissal' } })
    expect(p.lines.some((l) => l.key === 'contribution-patronale-rupture')).toBe(false)
    expect(p.exemptItems[0]?.amountCents).toBe(800_000)
  })

  it('excludes nothing above ten yearly ceilings (30 million euros)', () => {
    const p = computePayslip({ month: '2026-03', contract: ending, employer: EMPLOYER, elements: { ...NO_ELEMENTS, terminationIndemnityCents: 3_000_000_000, terminationKind: 'agreed_termination' } })
    expect(p.exemptItems).toEqual([])
    expect(p.items.find((i) => i.key === 'indemnite-rupture')?.amountCents).toBe(3_000_000_000)
    expect(p.lines.some((l) => l.key === 'contribution-patronale-rupture')).toBe(false)
    expect(balanced(p)).toBe(0)
  })

  it('takes the part not taxable from CGI art. 80 duodecies and the CSG base from CSS art. L136-1-1, III, 5°', () => {
    // 20 000 € of a rupture conventionnelle, 72 000 € paid in 2025, a conventional indemnity of 5 000 €: twice the pay
    // of the year before covers it all (within 6 PASS), so it is wholly not taxable and excluded from contributions
    // (within 2 PASS), but the CSG and CRDS bear the 15 000 € above the conventional amount, without the 1,75 %.
    const previousPay = { last12MonthsCents: 12 * 600_000, months: 12, last3MonthsCents: 3 * 600_000, leavePeriodCents: 0, previousYearCents: 12 * 600_000 }
    const without = computePayslip({ month: '2026-03', contract: ending, employer: EMPLOYER, previousPay })
    const p = computePayslip({ month: '2026-03', contract: ending, employer: EMPLOYER, previousPay, elements: { ...NO_ELEMENTS, terminationIndemnityCents: 2_000_000, terminationConventionalCents: 500_000, terminationKind: 'agreed_termination' } })
    expect(p.exemptItems).toEqual([expect.objectContaining({ key: 'indemnite-rupture-exoneree', amountCents: 2_000_000 })])
    expect(p.items.some((i) => i.key === 'indemnite-rupture')).toBe(false)
    const csg = (q: typeof p) => q.lines.find((l) => l.key === 'csg-deductible')?.baseCents ?? 0
    expect(csg(p) - csg(without)).toBe(1_500_000)
    // The CSG on a sum not taxable is not deductible: the net taxable pay is that of the month without the indemnity.
    expect(p.taxableCents).toBe(without.taxableCents)
    expect(p.notes.some((n) => /20\s000\s€ non imposables et 0\s€ imposables/.test(n) && /15\s000\s€ soumis à la CSG/.test(n))).toBe(true)
    expect(balanced(p)).toBe(0)
  })

  it('makes the indemnity of a rupture conventionnelle taxable when the employee may claim a pension', () => {
    const previousPay = { last12MonthsCents: 12 * 600_000, months: 12, last3MonthsCents: 3 * 600_000, leavePeriodCents: 0, previousYearCents: 12 * 600_000 }
    const p = computePayslip({ month: '2026-03', contract: ending, employer: EMPLOYER, previousPay, elements: { ...NO_ELEMENTS, terminationIndemnityCents: 2_000_000, terminationPensionEntitled: true, terminationKind: 'agreed_termination' } })
    expect(p.exemptItems).toEqual([])
    expect(p.items.find((i) => i.key === 'indemnite-rupture')?.amountCents).toBe(2_000_000)
    expect(p.lines.some((l) => l.key === 'contribution-patronale-rupture')).toBe(false)
  })

  it('takes half of a dismissal indemnity as not taxable without the pay of the year before in Kledg', () => {
    const p = computePayslip({ month: '2026-03', contract: ending, employer: EMPLOYER, elements: { ...NO_ELEMENTS, terminationIndemnityCents: 1_000_000, terminationKind: 'dismissal' } })
    expect(p.exemptItems.map((i) => i.amountCents)).toEqual([500_000])
    expect(p.items.find((i) => i.key === 'indemnite-rupture')?.amountCents).toBe(500_000)
    expect(p.notes.some((n) => n.startsWith('Aucune paie de 2025 dans Kledg'))).toBe(true)
    expect(p.notes.some((n) => n.startsWith('Licenciement'))).toBe(true)
  })

  it('is paid only in the month the contract ends', () => {
    expect(() => computePayslip({ month: '2026-03', contract: CADRE, employer: EMPLOYER, elements: { ...NO_ELEMENTS, terminationIndemnityCents: 100_000, terminationKind: 'dismissal' } })).toThrow(/mois où le contrat prend fin/)
  })

  it('puts the legal dismissal indemnity on the last payslip from the reason of the end and the previous payslips', () => {
    // CADRE: from 15 January 2024 to 31 March 2026, 26 complete months; 6 000 € a month: a quarter of a month a year.
    const previousPay = { last12MonthsCents: 12 * 600_000, months: 12, last3MonthsCents: 3 * 600_000, leavePeriodCents: 9 * 600_000 }
    const p = computePayslip({ month: '2026-03', contract: { ...ending, endReason: '020' }, employer: EMPLOYER, previousPay })
    const legal = Math.round((600_000 * 26) / 12 / 4)
    expect(p.exemptItems).toEqual([expect.objectContaining({ key: 'indemnite-rupture-exoneree', amountCents: legal })])
    expect(p.notes.some((n) => n.includes('Indemnité légale de licenciement') && n.includes('Kledg la porte sur le bulletin'))).toBe(true)
    expect(p.lines.some((l) => l.key === 'contribution-patronale-rupture')).toBe(false)
    expect(balanced(p)).toBe(0)
    // A faute grave gives none.
    const grave = computePayslip({ month: '2026-03', contract: { ...ending, endReason: '087' }, employer: EMPLOYER, previousPay })
    expect(grave.exemptItems).toEqual([])
    expect(grave.notes.some((n) => n.includes('pas d’indemnité légale de licenciement'))).toBe(true)
  })

  it('tells the shortfall of an agreed indemnity under the legal floor (L1237-13)', () => {
    const previousPay = { last12MonthsCents: 12 * 600_000, months: 12, last3MonthsCents: 3 * 600_000, leavePeriodCents: 0 }
    const p = computePayslip({ month: '2026-03', contract: { ...ending, endReason: '043' }, employer: EMPLOYER, previousPay, elements: { ...NO_ELEMENTS, terminationIndemnityCents: 100_000, terminationKind: 'agreed_termination' } })
    expect(p.notes.some((n) => /il manque 2\s250\s€/.test(n))).toBe(true)
  })

  it('pays the indemnité compensatrice of the leave not taken in the last month', () => {
    const previousPay = { last12MonthsCents: 0, months: 0, last3MonthsCents: 0, leavePeriodCents: 9 * 600_000 }
    const p = computePayslip({ month: '2026-03', contract: ending, employer: EMPLOYER, previousPay, elements: { ...NO_ELEMENTS, leaveDaysOwed: 5 } })
    const item = p.items.find((i) => i.key === 'indemnite-conges-payes')
    // June 2025 to March 2026: 10 months, 25 days; a tenth of 60 000 € for 5 days of 25 (1 200 €) against 6 000 × 5 / 26.
    expect(item?.amountCents).toBe(120_000)
    expect(() => computePayslip({ month: '2026-03', contract: CADRE, employer: EMPLOYER, elements: { ...NO_ELEMENTS, leaveDaysOwed: 5 } })).toThrow(/mois où le contrat prend fin/)
  })

  it('tells the portabilité of the health cover in the last month', () => {
    const p = computePayslip({ month: '2026-03', contract: { ...NON_CADRE, endDate: '2026-03-31' }, employer: { ...EMPLOYER, healthCover: HEALTH } })
    // Contract from 1 September 2025 to 31 March 2026: seven months (CSS art. L911-8).
    expect(p.notes.some((n) => n.includes('7 mois') && n.includes('31 octobre 2026'))).toBe(true)
  })
})

describe('employer prévoyance in the net taxable pay (CGI art. 83, 1° quater)', () => {
  it('adds the employer health share and the deductible contributions above the limit of the month', () => {
    const base = computePayslip({ month: '2026-03', contract: CADRE, employer: EMPLOYER })
    const p = computePayslip({ month: '2026-03', contract: CADRE, employer: { ...EMPLOYER, healthCover: { monthlyCents: 80_000, employerCents: 40_000, act: 'agreement' } } })
    // Limit: 5 % of the ceiling of March (4 005 €) and 2 % of 6 000 €, 320,25 €; deductible: 400 € of the employee and
    // 60,08 € of death cover, 139,83 € above. Net taxable: + 400 € employer share + 139,83 € − 400 € employee share
    // − 27,20 € of deductible CSG on the employer share.
    expect(p.taxableCents - base.taxableCents).toBe(40_000 + 13_983 - 40_000 - 2_720)
    expect(p.notes.some((n) => /139,83\s€/.test(n) && n.includes('83, 1° quater'))).toBe(true)
  })
})

describe('collective health cover', () => {
  it('puts the cover on the payslip, its employer part in the CSG base, the forfait social and the net taxable pay', () => {
    const without = computePayslip({ month: '2026-03', contract: NON_CADRE, employer: { ...EMPLOYER, headcount: 15, previousHeadcounts: [15, 15, 15, 15, 15] } })
    const p = computePayslip({ month: '2026-03', contract: NON_CADRE, employer: { ...EMPLOYER, headcount: 15, previousHeadcounts: [15, 15, 15, 15, 15], healthCover: HEALTH } })
    const m = p.lines.find((l) => l.key === 'mutuelle')
    expect([m?.employeeCents, m?.employerCents, m?.collector, m?.chargeAccount]).toEqual([3_000, 3_000, 'sante', '6452'])
    expect(p.lines.find((l) => l.key === 'csg-deductible')?.baseCents).toBe((without.lines.find((l) => l.key === 'csg-deductible')?.baseCents ?? 0) + 3_000)
    // 8 % of 30 € from eleven employees (CSS art. L137-15, L137-16).
    expect(p.lines.find((l) => l.key === 'forfait-social')?.employerCents).toBe(240)
    expect(p.socialNetCents).toBe(p.grossCents - p.employeeContributionsCents)
    expect(balanced(p)).toBe(0)
  })

  it('warns when the employer pays less than half', () => {
    const p = computePayslip({ month: '2026-03', contract: NON_CADRE, employer: { ...EMPLOYER, healthCover: { ...HEALTH, employerCents: 2_500 } } })
    expect(p.notes.some((n) => n.includes('sous la moitié'))).toBe(true)
  })

  it('admits a waiver of D911-2 with its proof, and refuses a CDD waiver the act does not provide', () => {
    const waived = computePayslip({ month: '2026-03', contract: NON_CADRE, employer: { ...EMPLOYER, healthCover: HEALTH }, healthCoverWaiver: { kind: 'individual_insurance', proofGiven: true, providedByAct: false, until: null } })
    expect(waived.lines.some((l) => l.key === 'mutuelle')).toBe(false)
    expect(waived.notes.some((n) => n.includes('D911-2'))).toBe(true)
    const refused = computePayslip({ month: '2026-03', contract: { ...NON_CADRE, kind: 'fixed_term', endDate: '2026-08-31' }, employer: { ...EMPLOYER, healthCover: HEALTH }, healthCoverWaiver: { kind: 'fixed_term_under_12_months', proofGiven: true, providedByAct: false, until: null } })
    expect(refused.lines.some((l) => l.key === 'mutuelle')).toBe(true)
    expect(refused.notes.some((n) => n.includes('R242-1-6'))).toBe(true)
  })

  it('is not due to a corporate officer', () => {
    expect(computePayslip({ month: '2026-03', contract: OFFICER, employer: { ...EMPLOYER, healthCover: HEALTH } }).lines.some((l) => l.key === 'mutuelle')).toBe(false)
  })
})

describe('intéressement and participation', () => {
  it('bears no forfait social under 50 employees, but CSG and income tax', () => {
    const base = computePayslip({ month: '2026-03', contract: NON_CADRE, employer: EMPLOYER })
    const p = computePayslip({ month: '2026-03', contract: NON_CADRE, employer: EMPLOYER, elements: { ...NO_ELEMENTS, incentiveBonusCents: 100_000 } })
    expect(p.lines.some((l) => l.key.startsWith('forfait-social'))).toBe(false)
    expect(p.grossCents).toBe(base.grossCents)
    expect(p.lines.find((l) => l.key === 'crds')?.baseCents).toBe((base.lines.find((l) => l.key === 'crds')?.baseCents ?? 0) + 100_000)
    expect(p.exemptItems).toEqual([expect.objectContaining({ key: 'interessement', amountCents: 100_000, account: '6414' })])
    expect(balanced(p)).toBe(0)
  })

  it('bears the forfait social of 20 % in a company bound to participation', () => {
    const big = { ...EMPLOYER, headcount: 300, previousHeadcounts: [300, 300, 300, 300, 300] }
    const p = computePayslip({ month: '2026-03', contract: NON_CADRE, employer: big, elements: { ...NO_ELEMENTS, incentiveBonusCents: 100_000, profitSharingCents: 50_000 } })
    expect(p.lines.find((l) => l.key === 'forfait-social-interessement')?.employerCents).toBe(20_000)
    expect(p.lines.find((l) => l.key === 'forfait-social-participation')?.employerCents).toBe(10_000)
    expect(p.exemptItems.find((i) => i.key === 'participation')?.account).toBe('4246')
    expect(balanced(p)).toBe(0)
  })
})

describe('transport passes', () => {
  it('refunds half of the passes, outside the gross, by the end of the next month', () => {
    const p = computePayslip({ month: '2026-03', contract: NON_CADRE, employer: EMPLOYER, elements: { ...NO_ELEMENTS, transportPassCostCents: 8_640 } })
    expect(p.exemptItems).toEqual([expect.objectContaining({ key: 'remboursement-transport', amountCents: 4_320, account: '6414' })])
    expect(p.notes.some((n) => n.includes('30 avril 2026'))).toBe(true)
    expect(balanced(p)).toBe(0)
  })

  it('refunds a part-timer under half time in proportion (R3261-9)', () => {
    const p = computePayslip({ month: '2026-03', contract: { ...NON_CADRE, workingTimeShare: 0.4 }, employer: EMPLOYER, elements: { ...NO_ELEMENTS, transportPassCostCents: 8_640 } })
    expect(p.exemptItems[0]?.amountCents).toBe(3_456)
  })

  it('is refused for a corporate officer', () => {
    expect(() => computePayslip({ month: '2026-03', contract: OFFICER, employer: EMPLOYER, elements: { ...NO_ELEMENTS, transportPassCostCents: 8_640 } })).toThrow(/mandataire social/)
  })
})
