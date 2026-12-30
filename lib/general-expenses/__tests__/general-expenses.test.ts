/**
 * The relevé des frais généraux (2067-SD) of an exercice (rules.ts), pure.
 * Sources: CGI art. 54 quater; CGI ann. IV art. 4 J (versions
 * LEGIARTI000032694413 of 13 June 2016, LEGIARTI000043644632 of 12 June
 * 2021, LEGIARTI000051113363 of 2 February 2025): 150 000 € then 270 000 €
 * for the five best-paid persons (300 000 € then 540 000 € for ten), 50 000 €
 * for one of them, travel 15 000 €, vehicles and property 30 000 €, gifts
 * 3 000 €, reception 6 100 €; CGI art. 39, 5 (five persons, ten above 200
 * employees, @kledg/law Cgi_39.personnesLesMieuxRemunerees). Fictitious data.
 */

import { describe, expect, it } from 'vitest'
import * as Cgian4_4_j from '@kledg/law/Cgian4_4_j'
import { date, integer, money } from '@kledg/law/valeurs'
import { generalExpensesAccounts } from '../law-missing'
import { bestPaidPersons, EMPTY_INPUTS, payRanking, generalExpensesStatement, type GeneralExpensesFacts, type PaidPerson } from '../rules'
import { parseInputs } from '../schemas'
import { ORIGIN_TEXT, STATUS_TEXT } from '../labels'

const person = (id: string, name: string, directEuros: number, bikEuros = 0): PaidPerson => ({ id, name, jobTitle: null, directPayCents: directEuros * 100, benefitsInKindCents: bikEuros * 100 })

const facts = (over: Partial<GeneralExpensesFacts> = {}): GeneralExpensesFacts => ({
  closing: '2025-12-31',
  employees: 3,
  persons: [person('p1', 'Claire Martin', 40_000, 2_000), person('p2', 'Bob Durand', 30_000), person('p3', 'Alice Petit', 25_000)],
  booksPayCents: 9_500_000,
  books: { travelCents: 500_000, giftsCents: 100_000, receptionCents: 200_000 },
  inputs: EMPTY_INPUTS,
  ...over,
})

describe('thresholds of CGI ann. IV art. 4 J', () => {
  it('reads the thresholds of the version in force at the closing from @kledg/law (generalExpensesStatement)', () => {
    const thresholds = (closing: string, employees: number) => generalExpensesStatement(facts({ closing, employees })).thresholds
    const now = thresholds('2025-12-31', 12)
    expect(now).toMatchObject({ persons: 5, totalPayCents: 27_000_000, individualPayCents: 5_000_000, travelCents: 1_500_000, vehiclesAndPropertyCents: 3_000_000, giftsCents: 300_000, receptionCents: 610_000, advertisingObjectUnitCents: 7_300 })
    expect(now?.sources.map((s) => s.label)).toEqual(expect.arrayContaining(['CGI, art. 54 quater', 'CGI, ann. IV, art. 4 J', 'CGI, annexe IV, art. 4 K']))
    expect(now?.sources.find((s) => s.label === 'CGI, ann. IV, art. 4 J')?.url).toContain('LEGIARTI000051113363')
    // Before 2 February 2025: 150 000 €; ten persons above 200 employees: 300 000 €, then 540 000 €
    expect(thresholds('2024-12-31', 12)?.totalPayCents).toBe(15_000_000)
    expect(thresholds('2024-12-31', 250)).toMatchObject({ persons: 10, totalPayCents: 30_000_000 })
    expect(thresholds('2025-12-31', 250)).toMatchObject({ persons: 10, totalPayCents: 54_000_000 })
    // Advertising objects: 69 € before 12 June 2021
    expect(thresholds('2020-12-31', 1)?.advertisingObjectUnitCents).toBe(6_900)
  })

  it('names the accounts read for each category', () => {
    const accounts = generalExpensesAccounts('2025-12-31')
    expect(Object.fromEntries(accounts.map((a) => [a.category, a.roots.map((r) => r.number)]))).toEqual({ pay: ['641'], travel: ['6251', '6256'], vehiclesAndProperty: [], gifts: ['6234'], reception: ['6257'] })
  })
})

describe('best-paid persons', () => {
  it('ranks by direct pay plus benefits in kind, then by name (Cgian4_4_j.releveDesFraisGeneraux, classement)', () => {
    const persons = payRanking([person('a', 'Zoé', 10_000), person('b', 'Anne', 10_000), person('c', 'Marc', 9_000, 2_000), person('d', 'Nul', 0)])
    const law = Cgian4_4_j.releveDesFraisGeneraux({ dateAppreciationIn: date('2025-12-31'), entrepriseConcerneeIn: true, effectifIn: integer(3), remunerationsIn: persons.map((p, i) => ({ rang: integer(i), montant: money(p.totalCents) })), fraisDeVoyageIn: money(0), vehiculesEtImmeublesIn: money(0), cadeauxIn: money(0), fraisDeReceptionIn: money(0) })
    const ranked = bestPaidPersons(persons, law.classement)
    expect(ranked.map((p) => [p.rank, p.name, p.totalCents])).toEqual([
      [1, 'Marc', 1_100_000],
      [2, 'Anne', 1_000_000],
      [3, 'Zoé', 1_000_000],
    ])
  })
})

describe('generalExpensesStatement', () => {
  it('is not due when no category exceeds its threshold', () => {
    const s = generalExpensesStatement(facts())
    expect(s.status).toBe('not-required')
    expect(s.reasons).toEqual([])
    expect(s.bestPaid.map((p) => p.name)).toEqual(['Claire Martin', 'Bob Durand', 'Alice Petit'])
    expect(s.categories.map((c) => [c.category, c.frame, c.amountCents, c.origin, c.exceeded])).toEqual([
      ['pay', 'I', 9_700_000, 'payslips', false],
      ['travel', 'II', 500_000, 'books', false],
      ['vehiclesAndProperty', 'III', 0, 'not-entered', false],
      ['gifts', 'IV', 100_000, 'books', false],
      ['reception', 'V', 200_000, 'books', false],
    ])
    expect(s.unattributedPayCents).toBe(0)
  })

  it('is due when one person receives more than 50 000 €, benefits in kind included', () => {
    const s = generalExpensesStatement(facts({ persons: [person('p1', 'Claire Martin', 49_000, 1_500)] }))
    expect(s.status).toBe('required')
    expect(s.categories[0]).toMatchObject({ exceeded: true, individual: { thresholdCents: 5_000_000, highestCents: 5_050_000 } })
    expect(s.reasons[0]).toMatch(/^Claire Martin a reçu 50\s500\s€, plus que 50\s000\s€\.$/)
    // The relevés of the return (returnStatements, CGI art. 54 quater): the 2067, not the relevé of art. 238 A (no expense paid abroad known)
    expect(s.returnStatements).toMatchObject({ generalExpenses: true, nonCooperativeState: false })
    expect(s.returnStatements?.sources.map((x) => x.label)).toEqual(expect.arrayContaining(['CGI, art. 54 quater']))
    expect(generalExpensesStatement(facts({ persons: [person('p1', 'Claire Martin', 49_000, 1_000)] })).returnStatements).toMatchObject({ generalExpenses: false })
  })

  it('says the relevé of the expenses of art. 238 A, third paragraph, deducted is due on the expenses typed on the IS page', () => {
    const nonCooperative = { kind: 'royalties' as const, amountCents: 3_000_000_000, nonCooperativeState: true, notTaxable: false, realOperationsProven: true, mainPurposeProven: true }
    const s = generalExpensesStatement(facts({ persons: [person('p1', 'Claire Martin', 10_000)], foreignExpenses: [nonCooperative] }))
    expect(s.returnStatements).toMatchObject({ generalExpenses: false, nonCooperativeState: true })
    expect(s.reasons.at(-1)).toMatch(/^Le second relevé de l’article 54 quater est aussi à joindre.*30\s000\s000\s€/)
    // Not deducted (no proof): not on the relevé
    const added = generalExpensesStatement(facts({ persons: [person('p1', 'Claire Martin', 10_000)], foreignExpenses: [{ ...nonCooperative, mainPurposeProven: false }] }))
    expect(added.returnStatements).toMatchObject({ nonCooperativeState: false })
  })

  it('is due when the five best-paid persons receive more than 270 000 € (closing after 2 February 2025), not 150 000 € before', () => {
    const five = [1, 2, 3, 4, 5].map((i) => person(`p${i}`, `Personne ${i}`, 45_000))
    const persons = [...five, person('p6', 'Personne 6', 44_000)]
    // 225 000 € for the five: above 150 000 € in 2024, under 270 000 € in 2025
    expect(generalExpensesStatement(facts({ closing: '2024-12-31', persons })).status).toBe('required')
    expect(generalExpensesStatement(facts({ closing: '2025-12-31', persons })).status).toBe('not-required')
    // The sixth person is not counted
    expect(generalExpensesStatement(facts({ persons })).categories[0].amountCents).toBe(22_500_000)
  })

  it('takes the amounts entered over the accounts, and the vehicles only when entered', () => {
    const s = generalExpensesStatement(facts({ inputs: { ...EMPTY_INPUTS, giftsCents: 350_000, vehiclesAndPropertyCents: 3_100_000, receptionCents: 0 } }))
    expect(s.status).toBe('required')
    expect(s.categories.find((c) => c.category === 'gifts')).toMatchObject({ amountCents: 350_000, origin: 'entered', exceeded: true })
    expect(s.categories.find((c) => c.category === 'vehiclesAndProperty')).toMatchObject({ amountCents: 3_100_000, origin: 'entered', exceeded: true })
    expect(s.categories.find((c) => c.category === 'reception')).toMatchObject({ amountCents: 0, origin: 'entered', exceeded: false })
    expect(s.reasons).toHaveLength(2)
  })

  it('counts the reception and gifts of the accounts: 6 100 € and 3 000 €', () => {
    expect(generalExpensesStatement(facts({ books: { travelCents: 0, giftsCents: 300_000, receptionCents: 610_000 } })).status).toBe('not-required')
    expect(generalExpensesStatement(facts({ books: { travelCents: 0, giftsCents: 300_001, receptionCents: 0 } })).status).toBe('required')
    expect(generalExpensesStatement(facts({ books: { travelCents: 0, giftsCents: 0, receptionCents: 610_100 } })).status).toBe('required')
  })

  it('treats the travel of the accounts as an upper bound when more persons are paid than the best-paid ones', () => {
    const many = [1, 2, 3, 4, 5, 6].map((i) => person(`p${i}`, `Personne ${i}`, 20_000))
    const books = { travelCents: 1_600_000, giftsCents: 0, receptionCents: 0 }
    const s = generalExpensesStatement(facts({ persons: many, books }))
    expect(s.status).toBe('to-check')
    expect(s.categories[1]).toMatchObject({ upperBound: true, exceeded: true })
    expect(s.reasons[0]).toMatch(/pas seulement ceux des personnes les mieux rémunérées/)
    // Five persons paid or fewer: the travel of the accounts is theirs
    expect(generalExpensesStatement(facts({ books })).status).toBe('required')
    // Entered: certain
    expect(generalExpensesStatement(facts({ persons: many, books, inputs: { ...EMPTY_INPUTS, travelCents: 1_000_000 } })).status).toBe('not-required')
  })

  it('asks to check pay booked on 641 without payslips when it could exceed a threshold', () => {
    const s = generalExpensesStatement(facts({ persons: [], booksPayCents: 6_000_000 }))
    expect(s.status).toBe('to-check')
    expect(s.unattributedPayCents).toBe(6_000_000)
    expect(s.reasons[0]).toMatch(/sans bulletin de paie dans Kledg/)
    expect(generalExpensesStatement(facts({ persons: [], booksPayCents: 3_000_000 })).status).toBe('not-required')
  })

  it('knows no threshold before 13 June 2016', () => {
    expect(generalExpensesStatement(facts({ closing: '2015-12-31' }))).toMatchObject({ status: 'not-held', categories: [] })
  })

  it('reads back stored inputs, a broken value counting as not entered', () => {
    expect(parseInputs({ giftsCents: 1_000 })).toEqual({ ...EMPTY_INPUTS, giftsCents: 1_000 })
    expect(parseInputs({ giftsCents: -5 })).toEqual(EMPTY_INPUTS)
    expect(parseInputs(null)).toEqual(EMPTY_INPUTS)
  })

  it('labels every status and origin in French', () => {
    expect(Object.keys(STATUS_TEXT).sort()).toEqual(['not-held', 'not-required', 'required', 'to-check'])
    expect(Object.keys(ORIGIN_TEXT).sort()).toEqual(['books', 'entered', 'not-entered', 'payslips'])
  })
})

describe('the 2067-SD of the millésime (@kledg/law Releve2067_2026_releve.releveDeFraisGeneraux)', () => {
  it('fills cadre A, the totals, column 10 and cadre C of the 2026 form, in whole euros', () => {
    // Amounts above 2^31 cents: 30 000 000 € of pay
    const big = person('p0', 'Dominique Grand', 30_000_000, 12_345)
    const statement = generalExpensesStatement(
      facts({
        millesime: 2026,
        months: 12,
        persons: [person('p1', 'Claire Martin', 40_000, 2_000), big, person('p2', 'Bob Durand', 30_000)],
        taxResult: { resultCents: 2_500_000_000, priorDeficitsSetOffCents: 10_000_000 },
        previous: { expensesCents: 20_000_000, profitCents: 1_000_000_000, months: 12 },
      }),
    )
    const form = statement.form
    expect(form?.millesime).toBe(2026)
    expect(form?.lines.map((l) => [l.name, l.columns[0], l.columns[2], l.columns[4], l.columns[8]])).toEqual([
      ['Dominique Grand', 30_000_000, 12_345, 30_012_345, 30_012_345],
      ['Claire Martin', 40_000, 2_000, 42_000, 42_000],
      ['Bob Durand', 30_000, 0, 30_000, 30_000],
    ])
    expect(form?.totals[4]).toBe(30_084_345)
    // Column 10: gifts 1 000 € and reception 2 000 € of the books
    expect(form?.column10).toBe(3_000)
    expect(form?.expenses).toBe(30_087_345)
    // Notice 9: the result less nothing for disposals, plus the deficits set off
    expect(form?.taxableProfit).toBe(25_100_000)
    expect(form?.previousExpenses).toBe(200_000)
    expect(form?.previousTaxableProfit).toBe(10_000_000)
    // The best-paid persons follow the order of the form
    expect(statement.bestPaid.map((p) => [p.rank, p.name])).toEqual([
      [1, 'Dominique Grand'],
      [2, 'Claire Martin'],
      [3, 'Bob Durand'],
    ])
  })

  it('fills the nearest millésime held when the one of the closing is not published yet, and leaves the unknown taxable result blank', () => {
    // A closing on 31 December 2026 files the 2067-SD of 2027, not published yet: the form of 2026, with the millésime asked for
    expect(generalExpensesStatement(facts({ millesime: 2027 })).form).toMatchObject({ millesime: 2026, requestedMillesime: 2027 })
    const form = generalExpensesStatement(facts({ millesime: 2026 })).form
    expect(form?.taxableProfit).toBeNull()
    expect(form?.previousExpenses).toBeNull()
  })
})
