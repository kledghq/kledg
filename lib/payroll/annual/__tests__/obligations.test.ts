import { describe, expect, it } from 'vitest'
import { EMPTY_ANNUAL_FACTS, PayrollAnnualFactsSchema, parseAnnualFacts, type PayrollAnnualFacts } from '../facts'
import { annualPayrollObligations, type AnnualObligationId, type AnnualPayrollInput, type YearHeadcount } from '../obligations'
import { ANNUAL_PAYROLL_RULES } from '../rules'
import { RULES } from '@/lib/deadlines/rules'
import { regimeOf } from '@/lib/late-obligations/regimes'

const payroll = (value: number): YearHeadcount => ({ value, from: 'payroll' })
/** The same average every year from 2018 to 2026. */
const flat = (value: number) => Object.fromEntries(Array.from({ length: 9 }, (_, i) => [2018 + i, payroll(value)]))

/** Above 2^31 cents: amounts are never squeezed into 32 bits. */
const PAY = 120_000_000_000

function input(over: Partial<AnnualPayrollInput> = {}, facts: Partial<PayrollAnnualFacts> = {}): AnnualPayrollInput {
  return {
    year: 2026,
    headcounts: flat(300),
    facts: { ...EMPTY_ANNUAL_FACTS, ...facts },
    payCents: PAY,
    paidInSameMonth: true,
    vatRegime: 'normal',
    payrollTaxLiable: true,
    exercise: { startDate: '2026-01-01', endDate: '2026-12-31', participation: null, lastThree: null },
    ...over,
  }
}

/** No-break spaces as plain ones, to read the French copy. */
const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ')

const of = (r: ReturnType<typeof annualPayrollObligations>, id: AnnualObligationId) => r.obligations.find((o) => o.id === id)!

describe('annual payroll obligations, a SASU with two employees', () => {
  const r = annualPayrollObligations(input({ headcounts: flat(2), payCents: 6_000_000, payrollTaxLiable: null }))

  it('applies none of the headcount thresholds, and says why', () => {
    for (const o of r.obligations) expect(o.applies, o.id).toBe(false)
    expect(of(r, 'oeth').reason).toContain('Effectif de 2, sous le seuil de 20\u00a0salariés.')
    expect(of(r, 'oeth').reason).toContain('déclare tout de même chaque mois ses bénéficiaires')
    expect(of(r, 'value-sharing').reason).toBe('Effectif de 2, sous le seuil de 11\u00a0salariés.')
    expect(of(r, 'peec').reason).toBe('Effectif de 2, sous le seuil de 50\u00a0salariés.')
    expect(of(r, 'csa').reason).toBe('Effectif de 2, sous le seuil de 250\u00a0salariés.')
    expect(r.deadlines).toEqual([])
    expect(r.needs).toEqual({ participationFinancials: false, valueSharingProfits: false, payrollTax: false })
  })
})

describe('annual payroll obligations, an employer of 300 for years', () => {
  const r = annualPayrollObligations(
    input(
      { exercise: { startDate: '2026-01-01', endDate: '2026-12-31', participation: { netProfitCents: 500_000_000, equityCents: 1_000_000_000, salariesCents: PAY, valueAddedCents: 200_000_000_000 }, lastThree: null } },
      { disabledBeneficiaries: 5, workStudyHeadcount: 6, previousWorkStudyHeadcount: 5 },
    ),
  )

  it('computes the OETH contribution and dates it in the DSN of April', () => {
    const o = of(r, 'oeth')
    expect(o.applies).toBe(true)
    // 6 % of 300 = 18 beneficiaries, 13 missing at 500 hourly SMIC (11,51 € on 31 December 2026 from @kledg/law)
    expect(o.lines[0]).toBe('Taux d’emploi de 6\u202f%\u00a0: 18 bénéficiaires à employer.')
    expect(o.amountCents).toBe(8_131_500)
    expect(o.deadlines).toEqual([{ date: '2027-05-05', label: 'Déclaration annuelle de l’obligation d’emploi des travailleurs handicapés de 2026 (DSN d’avril 2027)' }])
  })

  it('requires participation and computes the special reserve', () => {
    const o = of(r, 'participation')
    expect(o.applies).toBe(true)
    // ½ × (5 000 000 − 5 % × 10 000 000) × 1 200 000 000 / 2 000 000 000
    expect(o.amountCents).toBe(135_000_000)
    expect(r.needs.participationFinancials).toBe(true)
    expect(of(r, 'value-sharing')).toMatchObject({ applies: false, reason: 'La société est soumise à la participation.' })
  })

  it('computes the PEEC, its investment day and the 2485-SD', () => {
    const o = of(r, 'peec')
    expect(o.applies).toBe(true)
    expect(o.amountCents).toBe(540_000_000)
    expect(o.deadlines.map((d) => d.date)).toEqual(['2027-12-31', '2028-04-30'])
    expect(o.lines.map(plain)).toContain('Faute d’investissement de 5 400 000 € à temps, cotisation de 2 % de 24 000 000 € à déclarer sur le bordereau 2485-SD au plus tard le 30 avril 2028.')
    expect(r.needs.payrollTax).toBe(true)
  })

  it('drops the 2485-SD once the investment is entered', () => {
    const paid = annualPayrollObligations(input({}, { constructionInvestedCents: 540_000_000 }))
    expect(of(paid, 'peec').deadlines.map((d) => d.date)).toEqual(['2027-12-31'])
    expect(paid.deadlines.map((d) => d.ruleId)).not.toContain('paie-peec-2485')
  })

  it('computes the CSA under the 5 % quota', () => {
    const o = of(r, 'csa')
    expect(o.applies).toBe(true)
    expect(o.amountCents).toBe(120_000_000)
    // C. trav. art. L6242-1, VIII: paid with the DSN of the activity period of March of the next year (Travail_l6242_1.periodeDeVersement)
    expect(o.deadlines[0]).toEqual({ date: '2027-04-05', label: 'Contribution supplémentaire à l’apprentissage de 2026 (DSN de mars 2027)' })
  })

  it('lists the deadlines for the calendar under rules of lib/deadlines', () => {
    expect(r.deadlines.map((d) => d.ruleId)).toEqual(['paie-oeth', 'paie-peec-investissement', 'paie-peec-2485', 'paie-csa'])
    for (const d of r.deadlines) expect(RULES[d.ruleId]).toBeDefined()
  })
})

describe('thresholds of @kledg/law (seuilEffectif of each article)', () => {
  it('applies the higher CSA rates only above 2 000 employees, not at 2 000 (C. trav. art. L6242-1, « excède »)', () => {
    const at = of(annualPayrollObligations(input({ headcounts: flat(2_000) })), 'csa')
    const above = of(annualPayrollObligations(input({ headcounts: flat(2_001) })), 'csa')
    expect(at.applies).toBe(true)
    expect(above.applies).toBe(true)
    expect(above.amountCents).toBeGreaterThan(at.amountCents ?? 0)
    expect(at.sources.map((x) => x.label).join(' ')).toContain('L6242-1')
  })

  it('takes the OETH threshold and the DSN period of its declaration from the law (C. trav. art. L5212-1, D5212-8)', () => {
    const o = of(annualPayrollObligations(input({ headcounts: flat(20) })), 'oeth')
    expect(o.applies).toBe(true)
    expect(o.deadlines[0].label).toContain('(DSN d’avril 2027)')
    expect(o.sources.map((x) => x.label).join(' ')).toMatch(/L5212-1.*D5212-8|D5212-8.*L5212-1/)
    expect(of(annualPayrollObligations(input({ headcounts: flat(19) })), 'oeth').applies).toBe(false)
  })

  it('takes the PEEC threshold of 50 from CCH art. L313-1 since 2020', () => {
    expect(of(annualPayrollObligations(input({ headcounts: flat(49) })), 'peec')).toMatchObject({ applies: false, reason: 'Effectif de 49, sous le seuil de 50\u00a0salariés.' })
    expect(of(annualPayrollObligations(input({ headcounts: flat(50) })), 'peec').applies).toBe(true)
  })
})

describe('five consecutive years of CSS L130-1, II', () => {
  it('does not apply a threshold reached for two years only', () => {
    const headcounts = { ...flat(10), 2025: payroll(30), 2026: payroll(30) }
    expect(of(annualPayrollObligations(input({ headcounts })), 'oeth')).toMatchObject({ applies: false, amountCents: null })
    expect(of(annualPayrollObligations(input({ headcounts })), 'oeth').reason).toContain('pas depuis cinq années civiles consécutives')
  })

  it('dates the DSN of an average headcount with decimals by its whole part', () => {
    const r = annualPayrollObligations(input({ headcounts: flat(25.5) }))
    expect(of(r, 'oeth').applies).toBe(true)
    // Under 50 employees: the 15th of the month after the period (CSS art. R243-6, II).
    expect(r.deadlines.find((d) => d.ruleId === 'paie-oeth')?.legalDate).toBe('2027-05-15')
  })

  it('cannot tell when the earlier headcounts are unknown', () => {
    const headcounts: AnnualPayrollInput['headcounts'] = { 2026: payroll(30), 2025: null }
    expect(of(annualPayrollObligations(input({ headcounts })), 'oeth').applies).toBeNull()
  })

  it('counts a year before the company existed as no year', () => {
    const headcounts: AnnualPayrollInput['headcounts'] = { 2026: payroll(1), 2025: { value: 0, from: 'none' } }
    expect(of(annualPayrollObligations(input({ headcounts })), 'oeth').applies).toBe(false)
  })
})

describe('value sharing of companies of 11 employees', () => {
  const headcounts = flat(15)
  it('asks for the three last results first, then tests the 1 % of turnover', () => {
    const first = annualPayrollObligations(input({ headcounts }))
    expect(first.needs.valueSharingProfits).toBe(true)
    expect(of(first, 'value-sharing').applies).toBeNull()
    const lastThree = { profitsCents: [3_000_000_000, 3_000_000_000, 3_000_000_000], turnoversCents: [100_000_000_000, 100_000_000_000, 100_000_000_000] }
    const r = annualPayrollObligations(input({ headcounts, exercise: { startDate: '2026-01-01', endDate: '2026-12-31', participation: null, lastThree } }))
    expect(of(r, 'value-sharing').applies).toBe(true)
    const low = annualPayrollObligations(input({ headcounts, exercise: { startDate: '2026-01-01', endDate: '2026-12-31', participation: null, lastThree: { ...lastThree, profitsCents: [50_000_000, 3_000_000_000, 3_000_000_000] } } }))
    expect(of(low, 'value-sharing').applies).toBe(false)
    const scheme = annualPayrollObligations({ ...input({ headcounts, exercise: { startDate: '2026-01-01', endDate: '2026-12-31', participation: null, lastThree } }), facts: { ...EMPTY_ANNUAL_FACTS, valueSharingSchemeInPlace: true } })
    expect(of(scheme, 'value-sharing')).toMatchObject({ applies: false, reason: 'Un dispositif de partage de la valeur s’applique déjà.' })
  })
})

describe('facts of the year', () => {
  const r = annualPayrollObligations(
    input(
      { headcounts: flat(3), vatRegime: 'other' },
      {
        foreignWorkers: [{ employeeName: 'Ana Silva', firstWorkDay: '2026-03-02', contractMonths: 24, monthlyGrossCents: 300_000, seasonal: false, youngProfessional: false, languageAssistant: false, exempt: false }],
        riskExposures: [{ employeeName: 'Bruno Petit', nightWorkNights: 130 }, { employeeName: 'Chloé Roux', nightWorkNights: 40 }],
        apprenticeContracts: [{ employeeName: 'Céline Blanc', startDate: '2026-09-01' }],
        constructionActivity: true,
      },
    ),
  )

  it('computes the tax on a foreign worker and its filing day', () => {
    const o = of(r, 'foreign-worker-tax')
    // 55 % of 3 000 € capped at 2,5 SMIC: 1 650 €, by 25 February of the next year outside the VAT returns
    expect(o).toMatchObject({ applies: true, amountCents: 165_000 })
    expect(o.deadlines).toEqual([{ date: '2027-02-25', label: 'Taxe sur l’emploi de travailleurs étrangers (Ana Silva)' }])
  })

  it('files the tax with the VAT return of a company at the réel normal', () => {
    const normal = annualPayrollObligations({ ...input({ headcounts: flat(3) }), facts: r.obligations.length ? { ...EMPTY_ANNUAL_FACTS, foreignWorkers: [{ employeeName: 'Ana Silva', firstWorkDay: '2026-03-02', contractMonths: 24, monthlyGrossCents: 300_000, seasonal: false, youngProfessional: false, languageAssistant: false, exempt: false }] } : EMPTY_ANNUAL_FACTS })
    const o = of(normal, 'foreign-worker-tax')
    expect(o.deadlines).toEqual([])
    expect(o.lines[0]).toContain('avec la déclaration de TVA de la période qui commence le 1er janvier 2027 (annexe 3310-A de la CA3)')
  })

  it('declares only the exposures beyond the thresholds, in the DSN of December', () => {
    const o = of(r, 'c2p')
    expect(o.applies).toBe(true)
    // A contract running on 31 December: the December pay at the latest, correctable until 15 April when the DSN is due on the 15th (C. trav. art. R4163-8).
    expect(o.lines[0]).toMatch(/^À déclarer au plus tard dans la DSN de décembre 2026, due le 15\sjanvier 2027\s: Bruno Petit \(travail de nuit\)\. Correction possible jusqu’au 15\savril 2027 \(C\. trav\., art\. R4163-8\)\.$/)
    expect(o.deadlines[0].date).toBe('2027-01-15')
  })

  it('dates the declaration of a contract ended in the year with its last pay, and none for a contract under one month (R4163-8)', () => {
    const ended = annualPayrollObligations(
      input({ headcounts: flat(3) }, { riskExposures: [{ employeeName: 'Bruno Petit', nightWorkNights: 130, contractEnd: '2026-06-15' }, { employeeName: 'Chloé Roux', nightWorkNights: 130, contractEnd: '2026-03-20', shortContract: true }] }),
    )
    const o = of(ended, 'c2p')
    expect(o.applies).toBe(true)
    expect(plain(o.lines[0])).toBe('À déclarer au plus tard dans la DSN de juin 2026, due le 15 juillet 2026 : Bruno Petit (travail de nuit). Correction possible jusqu’au 15 avril 2027 (C. trav., art. R4163-8).')
    expect(plain(o.lines[1])).toBe('Contrat de moins d’un mois terminé en 2026, pas de déclaration (C. trav., art. R4163-8, II) : Chloé Roux (travail de nuit).')
    expect(ended.deadlines).toEqual([expect.objectContaining({ key: '2026-06', ruleId: 'paie-c2p', legalDate: '2026-07-15' })])
    expect(o.sources.map((x) => x.label).join(' ')).toContain('R4163-8')
  })

  it('dates the filing of an apprenticeship contract five working days after its start', () => {
    expect(of(r, 'apprentice-contract').deadlines).toEqual([{ date: '2026-09-07', label: 'Transmission à l’OPCO du contrat d’apprentissage de Céline Blanc' }])
  })

  it('sends a BTP company to the paid leave fund', () => {
    expect(of(r, 'paid-leave-fund').applies).toBe(true)
    const other = annualPayrollObligations(input({ headcounts: flat(3) }, { constructionActivity: true, mainActivityOtherAgreement: true, d3141_15Agreement: true }))
    expect(of(other, 'paid-leave-fund').applies).toBe(false)
  })

  it('reads stored facts leniently and validates the input', () => {
    expect(parseAnnualFacts({ disabledBeneficiaries: -1 })).toEqual(EMPTY_ANNUAL_FACTS)
    expect(parseAnnualFacts(null)).toEqual(EMPTY_ANNUAL_FACTS)
    expect(PayrollAnnualFactsSchema.safeParse({ workStudyHeadcount: 3 }).success).toBe(true)
    expect(PayrollAnnualFactsSchema.safeParse({ apprenticeContracts: [{ employeeName: '', startDate: '2026-01-01' }] }).success).toBe(false)
  })
})

describe('calendar rules', () => {
  it('registers each rule in the calendar with a late-obligation regime and the sources of @kledg/law', () => {
    for (const rule of Object.values(ANNUAL_PAYROLL_RULES)) {
      expect(RULES[rule.id]).toBe(rule)
      expect(regimeOf(rule.id), rule.id).not.toBeNull()
      expect(rule.sources.length, rule.id).toBeGreaterThan(0)
    }
    expect(ANNUAL_PAYROLL_RULES['paie-oeth'].summary).toContain('à hauteur de 6\u202f% de son effectif')
    expect(ANNUAL_PAYROLL_RULES['paie-peec-2485'].summary).toContain('au plus tard le 30 avril de la deuxième année')
    expect(ANNUAL_PAYROLL_RULES['paie-oeth'].summary).toContain("L'employeur d'au moins 20 salariés")
    expect(ANNUAL_PAYROLL_RULES['paie-oeth'].summary).toContain("dans la DSN d'avril de l'année suivante")
    expect(ANNUAL_PAYROLL_RULES['paie-csa'].summary).toContain("déclarée dans la DSN de mars de l'année suivante")
    expect(ANNUAL_PAYROLL_RULES['paie-c2p'].summary).toContain("au plus tard dans la DSN de décembre")
    expect(ANNUAL_PAYROLL_RULES['paie-c2p'].summary).toContain("jusqu'au 5 avril de l'année suivante")
  })
})
