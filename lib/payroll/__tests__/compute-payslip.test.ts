/**
 * Payslips of March 2026 checked by hand against the rates of the texts
 * @kledg/law cites (each line names its source in the payslip itself):
 * PASS 2026 of 4 005 € a month (arrêté du 22 décembre 2025); maladie 13 %
 * (CSS art. D242-3); vieillesse 8,55 % / 6,90 % capped and 2,11 % / 0,40 %
 * uncapped (D242-4); allocations familiales 5,25 % (D241-3-1); CSA 0,30 %
 * (L137-40); FNAL 0,10 % under 50 employees (CCH L813-5); chômage 4 % and
 * AGS (Unédic agreement, AGS board); AGIRC-ARRCO T1 4,72 % / 3,15 %, CEG
 * 1,29 % / 0,86 %, T2 12,95 % / 8,64 %, CEG 1,62 % / 1,08 %, CET 0,21 % /
 * 0,14 %, APEC 0,036 % / 0,024 % (ANI du 17 novembre 2017); prévoyance des
 * cadres 1,50 % of T1; formation 0,55 % under eleven (C. trav. L6331-1);
 * taxe d'apprentissage 0,68 % (L6241-1-1); dialogue social 0,016 % (D2135-34); CSG on 98,25 % of the pay, 6,80 %
 * deductible and 2,40 % not (CSS L136-2, L136-8; CGI 154 quinquies); CRDS
 * 0,50 %; réduction générale 2026 Tmin 2 % + Tdelta 37,81 % x ((3 SMIC /
 * pay - 1) / 2) ^ 1,75 (D241-7).
 */

import { describe, expect, it } from 'vitest'
import * as Cgi_80_duodecies from '@kledg/law/Cgi_80_duodecies'
import * as Securite_sociale_l136_1_1 from '@kledg/law/Securite_sociale_l136_1_1'
import * as Securite_sociale_l242_1 from '@kledg/law/Securite_sociale_l242_1'
import { UNIT, cents, date, money } from '@kledg/law/valeurs'
import { socialSecurityCeiling } from '../social-security-ceiling'
import { computePayslip, EMPTY_YEAR_TO_DATE, NO_ELEMENTS, type PayslipInput, type YearToDate } from '../compute-payslip'
import { payrollEntryLines } from '../payroll-entry'

const EMPLOYER: PayslipInput['employer'] = { headcount: 5, previousHeadcounts: [5, 5, 4, 3, 2], accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null }
const NON_CADRE: PayslipInput['contract'] = { kind: 'permanent', executive: false, startDate: '2025-09-01', endDate: null, monthlyGrossCents: 250_000, workingTimeShare: 1, withholdingRateBp: null }
const CADRE: PayslipInput['contract'] = { kind: 'permanent', executive: true, startDate: '2024-01-15', endDate: null, monthlyGrossCents: 600_000, workingTimeShare: 1, withholdingRateBp: 1_000 }

const line = (p: ReturnType<typeof computePayslip>, key: string) => {
  const found = p.lines.find((l) => l.key === key)
  if (!found) throw new Error(`no line ${key}`)
  return { employee: found.employeeCents, employer: found.employerCents, base: found.baseCents }
}

describe('computePayslip, non-cadre at 2 500 € (March 2026)', () => {
  const p = computePayslip({ month: '2026-03', contract: NON_CADRE, employer: EMPLOYER })

  it('takes the monthly ceiling of 2026', () => {
    expect(p.ceilingCents).toBe(400_500)
  })

  it('computes each contribution of the régime général', () => {
    expect(line(p, 'maladie')).toEqual({ employee: 0, employer: 32_500, base: 250_000 })
    expect(line(p, 'vieillesse-plafonnee')).toEqual({ employee: 17_250, employer: 21_375, base: 250_000 })
    expect(line(p, 'vieillesse-deplafonnee')).toEqual({ employee: 1_000, employer: 5_275, base: 250_000 })
    expect(line(p, 'allocations-familiales').employer).toBe(13_125)
    expect(line(p, 'csa').employer).toBe(750)
    expect(line(p, 'fnal').employer).toBe(250)
    expect(line(p, 'atmp').employer).toBe(1_875) // 0,75 % notified
    expect(line(p, 'chomage').employer).toBe(10_000)
    expect(line(p, 'formation').employer).toBe(1_375)
    // The part principale each month, 0,59 % (C. trav. L6241-2; DSN code 130): the 0,09 % solde is paid once a year.
    expect(line(p, 'taxe-apprentissage').employer).toBe(1_475)
    expect(p.lines.find((l) => l.key === 'taxe-apprentissage')?.employerRateBp).toBe(59)
  })

  it('gives the AGIRC-ARRCO lines their rates (60 % employer, 40 % employee)', () => {
    const t1 = p.lines.find((l) => l.key === 'agirc-arrco-t1')
    const ceg = p.lines.find((l) => l.key === 'ceg-t1')
    expect([t1?.employeeRateBp, t1?.employerRateBp]).toEqual([315, 472])
    expect([ceg?.employeeRateBp, ceg?.employerRateBp]).toEqual([86, 129])
  })

  it('computes AGIRC-ARRCO on tranche 1 only, without APEC nor prévoyance', () => {
    expect(line(p, 'agirc-arrco-t1')).toEqual({ employee: 7_875, employer: 11_800, base: 250_000 })
    expect(line(p, 'ceg-t1')).toEqual({ employee: 2_150, employer: 3_225, base: 250_000 })
    expect(p.lines.some((l) => ['agirc-arrco-t2', 'cet', 'apec', 'prevoyance-cadres'].includes(l.key))).toBe(false)
  })

  it('computes CSG and CRDS on 98,25 % of the pay', () => {
    expect(line(p, 'csg-deductible')).toEqual({ employee: 16_703, employer: 0, base: 245_625 }) // 2 456,25 x 6,80 % = 167,025
    expect(line(p, 'csg-non-deductible').employee).toBe(5_895)
    expect(line(p, 'crds').employee).toBe(1_228)
  })

  it('applies the réduction générale of 2026 (coefficient 0,1719), split between the URSSAF and AGIRC-ARRCO', () => {
    // 3 x 1 823,03 / 2 500 = 2,18764; ((2,18764 - 1) / 2) ^ 1,75 = 0,40170; 0,02 + 0,3781 x 0,40170 = 0,1719
    const urssaf = line(p, 'reduction-generale-urssaf').employer
    const pension = line(p, 'reduction-generale-retraite').employer
    expect(urssaf + pension).toBe(-42_975)
    // AGIRC-ARRCO share: 6,01 % of the 39,81 % in scope
    expect(pension).toBe(-Math.round((42_975 * 601) / 3_981))
  })

  it('gives the unemployment and AGS rates, and the contribution au dialogue social (C. trav. D2135-34)', () => {
    expect(p.lines.find((l) => l.key === 'chomage')).toMatchObject({ employerRateBp: 400, employerCents: 10_000, employeeRateBp: null })
    expect(p.lines.find((l) => l.key === 'ags')).toMatchObject({ employerRateBp: 25, employerCents: 625 }) // 0,25 % since 1 July 2024 (AGS board decision of 18 June 2024)
    expect(p.lines.find((l) => l.key === 'dialogue-social')).toMatchObject({ baseCents: 250_000, employerRateBp: 1.6, employerCents: 40, collector: 'urssaf' })
  })

  it('gives the totals, the net pay and the cost', () => {
    expect(p.employeeContributionsCents).toBe(52_101)
    expect(p.netBeforeTaxCents).toBe(197_899)
    expect(p.taxableCents).toBe(205_022) // CSG not deductible and CRDS added back
    expect(p.employerContributionsCents).toBe(60_715) // with the contribution au dialogue social, the taxe d’apprentissage at its part principale
    expect(p.employerCostCents).toBe(310_715)
    expect(p.socialNetCents).toBe(197_899) // gross less the employee contributions (arrêté du 25 février 2016, art. 1, II)
    expect(p.netPayCents).toBe(p.netBeforeTaxCents - p.withholdingCents)
    expect(p.hourlySmicCents).toBe(1_202) // décret 2025-1228, read from @kledg/law
    expect(p.items).toEqual([expect.objectContaining({ key: 'salaire-base', amountCents: 250_000 })])
    expect(p.notes.join(' ')).toMatch(/taux neutre/)
  })
})

describe('computePayslip, decimal headcount of L130-1 (FNAL, CCH art. L813-5)', () => {
  it('gives the decimals of the computed headcount to the FNAL, the whole one of the month otherwise', () => {
    // 49,6: under 50 employees, FNAL at 0,10 % of the capped base
    const under = computePayslip({ month: '2026-03', contract: CADRE, employer: { ...EMPLOYER, headcount: 49, annualHeadcount: 49.6 } })
    expect(line(under, 'fnal').employer).toBe(401)
    // 50 in the month, 50,4 computed: 0,50 % of the whole pay
    const over = computePayslip({ month: '2026-03', contract: CADRE, employer: { ...EMPLOYER, headcount: 50, annualHeadcount: 50.4 } })
    expect(line(over, 'fnal').employer).toBe(3_000)
    // A headcount entered for the month that is not the computed one's whole part: the month's
    const entered = computePayslip({ month: '2026-03', contract: CADRE, employer: { ...EMPLOYER, headcount: 49, annualHeadcount: 50.4 } })
    expect(line(entered, 'fnal').employer).toBe(401)
  })
})

describe('computePayslip, cadre at 6 000 € (above the ceiling)', () => {
  const p = computePayslip({ month: '2026-03', contract: CADRE, employer: EMPLOYER })

  it('caps the vieillesse and FNAL bases at the ceiling', () => {
    expect(line(p, 'vieillesse-plafonnee')).toEqual({ employee: 27_635, employer: 34_243, base: 400_500 }) // 4 005 x 6,90 % = 276,345
    expect(line(p, 'vieillesse-deplafonnee')).toEqual({ employee: 2_400, employer: 12_660, base: 600_000 })
    expect(line(p, 'fnal').employer).toBe(401)
  })

  it('splits AGIRC-ARRCO between tranche 1 and tranche 2, with CET and APEC', () => {
    expect(line(p, 'agirc-arrco-t1')).toEqual({ employee: 12_616, employer: 18_904, base: 400_500 })
    expect(line(p, 'agirc-arrco-t2')).toEqual({ employee: 17_237, employer: 25_835, base: 199_500 })
    expect(line(p, 'ceg-t2')).toEqual({ employee: 2_155, employer: 3_232, base: 199_500 })
    expect(line(p, 'cet')).toEqual({ employee: 840, employer: 1_260, base: 600_000 })
    expect(line(p, 'apec')).toEqual({ employee: 144, employer: 216, base: 600_000 })
    expect(p.lines.find((l) => l.key === 'apec')).toMatchObject({ employeeRateBp: 2.4, employerRateBp: 3.6 })
  })

  it('adds the prévoyance des cadres to the CSG base, without forfait social under eleven employees', () => {
    expect(line(p, 'prevoyance-cadres').employer).toBe(6_008) // 1,50 % of 4 005
    expect(line(p, 'csg-deductible').base).toBe(595_508) // 6 000 x 98,25 % + 60,08
    expect(p.lines.some((l) => l.key === 'forfait-social')).toBe(false)
  })

  it('gives no réduction générale above three SMIC', () => {
    expect(p.lines.some((l) => l.key.startsWith('reduction-generale'))).toBe(false)
  })

  it('withholds at the rate sent by the administration', () => {
    expect(p.withholdingRateBp).toBe(1_000)
    expect(p.withholdingCents).toBe(Math.round(p.taxableCents / 10))
    expect(p.notes.join(' ')).not.toMatch(/taux neutre/)
  })
})

describe('computePayslip, président of a SASU (mandat social, CSS art. L311-3, 23°)', () => {
  const OFFICER: PayslipInput['contract'] = { kind: 'corporate_officer', office: 'sas_officer', executive: false, officerDeathCover: true, startDate: '2026-01-01', endDate: null, monthlyGrossCents: 250_000, workingTimeShare: 1, withholdingRateBp: null }
  const SOLO: PayslipInput['employer'] = { headcount: 0, previousHeadcounts: [], accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null }
  const p = computePayslip({ month: '2026-03', contract: OFFICER, employer: SOLO })
  const employee = computePayslip({ month: '2026-03', contract: { ...NON_CADRE, executive: true }, employer: SOLO })

  it('pays the remuneration of the mandate, citing the affiliation rule, without hours', () => {
    expect(p.items).toHaveLength(1)
    expect(p.items[0]).toMatchObject({ key: 'remuneration-mandat', amountCents: 250_000, quantity: null })
    expect(p.items[0].sources.length).toBeGreaterThan(0)
    expect(p.contractHours).toBe(0)
    expect(p.workedHours).toBe(0)
  })

  it('owes no unemployment insurance, AGS nor réduction générale (C. trav. L5422-13; CSS L241-13)', () => {
    expect(p.lines.some((l) => ['chomage', 'ags'].includes(l.key) || l.key.startsWith('reduction-generale'))).toBe(false)
    expect(employee.lines.some((l) => l.key === 'chomage')).toBe(true)
    expect(p.notes.join(' ')).toMatch(/L5422-13/)
    expect(p.yearToDate.minimumWageCents).toBe(0)
  })

  it('contributes as a cadre: régime général, AGIRC-ARRCO, APEC and prévoyance des cadres', () => {
    for (const key of ['maladie', 'vieillesse-plafonnee', 'vieillesse-deplafonnee', 'allocations-familiales', 'csa', 'fnal', 'atmp', 'agirc-arrco-t1', 'ceg-t1', 'apec', 'prevoyance-cadres', 'csg-deductible', 'crds']) {
      expect(line(p, key)).toEqual(line(employee, key))
    }
  })

  it('pays the death cover of cadres for the officer only when the company chose to (no obligation for a mandat social)', () => {
    const bare = computePayslip({ month: '2026-03', contract: { ...OFFICER, officerDeathCover: false }, employer: SOLO })
    expect(bare.lines.some((l) => l.key === 'prevoyance-cadres')).toBe(false)
    expect(line(p, 'prevoyance-cadres').employer).toBe(3_750) // 1,50 % of 2 500, within tranche 1
    expect(bare.employerContributionsCents).toBe(p.employerContributionsCents - line(p, 'prevoyance-cadres').employer)
  })

  it('costs the employer the same as a cadre less unemployment, AGS and the réduction générale', () => {
    const left = employee.lines.filter((l) => ['chomage', 'ags'].includes(l.key) || l.key.startsWith('reduction-generale')).reduce((s, l) => s + l.employerCents, 0)
    expect(p.employerContributionsCents).toBe(employee.employerContributionsCents - left)
    expect(p.netPayCents).toBe(p.netBeforeTaxCents - p.withholdingCents)
  })

  it('refuses absences, overtime and paid leave, and an office the payroll does not cover', () => {
    expect(() => computePayslip({ month: '2026-03', contract: OFFICER, employer: SOLO, elements: { ...NO_ELEMENTS, weeklyOvertimeHours: [4] } })).toThrow(/mandataire social/)
    expect(() => computePayslip({ month: '2026-03', contract: { ...OFFICER, office: undefined }, employer: SOLO })).toThrow(/fonction du mandataire/)
    expect(() => computePayslip({ month: '2026-03', contract: { ...OFFICER, office: 'sarl_manager' }, employer: SOLO })).toThrow(/SARL/)
  })

  it('computes the indemnity of cessation of office of a forced departure with the officer fields of the law (CGI 80 duodecies, 2; CSS L242-1, II, 7°)', () => {
    const ending = { ...OFFICER, endDate: '2026-03-31' }
    const elements = { ...NO_ELEMENTS, terminationIndemnityCents: 10_000_000, terminationKind: 'officer_forced_departure' as const }
    const previousPay = { last12MonthsCents: 0, months: 0, last3MonthsCents: 0, leavePeriodCents: 0, previousYearCents: 3_000_000 }
    const forced = computePayslip({ month: '2026-03', contract: ending, employer: SOLO, elements, previousPay })
    const day = date('2026-03-31')
    const ceiling = socialSecurityCeiling('2026-03-31')
    if (!ceiling) throw new Error('PASS not held')
    const pass = ceiling.yearlyCents
    const r = Cgi_80_duodecies.partNonImposable({ dateAppreciationIn: day, natureIn: Cgi_80_duodecies.NatureIndemnite.CessationForceeDesFonctions(UNIT), indemniteIn: money(10_000_000), remunerationAnnuelleBruteIn: money(3_000_000), montantConventionnelOuLegalIn: money(0), plafondAnnuelIn: money(pass), droitAPensionIn: false })
    const tax = { nonTaxableCents: cents(r.partNonImposable) }
    const b = Securite_sociale_l242_1.indemnitesRupture({ dateAppreciationIn: day, indemnitesRuptureIn: money(0), indemnitesCessationFonctionsIn: money(10_000_000), partNonImposableIn: money(tax.nonTaxableCents), plafondAnnuelIn: money(pass) })
    const base = { excludedCents: cents(b.partExclue), subjectCents: cents(b.partAssujettie) }
    const c = Securite_sociale_l136_1_1.indemnitesRupture({ dateAppreciationIn: day, indemnitesRuptureIn: money(0), montantLegalOuConventionnelIn: money(0), partNonImposableRuptureIn: money(0), indemnitesCessationFonctionsIn: money(10_000_000), partNonImposableCessationIn: money(tax.nonTaxableCents), plafondAnnuelIn: money(pass) })
    const csg = { subjectCents: cents(c.partAssujettie), excludedCents: cents(c.partExclue) }
    // Forced departure: not taxable within 3 PASS; excluded from contributions within 2 PASS
    expect(tax.nonTaxableCents).toBe(10_000_000)
    expect(base.excludedCents).toBe(2 * pass)
    expect(forced.items.find((i) => i.key === 'indemnite-rupture')).toMatchObject({ label: 'Indemnité de cessation des fonctions, part soumise à cotisations', amountCents: base.subjectCents })
    expect(forced.exemptItems.find((i) => i.key === 'indemnite-rupture-exoneree')).toMatchObject({ label: 'Indemnité de cessation des fonctions, part exclue de l’assiette des cotisations', amountCents: base.excludedCents })
    expect(forced.grossCents).toBe(250_000 + base.subjectCents)
    expect(forced.lines.some((l) => l.key === 'contribution-patronale-rupture')).toBe(false)
    expect(forced.notes.join(' ')).toMatch(/Indemnité de cessation des fonctions de 100.000.€.: 100.000.€ non imposables et 0.€ imposables \(CGI, art\. 80 duodecies, 2, départ contraint\)/)
    expect(csg.subjectCents).toBe(10_000_000 - csg.excludedCents)

    // Another departure (resignation): wholly taxable, nothing excluded from contributions
    const resigned = computePayslip({ month: '2026-03', contract: ending, employer: SOLO, elements: { ...elements, terminationKind: 'officer_departure' }, previousPay })
    expect(resigned.items.find((i) => i.key === 'indemnite-rupture')).toMatchObject({ label: 'Indemnité de cessation des fonctions', amountCents: 10_000_000 })
    expect(resigned.exemptItems.some((i) => i.key === 'indemnite-rupture-exoneree')).toBe(false)

    // Above 5 PASS, the whole indemnity is subject (CSS L242-1, II, 7°)
    const large = computePayslip({ month: '2026-03', contract: ending, employer: SOLO, elements: { ...elements, terminationIndemnityCents: 5 * pass + 100 }, previousPay })
    expect(large.exemptItems.some((i) => i.key === 'indemnite-rupture-exoneree')).toBe(false)

    // The end of an employee's contract is refused for an officer, and the reverse
    expect(() => computePayslip({ month: '2026-03', contract: ending, employer: SOLO, elements: { ...elements, terminationKind: 'dismissal' }, previousPay })).toThrow(/comment le mandat a pris fin/)
    expect(() => computePayslip({ month: '2026-03', contract: { ...NON_CADRE, endDate: '2026-03-31' }, employer: SOLO, elements, previousPay })).toThrow(/comment le contrat a pris fin/)
  })

  it('prorates a mandate that starts within the month on calendar days', () => {
    const half = computePayslip({ month: '2026-03', contract: { ...OFFICER, startDate: '2026-03-17' }, employer: SOLO })
    expect(half.grossCents).toBe(Math.round((250_000 * 15) / 31))
    expect(half.ceilingCents).toBe(Math.round((400_500 * 15) / 31))
  })
})

describe('computePayslip, other cases', () => {
  it('adds the CPF-CDD contribution to a fixed-term contract', () => {
    const p = computePayslip({ month: '2026-03', contract: { ...NON_CADRE, kind: 'fixed_term' }, employer: EMPLOYER })
    expect(line(p, 'cpf-cdd').employer).toBe(2_500) // 1 % (C. trav. L6331-6)
  })

  it('owes the forfait social on the prévoyance from eleven employees', () => {
    const p = computePayslip({ month: '2026-03', contract: CADRE, employer: { ...EMPLOYER, headcount: 12, previousHeadcounts: [12, 12, 12, 12, 12] } })
    expect(line(p, 'forfait-social').employer).toBe(481) // 8 % of 60,08
    expect(line(p, 'formation').employer).toBe(6_000) // 1 % from eleven
  })

  it('asks for the population of the mobility authority when a versement mobilité is due', () => {
    const eleven = { ...EMPLOYER, headcount: 12, previousHeadcounts: [12, 12, 12, 12, 12], mobilityRateBp: 295 }
    expect(() => computePayslip({ month: '2026-03', contract: NON_CADRE, employer: eleven })).toThrow(/population/)
    const p = computePayslip({ month: '2026-03', contract: NON_CADRE, employer: { ...eleven, mobilityPopulation: 2_000_000 } })
    expect(line(p, 'versement-mobilite').employer).toBe(7_375)
  })

  it('owes no versement mobilité before eleven employees for five consecutive years (CGCT art. L2333-64, CSS art. L130-1, II)', () => {
    const p = computePayslip({ month: '2026-03', contract: NON_CADRE, employer: { ...EMPLOYER, headcount: 12, previousHeadcounts: [12, 12, 12, 5, 4], mobilityRateBp: 295, mobilityPopulation: 2_000_000 } })
    expect(p.lines.find((l) => l.key === 'versement-mobilite')).toBeUndefined()
    expect(p.notes.join(' ')).toMatch(/pas depuis cinq années civiles consécutives\u00a0: pas de versement mobilité/)
  })

  it('computes the top-up to the SMIC of an employee of 18 or more (C. trav. art. D3231-5, minimumWageTopUp)', () => {
    const low = { ...NON_CADRE, monthlyGrossCents: 170_000 }
    const p = computePayslip({ month: '2026-03', contract: low, employer: EMPLOYER, employeeBirthDate: '1990-05-04' })
    const note = p.notes.find((n) => n.includes('sous le SMIC'))
    expect(note).toMatch(/^Salaire horaire de 11,21\u00a0€ sous le SMIC de 12,02\u00a0€\u00a0: un complément de 122,85\u00a0€ est dû \(0,81\u00a0€ par heure/)
    const unknownAge = computePayslip({ month: '2026-03', contract: low, employer: EMPLOYER })
    expect(unknownAge.notes.find((n) => n.includes('sous le SMIC'))).toMatch(/date de naissance inconnue/)
  })

  it('checks the minimum wage of a collective agreement held and names one not held (collective-agreement.test.ts)', () => {
    const p = computePayslip({ month: '2026-03', contract: { ...NON_CADRE, idcc: '1486', classification: { category: 'etam', coefficient: 240, level: null, echelon: null, welcomePeriod: false, arrangement: null } }, employer: EMPLOYER })
    expect(p.agreement?.minimum).toMatchObject({ minimumCents: 181_500, shortfallCents: 0 })
    expect(computePayslip({ month: '2026-03', contract: { ...NON_CADRE, idcc: '1517' }, employer: EMPLOYER }).notes.join(' ')).toMatch(/IDCC 1517\u00a0: Kledg ne tient pas ses salaires minima/)
    expect(computePayslip({ month: '2026-03', contract: { ...NON_CADRE, idcc: '9999' }, employer: EMPLOYER }).notes.join(' ')).not.toMatch(/IDCC/)
  })

  it('refuses months before 2026 and invalid inputs', () => {
    expect(() => computePayslip({ month: '2025-12', contract: NON_CADRE, employer: EMPLOYER })).toThrow(/janvier 2026/)
    expect(() => computePayslip({ month: '2026-13', contract: NON_CADRE, employer: EMPLOYER })).toThrow(/Mois invalide/)
  })

  it('cites a source and a version on every line', () => {
    const p = computePayslip({ month: '2026-03', contract: CADRE, employer: EMPLOYER })
    for (const l of p.lines) {
      expect(l.version, l.key).not.toBe('')
      expect(l.sources.length, l.key).toBeGreaterThan(0)
    }
  })
})

describe('computePayslip, variable elements (April 2026)', () => {
  // 151,67 h a month (C. trav. L3121-27); hourly rate 2 500 / 151,67 = 16,48 €
  const p = computePayslip({
    month: '2026-04',
    contract: NON_CADRE,
    employer: EMPLOYER,
    elements: { ...NO_ELEMENTS, absenceHours: 7, absenceDays: 1, weeklyOvertimeHours: [4, 0, 2, 0], bonusCents: 20_000, benefitInKindCents: 5_000, advanceCents: 30_000 },
  })
  const item = (key: string) => p.items.find((i) => i.key === key)?.amountCents

  it('deducts the absence at the hourly rate of the contract', () => {
    expect(item('absence')).toBe(-11_538) // 2 500 x 7 / 151,67
    expect(p.workedHours).toBe(144.67)
  })

  it('pays overtime with the 25 % premium of the first eight hours (C. trav. L3121-36)', () => {
    expect(item('heures-supplementaires')).toBe(12_360) // 6 h x 16,48 x 1,25
    expect(p.overtimeHours).toBe(6)
  })

  it('adds the bonus and the benefit in kind to the gross, then takes back the benefit and the advance from the net', () => {
    expect(p.grossCents).toBe(250_000 - 11_538 + 12_360 + 20_000 + 5_000)
    expect(p.netPayCents).toBe(p.netBeforeTaxCents - p.withholdingCents - 5_000 - 30_000)
  })

  it('reduces the ceiling for the day of absence (CSS R242-2: 4 005 x 29 / 30)', () => {
    expect(p.ceilingCents).toBe(387_150)
  })

  it('applies the employee reduction and the employer deduction on overtime (CSS L241-17, L241-18)', () => {
    expect(line(p, 'reduction-salariale-hs').employee).toBeLessThan(0)
    expect(line(p, 'deduction-patronale-hs').employer).toBe(-900) // 1,50 € an hour under twenty employees
  })
})

describe('computePayslip, a month not worked in full', () => {
  it('prorates a CDD of ten days on calendar days, with its end-of-contract indemnity (C. trav. L1243-8)', () => {
    const p = computePayslip({ month: '2026-05', contract: { ...NON_CADRE, kind: 'fixed_term', startDate: '2026-05-11', endDate: '2026-05-20' }, employer: EMPLOYER })
    expect([p.daysEmployed, p.daysInMonth]).toEqual([10, 31])
    expect(p.items.map((i) => [i.key, i.amountCents])).toEqual([
      ['salaire-base', 80_645], // 2 500 x 10 / 31
      ['indemnite-fin-cdd', 8_065], // 10 % of the gross
    ])
    expect(p.ceilingCents).toBe(129_194) // 4 005 x 10 / 31 (CSS R242-2)
  })

  it('pays no indemnity when it is not owed', () => {
    const p = computePayslip({ month: '2026-05', contract: { ...NON_CADRE, kind: 'fixed_term', startDate: '2026-05-11', endDate: '2026-05-20' }, employer: EMPLOYER, elements: { ...NO_ELEMENTS, endIndemnityOwed: false } })
    expect(p.items.some((i) => i.key === 'indemnite-fin-cdd')).toBe(false)
  })

  it('computes no payslip for a contract outside the month', () => {
    expect(() => computePayslip({ month: '2026-03', contract: { ...NON_CADRE, startDate: '2026-04-01' }, employer: EMPLOYER })).toThrow()
  })
})

describe('computePayslip, year to date', () => {
  const months = (['2026-01', '2026-02', '2026-03'] as const).reduce<{ ytd: YearToDate; slips: ReturnType<typeof computePayslip>[] }>(
    (acc, month, index) => {
      const p = computePayslip({ month, contract: NON_CADRE, employer: EMPLOYER, elements: { ...NO_ELEMENTS, bonusCents: index === 2 ? 150_000 : 0 }, yearToDate: acc.ytd })
      return { ytd: p.yearToDate, slips: [...acc.slips, p] }
    },
    { ytd: EMPTY_YEAR_TO_DATE, slips: [] },
  )
  const reduction = (p: ReturnType<typeof computePayslip>) => p.lines.filter((l) => l.key.startsWith('reduction-generale')).reduce((s, l) => s + l.employerCents, 0)

  it('regularises the réduction générale over the year (CSS D241-9)', () => {
    expect(reduction(months.slips[0])).toBe(-42_975)
    expect(reduction(months.slips[1])).toBe(-42_975)
    // On 9 000 € since January: 3 x 5 469,09 / 9 000 = 1,82303; coefficient 0,09990; 899,10 € in all, less 859,50 € already taken
    expect(reduction(months.slips[2])).toBe(-3_960)
    expect(months.ytd.reductionCents).toBe(89_910)
  })

  it('keeps the cumulated gross, ceilings and taxable pay', () => {
    expect(months.ytd.grossCents).toBe(900_000)
    expect(months.ytd.ceilingsCents).toBe(1_201_500)
    expect(months.ytd.cappedBaseCents).toBe(900_000)
    expect(months.ytd.taxableCents).toBe(months.slips.reduce((s, p) => s + p.taxableCents, 0))
  })
})

describe('payrollEntryLines', () => {
  const slips = [computePayslip({ month: '2026-03', contract: NON_CADRE, employer: EMPLOYER }), computePayslip({ month: '2026-03', contract: CADRE, employer: EMPLOYER })]
  const lines = payrollEntryLines(slips)
  const amount = (code: string) => {
    const l = lines.find((x) => x.code === code)
    return l ? l.debitCents - l.creditCents : 0
  }

  it('balances in cents', () => {
    expect(lines.reduce((s, l) => s + l.debitCents, 0)).toBe(lines.reduce((s, l) => s + l.creditCents, 0))
  })

  it('posts gross to 6411, net to 421 and the withholding to 4421', () => {
    expect(amount('6411')).toBe(850_000)
    expect(amount('421')).toBe(-(slips[0].netPayCents + slips[1].netPayCents))
    expect(amount('4421')).toBe(-(slips[0].withholdingCents + slips[1].withholdingCents))
  })

  it('leaves the benefits in kind out of 6411 and credits the advance to 425', () => {
    const slip = computePayslip({ month: '2026-03', contract: NON_CADRE, employer: EMPLOYER, elements: { ...NO_ELEMENTS, benefitInKindCents: 5_000, advanceCents: 30_000 } })
    const withExtras = payrollEntryLines([slip])
    const of = (code: string) => withExtras.filter((l) => l.code === code).reduce((s, l) => s + l.debitCents - l.creditCents, 0)
    expect(of('6411')).toBe(slip.grossCents - 5_000)
    expect(of('425')).toBe(-30_000)
    expect(withExtras.reduce((s, l) => s + l.debitCents - l.creditCents, 0)).toBe(0)
  })

  it('posts the employer cost to 645 and 633, and what each organism collects to 431 and 437', () => {
    const employer = slips[0].employerContributionsCents + slips[1].employerContributionsCents
    expect(['6451', '6452', '6453', '6454', '6331', '6333'].reduce((s, c) => s + amount(c), 0)).toBe(employer)
    expect(amount('6452')).toBe(6_008)
    const collected = (collectors: string[]) => -slips.flatMap((s) => s.lines).filter((l) => collectors.includes(l.collector)).reduce((s, l) => s + l.employeeCents + l.employerCents, 0)
    expect(amount('431')).toBe(collected(['urssaf']))
    expect(amount('437')).toBe(collected(['retraite', 'prevoyance']))
  })
})

describe('benefits in kind valued under the arrêté du 25 février 2025 (@kledg/law)', () => {
  // 2026 revalued by a forecast rate of 1,30 %: the meal of 10,90 € a day in 2025 becomes 11,00 € (rounded to 10 cents, art. 8), 5,50 € a meal (art. 1).
  const employer = { ...EMPLOYER, benefitRevaluationRatesBp: [130] }
  const vehicle = { providedOn: '2025-06-01', method: 'flat' as const, leased: false, olderThanFiveYears: false, fuelPaidByEmployer: false, purchaseCostCents: 3_000_000 }
  const slip = computePayslip({
    month: '2026-03',
    contract: { ...NON_CADRE, benefits: { vehicle } },
    employer,
    elements: { ...NO_ELEMENTS, meals: { count: 20, contributionPerMealCents: 0, canteen: false }, benefitInKindCents: 1_000 },
  })
  const item = (key: string) => slip.items.find((i) => i.key === key)

  it('values the meals of the month and the vehicle, with their sources, and keeps the other benefit typed', () => {
    expect(item('avantage-repas')).toMatchObject({ quantity: 20, rateCents: 550, amountCents: 11_000 })
    expect(item('avantage-repas')?.sources[0].label).toMatch(/Arrêté du 25 février 2025.*art\. 1/)
    // Bought from 1 February 2025, no fuel: 15 % of 30 000 € a year (art. 3), 375 € a month.
    expect(item('avantage-vehicule')).toMatchObject({ amountCents: 37_500 })
    expect(item('avantage-nature')).toMatchObject({ label: 'Autre avantage en nature', amountCents: 1_000 })
    expect(slip.benefitsInKindCents).toBe(49_500)
    expect(slip.grossCents).toBe(250_000 + 49_500)
  })

  it('takes the benefits out of the net paid: they were given in kind', () => {
    const plain = computePayslip({ month: '2026-03', contract: NON_CADRE, employer })
    expect(slip.netPayCents).toBeLessThan(plain.netPayCents)
    expect(slip.netBeforeTaxCents - slip.withholdingCents - slip.benefitsInKindCents - 0).toBe(slip.netPayCents)
  })

  it('values the housing on the scale of the gross pay before benefits', () => {
    const housed = computePayslip({ month: '2026-03', contract: { ...NON_CADRE, benefits: { housing: { rooms: 2 } } }, employer })
    expect(housed.items.find((i) => i.key === 'avantage-logement')).toMatchObject({ label: 'Avantage en nature logement (2 pièces)', amountCents: 18_590 })
  })

  it('asks for the revaluation rate of 2026 when the settings have none', () => {
    expect(() => computePayslip({ month: '2026-03', contract: NON_CADRE, employer: EMPLOYER, elements: { ...NO_ELEMENTS, meals: { count: 5, contributionPerMealCents: 0, canteen: false } } })).toThrow(/taux de revalorisation des avantages en nature/)
  })
})
