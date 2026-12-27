/**
 * The local taxes of a simple SASU (one office rented or a domiciliation,
 * small turnover): worked examples against their sources, verified on
 * 14 December 2026.
 * - Payment days: acompte by 15 June (CGI art. 1679 quinquies,
 *   BOI-REC-PRO-20-10 § 30), balance by 15 December (BOI-IF-CFE-40-10
 *   § 110, CGI art. 1731 B), moved to the next working day (CGI ann. IV
 *   art. 199-0: 15 December 2024 was a Sunday, 15 June 2024 a Saturday).
 * - Establishments from the premises: a domiciliation taxed on the minimum
 *   base at the place of domiciliation (CGI art. 1647 D, II, 1;
 *   BOI-IF-CFE-20-20-40-10 § 70); 1447-C of a creation (CGI art. 1477, II,
 *   a, before 1 January of the next year) and 1447-M of a change (art. 1477,
 *   I, second working day after 1 May: 4 May 2027).
 * - Minimum base: the table of CGI art. 1647 D, I, 1 in force on
 *   31 December 2026 (band 3, above 32 600 € and up to 100 000 €: 250 € to
 *   2 509 €; 5 000 € or less exempt).
 * - 1330-CVAE: CGI art. 1586 ter (152 500 €), art. 1586 quater (nil rate
 *   up to 500 000 €), BOI-CVAE-DECLA-10 § 20 (a single establishment, no
 *   employee, the CVAE frame of the 2033-E or 2059-E filled: no 1330).
 * Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import { computeDeadlines, type DeadlineCompany, type DeadlineInput } from '@/lib/deadlines/engine'
import { DEFAULT_DEADLINE_SETTINGS, type DeadlineSettings } from '@/lib/deadlines/settings'
import type { Deadline } from '@/lib/deadlines/types'
import { cfeMinimum, cfeReferenceYear } from '../cfe'
import { checkCfe, cfeBasis, cfeInstalmentNotDueYears } from '../cfe-check'
import { computeCvae, cvaeDeclaration1330 } from '../cvae'
import { cfeBaseKind, cfeDeclarationEvents, communeOf, establishmentsOn, type CfePremises } from '../establishments'
import { cfeChangeForm, cfeDeclarationFields, cfePaymentDeadlines, firstTaxedYearMinimumRange } from '../law-missing'
import { cvaeObligation, type CvaeObligationInput } from '../cvae-obligation'

const e = (euros: number) => Math.round(euros * 100)

const premises = (id: string, over: Partial<CfePremises>): CfePremises => ({
  id,
  label: id,
  street: '1 rue de la Paix',
  postalCode: '75002',
  city: 'Paris',
  occupancy: 'domiciliation',
  startOn: '2025-03-01',
  endOn: null,
  surfaceM2: null,
  localId: null,
  ...over,
})

const DOMICILIATION = premises('dom', {})
const OFFICE_LYON = premises('lyon', { occupancy: 'lease', postalCode: '69002', city: 'Lyon', startOn: '2026-09-01', surfaceM2: 25, localId: '6912345678' })

describe('payment days of the CFE (law-missing.ts, cfePaymentDeadlines)', () => {
  it('pays the acompte by 15 June and the balance by 15 December, from 1 December', () => {
    const days = cfePaymentDeadlines({ year: 2026 })
    expect(days?.instalment).toEqual({ legalDate: '2026-06-15', dueOn: '2026-06-15' })
    expect(days?.balance).toEqual({ legalDate: '2026-12-15', dueOn: '2026-12-15', payableFrom: '2026-12-01' })
    expect(days?.sources.map((s) => s.label).join(' ')).toMatch(/199-0/)
  })

  it('moves a day falling on a weekend to the next working day (CGI ann. IV art. 199-0)', () => {
    const days = cfePaymentDeadlines({ year: 2024 })
    expect(days?.instalment).toEqual({ legalDate: '2024-06-15', dueOn: '2024-06-17' }) // Saturday
    expect(days?.balance.dueOn).toBe('2024-12-16') // Sunday
    expect(cfePaymentDeadlines({ year: 2029 })?.balance.dueOn).toBe('2029-12-17') // Saturday
  })
})

describe('establishments from the premises', () => {
  it('groups the premises by commune, accents and case aside', () => {
    expect(communeOf({ postalCode: '69002', city: 'Lyon' })).toBe(communeOf({ postalCode: '69002', city: ' LYON ' }))
    expect(communeOf({ postalCode: '97200', city: 'Fort-de-France' })).toBe('97200 fort de france')
    const at = establishmentsOn([DOMICILIATION, OFFICE_LYON], '2026-10-01')
    expect(at.map((x) => [x.label, x.minimumBaseOnly])).toEqual([
      ['75002 Paris', true],
      ['69002 Lyon', false],
    ])
    expect(establishmentsOn([DOMICILIATION], '2025-01-01')).toEqual([])
  })

  it('taxes a domiciliation on the minimum base only, premises lent for free on their rental value (CGI art. 1647 D, II, 1)', () => {
    expect(cfeBaseKind('domiciliation', '2026-01-01')).toBe('minimum-only')
    expect(cfeBaseKind('free', '2026-01-01')).toBe('minimum-only')
    expect(cfeBaseKind('lent', '2026-01-01')).toBe('rental-value')
    expect(cfeBaseKind('lease', '2026-01-01')).toBe('rental-value')
    expect(cfeBaseKind('owned', '2026-01-01')).toBe('rental-value')
  })

  it('taxes a domiciliated company on the rental value when it also disposes of premises in the commune', () => {
    const lent = premises('lent', { occupancy: 'lent' })
    expect(establishmentsOn([DOMICILIATION, lent], '2026-06-01').map((x) => x.minimumBaseOnly)).toEqual([false])
    expect(establishmentsOn([DOMICILIATION], '2026-06-01').map((x) => x.minimumBaseOnly)).toEqual([true])
  })
})

describe('declarations 1447-C and 1447-M from the premises (CGI art. 1477)', () => {
  it('asks the 1447-C the year the company is created, by 31 December', () => {
    const [event] = cfeDeclarationEvents([DOMICILIATION], 2025, 2025)
    expect(event).toMatchObject({ form: 'C', kind: 'company-creation', dueOn: '2025-12-31', establishment: '75002 Paris', premisesId: 'dom' })
    expect(event.reason).toMatch(/CFE de 2026/)
  })

  it('asks a 1447-C for an office in another commune, a 1447-M for one beside another in the same commune', () => {
    const moved = cfeDeclarationEvents([{ ...DOMICILIATION, endOn: '2026-08-31' }, OFFICE_LYON], 2025, 2026)
    // Leaving the last premises of Paris closes that establishment: nothing to declare for it
    expect(moved).toHaveLength(1)
    expect(moved[0]).toMatchObject({ form: 'C', kind: 'new-establishment', key: '2026:lyon', dueOn: '2026-12-31', establishment: '69002 Lyon' })

    const second = premises('lyon2', { occupancy: 'lease', postalCode: '69002', city: 'Lyon', startOn: '2027-03-01', surfaceM2: 15 })
    const grown = cfeDeclarationEvents([OFFICE_LYON, second], 2025, 2027)
    expect(grown).toEqual([expect.objectContaining({ form: 'M', kind: 'premises-taken', key: '2027', dueOn: '2028-05-03', premisesId: 'lyon2' })])
    const shrunk = cfeDeclarationEvents([OFFICE_LYON, { ...second, endOn: '2028-06-30' }], 2025, 2028)
    expect(shrunk).toEqual([expect.objectContaining({ form: 'M', kind: 'premises-left', dueOn: '2029-05-03' })])
    // Nothing happened in 2029
    expect(cfeDeclarationEvents([OFFICE_LYON], 2025, 2029)).toEqual([])
    expect(cfeChangeForm({ kind: 'left', sameCommuneBefore: true, sameCommuneAfter: false })).toBeNull()
  })

  it('lists the fields of each form', () => {
    expect(cfeDeclarationFields('C').join(' ')).toMatch(/Chiffre d’affaires/)
    expect(cfeDeclarationFields('M').join(' ')).toMatch(/nature du changement/)
  })
})

describe('the CFE to expect and the checks of the avis (cfe-check.ts)', () => {
  // Turnover of 60 000 €: band 3 of CGI art. 1647 D, I, 1 (above 32 600 €, up to 100 000 €), 250 € to 2 509 €
  const minimum = cfeMinimum(2027, e(60_000))
  const paris = establishmentsOn([DOMICILIATION], '2027-01-01')

  it('reads the band of the minimum base and the reference year', () => {
    expect(minimum).toMatchObject({ band: 3, baseFloorCents: e(250), baseCeilingCents: e(2_509), exempt: false })
    expect(cfeReferenceYear({ year: 2027, creationYear: 2020 })).toBe(2025)
    // Right after a creation in 2025: N-2 precedes it, the first year of activity is the reference
    expect(cfeReferenceYear({ year: 2026, creationYear: 2025 })).toBe(2025)
    expect(cfeReferenceYear({ year: 2027, creationYear: 2025 })).toBe(2025)
  })

  it('expects no CFE the year of creation, none for an exempt domiciliation, the band for a domiciliation', () => {
    expect(cfeBasis('creation-year', paris, minimum)).toBe('none')
    expect(cfeBasis('normal', [], minimum)).toBe('unknown')
    expect(cfeBasis('normal', paris, cfeMinimum(2027, e(4_000)))).toBe('exempt')
    expect(cfeBasis('normal', paris, minimum)).toBe('minimum-base')
    expect(cfeBasis('normal', establishmentsOn([OFFICE_LYON], '2027-01-01'), minimum)).toBe('rental-value')
  })

  it('accepts a base within the band and warns outside it', () => {
    const run = (baseCents: number | null, totalCents = e(400)) => checkCfe({ year: 2027, situation: 'normal', baseShare: 1, establishments: paris, minimum, avis: { totalCents, acompteCents: null, baseCents }, previous: null })
    const ok = run(e(1_200))
    expect(ok.baseRange).toEqual({ floorCents: e(250), ceilingCents: e(2_509) })
    expect(ok.ratePercent).toBe(33.33)
    expect(ok.checks).toEqual([expect.objectContaining({ level: 'ok' })])
    expect(run(e(3_000)).checks).toEqual([expect.objectContaining({ level: 'warning', message: expect.stringMatching(/plafond/) })])
    expect(run(e(200), e(80)).checks).toEqual([expect.objectContaining({ level: 'warning', message: expect.stringMatching(/plancher/) })])
    expect(run(e(1_000), e(1_200)).checks.some((c) => /dépasse sa base/.test(c.message))).toBe(true)
  })

  it('halves the floor the year after the creation, the ceiling kept (law-missing.ts)', () => {
    expect(firstTaxedYearMinimumRange({ floorCents: e(250), ceilingCents: e(597) }, 0.5)).toEqual({ floorCents: e(125), ceilingCents: e(597) })
    const half = checkCfe({ year: 2026, situation: 'half-base', baseShare: 0.5, establishments: paris, minimum: cfeMinimum(2026, e(20_000)), avis: null, previous: null })
    expect(half.baseRange).toEqual({ floorCents: e(125), ceilingCents: e(1_194) })
  })

  it('warns of a CFE the year of creation or asked of an exempt company, and of a wrong acompte', () => {
    const creation = checkCfe({ year: 2025, situation: 'creation-year', baseShare: 0, establishments: paris, minimum: null, avis: { totalCents: e(300), acompteCents: null, baseCents: null }, previous: null })
    expect(creation.checks[0].message).toMatch(/création/)
    const exempt = checkCfe({ year: 2027, situation: 'normal', baseShare: 1, establishments: paris, minimum: cfeMinimum(2027, e(4_000)), avis: { totalCents: e(250), acompteCents: null, baseCents: null }, previous: null })
    expect(exempt.amountRange).toEqual({ lowCents: 0, highCents: 0 })
    expect(exempt.checks[0].message).toMatch(/cotisation minimum n’est pas due/)
    const acompte = checkCfe({ year: 2027, situation: 'normal', baseShare: 1, establishments: paris, minimum, avis: { totalCents: e(500), acompteCents: e(200), baseCents: null }, previous: { totalCents: e(450), acompteCents: null, baseCents: null } })
    expect(acompte.checks.some((c) => /Pas d’acompte/.test(c.message))).toBe(true)
  })

  it('estimates the amount from the band and the rate of last year’s avis', () => {
    const v = checkCfe({ year: 2027, situation: 'normal', baseShare: 1, establishments: paris, minimum, avis: null, previous: { totalCents: e(400), acompteCents: null, baseCents: e(1_000) } })
    expect(v.previousRatePercent).toBe(40)
    expect(v.amountRange).toEqual({ lowCents: e(100), highCents: e(1_003.6) })
    // An avis outside that range without its base: entering the base is suggested
    const out = checkCfe({ year: 2027, situation: 'normal', baseShare: 1, establishments: paris, minimum, avis: { totalCents: e(1_500), acompteCents: null, baseCents: null }, previous: { totalCents: e(400), acompteCents: null, baseCents: e(1_000) } })
    expect(out.checks).toEqual([expect.objectContaining({ level: 'info', message: expect.stringMatching(/saisissez la base/) })])
  })
})

describe('the CFE acompte without last year’s avis (cfeInstalmentNotDueYears)', () => {
  const exercices = [2025, 2026, 2027].map((y) => ({ startDate: `${y}-01-01`, endDate: `${y}-12-31` }))

  it('knows a domiciliation in band 1 to 3 cannot reach 3 000 €, and leaves an office or a band 4 to the setting', () => {
    const years = cfeInstalmentNotDueYears({ premises: [DOMICILIATION], foundationYear: 2025, salesCentsByYear: { 2025: e(40_000), 2026: e(150_000) }, exercices, from: 2026, to: 2030 })
    // 2027: CFE of 2026, reference 2025 (before the creation: nothing); 2028: CFE of 2027, reference 2025 (band 3);
    // 2029: CFE of 2028, reference 2026 (150 000 €, band 4: up to 4 183 €, unknown); 2030: CFE of 2029, reference 2027 (no books, calendar exercice: band 1)
    expect(years).toEqual([2027, 2028, 2030])
    expect(cfeInstalmentNotDueYears({ premises: [{ ...OFFICE_LYON, startOn: '2025-03-01' }], foundationYear: 2025, salesCentsByYear: {}, exercices, from: 2027, to: 2028 })).toEqual([])
  })

  it('lets the engine drop the acompte and date the balance', () => {
    const company: DeadlineCompany = { legalType: 'SASU', vatRegime: 'franchise', isVatExempt: false, corporateTaxRegime: 'simplified', foundationDate: '2025-03-01', regimeHistory: [] }
    const run = (over: Partial<DeadlineInput> & { settings?: Partial<DeadlineSettings> }): Deadline[] =>
      computeDeadlines({ company, fiscalYears: [{ id: 'fy', startDate: '2025-03-01', endDate: '2025-12-31' }], from: '2027-01-01', to: '2027-12-31', ...over, settings: { ...DEFAULT_DEADLINE_SETTINGS, cfeAcompte: true, ...over.settings } })
    expect(run({}).find((d) => d.id === 'cfe-acompte:2027')).toBeDefined()
    expect(run({ cfeInstalmentNotDueYears: [2027] }).find((d) => d.id === 'cfe-acompte:2027')).toBeUndefined()
    expect(run({}).find((d) => d.id === 'cfe:2027')).toMatchObject({ legalDate: '2027-12-15', date: '2027-12-15' })
  })

  it('puts the 1447-C of a new establishment and the 1447-M of a change in the calendar', () => {
    const company: DeadlineCompany = { legalType: 'SASU', vatRegime: 'franchise', isVatExempt: false, corporateTaxRegime: 'simplified', foundationDate: '2025-03-01', regimeHistory: [] }
    const declarations = [
      ...cfeDeclarationEvents([{ ...DOMICILIATION, endOn: '2026-08-31' }, OFFICE_LYON], 2025, 2026),
      ...cfeDeclarationEvents([OFFICE_LYON, premises('lyon2', { occupancy: 'lease', postalCode: '69002', city: 'Lyon', startOn: '2026-10-01' })], 2025, 2026),
    ]
    const list = computeDeadlines({ company, fiscalYears: [{ id: 'fy', startDate: '2026-01-01', endDate: '2026-12-31' }], settings: DEFAULT_DEADLINE_SETTINGS, cfeDeclarations: declarations, from: '2026-01-01', to: '2027-12-31' })
    expect(list.find((d) => d.id === 'cfe-1447c:2026:lyon')).toMatchObject({ date: '2026-12-31', label: expect.stringMatching(/Lyon/) })
    const m = list.find((d) => d.id === 'cfe-1447m:2027')
    expect(m).toMatchObject({ date: '2027-05-04' })
    expect(m?.condition).toBeUndefined()
    expect(m?.note).toMatch(/Local ajouté/)
    // Without premises events nor the setting: no 1447-M
    expect(computeDeadlines({ company, fiscalYears: [], settings: DEFAULT_DEADLINE_SETTINGS, from: '2027-01-01', to: '2027-12-31' }).find((d) => d.ruleId === 'cfe-1447m')).toBeUndefined()
  })
})

describe('the 1330-CVAE of a simple company (cvaeObligation)', () => {
  const view = (turnover: number): CvaeObligationInput => ({
    year: 2026,
    status: 'in-force',
    turnoverAnnualCents: e(turnover),
    computation: computeCvae({ year: 2026, turnoverCents: e(turnover), turnoverAnnualCents: e(turnover), valueAddedCents: e(turnover * 0.6) }),
  })

  it('files nothing up to 152 500 €, says why', () => {
    const o = cvaeObligation(view(120_000), true)
    expect(o).toMatchObject({ declaration: 'not-required', cvaeDue: false })
    expect(o.text).toMatch(/152\s500/)
    expect(o.text).toMatch(/Rien à déposer/)
  })

  it('replaces the 1330 by the CVAE frame of the liasse for a single establishment without employees working outside, no CVAE under 500 000 €', () => {
    const d1330 = (establishments: number, employees: number) =>
      cvaeDeclaration1330(2026, { turnoverCents: e(300_000), turnoverAnnualCents: e(300_000), months: 12, valueAddedCents: e(90_000.5), establishments, employees })
    expect(d1330(1, 0)).toMatchObject({ millesime: 2026, published: true, boxA3: 300_000, boxA2: 90_001, declarationRequired: true, employeeSplitRequired: false })
    expect(d1330(2, 0)?.employeeSplitRequired).toBe(true)
    // Employees in the single establishment: the notice dispenses the 1330 all the same (only those working outside more than three months count)
    expect(d1330(1, 3)?.employeeSplitRequired).toBe(false)
    const o = cvaeObligation(view(300_000), true)
    expect(o).toMatchObject({ declaration: 'results-return-frame', cvaeDue: false })
    expect(o.text).toMatch(/2033-E/)
    expect(o.text).toMatch(/500\s000/)
    expect(cvaeObligation(view(300_000), false).declaration).toBe('required')
  })

  it('says when no exercice is closed yet', () => {
    expect(cvaeObligation({ ...view(100_000), computation: null }, true).declaration).toBe('unknown')
  })
})
