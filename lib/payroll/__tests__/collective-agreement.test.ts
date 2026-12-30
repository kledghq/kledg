/**
 * The collective agreement on the payslip and at the end of a contract, through @kledg/law (PAY-COLLECTIVE-AGREEMENT):
 * - IDCC 1486 (Syntec), accord du 26 juin 2024 (annexe III) from 1 January 2025: ETAM coefficient 240 at 1 815 €,
 *   ingénieurs et cadres coefficient 130 at 2 850 € a month; accord du 22 juin 1999, chap. II: réalisation de missions
 *   at 115 % of twelve minima and at least the yearly PASS (48 060 € in 2026), forfait jours at 120 %; CCN art. 4.2
 *   (notice: ETAM 2 months from 2 years) and 4.5 (dismissal: IC 1/3 of a month per year from 2 years);
 * - IDCC 1979 (HCR), avenant n° 33: niveau II échelon 1 at 12,28 € an hour;
 * - an IDCC @kledg/law does not hold is named, never checked.
 */

import { describe, expect, it } from 'vitest'
import { computePayslip, NO_ELEMENTS, type PayslipInput } from '../compute-payslip'
import { agreementNotice, checkAgreementPay, classificationLabel, conventionalDismissalIndemnity, effectiveIdcc, heldAgreements, NO_CLASSIFICATION } from '../collective-agreement'
import { addIsoMonths } from '@/lib/utils/date'
import { minimumWage } from '../minimum-wage'

const EMPLOYER: PayslipInput['employer'] = { headcount: 5, previousHeadcounts: [5, 5, 4, 3, 2], accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null }
const CONTRACT: PayslipInput['contract'] = { kind: 'permanent', executive: false, startDate: '2025-09-01', endDate: null, monthlyGrossCents: 250_000, workingTimeShare: 1, withholdingRateBp: null }
const IC_130 = { ...NO_CLASSIFICATION, category: 'ic' as const, coefficient: 130 }
const ETAM_240 = { ...NO_CLASSIFICATION, category: 'etam' as const, coefficient: 240 }

describe('agreements held', () => {
  it('lists IDCC 1486, 1979 and 2216 with their KALI text', () => {
    expect(heldAgreements().map((a) => a.idcc)).toEqual(['1486', '1979', '2216'])
    expect(heldAgreements()[0]).toMatchObject({ url: 'https://www.legifrance.gouv.fr/conv_coll/id/KALICONT000005635173', period: 'month', fields: ['category', 'coefficient', 'arrangement'] })
    expect(effectiveIdcc(null, '1486')).toBe('1486')
    expect(effectiveIdcc('1979', '1486')).toBe('1979')
    expect(classificationLabel('1486', { ...IC_130, arrangement: 'forfait-jours' })).toBe('Ingénieurs et cadres, coefficient 130, forfait annuel en jours')
    expect(classificationLabel('1979', { ...NO_CLASSIFICATION, level: 2, echelon: 1 })).toBe('niveau II, échelon 1')
  })
})

describe('payslip: minimum wage of the agreement (March 2026)', () => {
  it('warns of the shortfall of a Syntec cadre under the grid, with its source', () => {
    const p = computePayslip({ month: '2026-03', contract: { ...CONTRACT, monthlyGrossCents: 200_000, idcc: '1486', classification: IC_130 }, employer: EMPLOYER })
    expect(p.agreement).toMatchObject({ idcc: '1486', held: true, classification: 'Ingénieurs et cadres, coefficient 130', minimum: { period: 'month', minimumCents: 285_000, payCents: 200_000, shortfallCents: 85_000 } })
    const note = p.notes.find((n) => n.includes('minimum conventionnel'))
    expect(note).toMatch(/^Salaire mensuel de 2\s000\s€ sous le salaire minimum conventionnel de 2\s850\s€ \(Ingénieurs et cadres, coefficient 130, IDCC 1486\)\u00a0: il manque 850\s€ par mois/)
    expect(note).toMatch(/Source\u00a0: IDCC 1486, salaires minimaux hiérarchiques, grille ingénieurs et cadres/)
    expect(p.agreement?.minimum?.sources[0]).toEqual({ label: 'IDCC 1486, salaires minimaux hiérarchiques, grille ingénieurs et cadres', url: 'https://www.legifrance.gouv.fr/conv_coll/article/KALIARTI000050228718' })
    expect(p.notes.join(' ')).not.toMatch(/LAW-MISSING|qu’il ne tient pas/)
  })

  it('finds an ETAM paid above the grid compliant, and compares a part time on its full-time pay', () => {
    const ok = computePayslip({ month: '2026-03', contract: { ...CONTRACT, idcc: '1486', classification: ETAM_240 }, employer: EMPLOYER })
    expect(ok.agreement?.minimum).toMatchObject({ minimumCents: 181_500, payCents: 250_000, shortfallCents: 0 })
    expect(ok.notes.join(' ')).not.toMatch(/minimum conventionnel/)
    const half = computePayslip({ month: '2026-03', contract: { ...CONTRACT, monthlyGrossCents: 100_000, workingTimeShare: 0.5, idcc: '1486', classification: IC_130 }, employer: EMPLOYER })
    expect(half.agreement?.minimum).toMatchObject({ payCents: 200_000, shortfallCents: 85_000 })
    expect(half.notes.join(' ')).toMatch(/Salaire mensuel en équivalent temps plein de 2\s000\s€/)
  })

  it('floors a grid minimum under the SMIC at the SMIC of the same period, C. trav. art. D3231-5', () => {
    // ETAM coefficient 240: 1 815 € a month in 2026, under the monthly SMIC for 35 hours (C. trav. art. D3231-5, L3242-1).
    const out = checkAgreementPay({ idcc: '1486', asOf: '2026-03-15', classification: ETAM_240, monthlyFullTimeCents: 250_000, hourlyCents: 1_648, partTime: false })
    const smic = minimumWage('2026-03-15')?.monthlyCents
    expect(smic).toBeGreaterThan(181_500)
    expect(out?.minimum).toMatchObject({ minimumCents: 181_500, floorCents: smic })
    expect(out?.minimum?.sources.map((s) => s.label)).toContain('Code du travail, art. D3231-5')
  })

  it('checks the hourly rate of HCR (IDCC 1979)', () => {
    // 1 850 € over 151,67 hours: 12,20 € an hour, above the SMIC (12,02 €) and under niveau II échelon 1 (12,28 €).
    const p = computePayslip({ month: '2026-03', contract: { ...CONTRACT, monthlyGrossCents: 185_000, idcc: '1979', classification: { ...NO_CLASSIFICATION, level: 2, echelon: 1 } }, employer: EMPLOYER })
    expect(p.agreement?.minimum).toMatchObject({ period: 'hour', minimumCents: 1_228, payCents: 1_220, shortfallCents: 8 })
    expect(p.notes.join(' ')).toMatch(/Taux horaire de 12,20\s€ sous le salaire minimum conventionnel de 12,28\s€/)
  })

  it('checks a niveau of IDCC 2216 out of the période d’accueil (échelon B)', () => {
    const level1 = { ...NO_CLASSIFICATION, level: 1 }
    const out = checkAgreementPay({ idcc: '2216', asOf: '2022-10-15', classification: level1, monthlyFullTimeCents: 150_000, hourlyCents: 989, partTime: false })
    expect(out?.minimum).toMatchObject({ period: 'month', minimumCents: 168_805, shortfallCents: 18_805, version: 'Idcc2216salaires2022_09_01' })
    expect(out?.minimum?.sources[0]?.url).toBe('https://www.legifrance.gouv.fr/conv_coll/article/KALIARTI000046033740')
  })

  it('checks the yearly floor of the Syntec forfait jours and réalisation de missions', () => {
    const days = computePayslip({ month: '2026-03', contract: { ...CONTRACT, monthlyGrossCents: 300_000, idcc: '1486', classification: { ...IC_130, arrangement: 'forfait-jours' } }, employer: EMPLOYER })
    // 120 % of 12 x 2 850 € = 41 040 €, against 36 000 €.
    expect(days.agreement?.workingTimeFloor).toMatchObject({ arrangement: 'forfait-jours', ratePercent: 120, floorCents: 4_104_000, annualPayCents: 3_600_000, shortfallCents: 504_000 })
    expect(days.notes.join(' ')).toMatch(/Forfait annuel en jours\u00a0: rémunération annuelle de 36\s000\s€ .* sous le plancher de 41\s040\s€ \(120\s% du minimum annuel du coefficient\)\u00a0: il manque 5\s040\s€ par an/)
    const missions = computePayslip({ month: '2026-03', contract: { ...CONTRACT, monthlyGrossCents: 350_000, idcc: '1486', classification: { ...IC_130, arrangement: 'missions' } }, employer: EMPLOYER })
    // 115 % of 34 200 € = 39 330 €, and at least the PASS 2026 of 48 060 €.
    expect(missions.agreement?.workingTimeFloor).toMatchObject({ floorCents: 4_806_000, annualPayCents: 4_200_000, shortfallCents: 606_000 })
  })

  it('handles pay above 2^31 cents', () => {
    const p = computePayslip({ month: '2026-03', contract: { ...CONTRACT, monthlyGrossCents: 3_000_000_000, idcc: '1486', classification: { ...IC_130, arrangement: 'forfait-jours' } }, employer: EMPLOYER })
    expect(p.agreement?.minimum).toMatchObject({ payCents: 3_000_000_000, shortfallCents: 0 })
    expect(p.agreement?.workingTimeFloor).toMatchObject({ annualPayCents: 36_000_000_000, shortfallCents: 0 })
  })

  it('names an agreement not held without checking it, asks for a missing classification, and skips 9999 and officers', () => {
    const other = computePayslip({ month: '2026-03', contract: { ...CONTRACT, idcc: '1517' }, employer: EMPLOYER })
    expect(other.agreement).toMatchObject({ idcc: '1517', held: false, minimum: null, url: 'https://www.legifrance.gouv.fr/liste/idcc' })
    expect(other.notes.join(' ')).toMatch(/IDCC 1517\u00a0: Kledg ne tient pas ses salaires minima et ne les a pas vérifiés \(il tient les IDCC 1486, 1979, 2216\)/)
    const missing = computePayslip({ month: '2026-03', contract: { ...CONTRACT, idcc: '1486' }, employer: EMPLOYER })
    expect(missing.agreement?.minimum).toBeNull()
    expect(missing.notes.join(' ')).toMatch(/renseignez la catégorie et le coefficient du salarié/)
    const notInGrid = checkAgreementPay({ idcc: '1486', asOf: '2026-03-01', classification: { ...ETAM_240, coefficient: 231 }, monthlyFullTimeCents: 250_000, hourlyCents: 1_648, partTime: false })
    expect(notInGrid?.notes[0]).toMatch(/n’est pas dans la grille en vigueur/)
    expect(computePayslip({ month: '2026-03', contract: { ...CONTRACT, idcc: '9999' }, employer: EMPLOYER }).agreement).toBeNull()
    expect(computePayslip({ month: '2026-03', contract: { ...CONTRACT, kind: 'corporate_officer', office: 'sas_officer', executive: true, idcc: '1486', classification: IC_130 }, employer: EMPLOYER }).agreement).toBeNull()
  })
})

describe('end of contract: conventional notice and dismissal indemnity (IDCC 1486)', () => {
  it('puts the higher conventional indemnity on the last payslip', () => {
    // A cadre hired on 1 January 2014, dismissed on 30 June 2026: 150 months; 12 months at 5 000 €. Legal: 1/4 x 10 +
    // 1/3 x 2,5 = 3,33 months, 16 666,67 €; conventional: 1/3 x 12,5 = 4,17 months, 20 833,33 €.
    const ending: PayslipInput['contract'] = { ...CONTRACT, executive: true, startDate: '2014-01-01', endDate: '2026-06-30', monthlyGrossCents: 500_000, endReason: '020', idcc: '1486', classification: IC_130 }
    const previousPay = { last12MonthsCents: 6_000_000, months: 12, last3MonthsCents: 1_500_000, leavePeriodCents: 0, previousYearCents: 6_000_000 }
    const p = computePayslip({ month: '2026-06', contract: ending, employer: EMPLOYER, previousPay })
    expect(p.notes.join(' ')).toMatch(/Indemnité conventionnelle de licenciement de 20\s833,33\s€ .* supérieure à l’indemnité légale de 16\s666,67\s€/)
    const paid = [...p.items, ...p.exemptItems].filter((i) => i.key.startsWith('indemnite-rupture')).reduce((s, i) => s + i.amountCents, 0)
    expect(paid).toBe(2_083_333)
    // Without the agreement, the legal indemnity is paid.
    const legal = computePayslip({ month: '2026-06', contract: { ...ending, idcc: null }, employer: EMPLOYER, previousPay })
    expect([...legal.items, ...legal.exemptItems].filter((i) => i.key.startsWith('indemnite-rupture')).reduce((s, i) => s + i.amountCents, 0)).toBe(1_666_667)
    // An indemnity typed under the conventional one is flagged.
    const typed = computePayslip({ month: '2026-06', contract: ending, employer: EMPLOYER, previousPay, elements: { ...NO_ELEMENTS, terminationIndemnityCents: 1_700_000, terminationKind: 'dismissal' } })
    expect(typed.notes.join(' ')).toMatch(/L’indemnité saisie de 17\s000\s€ est inférieure de 3\s833,33\s€ à l’indemnité conventionnelle/)
  })

  it('computes the conventional indemnity above 2^31 cents', () => {
    const c = conventionalDismissalIndemnity({ idcc: '1486', classification: IC_130, endDate: '2026-06-30', seniorityMonths: 150, last12MonthsCents: 300_000_000_000, months: 12, last3MonthsCents: 75_000_000_000, seriousMisconduct: false })
    expect(c).toMatchObject({ computed: true, due: true, conventionalCents: 104_166_666_667, legalCents: 83_333_333_333, indemnityCents: 104_166_666_667 })
    expect(conventionalDismissalIndemnity({ idcc: '1979', classification: NO_CLASSIFICATION, endDate: '2026-06-30', seniorityMonths: 150, last12MonthsCents: 6_000_000, months: 12, last3MonthsCents: 1_500_000, seriousMisconduct: false })).toMatchObject({ computed: false })
  })

  it('gives the conventional notice of a dismissal or a resignation', () => {
    const base = { idcc: '1486', classification: ETAM_240, startDate: '2024-01-01', notifiedOn: '2026-07-03', addMonths: addIsoMonths }
    const etam = agreementNotice({ ...base, endReason: '020', dismissal: true, seniorityMonths: 30, noticeStartDate: '2026-07-03' })
    expect(etam).toMatchObject({ computed: true, noticeDue: true, months: 2, endsOn: '2026-09-02' })
    expect(etam?.text).toMatch(/^Préavis de 2 mois \(IDCC 1486, 30 mois d’ancienneté à la notification, jusqu’au 2 septembre 2026\)/)
    expect(agreementNotice({ ...base, classification: IC_130, endReason: '059', dismissal: false, seniorityMonths: 6 })).toMatchObject({ months: 3 })
    expect(agreementNotice({ ...base, endReason: '087', dismissal: true, seniorityMonths: 30 })).toMatchObject({ noticeDue: false })
    expect(agreementNotice({ ...base, endReason: '043', dismissal: false, seniorityMonths: 30 })).toBeNull()
    expect(agreementNotice({ ...base, idcc: '1979', endReason: '020', dismissal: true, seniorityMonths: 30 })).toMatchObject({ computed: false })
  })
})
