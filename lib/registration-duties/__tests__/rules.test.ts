/**
 * Registration duties and the VAT cessation (lib/registration-duties/rules.ts)
 * on known cases, the figures from the compiled modules of @kledg/law (law.ts):
 * - CGI art. 726 (LEGIARTI000048845731): 0,1 % on actions, 3 % on parts
 *   sociales after 23 000 € prorated, rounded to the euro (675), 25 € at
 *   least (674, LEGIARTI000006310182); art. 639: without a deed, a
 *   declaration within one month (form 2759);
 * - CGI art. 635, 1, 5° (LEGIARTI000042911346): a cash increase is not an
 *   act to register; art. 810 and 814 C: free;
 * - CGI art. 719 (LEGIARTI000019291809), 1595, 1584: 0 % to 23 000 €, then
 *   3 % in all to 200 000 €, 5 % above; art. 638: form 2672 within the month;
 * - CGI art. 287, 4 (LEGIARTI000048826856): thirty days, sixty at the
 *   simplified regime.
 * And the calendar: the deadlines these rules give, and the last VAT return
 * from the cessation day recorded on the company (lib/deadlines/engine.ts).
 */

import { describe, expect, it } from 'vitest'
import { businessPurchaseDutyOf, corporateActRegistrationOf, shareTransferDutyOf } from '../law'
import { computeDeadlines, type DeadlineCompany } from '@/lib/deadlines/engine'
import { DEFAULT_DEADLINE_SETTINGS } from '@/lib/deadlines/settings'
import { businessPurchaseOf, corporateActOf, isBusinessAccount, shareTransferRegistration, vatCessationOf } from '../rules'

const nb = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ')

describe('transfer of shares (CGI art. 726, 639)', () => {
  it('actions of an SAS: 0,1 % of the price, the 25 € minimum, the 2759 within one month', () => {
    const r = shareTransferRegistration({ date: '2026-03-15', priceCents: 1_000_000, legalType: 'SASU', shares: 10, totalShares: 100 })
    expect(r.status).toBe('computed')
    if (r.status !== 'computed') return
    expect(r.duty.ratePercent).toBe(0.1)
    expect(r.duty.dutyCents).toBe(1_000)
    expect(r.duty.amountDueCents).toBe(2_500)
    expect(r.deadline).toBe('2026-04-15')
    expect(r.form).toBe('2759')
    expect(nb(r.message)).toContain('0,1 % de 10 000 €, soit 10 €, porté au minimum de perception de 25 €')
    expect(nb(r.message)).toContain('formulaire 2759 au plus tard le 15/04/2026')
    expect(r.message).toContain('cessionnaire')
  })

  it('a price above 2^31 cents: 0,1 % of 30 000 000 €', () => {
    const r = shareTransferRegistration({ date: '2026-03-15', priceCents: 3_000_000_000, legalType: 'SAS', shares: 1, totalShares: 2 })
    expect(r.status === 'computed' && r.duty.amountDueCents).toBe(3_000_000)
  })

  it('parts sociales of an SARL: 3 % after the allowance prorated to the parts', () => {
    const r = shareTransferRegistration({ date: '2026-01-31', priceCents: 5_000_000, legalType: 'SARL', shares: 10, totalShares: 100 })
    expect(r.status === 'computed' && r.duty.allowanceCents).toBe(230_000)
    expect(r.status === 'computed' && r.duty.amountDueCents).toBe(143_100)
    expect(r.status === 'computed' && r.deadline).toBe('2026-02-28')
  })

  it('a case of art. 726, II recorded: the duty of shareTransferDuty for that case, and the case named', () => {
    const r = shareTransferRegistration({ date: '2026-03-15', priceCents: 3_000_000_000, legalType: 'SAS', shares: 10, totalShares: 100, registration: { case: 'same-group', realEstateCompany: false } })
    const law = shareTransferDutyOf({ asOf: '2026-03-15', shares: { kind: 'shares' }, case: 'same-group', priceCents: 3_000_000_000, byAct: false })
    if (!law || r.status !== 'computed') throw new Error('not held')
    expect(law.levied).toBe(false)
    expect(r.duty.levied).toBe(false)
    expect(r.duty.amountDueCents).toBe(law.amountDueCents)
    expect(r.message).toContain('aucun droit n’est perçu')
    expect(r.message).toMatch(/Cas retenu.*cession entre sociétés d’un même groupe/)
  })

  it('a real-estate company: 5 % of shareTransferDuty, beyond 2^31 cents', () => {
    const r = shareTransferRegistration({ date: '2026-03-15', priceCents: 4_000_000_000, legalType: 'SAS', shares: 10, totalShares: 100, registration: { case: 'taxable', realEstateCompany: true } })
    const law = shareTransferDutyOf({ asOf: '2026-03-15', shares: { kind: 'real-estate-company' }, case: 'taxable', priceCents: 4_000_000_000, byAct: false })
    if (!law || r.status !== 'computed') throw new Error('not held')
    expect(law.ratePercent).toBe(5)
    expect(r.duty.amountDueCents).toBe(law.amountDueCents)
    expect(r.duty.amountDueCents).toBe(200_000_000)
    expect(r.message).toContain('prépondérance immobilière')
    // Not recorded: the prompt to say the case
    const plain = shareTransferRegistration({ date: '2026-03-15', priceCents: 4_000_000_000, legalType: 'SAS', shares: 10, totalShares: 100 })
    expect(plain.message).toContain('indiquez-le avec la cession au registre')
  })

  it('no price: the deadline without an amount; before 2024: no rule', () => {
    const r = shareTransferRegistration({ date: '2026-03-15', priceCents: null, legalType: 'SAS', shares: 1, totalShares: 1 })
    expect(r.status).toBe('no-price')
    expect(r.status === 'no-price' && r.deadline).toBe('2026-04-15')
    expect(shareTransferRegistration({ date: '2023-06-01', priceCents: 100, legalType: 'SAS', shares: 1, totalShares: 1 }).status).toBe('no-rule')
  })
})

describe('acts of the company (CGI art. 635, 810, 814 C)', () => {
  it('a cash increase and a reduction: not to register, free', () => {
    const increase = corporateActOf({ kind: 'capital-increase', decidedOn: '2026-03-15' })
    expect(increase?.required).toBe(false)
    expect(increase?.message).toContain('gratuitement')
    expect(increase?.message).toContain('art. 810')
    const reduction = corporateActOf({ kind: 'capital-reduction', decidedOn: '2026-03-15' })
    expect(reduction?.required).toBe(false)
    expect(reduction?.message).toContain('art. 814 C')
  })

  it('a change that is not an act of those articles: nothing', () => {
    expect(corporateActOf({ kind: 'president', decidedOn: '2026-03-15' })).toBeNull()
    expect(corporateActOf({ kind: 'statutes', decidedOn: '2026-03-15', details: { kind: 'statutes', registrableAct: null } })).toBeNull()
  })

  it('a transformation and an increase in kind recorded with « Autre modification des statuts »: corporateActRegistrationOf', () => {
    const transformation = corporateActOf({ kind: 'statutes', decidedOn: '2026-03-15', details: { kind: 'statutes', registrableAct: 'transformation', article809: null } })
    const law = corporateActRegistrationOf({ asOf: '2026-03-15', act: 'transformation', byAct: true })
    if (!law) throw new Error('not held')
    expect(transformation?.required).toBe(law.filing.required)
    expect(transformation?.deadline).toBe(law.filing.required ? law.filing.deadline : null)
    const article809 = { object: 'building' as const, threeYearHolding: false, vatBuilding: false }
    const inKind = corporateActOf({ kind: 'statutes', decidedOn: '2026-03-15', details: { kind: 'statutes', registrableAct: 'capital-increase-in-kind', article809 } })
    const inKindLaw = corporateActRegistrationOf({ asOf: '2026-03-15', act: 'capital-increase-in-kind', byAct: true, article809 })
    if (!inKindLaw) throw new Error('not held')
    expect(inKind?.required).toBe(inKindLaw.filing.required)
    expect(inKind?.deadline).toBe(inKindLaw.filing.deadline)
    expect(inKind?.sources).toEqual(inKindLaw.sources)
    if (inKindLaw.duty.kind === 'rate') expect(inKind?.message).toContain('au droit de')
    // The article 809 facts are ignored for another act
    const reserves = corporateActOf({ kind: 'statutes', decidedOn: '2026-03-15', details: { kind: 'statutes', registrableAct: 'capital-increase-reserves', article809 } })
    const reservesLaw = corporateActRegistrationOf({ asOf: '2026-03-15', act: 'capital-increase-reserves', byAct: true })
    if (!reservesLaw) throw new Error('not held')
    expect(reserves?.sources).toEqual(reservesLaw.sources)
  })
})

describe('purchase of a fonds de commerce (CGI art. 719, 1595, 1584, 638)', () => {
  it('150 000 €: state, departmental and communal parts, the 2672, the entry 6354 to 447', () => {
    const v = businessPurchaseOf({ date: '2026-03-15', valueCents: 15_000_000, assetAccountCode: '207000' })
    expect(v.status).toBe('computed')
    if (v.status !== 'computed') return
    expect([v.duty.stateDutyCents, v.duty.departmentalTaxCents, v.duty.communalTaxCents, v.duty.amountDueCents]).toEqual([193_800, 110_600, 76_600, 381_000])
    expect(v.deadline).toBe('2026-04-15')
    expect(v.form).toBe('2672')
    expect(v.lines).toEqual([
      { code: '6354', label: "Droits d'enregistrement et de timbre", debitCents: 381_000, creditCents: 0 },
      { code: '447', label: 'Autres impôts, taxes et versements assimilés', debitCents: 0, creditCents: 381_000 },
    ])
    expect(v.message).toContain('207000')
  })

  it('20 000 €: the 25 € minimum', () => {
    const v = businessPurchaseOf({ date: '2026-03-15', valueCents: 2_000_000, assetAccountCode: '207' })
    expect(v.status === 'computed' && v.duty.amountDueCents).toBe(2_500)
  })

  it('3 000 000 € (above 2^31 cents): 5 % above 200 000 €', () => {
    const v = businessPurchaseOf({ date: '2026-03-15', valueCents: 300_000_000, assetAccountCode: '207' })
    // 3 % of 177 000 between 23 000 and 200 000 (5 310 €), 5 % of 2 800 000 above (140 000 €)
    expect(v.status === 'computed' && v.duty.amountDueCents).toBe(14_531_000)
  })

  it('the commune and the zone recorded: businessPurchaseDutyOf with them, beyond 2^31 cents', () => {
    const small = businessPurchaseOf({ date: '2026-03-15', valueCents: 300_000_000, assetAccountCode: '207', registration: { communeOver5000: false, zone: null, fiveYearUndertaking: false, deMinimisRespected: false } })
    const smallLaw = businessPurchaseDutyOf({ asOf: '2026-03-15', taxableValueCents: 300_000_000, communeOver5000: false, byAct: false })
    if (!smallLaw || small.status !== 'computed') throw new Error('not held')
    expect(small.duty.amountDueCents).toBe(smallLaw.amountDueCents)
    expect(nb(small.message)).toContain('Commune de 5 000 habitants au plus')
    const zone = { communeOver5000: true, zone: 'frr' as const, fiveYearUndertaking: true, deMinimisRespected: true }
    const reduced = businessPurchaseOf({ date: '2026-03-15', valueCents: 15_000_000, assetAccountCode: '207', registration: zone })
    const reducedLaw = businessPurchaseDutyOf({ asOf: '2026-03-15', taxableValueCents: 15_000_000, communeOver5000: true, byAct: false, zone: 'frr', fiveYearUndertaking: true, deMinimisRespected: true })
    if (!reducedLaw || reduced.status !== 'computed') throw new Error('not held')
    expect(reducedLaw.reducedRate).toBe(true)
    expect(reduced.duty.amountDueCents).toBe(reducedLaw.amountDueCents)
    expect(reduced.duty.stateDutyCents).toBeLessThan(193_800)
    expect(reduced.message).toContain('taux réduit de la zone appliqué')
    // Without the undertaking: no reduced rate
    const full = businessPurchaseOf({ date: '2026-03-15', valueCents: 15_000_000, assetAccountCode: '207', registration: { ...zone, fiveYearUndertaking: false } })
    expect(full.status === 'computed' && full.duty.amountDueCents).toBe(381_000)
    expect(full.status === 'computed' && full.message).toContain('non appliqué')
    // A ZRR in 2026: art. 722 bis now names the FRR only
    const zrr = businessPurchaseOf({ date: '2026-03-15', valueCents: 15_000_000, assetAccountCode: '207', registration: { ...zone, zone: 'zrr' } })
    expect(zrr.status === 'computed' && zrr.duty.reducedRate).toBe(false)
  })

  // CGI art. 1595 bis (taxe additionnelle of the communes of 5 000 inhabitants or less, in force before 2022 too): Kledg gave no duty for such a commune before 2022
  it('a commune of 5 000 inhabitants or less before 2022: the taxe additionnelle of CGI art. 1595 bis', () => {
    const before = businessPurchaseDutyOf({ asOf: '2021-06-15', taxableValueCents: 30_000_000, communeOver5000: false, byAct: true })
    expect(before).toMatchObject({ stateDutyCents: 483_800, departmentalTaxCents: 320_600, communalTaxCents: 226_600, amountDueCents: 1_031_000 })
    expect(before?.sources.map((s) => s.label)).toContain('CGI, art. 1595 bis')
  })

  it('the accounts of a business', () => {
    expect(isBusinessAccount('2070')).toBe(true)
    expect(isBusinessAccount('206')).toBe(true)
    expect(isBusinessAccount('2154')).toBe(false)
  })
})

describe('VAT on a cessation (CGI art. 287, 4)', () => {
  it('thirty days, sixty at the simplified regime', () => {
    const normal = vatCessationOf({ ceasedOn: '2026-03-15', simplifiedRegime: false })
    expect(normal.status === 'computed' && [normal.returnDays, normal.returnDeadline]).toEqual([30, '2026-04-14'])
    const simplified = vatCessationOf({ ceasedOn: '2026-03-15', simplifiedRegime: true })
    expect(simplified.status === 'computed' && [simplified.returnDays, simplified.returnDeadline]).toEqual([60, '2026-05-14'])
  })
})

describe('calendar', () => {
  const company: DeadlineCompany = { legalType: 'SASU', vatRegime: 'normal', isVatExempt: false, corporateTaxRegime: 'simplified', foundationDate: '2020-01-06', regimeHistory: [] }
  const run = (c: DeadlineCompany, extra: object = {}) =>
    computeDeadlines({ company: c, fiscalYears: [{ id: 'fy', startDate: '2026-01-01', endDate: '2026-12-31' }], settings: DEFAULT_DEADLINE_SETTINGS, from: '2026-01-01', to: '2026-12-31', ...extra })

  it('the last VAT return from the cessation day, else the liquidation; none without', () => {
    expect(run({ ...company, vatActivityEndedOn: '2026-03-15' }).filter((d) => d.ruleId === 'tva-cessation').map((d) => d.legalDate)).toEqual(['2026-04-14'])
    expect(run({ ...company, vatRegime: 'simplified', liquidationStartedOn: '2026-03-15' }).filter((d) => d.ruleId === 'tva-cessation').map((d) => d.legalDate)).toEqual(['2026-05-14'])
    expect(run(company).some((d) => d.ruleId === 'tva-cessation')).toBe(false)
    expect(run({ ...company, vatRegime: 'franchise', vatActivityEndedOn: '2026-03-15' }).some((d) => d.ruleId === 'tva-cessation')).toBe(false)
  })

  it('registrations dated by the rules', () => {
    const r = shareTransferRegistration({ date: '2026-03-15', priceCents: 1_000_000, legalType: 'SASU', shares: 10, totalShares: 100 })
    const deadlines = run(company, { registrations: [{ key: 'm1', ruleId: 'enregistrement-cession-titres', legalDate: r.status === 'computed' ? r.deadline : '', form: '2759', label: 'Enregistrement de la cession n° 2', note: r.message }] })
    const d = deadlines.find((x) => x.ruleId === 'enregistrement-cession-titres')
    expect(d?.date).toBe('2026-04-15')
    expect(d?.form).toBe('2759')
    expect(d?.category).toBe('juridique')
  })
})
