/**
 * Tables of the liasse built from what the user types (GAPS 104, 105):
 * 2054 bis-SD, 2055-SD cadre B by line, 2059-A-SD (columns 3 and 5, lines 13
 * to 20, cadres A to C), 2059-B-SD, 2059-D-SD, 2054-SD column 4 and "dont
 * composants", and the line N of 2059-C-SD cadre I. The arithmetic is local
 * (answers.ts is read by the browser) and compared with the form rules of
 * @kledg/law. Sources: forms n° 2054-SD, 2054 bis-SD, 2055-SD, 2059-A-SD to
 * 2059-D-SD 2026 (liasse 2050, cerfa n° 15949*08); notice n° 2032-NOT-SD,
 * "Les arrondis fiscaux"; CGI art. 39 quindecies, I, 2
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000036428314).
 */

import { describe, expect, it } from 'vitest'
import {
  form2054BisImputedDeficits,
  form2054BisRevaluation,
  form2054FixedAssets,
  form2055DerogatoryDepreciation,
  form2059AGains,
  form2059BDeferredGains,
  form2059CIncomeTaxLosses,
  form2059DPriceFluctuationReserve,
  form2059DSpecialReserve,
} from '@kledg/law'
import { disposalReport, buildFixedAssetReport, type RegisterAsset } from '@/lib/annexe/fixed-asset-report'
import { fixedAssetCsv, fixedAssetDocument } from '@/lib/annexe/fixed-asset-document'
import { DEROGATORY_LINES, LIASSE_GRIDS, LIASSE_GRID_IDS, LiasseAnswersSchema, RESERVE_RATES, dropEmpty, parseStoredLiasseAnswers, type LiasseAnswers } from '../answers'
import { cellByBox, eurosOf, type LiasseForm } from '../cells'
import { eurosText } from '../liasse-document'
import { buildForm2054Bis } from '../form-2054bis'
import { buildForm2055 } from '../form-2055'
import { buildForm2059B } from '../form-2059b'
import { buildForm2059D } from '../form-2059d'
import { LIASSE_TABLES } from '../tables'

const MILLESIME = 2026
const held = <T extends { available: boolean }>(r: T) => {
  if (!r.available) throw new Error('form not held')
  return r as Extract<T, { available: true }>
}
const box = (form: LiasseForm, code: string) => eurosOf(cellByBox(form, code))
const rowEuros = (form: LiasseForm, sectionId: string, rowId: string) => form.sections.find((s) => s.id === sectionId)!.rows.find((r) => r.id === rowId)!.cells.map((c) => eurosOf(c))
const BIG = 300_000_000_050 // above 2^31 cents

describe('LiasseAnswersSchema', () => {
  it('accepts the rows and columns of the forms and refuses the others', () => {
    expect(LiasseAnswersSchema.safeParse({ derogatory2055: { land: { c1: 100_050 } }, contributionGains2059B: { b1: { origin: 'Fusion Atelier, 2024', netGain: 5_000 } } }).success).toBe(true)
    const message = (answers: unknown) => LiasseAnswersSchema.safeParse(answers).error?.issues[0]?.message
    expect(message({ derogatory2055: { unknownLine: { c1: 1 } } })).toBe('Ligne inconnue du tableau n° 2055-SD')
    expect(message({ derogatory2055: { land: { c7: 1 } } })).toBe('Colonne inconnue du tableau n° 2055-SD')
    // Total III only prints NL (column 1) and NM (column 4)
    expect(message({ derogatory2055: { acquisitionCosts: { c2: 1 } } })).toBe('Colonne inconnue du tableau n° 2055-SD')
    expect(message({ derogatory2055: { land: { c1: -1 } } })).toBe('Montant positif attendu')
    expect(message({ derogatory2055: { land: { c1: 1.5 } } })).toBe('Montant en centimes entier')
    expect(message({ derogatory2055: { land: { c1: 'x' } } })).toBe('Montant en centimes entier')
    expect(message({ contributionGains2059B: { b1: { origin: 12 } } })).toBe('Texte de 200 caractères au maximum')
    // A loss is negative in the lines 13 to 20 of the 2059-A
    expect(LiasseAnswersSchema.safeParse({ otherItems2059A: { '18': { longTerm15: -40_000 } } }).success).toBe(true)
    expect(LiasseAnswersSchema.safeParse({ nope: {} }).success).toBe(true) // unknown grids are stripped
    expect(LiasseAnswersSchema.parse({ nope: {} })).toEqual({})
  })

  it('reads back what is stored, an unreadable value counting as not answered', () => {
    expect(parseStoredLiasseAnswers(null)).toEqual({})
    expect(parseStoredLiasseAnswers({ derogatory2055: { land: { c9: 1 } } })).toEqual({})
    expect(dropEmpty({ derogatory2055: { land: {} }, contributionGains2059B: { b1: { origin: '  ' } }, origin2054: { land: { origin: 0 } } })).toEqual({ origin2054: { land: { origin: 0 } } })
  })

  it('every grid names an official table, and the 2055 lines carry the seven box codes of the form', () => {
    for (const id of LIASSE_GRID_IDS) expect(LIASSE_TABLES.normal.some((t) => t.number === LIASSE_GRIDS[id].form), id).toBe(true)
    const codes = DEROGATORY_LINES.flatMap((l) => l.boxes)
    expect(new Set(codes).size).toBe(84)
    expect(DEROGATORY_LINES.find((l) => l.id === 'land')!.boxes).toEqual(['Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8'])
    expect(DEROGATORY_LINES.find((l) => l.id === 'otherTangible')!.boxes).toEqual(['W4', 'W5', 'W6', 'W7', 'W8', 'W9', 'X1'])
    expect(RESERVE_RATES).toEqual(['10', '15', '18', '19', '25'])
  })
})

describe('2055-SD cadre B typed by line (GAPS 104)', () => {
  const movements = [{ code: '145000', openingCents: 0, increaseCents: BIG + 100_050, decreaseCents: 40_050, closingCents: BIG + 60_000 }]
  const answers: LiasseAnswers = {
    derogatory2055: {
      goodwill: { c2: 100_050 },
      land: { c1: BIG, c4: 40_050 },
      acquisitionCosts: { c1: 20_050, c4: 10_050 },
    },
  }

  it('computes the net movement, the totals I, II, III and the grand total like the form (form2055DerogatoryDepreciation)', () => {
    const form = buildForm2055({ movements, accounts: [], answers })
    const law = held(form2055DerogatoryDepreciation({ millesime: MILLESIME, boxes: { RQ: 100_050, Q2: BIG, Q5: 40_050, NL: 20_050, NM: 10_050 } }))
    for (const code of ['RV', 'Q8', 'RW', 'RX', 'SD', 'X2', 'X5', 'X8', 'NO', 'NP', 'NQ', 'NR', 'NS', 'NT', 'NU', 'NV'] as const) expect(box(form, code), code).toBe(law.lines[code])
    expect([box(form, 'Q2'), box(form, 'Q8'), box(form, 'NL'), box(form, 'NM'), box(form, 'NO')]).toEqual([3_000_000_001, 3_000_000_001 - 401, 201, 101, 100])
    expect(cellByBox(form, 'Q2')?.source).toBe('answer')
    // The three totals of the books stay
    expect(cellByBox(form, 'NW')).toMatchObject({ source: 'books', value: { kind: 'amount', euros: 3_000_001_001 } })
  })

  it('checks the typed split against the movements of account 145 (NW and NY)', () => {
    const form = buildForm2055({ movements, accounts: [], answers })
    // Typed dotations: 1 001 + 3 000 000 001 + 201 = 3 000 001 203, books 3 000 001 001; reprises 401 + 101 against 401
    expect(form.checks.map((c) => [c.id, c.ok])).toEqual([
      ['2055-dotations', false],
      ['2055-reprises', false],
    ])
    expect(form.checks[0].message).toContain('compte 145')
    const matching = buildForm2055({ movements, accounts: [], answers: { derogatory2055: { goodwill: { c2: 100_050 }, land: { c1: BIG, c4: 40_050 } } } })
    expect(matching.checks.every((c) => c.ok)).toBe(true)
    const law = held(form2055DerogatoryDepreciation({ millesime: MILLESIME, boxes: { RQ: 100_050, Q2: BIG, Q5: 40_050 }, provisions2056: { TM: BIG + 100_050, TN: 40_050 } }))
    // The NW of the books rounds the account, the typed lines round each box: 1 euro apart is told by the check, not hidden
    expect([law.lines.NW, law.lines.NY]).toEqual([3_000_001_002, 401])
    expect([box(matching, 'NP')! + box(matching, 'NQ')! + box(matching, 'NR')!, box(matching, 'NW')]).toEqual([3_000_001_002, 3_000_001_001])
  })

  it('without typed lines, the boxes stay to fill by hand when account 145 moved, and at zero otherwise', () => {
    const moved = buildForm2055({ movements, accounts: [] })
    expect(cellByBox(moved, 'Q2')).toMatchObject({ value: null, source: 'manual' })
    expect(moved.checks).toEqual([])
    const still = buildForm2055({ movements: [], accounts: [], answers: {} })
    expect(box(still, 'Q2')).toBe(0)
    expect(still.required.reason).toMatch(/cadres B et C à zéro/)
  })
})

describe('2054 bis-SD (GAPS 105)', () => {
  const answers: LiasseAnswers = {
    revaluation2054bis: {
      '4': { grossIncrease: BIG, depreciationIncrease: 100_000_050, extraDepreciation: 2_000_050, residualFraction: 50_050, previousCumulative: 10_000_050 },
      '8': { grossIncrease: 500_050 },
    },
    imputedDeficits2054bis: { cadreB: { openingFraction: 1_000_050, imputedDeficit: 3_000_000, provisionAtImputation: 12_000_000 } },
  }

  it('computes columns 5 and 6 and line 10 like the form (form2054BisRevaluation)', () => {
    const form = buildForm2054Bis(answers)
    const law = held(
      form2054BisRevaluation({
        millesime: MILLESIME,
        rows: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) =>
          n === 4
            ? { grossIncreaseCents: BIG, depreciationIncreaseCents: 100_000_050, extraDepreciationCents: 2_000_050, residualFractionCents: 50_050, previousCumulativeCents: 10_000_050 }
            : n === 8
              ? { grossIncreaseCents: 500_050 }
              : { grossIncreaseCents: 0 },
        ),
      }),
    )
    const line4 = rowEuros(form, 'revaluation', 'revaluation-4')
    expect(line4).toEqual([3_000_000_001, 1_000_001, 20_001, 501, law.rows[3].cumulative, law.rows[3].specialProvision])
    expect(line4[0]! - line4[1]!).toBe(law.rows[3].gap)
    expect(rowEuros(form, 'revaluation', 'revaluation-total')).toEqual(law.totals)
    expect(form.checks[0].ok).toBe(!law.negativeProvision)
    expect(form.required.value).toBe(true)
    expect(form.warnings[0]).toMatch(/Provisions réglementées/)
  })

  it('cadre B: line 2 is columns 3 and 4 times the deficit over the provision (form2054BisImputedDeficits)', () => {
    const form = buildForm2054Bis(answers)
    const law = held(form2054BisImputedDeficits({ millesime: MILLESIME, openingFractionCents: 1_000_050, column3TotalCents: 2_000_050, column4TotalCents: 50_050, imputedDeficitCents: 3_000_000, provisionAtImputationCents: 12_000_000 }))
    const cells = form.sections.find((s) => s.id === 'imputed-deficits')!.rows.map((r) => eurosOf(r.cells[0]))
    expect(cells).toEqual([10_001, law.line2, law.line3])
    expect(cells[1]).toBe(5_126) // (20 001 + 501) x 30 000 / 120 000 = 5 125,5
  })

  it('flags a line that used more than its gap, and is a néant when nothing is typed', () => {
    const over = buildForm2054Bis({ revaluation2054bis: { '3': { grossIncrease: 100_000, previousCumulative: 200_000 } } })
    expect(over.checks[0]).toMatchObject({ ok: false })
    expect(over.checks[0].message).toContain('la ligne 3')
    const empty = buildForm2054Bis({})
    expect(empty.required).toMatchObject({ value: false })
    expect(empty.checks).toEqual([])
    expect(empty.sections.find((s) => s.id === 'imputed-deficits')!.rows).toEqual([])
  })
})

describe('2059-B-SD (GAPS 105)', () => {
  it('computes the amount left and the three totals like the form (form2059BDeferredGains)', () => {
    const form = buildForm2059B({
      yearGains2059B: { other: { netGain: BIG } },
      earlierGains2059B: { '10-N1': { netGain: 1_000_050, previously: 100_050, reintegrated: 100_050 }, '10-N2': { netGain: 500_050, previously: 250_050, reintegrated: 250_000 } },
      contributionGains2059B: { b1: { origin: 'Fusion Atelier, 01/07/2024', netGain: 900_050, previously: 180_050, reintegrated: 180_050 } },
    })
    const year = held(form2059BDeferredGains({ millesime: MILLESIME, rows: [{ netGainCents: 0 }, { netGainCents: 0 }, { netGainCents: BIG }] }))
    expect(rowEuros(form, 'year-gains', 'yearGains2059B-total')).toEqual([year.totals.netGains, year.totals.previouslyReintegrated, year.totals.reintegratedThisYear, year.totals.remaining])
    expect(year.totals.remaining).toBe(3_000_000_001)
    const earlier = held(
      form2059BDeferredGains({ millesime: MILLESIME, rows: [{ netGainCents: 1_000_050, previouslyReintegratedCents: 100_050, reintegratedThisYearCents: 100_050 }, { netGainCents: 500_050, previouslyReintegratedCents: 250_050, reintegratedThisYearCents: 250_000 }] }),
    )
    expect(rowEuros(form, 'earlier-gains', 'earlierGains2059B-10-N1')[3]).toBe(earlier.remaining[0])
    expect(rowEuros(form, 'earlier-gains', 'earlierGains2059B-10-N2')[3]).toBe(earlier.remaining[1])
    expect(rowEuros(form, 'earlier-gains', 'earlierGains2059B-total')).toEqual([earlier.totals.netGains, earlier.totals.previouslyReintegrated, earlier.totals.reintegratedThisYear, earlier.totals.remaining])
    const contribution = form.sections.find((s) => s.id === 'contribution-gains')!
    expect(contribution.rows.map((r) => r.label)).toEqual(['Fusion Atelier, 01/07/2024', 'Total'])
    expect(rowEuros(form, 'contribution-gains', 'contributionGains2059B-b1')).toEqual([9001, 1801, 1801, 5399])
    expect(form.checks[0].ok).toBe(true)
    expect(form.warnings).toEqual([])
    // The two boxes of cadre B stay to tick by hand
    expect(form.sections.find((s) => s.id === 'contribution-kind')!.rows.every((r) => r.cells[0].value === null)).toBe(true)
  })

  it('flags a line reintegrated beyond its gain and the 3 or 10 year spreading, closed to the impôt sur les sociétés', () => {
    const form = buildForm2059B({ yearGains2059B: { tenYears: { netGain: 100_000, reintegrated: 200_000 } } })
    expect(form.checks[0]).toMatchObject({ ok: false })
    expect(held(form2059BDeferredGains({ millesime: MILLESIME, rows: [{ netGainCents: 100_000, reintegratedThisYearCents: 200_000 }] })).excessReintegration).toBe(true)
    expect(form.warnings[0]).toMatch(/ne s'applique pas aux entreprises soumises à l'impôt sur les sociétés/)
    expect(buildForm2059B({}).required.value).toBe(false)
  })
})

describe('2059-D-SD (GAPS 105)', () => {
  it('computes lines 3, 6 and 7 by sub-account and the closing of cadre II (form2059DSpecialReserve, form2059DPriceFluctuationReserve)', () => {
    const form = buildForm2059D({
      specialReserve2059D: { '1': { '15': BIG, '19': 1_000_050 }, '2': { '15': 500_050 }, '4': { '15': 200_050 }, '5': { '19': 100_050 } },
      priceFluctuation2059D: { reserve: { opening: 800_050, absorbed: 100_050, withdrawnWithTax: 300_050, withdrawnWithoutTax: 50_050 } },
    })
    const law = held(
      form2059DSpecialReserve({
        millesime: MILLESIME,
        accounts: { '15': { previousClosingCents: BIG, absorbedCents: 500_050, withdrawnWithTaxCents: 200_050 }, '19': { previousClosingCents: 1_000_050, withdrawnWithoutTaxCents: 100_050 } },
      }),
    )
    const column = (rate: string) => RESERVE_RATES.indexOf(rate as (typeof RESERVE_RATES)[number])
    for (const rate of ['15', '19'] as const) {
      expect(rowEuros(form, 'special-reserve', 'reserve-3')[column(rate)]).toBe(law.accounts[rate].line3)
      expect(rowEuros(form, 'special-reserve', 'reserve-6')[column(rate)]).toBe(law.accounts[rate].line6)
      expect(rowEuros(form, 'special-reserve', 'reserve-7')[column(rate)]).toBe(law.accounts[rate].line7)
    }
    expect(rowEuros(form, 'special-reserve', 'reserve-7')[column('15')]).toBe(3_000_000_001 + 5001 - 2001)
    const fluctuation = held(form2059DPriceFluctuationReserve({ millesime: MILLESIME, openingCents: 800_050, absorbedCents: 100_050, withdrawnWithTaxCents: 300_050, withdrawnWithoutTaxCents: 50_050 }))
    expect(rowEuros(form, 'price-fluctuation', 'price-fluctuation')).toEqual([8001, 1001, 3001, 501, fluctuation.closing])
    expect(form.checks.every((c) => c.ok)).toBe(true)
    // The withdrawals with a complement of tax go to line WQ of the 2058-A: said, not done
    expect(form.warnings[0]).toMatch(/ligne WQ du tableau n° 2058-A-SD/)
  })

  it('flags withdrawals above the reserve, and is a néant when nothing is typed', () => {
    const form = buildForm2059D({ specialReserve2059D: { '1': { '10': 100_000 }, '4': { '10': 200_000 } }, priceFluctuation2059D: { reserve: { withdrawnWithoutTax: 100 } } })
    expect(form.checks.map((c) => c.ok)).toEqual([false, false])
    expect(form.checks[0].message).toContain('10 %')
    expect(held(form2059DSpecialReserve({ millesime: MILLESIME, accounts: { '10': { previousClosingCents: 100_000, withdrawnWithTaxCents: 200_000 } } })).excessWithdrawal).toBe(true)
    expect(buildForm2059D({}).required.value).toBe(false)
  })
})

describe('2054-SD column 4 and components, 2059-A-SD and 2059-C-SD (GAPS 105)', () => {
  const asset = (id: string, patch: Partial<RegisterAsset> & { taxation: 'IS' | 'IR' | 'unknown'; priceCents: number; depreciable?: boolean }): RegisterAsset => ({
    id,
    label: id,
    assetAccountCode: '218300',
    depreciationAccountCode: '281830',
    grossCents: 1_000_050,
    acquisitionDate: '2020-01-01',
    disposalDate: '2026-06-30',
    depreciationAtStartCents: 400_050,
    depreciationAtEndCents: 400_050,
    ...patch,
    disposal: { kind: 'sale', priceCents: patch.priceCents, depreciable: patch.depreciable ?? true, taxation: patch.taxation },
  })

  it('2054: the typed original value fills column 4, totals from the rounded lines (form2054FixedAssets), and the components', () => {
    const report = buildFixedAssetReport({
      fiscalYear: { id: 'fy', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' },
      lines: [{ entryId: 'an', reversalOfId: null, opening: true, code: '211000', debitCents: BIG, creditCents: 0 }],
      impairmentCents: 0,
      balanceSheet: null,
      register: [],
      draftEntries: 0,
      answers: { origin2054: { land: { origin: BIG }, office: { origin: 100_050 }, otherSecurities: { origin: 200_050 } }, components2054: { L9: { components: 50_050 } } },
    })
    const origin = (id: string) => report.form2054.find((r) => r.id === id)!.boxes.origin
    const law = held(form2054FixedAssets({ millesime: MILLESIME, boxes: { MC: BIG, MX: 100_050, '2D': 200_050 } }))
    expect([origin('land'), origin('office'), origin('tangibleTotal'), origin('financialTotal'), origin('grandTotal')]).toEqual([3_000_000_001, 1001, law.lines.NI, law.lines['2H'], law.lines['0M']])
    expect(origin('establishment')).toBe(0)
    expect(report.components2054).toEqual([
      { box: 'L9', label: 'Constructions sur sol propre', euros: 501 },
      expect.objectContaining({ box: 'M1', euros: null }),
      expect.objectContaining({ box: 'M2', euros: null }),
      expect.objectContaining({ box: 'M3', euros: null }),
    ])
    expect(fixedAssetCsv(report)).toContain('2054-SD;Constructions sur sol propre;Dont composants;L9;501')
    // Nothing typed: the column stays empty, as before
    const blank = buildFixedAssetReport({ fiscalYear: report.fiscalYear, lines: [], impairmentCents: 0, balanceSheet: null, register: [], draftEntries: 0 })
    expect(blank.form2054.every((r) => r.boxes.origin === null)).toBe(true)
  })

  it('2059-A: columns 3 and 5 enter the residual value, lines 13 to 20 the three results (form2059AGains)', () => {
    const answers: LiasseAnswers = {
      disposals2059A: { machine: { revaluedNetValue: 1_500_050, otherDepreciation: 100_050 } },
      otherItems2059A: { '13': { shortTerm: 30_050 }, '18': { longTerm0: -20_050, longTerm19: 10_050 }, '20': { taxableAt19: 5_050, longTerm15: 4_050 } },
    }
    const register = [asset('machine', { taxation: 'IS', priceCents: 2_000_050 }), asset('titres', { taxation: 'IS', priceCents: BIG, assetAccountCode: '261000', depreciable: false, depreciationAtEndCents: 0, depreciationAtStartCents: 0 })]
    const report = disposalReport(register, () => true, answers)
    const machine = report.rows.find((r) => r.fixedAssetId === 'machine')!
    const titres = report.rows.find((r) => r.fixedAssetId === 'titres')!
    // Residual: 15 001 (revalued) - 4 001 - 1 001 = 9 999; gain 20 001 - 9 999
    expect(machine.euros).toMatchObject({ gross: 10_001, revaluedNet: 15_001, depreciation: 4001, otherDepreciation: 1001, residual: 9999, price: 20_001, gain: 10_002, shortTerm: 10_002, longTerm: 0 })
    // Titres de participation held two years: long term at 0 % under the impôt sur les sociétés
    expect(titres).toMatchObject({ longTermRate: '0' })
    expect(titres.euros.longTerm).toBe(3_000_000_001 - 10_001)
    const law = held(
      form2059AGains({
        millesime: MILLESIME,
        // The qualification of each line as the form takes it: the rounded columns 9 and 10
        disposals: [
          { originalValueCents: 1_000_050, revaluedNetValueCents: 1_500_050, taxFreeDepreciationCents: 400_050, otherDepreciationCents: 100_050, salePriceCents: 2_000_050, shortTermCents: machine.euros.shortTerm! * 100 },
          { originalValueCents: 1_000_050, salePriceCents: BIG, longTerm0Cents: titres.euros.longTerm! * 100 },
        ],
        otherItems: [{ shortTermCents: 30_050 }, { longTerm0Cents: -20_050, longTerm19Cents: 10_050 }, { taxableAt19Cents: 5_050, longTerm15Cents: 4_050 }],
      }),
    )
    expect([machine.euros.residual, machine.euros.gain]).toEqual([law.disposals[0].residualValue, law.disposals[0].gainOrLoss])
    expect([titres.euros.residual, titres.euros.gain]).toEqual([law.disposals[1].residualValue, law.disposals[1].gainOrLoss])
    expect(law.fullyQualified).toBe(true)
    expect(report.form2059a.cadreA).toBe(law.netShortTerm)
    expect(report.form2059a.cadreB).toEqual({ at19: law.netLongTerm.at19, at15: law.netLongTerm.at15, at0: law.netLongTerm.at0, total: law.netLongTerm.total })
    expect(report.form2059a.cadreC).toBe(law.otherTaxableAt19)
    expect(report.form2059a.otherItems.map((i) => i.line)).toEqual(['13', '14', '15', '16', '18', '19', '20'])
    // Not at the impôt sur le revenu: nothing for the 2059-C
    expect(report.form2059c).toBeNull()
  })

  it('without typed columns the lines are those of the register, and the results are unknown when the taxation is', () => {
    const plain = disposalReport([asset('machine', { taxation: 'IS', priceCents: 700_050 })], () => true)
    expect(plain.rows[0].euros).toMatchObject({ revaluedNet: null, otherDepreciation: 0, residual: 6000, gain: 1001 })
    expect(plain.form2059a).toMatchObject({ cadreA: 1001, cadreB: { at19: 0, at15: 0, at0: 0, total: 0 }, cadreC: 0 })
    const unknown = disposalReport([asset('machine', { taxation: 'unknown', priceCents: 700_050 })], () => true)
    expect(unknown.form2059a).toMatchObject({ cadreA: null, cadreB: null })
    expect(unknown.form2059c).toBeNull()
  })

  it('2059-C cadre I: under the impôt sur le revenu the net long-term loss of the year opens line N (CGI art. 39 quindecies, I, 2)', () => {
    // A plot of land held six years, sold at a loss of 3 000 000 000,00 €: long term, not depreciable
    const loss = disposalReport([asset('terrain', { taxation: 'IR', priceCents: 100_050, grossCents: BIG + 100_050, depreciable: false, depreciationAtEndCents: 0, depreciationAtStartCents: 0, assetAccountCode: '211000' })], () => true)
    expect(loss.rows[0]).toMatchObject({ longTermRate: '15', longTermCents: -BIG })
    expect(loss.form2059a.cadreB).toMatchObject({ at15: -3_000_000_000, total: -3_000_000_000 })
    expect(loss.form2059c).toEqual({ yearGain: 0, yearLoss: 3_000_000_000 })
    const law = held(form2059CIncomeTaxLosses({ millesime: MILLESIME, yearGainCents: 0, rows: [{ lossesCents: 300_000_000_000 }] }))
    expect(law.balances[0]).toBe(loss.form2059c!.yearLoss)
    // A net gain is the reminder at the top of the table, and a typed line 13 to 20 at 15 % counts
    const gain = disposalReport([asset('terrain', { taxation: 'IR', priceCents: 1_500_050, depreciable: false, depreciationAtEndCents: 0, depreciationAtStartCents: 0, assetAccountCode: '211000' })], () => true, { otherItems2059A: { '20': { longTerm15: -100_000 } } })
    expect(gain.form2059c).toEqual({ yearGain: 4000, yearLoss: 0 })
  })

  it('prints columns 3 and 5, the lines 13 to 20 and the results in the PDF and the CSV', () => {
    const report = buildFixedAssetReport({
      fiscalYear: { id: 'fy', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' },
      lines: [],
      impairmentCents: 0,
      balanceSheet: null,
      register: [asset('terrain', { taxation: 'IR', priceCents: 100_050, depreciable: false, depreciationAtEndCents: 0, depreciationAtStartCents: 0, assetAccountCode: '211000' })],
      draftEntries: 0,
      answers: { disposals2059A: { terrain: { revaluedNetValue: 1_200_050 } }, otherItems2059A: { '14': { shortTerm: 50_050 } } },
    })
    const text = JSON.stringify(fixedAssetDocument(report, { name: 'Atelier', siren: '111111111' }).blocks)
    expect(text).toContain(`valeur nette réévaluée (col. 3) ${eurosText(12_001)}`)
    expect(text).toContain('14. Amortissements irrégulièrement différés se rapportant aux éléments cédés')
    expect(text).toContain('Cadre A, plus ou moins-value nette à court terme')
    expect(text).toContain('2059-C-SD cadre I')
    const csv = fixedAssetCsv(report)
    expect(csv).toContain('Valeur nette réévaluée (2059-A col. 3);;12001')
    expect(csv).toContain('2059-A-SD;Ligne 14;Court terme;;501')
    expect(csv).toContain('2059-C-SD cadre I;Ligne N;Moins-values nettes de l\'exercice;;11000')
  })
})
