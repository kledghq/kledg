import { newCa3RuleOn, liasseLegalDate as lawLiasseLegalDate, shiftedCa12DueDate } from '../engine'
import { importVatFilingDay, importVatFiledOn24th } from '../vat-filing-day'
import * as Procedure_civile_641 from '@kledg/law/Procedure_civile_641'
/**
 * Deadline engine (lib/deadlines/engine.ts). Each rule is checked against its
 * source, verified on 4 October 2026:
 * - TVA: CGI art. 287 (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048826856),
 *   from 2027-01-01 CGI art. 287, 2 to 3 bis and NOTA (LEGIARTI000051190827, loi
 *   n° 2025-127, art. 38; read on 2026-12-10 in the LEGI database at 2027-01-02),
 *   CIBS art. A161-28 (LEGIARTI000051359502: simplified return of an exercice
 *   not closed on 31 December due three months after the closing),
 *   CIBS art. A161-29 and A161-30 (CGI ann. IV art. 39 before 2025), BOI-TVA-DECLA-20-20-10-10 §200 and §220 (CA3 day
 *   grid, postponement to the next working day,
 *   https://bofip.impots.gouv.fr/bofip/1001-PGP.html/identifiant=BOI-TVA-DECLA-20-20-10-10-20230118),
 *   BOI-TVA-DECLA-20-20-30-10 (réel simplifié), suppression of the réel
 *   simplifié on 1 January 2027 (loi n° 2025-127, art. 38;
 *   https://www.impots.gouv.fr/actualite/le-regime-simplifie-dimposition-la-tva-est-supprime-compter-du-1er-janvier-2027),
 *   franchise: BOI-TVA-DECLA-40-10-10 (no return).
 * - IS: CGI art. 1668 (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033836779),
 *   BOI-IS-DECLA-20-10 §60 to 100 and §360 (order of the acomptes by
 *   closing date, short exercices, 3 000 € threshold; https://bofip.impots.gouv.fr/bofip/3558-PGP.html).
 * - Liasse: CGI art. 223 (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000034387974)
 *   and the impots.gouv.fr calendar of May and June 2026
 *   (https://www.impots.gouv.fr/professionnel/calendrier-fiscal/2026-05).
 * - CFE: CGI art. 1679 quinquies (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033812199),
 *   art. 1478, II (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053544711).
 * - Comptes annuels: Code de commerce L223-26, L225-100, L227-9 (approval
 *   within six months), L232-22 and L232-23 (filing within one month, two
 *   when filed online).
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import * as Cgi_1477 from '@kledg/law/Cgi_1477'
import * as Cgi_1586_octies from '@kledg/law/Cgi_1586_octies'
import * as Cgi_1679_septies from '@kledg/law/Cgi_1679_septies'
import * as Cgian2_242_septies_a from '@kledg/law/Cgian2_242_septies_a'
import * as Cibs_a161_28 from '@kledg/law/Cibs_a161_28'
import * as Cibs_d162_2 from '@kledg/law/Cibs_d162_2'
import * as Cibs_l162_4 from '@kledg/law/Cibs_l162_4'
import * as Cibs_l162_5 from '@kledg/law/Cibs_l162_5'
import { cents, date, integer, isoDate, money, UNIT } from '@kledg/law/valeurs'
import {
  acompteReferenceNotFollowedNote,
  approvalDeadlineOf,
  filingDeadlineOf,
  addMonthsEom,
  computeDeadlines,
  existenceStartOf,
  exerciceEndOf,
  isAcompteDates,
  simplifiedThresholdNote,
  simplifiedThresholdWarnings,
  simplifiedVatEnd,
  vatFilingAt,
  missingVatRegime,
  newlySubjectToCorporateTax,
  secondBusinessDayAfterMayFirst,
  ca12MayDueDate,
  type DeadlineCompany,
  type DeadlineFiscalYear,
  type DeadlineInput,
} from '../engine'
import { RULES, withOnlineObligations } from '../rules'
import { DEFAULT_DEADLINE_SETTINGS, type DeadlineSettings } from '../settings'
import type { Deadline } from '../types'
import type { VatInstalmentFacts } from '@/lib/vat-returns/instalments'

const SAS: DeadlineCompany = {
  legalType: 'SAS',
  vatRegime: 'normal',
  isVatExempt: false,
  corporateTaxRegime: 'simplified',
  foundationDate: '2020-01-06',
  regimeHistory: [],
}

const fy = (startDate: string, endDate: string): DeadlineFiscalYear => ({ id: `fy-${endDate}`, startDate, endDate })
const CALENDAR_YEARS = [fy('2025-01-01', '2025-12-31'), fy('2026-01-01', '2026-12-31')]

function run(overrides: Partial<Omit<DeadlineInput, 'settings'>> & { settings?: Partial<DeadlineSettings> } = {}): Deadline[] {
  return computeDeadlines({
    company: overrides.company ?? SAS,
    fiscalYears: overrides.fiscalYears ?? CALENDAR_YEARS,
    settings: { ...DEFAULT_DEADLINE_SETTINGS, ...overrides.settings },
    from: overrides.from ?? '2026-01-01',
    to: overrides.to ?? '2026-12-31',
    approvals: overrides.approvals,
    generalExpenses: overrides.generalExpenses,
    feesReturnYears: overrides.feesReturnYears,
    loanReturnYears: overrides.loanReturnYears,
    decloyerYears: overrides.decloyerYears,
    vehicleTaxYears: overrides.vehicleTaxYears,
    vigilance: overrides.vigilance,
    periodLocks: overrides.periodLocks,
    vatInstalmentFacts: overrides.vatInstalmentFacts,
    dsnMonths: overrides.dsnMonths,
    dsnEvents: overrides.dsnEvents,
    vatExistence: overrides.vatExistence,
    distributionInquiries: overrides.distributionInquiries,
    smeStatements: overrides.smeStatements,
    euStatements: overrides.euStatements,
    foreignVatByYear: overrides.foreignVatByYear,
    nonResidentWithholdings: overrides.nonResidentWithholdings,
    ossQuarters: overrides.ossQuarters,
    otherTaxes: overrides.otherTaxes,
    businessTransfers: overrides.businessTransfers,
    cvaeFacts: overrides.cvaeFacts,
  })
}

const ofRule = (deadlines: Deadline[], ruleId: string) => deadlines.filter((d) => d.ruleId === ruleId)
const dates = (deadlines: Deadline[], ruleId: string) => ofRule(deadlines, ruleId).map((d) => d.date)
const byId = (deadlines: Deadline[], id: string) => deadlines.find((d) => d.id === id)

describe('date helpers', () => {
  it('reads "dans les N mois" of a month-end closing as the end of the target month', () => {
    expect(addMonthsEom('2025-12-31', 6)).toBe('2026-06-30')
    expect(addMonthsEom('2026-06-30', 1)).toBe('2026-07-31')
    expect(addMonthsEom('2026-02-28', 3)).toBe('2026-05-31')
    expect(addMonthsEom('2027-02-28', 12)).toBe('2028-02-29')
    expect(addMonthsEom('2026-03-31', 3)).toBe('2026-06-30')
    expect(addMonthsEom('2026-01-15', 1)).toBe('2026-02-15')
    expect(addMonthsEom('2026-01-30', 1)).toBe('2026-02-28')
  })

  it('counts from another day as Code de procédure civile art. 641 does (Procedure_civile_641.expirationDuDelai of @kledg/law)', () => {
    for (const [from, months] of [['2026-01-15', 1], ['2026-01-30', 1], ['2024-01-29', 1], ['2026-08-30', 6], ['2026-05-10', 0]] as const) {
      const law = Procedure_civile_641.expirationDuDelai({ dateAppreciationIn: date(from), nombreAnneesIn: integer(0), nombreMoisIn: integer(months), nombreJoursIn: integer(0) })
      expect(law.applicable).toBe(true)
      expect(addMonthsEom(from, months)).toBe(isoDate(law.dateExpiration))
    }
    expect(addMonthsEom('2024-01-29', 1)).toBe('2024-02-29')
    expect(addMonthsEom('2026-03-15', -2)).toBe('2026-01-15')
  })

  it('finds the second business day after 1 May (CGI art. 223: 5 May 2026, 4 May 2027)', () => {
    expect(secondBusinessDayAfterMayFirst(2026)).toBe('2026-05-05')
    expect(secondBusinessDayAfterMayFirst(2027)).toBe('2027-05-04')
  })
})

describe('TVA, réel normal (CA3)', () => {
  it('lists one CA3 a month, on the earliest day of a company (the 19th), postponed past weekends', () => {
    const ca3 = ofRule(run(), 'tva-ca3')
    expect(ca3.map((d) => d.label)[0]).toBe('Déclaration et paiement de la TVA de décembre 2025')
    expect(ca3).toHaveLength(12)
    // March 2026: 19 April 2026 is a Sunday.
    const march = byId(ca3, 'tva-ca3:2026-03')
    expect(march).toMatchObject({ legalDate: '2026-04-19', date: '2026-04-20', estimated: true, form: 'CA3', category: 'tva' })
    expect(march?.note).toBeUndefined()
  })

  it('takes the earliest day of the legal form when the day is not set: 15 (EI or unknown), 23 (SA)', () => {
    expect(byId(run({ company: { ...SAS, legalType: 'SA' } }), 'tva-ca3:2026-04')?.legalDate).toBe('2026-05-23')
    expect(byId(run({ company: { ...SAS, legalType: null } }), 'tva-ca3:2026-04')?.legalDate).toBe('2026-05-15')
  })

  it('computes the day from the grid of CIBS art. A161-29 when the postal code and the SIREN are known', () => {
    // Outside Paris and the three departments around it: the 21st for a company, the 24th for an SA.
    const lyon = { ...SAS, siren: '812345678', postalCode: '69002' }
    expect(byId(run({ company: lyon }), 'tva-ca3:2026-04')).toMatchObject({ legalDate: '2026-05-21', estimated: false })
    expect(byId(run({ company: { ...lyon, legalType: 'SA' } }), 'tva-ca3:2026-04')?.legalDate).toBe('2026-05-24')
    // Paris, a company: the 19th for a SIREN starting 00 to 68, the 20th from 69 to 78.
    expect(byId(run({ company: { ...lyon, postalCode: '75011', siren: '412345678' } }), 'tva-ca3:2026-04')?.legalDate).toBe('2026-05-19')
    expect(byId(run({ company: { ...lyon, postalCode: '92100', siren: '712345678' } }), 'tva-ca3:2026-04')?.legalDate).toBe('2026-05-20')
    // Seine-et-Marne is Ile-de-France but not in the first column of the grid.
    expect(byId(run({ company: { ...lyon, postalCode: '77000' } }), 'tva-ca3:2026-04')?.legalDate).toBe('2026-05-21')
    // A sole trader (the grid goes by surname) or a missing postal code: the earliest day, indicative.
    expect(byId(run({ company: { ...lyon, legalType: 'EI' } }), 'tva-ca3:2026-04')).toMatchObject({ legalDate: '2026-05-15', estimated: true })
    expect(byId(run({ company: { ...lyon, postalCode: null } }), 'tva-ca3:2026-04')).toMatchObject({ legalDate: '2026-05-19', estimated: true })
    // A postal code under 01000 is no postal code (Cgian4_39.lieuDuCodePostal): the earliest day, not an error.
    expect(byId(run({ company: { ...lyon, postalCode: '00999' } }), 'tva-ca3:2026-04')).toMatchObject({ legalDate: '2026-05-19', estimated: true })
    // The day the company set wins over the grid.
    expect(byId(run({ company: lyon, settings: { vatFilingDay: 17 } }), 'tva-ca3:2026-04')?.legalDate).toBe('2026-05-17')
  })

  it('files on the 24th a period holding import VAT, whatever the grid day (CIBS art. A161-30)', () => {
    const importer = { ...SAS, importVatMonths: ['2026-04', '2026-08'] }
    const april = byId(run({ company: importer, settings: { vatFilingDay: 19 } }), 'tva-ca3:2026-04')
    expect(april).toMatchObject({ legalDate: '2026-05-24', estimated: false })
    expect(april?.note).toMatch(/A161-30/)
    // The other months keep the company's day.
    expect(byId(run({ company: importer, settings: { vatFilingDay: 19 } }), 'tva-ca3:2026-05')?.legalDate).toBe('2026-06-19')
    // Quarterly: an import in any month of the quarter.
    const q3 = byId(run({ company: importer, settings: { vatCa3Frequency: 'quarterly', vatFilingDay: 19 } }), 'tva-ca3:2026-T3')
    expect(q3?.legalDate).toBe('2026-10-24')
  })

  it('uses the day set by the company, no longer indicative', () => {
    const april = byId(run({ settings: { vatFilingDay: 21 } }), 'tva-ca3:2026-04')
    expect(april).toMatchObject({ legalDate: '2026-05-21', date: '2026-05-21', estimated: false })
  })

  it('postpones a CA3 day falling on a public holiday (BOI-TVA-DECLA-20-20-10-10 §220): 15 August 2026, a Saturday', () => {
    expect(byId(run({ settings: { vatFilingDay: 15 } }), 'tva-ca3:2026-07')).toMatchObject({ legalDate: '2026-08-15', date: '2026-08-17' })
  })

  it('lists quarterly CA3 on option (annual VAT under 4 000 €, CGI art. 287, 2)', () => {
    const ca3 = ofRule(run({ settings: { vatCa3Frequency: 'quarterly' } }), 'tva-ca3')
    expect(ca3.map((d) => d.id)).toEqual(['tva-ca3:2025-T4', 'tva-ca3:2026-T1', 'tva-ca3:2026-T2', 'tva-ca3:2026-T3'])
    expect(ca3[1]).toMatchObject({ legalDate: '2026-04-19', date: '2026-04-20', label: 'Déclaration et paiement de la TVA du 1er trimestre 2026' })
    expect(ca3[1].condition).toMatch(/4 000/)
  })

  it('treats the mini-réel and the former "real" value as réel normal for VAT', () => {
    expect(ofRule(run({ company: { ...SAS, vatRegime: 'mini_real' } }), 'tva-ca3')).toHaveLength(12)
    expect(ofRule(run({ company: { ...SAS, vatRegime: 'real' } }), 'tva-ca3')).toHaveLength(12)
  })
})

describe('TVA, franchise and exemptions', () => {
  it('lists no VAT return in franchise en base (BOI-TVA-DECLA-40-10-10)', () => {
    const deadlines = run({ company: { ...SAS, vatRegime: 'franchise' } })
    expect(deadlines.filter((d) => d.category === 'tva')).toEqual([])
    expect(deadlines.length).toBeGreaterThan(0)
  })

  it('lists no VAT return for a company exempt of VAT', () => {
    expect(run({ company: { ...SAS, isVatExempt: true } }).filter((d) => d.category === 'tva')).toEqual([])
  })

  it('says when the VAT regime is unknown, and lists the rest', () => {
    const company = { ...SAS, vatRegime: null }
    expect(missingVatRegime(company)).toBe(true)
    expect(missingVatRegime(SAS)).toBe(false)
    expect(missingVatRegime({ ...company, regimeHistory: [{ regimeType: 'vat', regime: 'normal', startDate: '2020-01-01', endDate: null }] })).toBe(false)
    const deadlines = run({ company })
    expect(deadlines.filter((d) => d.category === 'tva')).toEqual([])
    expect(ofRule(deadlines, 'is-solde')).toHaveLength(1)
  })
})

describe('TVA, réel simplifié (CA12 and acomptes)', () => {
  const simplified = { ...SAS, vatRegime: 'simplified' }

  it('lists the July and December acomptes on the CA3 day, postponed past weekends', () => {
    const acomptes = ofRule(run({ company: simplified }), 'tva-acompte')
    expect(acomptes.map((d) => [d.legalDate, d.date])).toEqual([
      ['2026-07-19', '2026-07-20'], // Sunday
      ['2026-12-19', '2026-12-21'], // Saturday
    ])
    expect(acomptes[0].label).toBe('Acompte de TVA de juillet 2026 (55 % de la TVA de 2025)')
    expect(acomptes[1].label).toBe('Acompte de TVA de décembre 2026 (40 % de la TVA de 2025)')
    expect(acomptes[0].condition).toMatch(/1 000/)
  })

  it('files the CA12 of a calendar year the second business day after 1 May', () => {
    expect(byId(run({ company: simplified }), 'tva-ca12:2025')).toMatchObject({ date: '2026-05-05', form: 'CA12', label: 'Déclaration annuelle de TVA 2025' })
  })

  it('stops with 2026: last CA12 on 4 May 2027, no acompte in 2027, quarterly CA3 from 2027', () => {
    const deadlines = run({ company: simplified, from: '2027-01-01', to: '2027-12-31', fiscalYears: [...CALENDAR_YEARS, fy('2027-01-01', '2027-12-31')] })
    expect(byId(deadlines, 'tva-ca12:2026')).toMatchObject({ date: '2027-05-04' })
    expect(byId(deadlines, 'tva-ca12:2026')?.note).toMatch(/Dernière CA12/)
    expect(ofRule(deadlines, 'tva-acompte')).toEqual([])
    expect(ofRule(deadlines, 'tva-ca3').map((d) => d.id)).toEqual(['tva-ca3:2027-T1', 'tva-ca3:2027-T2', 'tva-ca3:2027-T3'])
    expect(ofRule(deadlines, 'tva-ca3')[0].note).toMatch(/supprimé au 1er janvier 2027/)
    // Monthly on request.
    const monthly = run({ company: simplified, from: '2027-01-01', to: '2027-12-31', settings: { vatCa3Frequency: 'monthly' } })
    expect(ofRule(monthly, 'tva-ca3')).toHaveLength(11)
  })

  it('files monthly from 2027 above 1 000 000 € of turnover the year before, and warns above 1 100 000 € in the year (loi n° 2025-127, art. 38)', () => {
    const years = [...CALENDAR_YEARS, fy('2027-01-01', '2027-12-31')]
    const big = { ...simplified, turnoverCentsByYear: { 2026: 100_000_001 } }
    const monthly = run({ company: big, from: '2027-01-01', to: '2027-12-31', fiscalYears: years })
    expect(ofRule(monthly, 'tva-ca3')).toHaveLength(11)
    expect(ofRule(monthly, 'tva-ca3')[0].note).toMatch(/2026 supérieur à 1 000 000 €.: déclaration CA3 mensuelle/)
    // Exactly the threshold stays quarterly ("n'excède pas")
    const atThreshold = run({ company: { ...simplified, turnoverCentsByYear: { 2026: 100_000_000 } }, from: '2027-01-01', to: '2027-12-31', fiscalYears: years })
    expect(ofRule(atThreshold, 'tva-ca3').map((d) => d.id)).toEqual(['tva-ca3:2027-T1', 'tva-ca3:2027-T2', 'tva-ca3:2027-T3'])
    const crossing = run({ company: { ...simplified, turnoverCentsByYear: { 2026: 90_000_000, 2027: 110_000_001 } }, from: '2027-01-01', to: '2027-12-31', fiscalYears: years })
    expect(ofRule(crossing, 'tva-ca3')[0].note).toMatch(/mensuelle d'office dès le mois du dépassement/)
  })

  it('decides the acomptes from line 57 of the CA12 when Kledg knows it (CGI art. 287, 3), whatever the setting', () => {
    const facts = (previousVatCents: number, more: Partial<VatInstalmentFacts> = {}) => ({ 2026: { previousVatCents, source: 'filed' as const, creditCents: null, reducedCents: {}, ...more } })
    // Under 1 000 €: no instalment at all, even with the setting on
    expect(ofRule(run({ company: simplified, vatInstalmentFacts: facts(99_999) }), 'tva-acompte')).toEqual([])
    // Known and due: no condition, the amount in the note, even with the setting off
    const due = ofRule(run({ company: simplified, settings: { vatSimplifiedAcomptes: false }, vatInstalmentFacts: facts(500_000) }), 'tva-acompte')
    expect(due.map((d) => d.id)).toEqual(['tva-acompte:2026-07', 'tva-acompte:2026-12'])
    expect(due[0].condition).toBeUndefined()
    expect(due[0].note).toContain('Acompte de 2\u00a0750\u00a0€ (55\u00a0% de 5\u00a0000\u00a0€, ligne 57 de la CA12 2025 enregistrée dans Kledg).')
    // The credit of line 52 on the first 3514 (line 02), its surplus on the second; a reduced December instalment
    const credited = ofRule(run({ company: simplified, vatInstalmentFacts: facts(500_000, { source: 'entered', creditCents: 300_000, reducedCents: { 12: 100_000 } }) }), 'tva-acompte')
    expect(credited[0].note).toContain("Acompte de 2\u00a0750\u00a0€ (55\u00a0% de 5\u00a0000\u00a0€, ligne 57 de la CA12 2025 saisie). Crédit imputé (ligne 02 de l'avis 3514)\u00a0: 2\u00a0750\u00a0€, reste à payer 0\u00a0€.")
    expect(credited[1].note).toContain("Acompte réduit à 1\u00a0000\u00a0€ au lieu de 2\u00a0000\u00a0€ (40\u00a0% de 5\u00a0000\u00a0€, ligne 57 de la CA12 2025 saisie). Crédit imputé (ligne 02 de l'avis 3514)\u00a0: 250\u00a0€, reste à payer 750\u00a0€.")
    // Unknown: the written condition stays, with how to settle it
    const unknown = ofRule(run({ company: simplified }), 'tva-acompte')
    expect(unknown[0].condition).toMatch(/1.000/)
    expect(unknown[0].note).toMatch(/Saisissez la TVA de 2025 \(ligne 57 de la CA12\)/)
  })

  it('drops the acomptes when the company says last year VAT was under 1 000 €', () => {
    expect(ofRule(run({ company: simplified, settings: { vatSimplifiedAcomptes: false } }), 'tva-acompte')).toEqual([])
  })

  it('follows the regime history over the company field', () => {
    const company: DeadlineCompany = {
      ...SAS,
      vatRegime: 'normal',
      regimeHistory: [
        { regimeType: 'vat', regime: 'simplified', startDate: '2020-01-01', endDate: '2026-05-31' },
        { regimeType: 'vat', regime: 'normal', startDate: '2026-06-01', endDate: null },
        // An exemption of one establishment does not change the returns of the company.
        { regimeType: 'vat', regime: 'franchise', startDate: '2026-01-01', endDate: null, establishmentId: 'est-1' },
      ],
    }
    const deadlines = run({ company })
    expect(ofRule(deadlines, 'tva-ca3').map((d) => d.id)[0]).toBe('tva-ca3:2026-06')
    expect(byId(deadlines, 'tva-ca12:2025')).toBeDefined()
    expect(ofRule(deadlines, 'tva-acompte')).toEqual([])
  })
})

describe('TVA from 2027: quarterly CA3 for every redevable (CGI art. 287, 2, 3 and 3 bis, LEGIARTI000051190827)', () => {
  const years2027 = [...CALENDAR_YEARS, fy('2027-01-01', '2027-12-31')]
  const in2027 = (company: DeadlineCompany, settings: Partial<DeadlineSettings> = {}) =>
    run({ company, settings, from: '2027-01-01', to: '2027-12-31', fiscalYears: years2027 })

  it('files quarterly by default at the réel normal when the 2026 turnover is under 1 000 000 €, without the 4 000 € condition', () => {
    const ca3 = ofRule(in2027({ ...SAS, turnoverCentsByYear: { 2026: 50_000_000 } }), 'tva-ca3')
    // December 2026 is still monthly (2026 text), then the quarters of 2027
    expect(ca3.map((d) => d.id)).toEqual(['tva-ca3:2026-12', 'tva-ca3:2027-T1', 'tva-ca3:2027-T2', 'tva-ca3:2027-T3'])
    expect(ca3[1].condition).toBeUndefined()
    expect(ca3[1].note).toBeUndefined()
    // The former quarterly option is the rule now
    expect(ofRule(in2027(SAS, { vatCa3Frequency: 'quarterly' }), 'tva-ca3').map((d) => d.id)).toEqual(ca3.map((d) => d.id).map((id) => (id === 'tva-ca3:2026-12' ? 'tva-ca3:2026-T4' : id)))
  })

  it('keeps monthly returns on the option of 287, 3 bis', () => {
    expect(ofRule(in2027(SAS, { vatCa3Frequency: 'monthly' }), 'tva-ca3')).toHaveLength(12)
  })

  it('files monthly above 1 000 000 € the year before, whatever the setting, and warns above 1 100 000 € in the year', () => {
    const big = ofRule(in2027({ ...SAS, turnoverCentsByYear: { 2026: 120_000_000 } }, { vatCa3Frequency: 'quarterly' }), 'tva-ca3')
    expect(big.filter((d) => d.id.startsWith('tva-ca3:2027-'))).toHaveLength(11)
    expect(byId(big, 'tva-ca3:2027-01')?.note).toMatch(/2026 supérieur à 1 000 000 €/)
    const crossing = in2027({ ...SAS, turnoverCentsByYear: { 2026: 90_000_000, 2027: 110_000_001 } })
    expect(byId(crossing, 'tva-ca3:2027-T1')?.note).toMatch(/mensuelle d'office/)
  })

  it('reads the thresholds from the Catala rule of @kledg/law: exactly 1 100 000 € in the year gives no warning, amounts above 2^31 cents count', () => {
    const atCurrent = in2027({ ...SAS, turnoverCentsByYear: { 2026: 90_000_000, 2027: 110_000_000 } })
    expect(byId(atCurrent, 'tva-ca3:2027-T1')?.note).toBeUndefined()
    const crossing = in2027({ ...SAS, turnoverCentsByYear: { 2026: 90_000_000, 2027: 110_000_001 } })
    expect(byId(crossing, 'tva-ca3:2027-T1')?.note).toMatch(/2027 supérieur à 1 100 000 €/)
    const huge = vatFilingAt({ ...SAS, turnoverCentsByYear: { 2026: 2 ** 31 + 1 } }, DEFAULT_DEADLINE_SETTINGS, '2027-04-01')
    expect(huge).toMatchObject({ form: 'CA3', quarterly: false, overThreshold: { year: 'previous', thresholdCents: 100_000_000 } })
    expect(vatFilingAt({ ...SAS, turnoverCentsByYear: { 2026: 2 ** 31 + 1 } }, DEFAULT_DEADLINE_SETTINGS, '2026-12-01')).toMatchObject({ form: 'CA3', rule2027: false })
  })

  it('keeps the 2026 rule for 2026 periods: monthly by default, quarterly on option with the 4 000 € condition', () => {
    expect(ofRule(run(), 'tva-ca3')).toHaveLength(12)
    expect(byId(run({ settings: { vatCa3Frequency: 'quarterly' } }), 'tva-ca3:2026-T2')?.condition).toMatch(/4\u00a0000/)
    expect(vatFilingAt(SAS, DEFAULT_DEADLINE_SETTINGS, '2026-12-01')).toMatchObject({ form: 'CA3', quarterly: false, rule2027: false })
    expect(vatFilingAt(SAS, DEFAULT_DEADLINE_SETTINGS, '2027-01-01')).toMatchObject({ form: 'CA3', quarterly: true, rule2027: true })
  })
})

describe('TVA, réel simplifié with an exercice not closed on 31 December (CGI art. 287, 3 and NOTA; CIBS art. A161-28)', () => {
  const june = { ...SAS, vatRegime: 'simplified' }
  const years = [fy('2024-07-01', '2025-06-30'), fy('2025-07-01', '2026-06-30')]

  it('finds the exercice of a day, extrapolated by twelve months outside the known ones', () => {
    const company = { exercices: years }
    expect(exerciceEndOf(company, '2026-01-15')).toBe('2026-06-30')
    expect(exerciceEndOf(company, '2026-12-31')).toBe('2027-06-30')
    expect(exerciceEndOf(company, '2024-03-01')).toBe('2024-06-30')
    expect(exerciceEndOf({ exercices: [] }, '2026-03-01')).toBe('2026-12-31')
    expect(simplifiedVatEnd(company)).toBe('2027-06-30')
    expect(simplifiedVatEnd({ exercices: CALENDAR_YEARS })).toBe('2026-12-31')
  })

  it('files the annual return of each exercice three months after its closing, the last one for the exercice that includes 31 December 2026, then CA3 from July 2027', () => {
    const deadlines = run({ company: june, fiscalYears: years, from: '2026-01-01', to: '2027-12-31' })
    const annual = ofRule(deadlines, 'tva-ca12')
    expect(annual.map((d) => [d.id, d.legalDate])).toEqual([
      ['tva-ca12:exercice-2026-06-30', '2026-09-30'],
      ['tva-ca12:exercice-2027-06-30', '2027-09-30'],
    ])
    expect(annual[0].label).toBe("Déclaration annuelle de TVA de l'exercice clos le 30/06/2026")
    expect(annual[1].note).toMatch(/exercice qui comprend le 31 décembre 2026/)
    // Their days, for the worksheet of the VAT returns page (GAPS 41)
    expect(annual.map((d) => d.period)).toEqual([
      { start: '2025-07-01', end: '2026-06-30' },
      { start: '2026-07-01', end: '2027-06-30' },
    ])
    expect(annual[1].note).not.toMatch(/ne prépare pas/)
    // No calendar-year CA12, no CA3 before the end of the exercice
    expect(byId(deadlines, 'tva-ca12:2026')).toBeUndefined()
    expect(ofRule(deadlines, 'tva-ca3').map((d) => d.id)).toEqual(['tva-ca3:2027-T3'])
    expect(byId(deadlines, 'tva-ca3:2027-T3')?.note).toMatch(/supprimé/)
    // Acomptes of July and December while the regime lasts, none after it
    expect(ofRule(deadlines, 'tva-acompte').map((d) => d.id)).toEqual(['tva-acompte:2026-07', 'tva-acompte:2026-12'])
    expect(byId(deadlines, 'tva-acompte:2026-07')?.note).toMatch(/242 septies A/)
  })

  it('keeps the calendar-year CA12 for a closing on 31 December', () => {
    const deadlines = run({ company: june, from: '2026-01-01', to: '2027-12-31', fiscalYears: [...CALENDAR_YEARS, fy('2027-01-01', '2027-12-31')] })
    expect(ofRule(deadlines, 'tva-ca12').map((d) => d.id)).toEqual(['tva-ca12:2025', 'tva-ca12:2026'])
    expect(ofRule(deadlines, 'tva-ca3')[0].id).toBe('tva-ca3:2027-T1')
  })
})

describe('TVA, réel simplifié: acomptes of a shifted exercice (CGI ann. II art. 242 septies A, 2, LEGIARTI000049826453)', () => {
  const simplified = { ...SAS, vatRegime: 'simplified' }
  const acompteNotes = (closingMonthDay: [number, number], from: string, to: string) => {
    const [m, d] = closingMonthDay
    const end = (y: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    const years = [2023, 2024, 2025, 2026].map((y) => fy(nextDay(end(y - 1)), end(y)))
    return Object.fromEntries(ofRule(run({ company: simplified, fiscalYears: years, from, to }), 'tva-acompte').map((x) => [x.id, x.note ?? '']))
  }
  const nextDay = (day: string) => {
    const date = new Date(`${day}T00:00:00Z`)
    date.setUTCDate(date.getUTCDate() + 1)
    return date.toISOString().slice(0, 10)
  }

  it('names the return that sets each acompte: deadline in September, December n and July n+1', () => {
    // Closing 30 June: return due 30 September n, so December n and July n+1
    const notes = acompteNotes([6, 30], '2026-01-01', '2026-12-31')
    expect(notes['tva-acompte:2026-07']).toContain("fixé par la déclaration annuelle de l'exercice clos le 30/06/2025, à déposer au plus tard le 30/09/2025 (CGI, annexe II, art. 242 septies A, 2)")
    expect(notes['tva-acompte:2026-12']).toContain("de l'exercice clos le 30/06/2026, à déposer au plus tard le 30/09/2026")
    expect(Cgian2_242_septies_a.acomptesDetermines({ dateAppreciationIn: date('2026-09-30'), moisLimiteIn: integer(9), anneeLimiteIn: integer(2026) }).acomptes.map((a) => ({ year: Number(a.anneeAcompte), month: Number(a.moisAcompte) }))).toEqual([{ year: 2026, month: 12 }, { year: 2027, month: 7 }])
  })

  it('takes the return of the year before when the deadline falls in June (July acompte) or in November or December (December acompte)', () => {
    // Closing 31 March: return due 30 June n, after which come December n and July n+1 only
    const march = acompteNotes([3, 31], '2026-01-01', '2026-12-31')
    expect(march['tva-acompte:2026-07']).toContain("de l'exercice clos le 31/03/2025, à déposer au plus tard le 30/06/2025")
    expect(march['tva-acompte:2026-12']).toContain("de l'exercice clos le 31/03/2026, à déposer au plus tard le 30/06/2026")
    // Closing 31 August: return due 30 November n, so July and December n+1
    const august = acompteNotes([8, 31], '2026-01-01', '2026-12-31')
    expect(august['tva-acompte:2026-07']).toContain("de l'exercice clos le 31/08/2025, à déposer au plus tard le 30/11/2025")
    expect(august['tva-acompte:2026-12']).toContain("de l'exercice clos le 31/08/2025")
    // Closing 31 January: return due 30 April n, so July and December n
    const january = acompteNotes([1, 31], '2026-01-01', '2026-12-31')
    expect(january['tva-acompte:2026-07']).toContain("de l'exercice clos le 31/01/2026, à déposer au plus tard le 30/04/2026")
    expect(january['tva-acompte:2026-12']).toContain("de l'exercice clos le 31/01/2026")
  })

  it('keeps the acomptes of a calendar exercice as they were', () => {
    const deadlines = run({ company: simplified })
    expect(byId(deadlines, 'tva-acompte:2026-07')?.label).toMatch(/^Acompte de TVA de juillet 2026 \(55.% de la TVA de 2025\)$/)
    expect(byId(deadlines, 'tva-acompte:2026-07')?.note ?? '').not.toMatch(/242 septies A/)
  })

  it('shows the four quarterly acomptes of a shifted exercice until 2014 (2011 text of the article, LEGIARTI000025082820)', () => {
    const years = [fy('2012-07-01', '2013-06-30'), fy('2013-07-01', '2014-06-30')]
    const ids = ofRule(run({ company: { ...simplified, foundationDate: '2010-01-04' }, fiscalYears: years, from: '2014-01-01', to: '2014-12-31' }), 'tva-acompte').map((d) => d.id)
    expect(ids).toEqual(['tva-acompte:2014-04', 'tva-acompte:2014-07', 'tva-acompte:2014-10', 'tva-acompte:2014-12'])
    expect(Cgian2_242_septies_a.acomptesDetermines({ dateAppreciationIn: date('2014-09-30'), moisLimiteIn: integer(9), anneeLimiteIn: integer(2014) }).acomptes.length).toBeGreaterThan(0)
  })
})

describe('TVA, réel simplifié: start and end periods of a shifted exercice (CIBS art. D162-2, LEGIARTI000049803740; BOI-TVA-DECLA-20-20-30-20 § 50 and 60)', () => {
  const years = [fy('2023-07-01', '2024-06-30'), fy('2024-07-01', '2025-06-30'), fy('2025-07-01', '2026-06-30')]
  const history = (startDate: string, endDate: string | null, regime: string) => ({ regimeType: 'vat', regime, startDate, endDate })

  it('files a return from the opening of the exercice to 31 December when the regime stops on 1 January (2°), due the second business day after 1 May', () => {
    const leaving = { ...SAS, vatRegime: 'normal', regimeHistory: [history('2020-01-06', '2025-12-31', 'simplified'), history('2026-01-01', null, 'normal')] }
    const deadlines = run({ company: leaving, fiscalYears: years, from: '2025-07-01', to: '2026-12-31' })
    const annual = ofRule(deadlines, 'tva-ca12').map((d) => [d.id, d.legalDate, d.label])
    expect(annual).toEqual([
      ['tva-ca12:exercice-2025-06-30', '2025-09-30', "Déclaration annuelle de TVA de l'exercice clos le 30/06/2025"],
      ['tva-ca12:periode-2025-07-01-2025-12-31', secondBusinessDayAfterMayFirst(2026), 'Déclaration annuelle de TVA du 01/07/2025 au 31/12/2025'],
    ])
    const last = byId(deadlines, 'tva-ca12:periode-2025-07-01-2025-12-31')
    expect(last?.note).toContain('CIBS, art. D162-2, 2°')
    expect(last?.period).toEqual({ start: '2025-07-01', end: '2025-12-31' })
    const lastPeriod = Cibs_d162_2.dernierePeriode({ dateAppreciationIn: date('2025-12-31'), ouvertureExerciceIn: date('2025-07-01') })
    expect([isoDate(lastPeriod.debutPeriode), isoDate(lastPeriod.finPeriode)]).toEqual(['2025-07-01', '2025-12-31'])
    // CA3 from January 2026, no return of the exercice closed on 30 June 2026
    expect(byId(deadlines, 'tva-ca12:exercice-2026-06-30')).toBeUndefined()
    expect(byId(deadlines, 'tva-ca3:2026-01')).toBeDefined()
  })

  it('does not add that return at the end of the regime in 2027: it lasts to the end of the exercice that includes 31 December 2026', () => {
    const deadlines = run({ company: { ...SAS, vatRegime: 'simplified' }, fiscalYears: years, from: '2026-01-01', to: '2027-12-31' })
    expect(ofRule(deadlines, 'tva-ca12').map((d) => d.id)).toEqual(['tva-ca12:exercice-2026-06-30', 'tva-ca12:exercice-2027-06-30'])
  })

  it('starts the first return on 1 January when the regime begins in mid-exercice (1°)', () => {
    const entering = { ...SAS, vatRegime: 'simplified', regimeHistory: [history('2020-01-06', '2024-12-31', 'normal'), history('2025-01-01', null, 'simplified')] }
    const deadlines = run({ company: entering, fiscalYears: years, from: '2025-01-01', to: '2026-12-31' })
    const first = byId(deadlines, 'tva-ca12:exercice-2025-06-30')
    expect(first).toMatchObject({ legalDate: '2025-09-30', label: 'Déclaration annuelle de TVA du 01/01/2025 au 30/06/2025' })
    expect(first?.note).toContain('CIBS, art. D162-2, 1°')
    const firstPeriod = Cibs_d162_2.premierePeriode({ dateAppreciationIn: date('2025-06-30'), clotureExerciceIn: date('2025-06-30') })
    expect([isoDate(firstPeriod.debutPeriode), isoDate(firstPeriod.finPeriode)]).toEqual(['2025-01-01', '2025-06-30'])
    expect(byId(deadlines, 'tva-ca12:exercice-2026-06-30')?.label).toBe("Déclaration annuelle de TVA de l'exercice clos le 30/06/2026")
  })

  it('files a return of the calendar year when no exercice closes in it (3°), then one from 1 January to the closing (1°)', () => {
    // A long exercice from 1 October 2024 to 31 March 2026: no closing in 2025
    const long = [fy('2023-10-01', '2024-09-30'), fy('2024-10-01', '2026-03-31'), fy('2026-04-01', '2027-03-31')]
    const deadlines = run({ company: { ...SAS, vatRegime: 'simplified' }, fiscalYears: long, from: '2025-01-01', to: '2026-12-31' })
    expect(ofRule(deadlines, 'tva-ca12').map((d) => [d.id, d.legalDate, d.label])).toEqual([
      ['tva-ca12:periode-2025-01-01-2025-12-31', secondBusinessDayAfterMayFirst(2026), 'Déclaration annuelle de TVA du 01/01/2025 au 31/12/2025'],
      ['tva-ca12:exercice-2026-03-31', '2026-06-30', 'Déclaration annuelle de TVA du 01/01/2026 au 31/03/2026'],
    ])
    expect(byId(deadlines, 'tva-ca12:periode-2025-01-01-2025-12-31')?.note).toContain('CIBS, art. D162-2, 3° et 1°')
    const additional = Cibs_d162_2.periodeAdditionnelle({ dateAppreciationIn: date('2025-12-31'), anneeCivileIn: integer(2025), cloturesIn: long.map((x) => date(x.endDate)) })
    expect([additional.additionnelle, isoDate(additional.debutPeriode), isoDate(additional.finPeriode)]).toEqual([true, '2025-01-01', '2025-12-31'])
  })
})

describe('TVA, réel simplifié: turnover thresholds (CIBS art. L162-4 LEGIARTI000051216656, L162-5 LEGIARTI000051216648, A162-7 LEGIARTI000053410100)', () => {
  const simplified = { ...SAS, vatRegime: 'simplified' }
  const ca12Note = (salesCentsByYear: Record<number, number>) => byId(run({ company: { ...simplified, salesCentsByYear }, to: '2027-06-30' }), 'tva-ca12:2026')?.note ?? ''

  it('reads the 2026 thresholds from @kledg/law: 945 000 € and 286 000 € the year before, 1 040 000 € and 323 000 € in the year', () => {
    const at = { dateAppreciationIn: date('2026-12-31'), anneeIn: integer(2026) }
    const thresholds = (sales: boolean) => [
      cents(Cibs_l162_4.conditionAnneePrecedente({ ...at, activiteIn: (sales ? Cibs_l162_4.Activite.VenteRestaurationLogement : Cibs_l162_4.Activite.Autres)(UNIT), montantOperationsAnneePrecedenteIn: money(0) }).seuil),
      cents(Cibs_l162_5.conditionAnneeEnCours({ ...at, activiteIn: (sales ? Cibs_l162_5.Activite.VenteRestaurationLogement : Cibs_l162_5.Activite.Autres)(UNIT), montantOperationsAnneeEnCoursIn: money(0) }).seuil),
    ]
    expect(thresholds(true)).toEqual([94_500_000, 104_000_000])
    expect(thresholds(false)).toEqual([28_600_000, 32_300_000])
  })

  it('says nothing at the threshold, warns one cent above it', () => {
    expect(simplifiedThresholdWarnings({ salesCentsByYear: { 2025: 28_600_000, 2026: 32_300_000 } }, 2026)).toEqual([])
    expect(simplifiedThresholdWarnings({ salesCentsByYear: { 2025: 28_600_001 } }, 2026)).toEqual([
      { turnoverYear: 2025, regimeYear: 2026, which: 'previous', turnoverCents: 28_600_001, thresholdCents: 28_600_000, salesThresholdCents: 94_500_000, certain: false, indexed: true },
    ])
    expect(simplifiedThresholdWarnings({ salesCentsByYear: { 2026: 104_000_001 } }, 2026)).toEqual([
      { turnoverYear: 2026, regimeYear: 2026, which: 'current', turnoverCents: 104_000_001, thresholdCents: 104_000_000, salesThresholdCents: 104_000_000, certain: true, indexed: true },
    ])
    // Above 2^31 cents
    expect(simplifiedThresholdWarnings({ salesCentsByYear: { 2025: 2 ** 31 + 1 } }, 2026)).toMatchObject([{ which: 'previous', turnoverCents: 2 ** 31 + 1, thresholdCents: 94_500_000, certain: true }])
  })

  it('uses the indexed values of 2023 to 2025 (840 000 € and 254 000 €, 925 000 € and 287 000 €) and none from 2027', () => {
    expect(simplifiedThresholdWarnings({ salesCentsByYear: { 2024: 25_400_001 } }, 2025)).toMatchObject([{ thresholdCents: 25_400_000, salesThresholdCents: 84_000_000 }])
    expect(simplifiedThresholdWarnings({ salesCentsByYear: { 2025: 28_700_001 } }, 2025)).toMatchObject([{ which: 'current', thresholdCents: 28_700_000, salesThresholdCents: 92_500_000 }])
    expect(simplifiedThresholdWarnings({ salesCentsByYear: { 2026: 900_000_000 } }, 2027)).toEqual([])
  })

  it('cites art. A162-7 only for revised thresholds, not for the amounts of the article itself in 2022', () => {
    const w2022 = simplifiedThresholdWarnings({ salesCentsByYear: { 2021: 900_000_000 } }, 2022)
    expect(w2022).toMatchObject([{ which: 'previous', certain: true, indexed: false }])
    expect(simplifiedThresholdNote(w2022)).toContain('(CIBS, art. L162-4).')
    expect(simplifiedThresholdNote(simplifiedThresholdWarnings({ salesCentsByYear: { 2024: 900_000_000 } }, 2025))).toContain('CIBS, art. L162-4 et A162-7')
  })

  it('warns on the CA12 of the calendar, naming the article, and keeps the regime the company chose', () => {
    const between = ca12Note({ 2025: 30_000_000 })
    expect(between).toMatch(/Chiffre d'affaires 2025 \(300.000.€\) supérieur à 286.000.€ d'après les comptes/)
    expect(between).toMatch(/sauf si l'activité principale est la vente de biens, la restauration ou l'hébergement \(limite de 945.000.€\) \(CIBS, art. L162-4 et A162-7\)/)
    expect(between).toContain('Vérifiez le régime de TVA de la société.')
    const above = ca12Note({ 2026: 105_000_000 })
    expect(above).toMatch(/Chiffre d'affaires 2026 \(1.050.000.€\) supérieur à 1.040.000.€/)
    expect(above).toContain('CIBS, art. L162-5 et A162-7')
    expect(ca12Note({ 2025: 28_000_000, 2026: 32_000_000 })).not.toMatch(/L162/)
    expect(vatFilingAt({ ...simplified, salesCentsByYear: { 2025: 200_000_000 } }, DEFAULT_DEADLINE_SETTINGS, '2026-03-01')).toMatchObject({ form: 'CA12', thresholds: [{ certain: true }] })
  })
})

describe('TVA, réel simplifié in 2026: the monthly CA3 cases of CGI art. 287, 3 bis and 3 ter (2026 text, LEGIARTI000048826856)', () => {
  const simplified = { ...SAS, vatRegime: 'simplified' }

  it('warns on the CA12 when the VAT due the year before exceeds 15 000 € (3 bis; BOI-TVA-DECLA-20-20-30-10 § 250)', () => {
    const over = byId(run({ company: { ...simplified, vatDueCentsByYear: { 2025: 1_500_001 } }, to: '2027-06-30' }), 'tva-ca12:2026')
    expect(over?.note).toMatch(/TVA due en 2025 dépasse 15.000.€/)
    expect(over?.note).toMatch(/3 bis/)
    expect(byId(run({ company: { ...simplified, vatDueCentsByYear: { 2025: 1_500_000 } }, to: '2027-06-30' }), 'tva-ca12:2026')?.note).not.toMatch(/15/)
  })

  it('warns on the CA12 from the first intra-Community acquisition of goods or import of the year (3 ter; § 425)', () => {
    const note = byId(run({ company: { ...simplified, goodsAcquisitionFirstDayByYear: { 2026: '2026-03-12' } }, to: '2027-06-30' }), 'tva-ca12:2026')?.note
    expect(note).toMatch(/12.03.2026/)
    expect(note).toMatch(/3 ter/)
  })

  it('reads the versions of 287, 3 bis and 3 ter: no monthly CA3 before 2015, nor for acquisitions before 2022', () => {
    const in2014 = byId(run({ company: { ...simplified, foundationDate: '2010-01-04', vatDueCentsByYear: { 2013: 2_000_000 } }, fiscalYears: [], from: '2014-01-01', to: '2015-06-30' }), 'tva-ca12:2014')
    expect(in2014?.note ?? '').not.toMatch(/3 bis/)
    const in2015 = byId(run({ company: { ...simplified, foundationDate: '2010-01-04', vatDueCentsByYear: { 2014: 2_000_000 } }, fiscalYears: [], from: '2015-01-01', to: '2016-06-30' }), 'tva-ca12:2015')
    expect(in2015?.note).toMatch(/TVA due en 2014 dépasse 15.000.€/)
    const goods2021 = byId(run({ company: { ...simplified, foundationDate: '2010-01-04', goodsAcquisitionFirstDayByYear: { 2021: '2021-03-12' } }, fiscalYears: [], from: '2021-01-01', to: '2022-06-30' }), 'tva-ca12:2021')
    expect(goods2021?.note ?? '').not.toMatch(/3 ter/)
    const goods2022 = byId(run({ company: { ...simplified, foundationDate: '2010-01-04', goodsAcquisitionFirstDayByYear: { 2022: '2022-03-12' } }, fiscalYears: [], from: '2022-01-01', to: '2023-06-30' }), 'tva-ca12:2022')
    expect(goods2022?.note).toMatch(/trimestrielle si la TVA annuelle est inférieure à 4.000.€ \(CGI, art\. 287, 3 ter\)/)
  })
})

describe('TVA, acomptes of the réel simplifié of a calendar exercice (CGI art. 287, 3; @kledg/law Cgi_287.acomptesRegimeSimplifie)', () => {
  it('pays a quarter in April, July and October and a fifth in December before 2015, 55 % and 40 % from 2015', () => {
    // Founded before the years read: no deadline is due before the company existed (existenceStartOf)
    const simplified = { ...SAS, vatRegime: 'simplified', foundationDate: '2010-01-04' }
    const in2014 = ofRule(run({ company: simplified, fiscalYears: [], from: '2014-01-01', to: '2014-12-31' }), 'tva-acompte')
    expect(in2014.map((d) => [d.id, d.label.replace(/\u00a0/g, ' ')])).toEqual([
      ['tva-acompte:2014-04', "Acompte de TVA d'avril 2014 (25 % de la TVA de 2013)"],
      ['tva-acompte:2014-07', 'Acompte de TVA de juillet 2014 (25 % de la TVA de 2013)'],
      ['tva-acompte:2014-10', "Acompte de TVA d'octobre 2014 (25 % de la TVA de 2013)"],
      ['tva-acompte:2014-12', 'Acompte de TVA de décembre 2014 (20 % de la TVA de 2013)'],
    ])
    expect(in2014[0].condition).toMatch(/inférieure à 1.000.€/)
    const in2015 = ofRule(run({ company: simplified, fiscalYears: [], from: '2015-01-01', to: '2015-12-31' }), 'tva-acompte')
    expect(in2015.map((d) => d.label.replace(/\u00a0/g, ' '))).toEqual(['Acompte de TVA de juillet 2015 (55 % de la TVA de 2014)', 'Acompte de TVA de décembre 2015 (40 % de la TVA de 2014)'])
  })
})

describe('TVA, annual return of a shifted exercice: its due date from @kledg/law (CIBS art. A161-28, CGI ann. II art. 242 septies A)', () => {
  const simplified = { ...SAS, vatRegime: 'simplified' }

  it('is due three months after a closing within a month from 2025 (CIBS art. A161-28), indicative before (242 septies A names a month-end closing)', () => {
    const mid2025 = run({ company: simplified, fiscalYears: [fy('2024-06-16', '2025-06-15')], from: '2025-01-01', to: '2025-12-31' })
    expect(byId(mid2025, 'tva-ca12:exercice-2025-06-15')).toMatchObject({ legalDate: '2025-09-15', estimated: false })
    const mid2024 = run({ company: simplified, fiscalYears: [fy('2023-06-16', '2024-06-15')], from: '2024-01-01', to: '2024-12-31' })
    const indicative = byId(mid2024, 'tva-ca12:exercice-2024-06-15')
    expect(indicative).toMatchObject({ legalDate: '2024-09-15', estimated: true })
    expect(indicative?.note).toMatch(/Date indicative/)
  })

  // CGI ann. II art. 242 sexies: the annual return of an exercice closed on 31 December is due on the second business day after 1 May, whether the exercice is a calendar year or not (Cgian2_242_septies_a.echeanceDeLaDeclarationAnnuelle)
  it('an exercice of another length closed on 31 December before 2025: the day of 242 sexies, not an indicative date', () => {
    expect(shiftedCa12DueDate('2023-12-31')).toEqual({ legalDate: '2024-05-03', estimated: false })
  })
})

describe('TVA of exempt companies with taxable operations (CGI art. 261: exemptions are per operation)', () => {
  const exempt = { ...SAS, isVatExempt: true }

  it('files no return without taxable operations, the regime returns with VAT collected in the year or the year before, or when partly exempt', () => {
    expect(run({ company: exempt }).filter((d) => d.category === 'tva')).toEqual([])
    expect(ofRule(run({ company: { ...exempt, collectedVatCentsByYear: { 2026: 2_000 } } }), 'tva-ca3').map((d) => d.id)[0]).toBe('tva-ca3:2026-01')
    expect(ofRule(run({ company: { ...exempt, collectedVatCentsByYear: { 2025: 2_000 } } }), 'tva-ca3')).toHaveLength(12)
    expect(ofRule(run({ company: { ...exempt, partialVatDeduction: true } }), 'tva-ca3')).toHaveLength(12)
  })

  it('never files under the franchise, even with VAT in the books', () => {
    expect(run({ company: { ...SAS, vatRegime: 'franchise', collectedVatCentsByYear: { 2026: 2_000 } } }).filter((d) => d.category === 'tva')).toEqual([])
  })
})

describe('IS acomptes (CGI art. 1668, 1; BOI-IS-DECLA-20-10)', () => {
  it('pays four acomptes for a calendar exercice: 15 March (16 in 2026, a Sunday), 15 June, 15 September, 15 December', () => {
    const acomptes = ofRule(run(), 'is-acompte')
    expect(acomptes.map((d) => d.date)).toEqual(['2026-03-16', '2026-06-15', '2026-09-15', '2026-12-15'])
    expect(acomptes[0]).toMatchObject({ legalDate: '2026-03-15', form: '2571', label: "1er acompte d'IS de l'exercice clos le 31/12/2026" })
    expect(acomptes[0].condition).toMatch(/3 000/)
  })

  it('orders the acomptes by closing date, as the BOFiP table does', () => {
    // 20/11 to 19/02: 15/03, 15/06, 15/09, 15/12
    expect(isAcompteDates(fy('2025-02-01', '2026-01-31'))).toEqual(['2025-03-15', '2025-06-15', '2025-09-15', '2025-12-15'])
    expect(isAcompteDates(fy('2024-12-01', '2025-11-30'))).toEqual(['2025-03-15', '2025-06-15', '2025-09-15', '2025-12-15'])
    // 20/02 to 19/05: 15/06, 15/09, 15/12, 15/03
    expect(isAcompteDates(fy('2025-04-01', '2026-03-31'))).toEqual(['2025-06-15', '2025-09-15', '2025-12-15', '2026-03-15'])
    expect(isAcompteDates(fy('2025-03-01', '2026-02-28'))).toEqual(['2025-06-15', '2025-09-15', '2025-12-15', '2026-03-15'])
    // 20/05 to 19/08: 15/09, 15/12, 15/03, 15/06
    expect(isAcompteDates(fy('2025-07-01', '2026-06-30'))).toEqual(['2025-09-15', '2025-12-15', '2026-03-15', '2026-06-15'])
    // 20/08 to 19/11: 15/12, 15/03, 15/06, 15/09
    expect(isAcompteDates(fy('2025-10-01', '2026-09-30'))).toEqual(['2025-12-15', '2026-03-15', '2026-06-15', '2026-09-15'])
  })

  it('pays as many acomptes as a short exercice holds quarterly dates (BOFiP: 1 March to 30 November, three)', () => {
    expect(isAcompteDates(fy('2026-03-01', '2026-11-30'))).toEqual(['2026-06-15', '2026-09-15', '2026-12-15'])
  })

  it('pays no acompte during the first exercice of a new company', () => {
    const company = { ...SAS, foundationDate: '2026-01-10' }
    const deadlines = run({ company, fiscalYears: [fy('2026-01-10', '2026-12-31')] })
    expect(ofRule(deadlines, 'is-acompte')).toEqual([])
    // The next one (extrapolated here) has its four acomptes.
    const next = run({ company, fiscalYears: [fy('2026-01-10', '2026-12-31')], from: '2027-01-01', to: '2027-12-31' })
    expect(dates(next, 'is-acompte')).toEqual(['2027-03-15', '2027-06-15', '2027-09-15', '2027-12-15'])
    expect(ofRule(next, 'is-acompte').every((d) => d.projected)).toBe(true)
  })

  it('keeps the acomptes when the earliest exercice in Kledg is not the first of the company', () => {
    expect(ofRule(run({ fiscalYears: [fy('2026-01-01', '2026-12-31')] }), 'is-acompte')).toHaveLength(4)
  })

  it('drops the acomptes when the IS of reference is 3 000 € or less', () => {
    expect(ofRule(run({ settings: { isAcomptes: false } }), 'is-acompte')).toEqual([])
  })

  it('tells on the earliest exercice in Kledg that its acomptes rest on an IS Kledg does not hold, and how to mark them not due', () => {
    const alone = ofRule(run({ fiscalYears: [fy('2026-01-01', '2026-12-31')] }), 'is-acompte')
    expect(alone).toHaveLength(4)
    expect(alone.every((d) => d.note === acompteReferenceNotFollowedNote('2026-01-01'))).toBe(true)
    expect(alone[0].note).toMatch(/non dû/)
    // With the previous exercice in Kledg, the tracker reads its filed return instead (lib/declarations)
    const followed = ofRule(run(), 'is-acompte')
    expect(followed).toHaveLength(4)
    expect(followed.every((d) => d.note === undefined)).toBe(true)
  })
})

describe('equity below half the share capital (C. com. L223-42, L225-248)', () => {
  const approvals = (over: Record<string, unknown> = {}) => ({ 'fy-2025-12-31': { approvedOn: '2026-06-20', filedOn: null, equityBelowHalfCapital: true, equityDecisionBy: '2026-10-20', equityRestoreBy: '2028-12-31', ...over } })

  it('adds the dissolution decision and the restoration the approval pack computed (lib/approval/equity.ts)', () => {
    const deadlines = run({ approvals: approvals(), to: '2028-12-31' })
    expect(byId(deadlines, 'capitaux-propres-decision:2025-12-31')).toMatchObject({ legalDate: '2026-10-20', category: 'juridique' })
    expect(byId(deadlines, 'capitaux-propres-reconstitution:2025-12-31')).toMatchObject({ legalDate: '2028-12-31', condition: 'Sauf dissolution décidée par les associés.' })
  })

  it('takes the restoration close of the fiscal years held and adds the capital reduction of the 2023 text (GAPS 59)', () => {
    const deadlines = run({ approvals: approvals({ equityRestoreBy: '2028-06-30', equityRestoreAssumed: false, capitalReductionBy: '2030-06-30' }), to: '2030-12-31' })
    expect(byId(deadlines, 'capitaux-propres-reconstitution:2025-12-31')).toMatchObject({ legalDate: '2028-06-30', note: "Clôture du deuxième exercice suivant celui de l'approbation." })
    expect(byId(deadlines, 'capitaux-propres-reduction:2025-12-31')).toMatchObject({ legalDate: '2030-06-30', date: '2030-06-30', category: 'juridique' })
    expect(byId(deadlines, 'capitaux-propres-reduction:2025-12-31')?.condition).toMatch(/capital social dépasse 1\s% du total du bilan/)
    expect(RULES['capitaux-propres-reduction'].sources.map((s) => s.url).every((url) => url.includes('LEGIARTI'))).toBe(true)
    // No reduction duty recorded (approval before 11 March 2023): the two earlier deadlines only
    expect(ofRule(run({ approvals: approvals({ capitalReductionBy: null }), to: '2031-12-31' }), 'capitaux-propres-reduction')).toEqual([])
  })

  it('adds nothing without the alert or before the approval is recorded', () => {
    expect(ofRule(run({ approvals: approvals({ equityBelowHalfCapital: false }), to: '2028-12-31' }), 'capitaux-propres-decision')).toEqual([])
    expect(ofRule(run({ approvals: approvals({ approvedOn: null }), to: '2028-12-31' }), 'capitaux-propres-reconstitution')).toEqual([])
    // No restoration day from the law: nothing is guessed
    expect(ofRule(run({ approvals: approvals({ equityRestoreBy: undefined }), to: '2031-12-31' }), 'capitaux-propres-reconstitution')).toEqual([])
  })
})

describe('IS solde (2572) and liasse (2065)', () => {
  it('31 December closing: solde on 15 May, liasse the second business day after 1 May, 15 more days online', () => {
    const deadlines = run()
    expect(byId(deadlines, 'is-solde:2025-12-31')).toMatchObject({ date: '2026-05-15', form: '2572', category: 'is' })
    expect(byId(deadlines, 'liasse:2025-12-31')).toMatchObject({
      date: '2026-05-05',
      extendedDate: '2026-05-20',
      form: '2065 et 2033',
      category: 'liasse',
      label: "Déclaration de résultat et liasse fiscale de l'exercice clos le 31/12/2025",
    })
    expect(byId(run({ company: { ...SAS, corporateTaxRegime: 'normal' } }), 'liasse:2025-12-31')?.form).toBe('2065 et 2050')
  })

  it('other closings: solde the 15th of the fourth month, liasse within three months (2026 calendar)', () => {
    const years = [fy('2025-04-01', '2026-03-31'), fy('2025-07-01', '2026-06-30'), fy('2025-08-01', '2026-07-31'), fy('2025-09-01', '2026-08-31')]
    const deadlines = (closing: string) => run({ fiscalYears: [years.find((y) => y.endDate === closing) as DeadlineFiscalYear], to: '2027-06-30' })
    expect(byId(deadlines('2026-03-31'), 'liasse:2026-03-31')).toMatchObject({ date: '2026-06-30', extendedDate: '2026-07-15' })
    expect(byId(deadlines('2026-03-31'), 'is-solde:2026-03-31')?.date).toBe('2026-07-15')
    expect(byId(deadlines('2026-06-30'), 'liasse:2026-06-30')?.date).toBe('2026-09-30')
    expect(byId(deadlines('2026-06-30'), 'is-solde:2026-06-30')?.date).toBe('2026-10-15')
    // 15 November 2026 is a Sunday: 16 November in the calendar.
    expect(byId(deadlines('2026-07-31'), 'is-solde:2026-07-31')).toMatchObject({ legalDate: '2026-11-15', date: '2026-11-16' })
    expect(byId(deadlines('2026-08-31'), 'liasse:2026-08-31')?.date).toBe('2026-11-30')
  })

  it('February closings: solde 15 June, liasse 31 May brought back to Friday 29 May 2026 as the calendar shows', () => {
    const deadlines = run({ fiscalYears: [fy('2025-03-01', '2026-02-28')] })
    expect(byId(deadlines, 'is-solde:2026-02-28')?.date).toBe('2026-06-15')
    expect(byId(deadlines, 'liasse:2026-02-28')).toMatchObject({ legalDate: '2026-05-31', date: '2026-05-29' })
    // Leap year: 29 February 2028, liasse on 31 May 2028 (a Wednesday).
    const leap = run({ fiscalYears: [fy('2027-03-01', '2028-02-29')], from: '2028-01-01', to: '2028-12-31' })
    expect(byId(leap, 'liasse:2028-02-29')?.date).toBe('2028-05-31')
    expect(byId(leap, 'approbation:2028-02-29')?.date).toBe('2028-08-31')
  })

  it('lists nothing for IS when the company is not subject to it (impôt sur le revenu, micro)', () => {
    for (const corporateTaxRegime of [null, 'micro']) {
      const deadlines = run({ company: { ...SAS, corporateTaxRegime } })
      expect(deadlines.filter((d) => d.category === 'is' || d.ruleId === 'liasse')).toEqual([])
    }
  })
})

describe('relevé des frais généraux 2067 (CGI art. 54 quater)', () => {
  it('files the 2067 with the results return of an exercice whose relevé is due or to check, never otherwise', () => {
    const fy2025 = CALENDAR_YEARS.find((f) => f.endDate === '2025-12-31')!
    expect(ofRule(run(), '2067')).toEqual([])
    expect(ofRule(run({ generalExpenses: { [fy2025.id]: 'not-required' } }), '2067')).toEqual([])
    const due = byId(run({ generalExpenses: { [fy2025.id]: 'required' } }), '2067:2025-12-31')
    // Its date follows the results return's: no 15 days of online filing (BOI-BIC-DECLA-30-20-10, § 230)
    expect(due).toMatchObject({ date: byId(run(), 'liasse:2025-12-31')?.date, form: '2067-SD', category: 'liasse', label: 'Relevé des frais généraux de l\'exercice clos le 31/12/2025' })
    expect(due?.extendedDate).toBeUndefined()
    expect(due?.note).toMatch(/§\s230/)
    expect(due?.condition).toBeUndefined()
    expect(byId(run({ generalExpenses: { [fy2025.id]: 'to-check' } }), '2067:2025-12-31')?.condition).toMatch(/article 4 J/)
    // Not at IS: no 2065, no relevé
    expect(ofRule(run({ company: { ...SAS, corporateTaxRegime: null, legalType: 'ASSOCIATION' }, generalExpenses: { [fy2025.id]: 'required' } }), '2067')).toEqual([])
  })
})

describe('DAS2 and CVAE (on demand)', () => {
  it('files the DAS2 with the results return when the company says it pays fees', () => {
    expect(ofRule(run(), 'das2')).toEqual([])
    const das2 = byId(run({ settings: { das2: true } }), 'das2:2025')
    // With the liasse, without the 15 days of online filing (BOI-BIC-DECLA-30-20-10, § 230: only the 1330-CVAE and the DECLOYER get them)
    expect(das2).toMatchObject({ date: '2026-05-05', form: 'DAS2', label: 'Déclaration des honoraires versés en 2025' })
    expect(das2?.extendedDate).toBeUndefined()
    expect(das2?.condition).toMatch(/2\s400\s€/) // Cgi_240.seuilDoctrinal of @kledg/law
    // Non-calendar exercice: with the liasse, for the previous calendar year.
    expect(byId(run({ fiscalYears: [fy('2025-07-01', '2026-06-30')], settings: { das2: true } }), 'das2:2025')).toMatchObject({
      date: '2026-09-30',
    })
  })

  it('files the DAS2 of a company not subject to IS the second business day after 1 May', () => {
    // An association, or a company under the income tax: no 2065 to file it with.
    const notUnderIs: DeadlineCompany = { ...SAS, legalType: 'ASSOCIATION', corporateTaxRegime: null }
    expect(ofRule(run({ company: notUnderIs }), 'das2')).toEqual([])
    const das2 = byId(run({ company: notUnderIs, settings: { das2: true } }), 'das2:2025')
    expect(das2).toMatchObject({ date: '2026-05-05', label: 'Déclaration des honoraires versés en 2025' })
    expect(das2?.extendedDate).toBeUndefined()
    // A non-calendar exercice changes nothing: the payments of the calendar year.
    expect(byId(run({ company: notUnderIs, fiscalYears: [fy('2025-07-01', '2026-06-30')], settings: { das2: true } }), 'das2:2025')?.date).toBe('2026-05-05')
  })

  it('files the DAS2 when the books show a supplier paid fees above the threshold, whatever the setting', () => {
    expect(byId(run({ feesReturnYears: [2025] }), 'das2:2025')).toMatchObject({ date: '2026-05-05', form: 'DAS2' })
    expect(ofRule(run({ feesReturnYears: [2024] }), 'das2').map((d) => d.id)).not.toContain('das2:2025')
    const notUnderIs: DeadlineCompany = { ...SAS, legalType: 'ASSOCIATION', corporateTaxRegime: null }
    expect(byId(run({ company: notUnderIs, feesReturnYears: [2025] }), 'das2:2025')?.date).toBe('2026-05-05')
  })

  it('files the 1330-CVAE the second business day after 1 May, 15 more days online', () => {
    expect(ofRule(run(), 'cvae')).toEqual([])
    expect(byId(run({ settings: { cvae: true } }), 'cvae:2025')).toMatchObject({ date: '2026-05-05', extendedDate: '2026-05-20', form: '1330-CVAE' })
  })

  it('conditions the CVAE balance on the turnover under which the rate is nil (CGI art. 1586 quater, I, a; @kledg/law Cgi_1586_quater.tauxCvae)', () => {
    expect(byId(run({ settings: { cvaeDue: true } }), 'cvae-solde:2025')?.condition).toBe("Chiffre d'affaires supérieur à 500 000 € hors taxes.")
  })

  it('shows the CVAE deadlines the books settle, whatever the settings (cvae-deadline-facts.service.ts)', () => {
    // Liable from the books: the instalments and the 1329-DEF appear without the settings cvaeAcomptes and cvaeDue
    const liable = run({ cvaeFacts: { 2025: { declaration: true, liquidation: true, instalments: true }, 2026: { declaration: true, liquidation: true, instalments: true } } })
    expect(ofRule(liable, 'cvae-acompte').map((d) => d.id)).toEqual(['cvae-acompte:2026:1', 'cvae-acompte:2026:2'])
    expect(byId(liable, 'cvae-solde:2025')).toBeDefined()
    // The 1330 still follows the setting above the threshold (the CVAE frame of the liasse may replace it), and goes away below it
    expect(byId(liable, 'cvae:2025')).toBeUndefined()
    expect(byId(run({ settings: { cvae: true }, cvaeFacts: { 2025: { declaration: false, liquidation: false, instalments: false } } }), 'cvae:2025')).toBeUndefined()
    // Not liable from the books: no deadline even when the settings ask for it
    const none = run({ settings: { cvaeAcomptes: true, cvaeDue: true }, cvaeFacts: { 2025: { declaration: false, liquidation: false, instalments: false }, 2026: { declaration: false, liquidation: false, instalments: false } } })
    expect(byId(none, 'cvae-acompte:2026:1')).toBeUndefined()
    expect(byId(none, 'cvae-solde:2025')).toBeUndefined()
    // Unknown: the settings decide
    expect(byId(run({ settings: { cvaeDue: true }, cvaeFacts: { 2025: { declaration: null, liquidation: null, instalments: null } } }), 'cvae-solde:2025')).toBeDefined()
  })
})

describe('2062, DECLOYER and vigilance of suppliers', () => {
  it('files the 2062 of the loans of the year with the results return, with no online extension (BOI-BIC-DECLA-30-20-10 § 230)', () => {
    expect(ofRule(run(), '2062')).toEqual([])
    expect(byId(run({ loanReturnYears: { 2025: 'required' } }), '2062:2025')).toMatchObject({ date: '2026-05-05', form: '2062', label: 'Déclaration des contrats de prêts conclus en 2025' })
    expect(byId(run({ loanReturnYears: { 2025: 'required' } }), '2062:2025')?.extendedDate).toBeUndefined()
    expect(byId(run({ loanReturnYears: { 2025: 'to-check' } }), '2062:2025')?.condition).toMatch(/registre des prêts/)
    // Non-calendar exercice: with the liasse of the exercice closed in the next year
    expect(byId(run({ fiscalYears: [fy('2025-07-01', '2026-06-30')], loanReturnYears: { 2025: 'required' } }), '2062:2025')?.date).toBe('2026-09-30')
  })

  it('files the DECLOYER of the premises rented on 1 January with the first results return of the year, 15 more days online', () => {
    expect(ofRule(run(), 'decloyer')).toEqual([])
    expect(byId(run({ decloyerYears: { 2026: 'required' } }), 'decloyer:2026')).toMatchObject({ date: '2026-05-05', extendedDate: '2026-05-20', form: 'DECLOYER' })
  })

  it('declares the vehicle taxes of a year with the CA3 filed in January, or the CA12 of the year (CIBS art. D. 421-48, A. 421-49)', () => {
    expect(ofRule(run(), 'taxes-vehicules')).toEqual([])
    // Normal regime: the annex 3310-A of the return of December 2025, filed in January 2026, on its day (not April)
    const normal = run({ vehicleTaxYears: [2025] })
    const vehicles = byId(normal, 'taxes-vehicules:2025')
    expect(vehicles).toMatchObject({ category: 'tva', form: '3310-A' })
    expect(vehicles?.date).toBe(byId(normal, 'tva-ca3:2025-12')?.date)
    expect(vehicles?.date.slice(0, 7)).toBe('2026-01')
    expect(vehicles?.label).toContain('annexe 3310-A de la déclaration de TVA de décembre 2025')
    // Simplified regime, calendar exercice: with the CA12 of the year
    const simplified = run({ company: { ...SAS, vatRegime: 'simplified' }, vehicleTaxYears: [2025] })
    expect(byId(simplified, 'taxes-vehicules:2025')).toMatchObject({ form: 'CA12', date: byId(simplified, 'tva-ca12:2025')?.date })
    // No VAT return (franchise): during January, its last day
    expect(byId(run({ company: { ...SAS, vatRegime: 'franchise' }, vehicleTaxYears: [2025] }), 'taxes-vehicules:2025')).toMatchObject({ legalDate: '2026-01-31' })
    expect(RULES['taxes-vehicules'].sources.map((s) => s.label)).toContain('CIBS, art. A. 421-49')
  })

  it('reminds each document of vigilance due, at its day', () => {
    const deadlines = run({ vigilance: [{ tiersId: 't1', name: 'Durand', dueOn: '2026-09-01', missing: ['Attestation de vigilance URSSAF'] }] })
    expect(byId(deadlines, 'vigilance:t1:2026-09-01')).toMatchObject({ date: '2026-09-01', form: 'Attestations de vigilance', label: 'Attestations de vigilance de Durand' })
    expect(RULES.vigilance.sources.map((s) => s.label)).toContain('Code du travail, art. D8222-5')
  })
})

describe("déclaration d'existence, article 117, état IR-PME", () => {
  it("files the déclaration d'existence within fifteen days of the first taxable operation (CGI art. 286, I, 1°), postponed past a weekend", () => {
    // 2026-03-06 + 15 days = Saturday 21 March: Monday 23 March
    const d = byId(run({ vatExistence: { startedOn: '2026-03-06', vatNumberRecorded: false } }), 'tva-existence:2026-03-06')
    expect(d).toMatchObject({ legalDate: '2026-03-21', date: '2026-03-23', category: 'tva', form: "Déclaration d'existence" })
    expect(d?.note).toContain('guichet unique')
    expect(byId(run({ vatExistence: { startedOn: '2026-03-06', vatNumberRecorded: true } }), 'tva-existence:2026-03-06')?.note).toContain('la déclaration a été faite')
    // Outside the VAT: none
    expect(ofRule(run({ company: { ...SAS, isVatExempt: true }, vatExistence: { startedOn: '2026-03-06', vatNumberRecorded: false } }), 'tva-existence')).toHaveLength(0)
    expect(RULES['tva-existence'].sources.map((s) => s.label)).toContain('CGI, art. 286, I, 1°')
  })

  it('answers a request of CGI art. 117 within thirty days of its receipt', () => {
    const d = byId(run({ distributionInquiries: [{ id: 'q1', receivedOn: '2026-09-01', reference: 'Proposition n° 2120' }] }), 'reponse-117:q1')
    expect(d).toMatchObject({ legalDate: '2026-10-01', date: '2026-10-01', category: 'is' })
    expect(d?.label).toContain('Proposition n° 2120')
    expect(RULES['reponse-117'].sources.map((s) => s.label)).toEqual(['CGI, art. 117', 'CGI, art. 1759'])
  })

  it('proposes 15 April of the next year for the état individuel IR-PME, as an estimated day', () => {
    const d = byId(run({ to: '2027-12-31', smeStatements: [{ id: 'm1', subscriber: 'Jeanne Martin', paidOn: '2026-05-04' }] }), 'etat-ir-pme:m1')
    expect(d).toMatchObject({ legalDate: '2027-04-15', date: '2027-04-15', estimated: true, category: 'juridique' })
    expect(d?.label).toBe('État individuel IR-PME de Jeanne Martin (souscription du 04/05/2026)')
  })
})

describe('CFE (CGI art. 1679 quinquies, art. 1478)', () => {
  it('pays the CFE on 15 December, postponed past weekends', () => {
    expect(byId(run(), 'cfe:2026')).toMatchObject({ date: '2026-12-15', label: 'Paiement de la CFE 2026', category: 'cfe' })
    expect(byId(run({ from: '2024-01-01', to: '2024-12-31' }), 'cfe:2024')).toMatchObject({ legalDate: '2024-12-15', date: '2024-12-16' })
  })

  it('adds the 15 June acompte when the company says last year CFE reached 3 000 €', () => {
    expect(ofRule(run(), 'cfe-acompte')).toEqual([])
    const deadlines = run({ settings: { cfeAcompte: true } })
    expect(byId(deadlines, 'cfe-acompte:2026')?.date).toBe('2026-06-15')
    expect(byId(deadlines, 'cfe:2026')?.label).toBe('Solde de la CFE 2026')
  })

  it('is not due the year of creation, and has no acompte the year after', () => {
    const company = { ...SAS, foundationDate: '2026-03-02' }
    expect(ofRule(run({ company, settings: { cfeAcompte: true } }), 'cfe')).toEqual([])
    const next = run({ company, settings: { cfeAcompte: true }, from: '2027-01-01', to: '2028-12-31' })
    expect(dates(next, 'cfe')).toEqual(['2027-12-15', '2028-12-15'])
    expect(dates(next, 'cfe-acompte')).toEqual(['2028-06-15'])
  })
})

describe('comptes annuels (Code de commerce)', () => {
  it('approval within six months, filing one month after (two online), never postponed', () => {
    const deadlines = run({ from: '2026-01-01', to: '2027-12-31' })
    // 30 August 2026 is a Sunday: legal deadlines are kept as written.
    expect(byId(deadlines, 'approbation:2025-12-31')).toMatchObject({ date: '2026-06-30', category: 'juridique' })
    expect(byId(deadlines, 'depot-comptes:2025-12-31')?.date).toBe('2026-07-30')
    expect(byId(run({ settings: { accountsFiledOnline: true } }), 'depot-comptes:2025-12-31')?.date).toBe('2026-08-30')
    expect(byId(run({ fiscalYears: [fy('2025-03-01', '2026-02-28')] }), 'depot-comptes:2026-02-28')).toMatchObject({ legalDate: '2026-09-30', date: '2026-09-30' })
  })

  it('notes the SAS statutes and the SASU shortcut', () => {
    expect(byId(run(), 'approbation:2025-12-31')?.note).toMatch(/statuts/)
    expect(byId(run({ company: { ...SAS, legalType: 'SASU' } }), 'approbation:2025-12-31')?.note).toMatch(/vaut approbation/)
    expect(byId(run({ company: { ...SAS, legalType: 'SARL' } }), 'approbation:2025-12-31')?.note).toBeUndefined()
  })

  it('notes the EURL shortcut when the associé unique is the only gérant (C. com. L223-31)', () => {
    expect(byId(run({ company: { ...SAS, legalType: 'EURL' } }), 'approbation:2025-12-31')?.note).toMatch(/seul gérant.*vaut approbation/)
    expect(byId(run({ company: { ...SAS, legalType: 'SASU' } }), 'approbation:2025-12-31')?.note).toMatch(/personne physique, est le président/)
  })

  it('counts the filing from the approval day recorded in the approval pack (L232-22, L232-23)', () => {
    const approvals = { 'fy-2025-12-31': { approvedOn: '2026-05-20', filedOn: null } }
    const deadlines = run({ company: { ...SAS, legalType: 'SARL' }, approvals })
    expect(byId(deadlines, 'approbation:2025-12-31')).toMatchObject({ date: '2026-06-30', note: 'Comptes approuvés le 20/05/2026.' })
    expect(byId(deadlines, 'depot-comptes:2025-12-31')).toMatchObject({ date: '2026-06-20', note: "Un mois après l'approbation du 20/05/2026 (deux mois en cas de dépôt en ligne)." })
    const online = run({ approvals, settings: { accountsFiledOnline: true } })
    expect(byId(online, 'depot-comptes:2025-12-31')?.date).toBe('2026-07-20')
    // The answer of the approval pack wins over the company setting for its fiscal year.
    const answered = run({ approvals: { 'fy-2025-12-31': { approvedOn: '2026-05-20', filedOn: null, filedOnline: true } } })
    expect(byId(answered, 'depot-comptes:2025-12-31')).toMatchObject({ date: '2026-07-20', note: "Deux mois après l'approbation du 20/05/2026, pour un dépôt en ligne." })
    const filed = run({ approvals: { 'fy-2025-12-31': { approvedOn: '2026-05-20', filedOn: '2026-06-02' } } })
    expect(byId(filed, 'depot-comptes:2025-12-31')?.note).toBe('Comptes déposés le 02/06/2026.')
    expect(approvalDeadlineOf('2026-02-28', 'SARL')).toEqual({ deadline: '2026-08-31', extendableByCourt: true })
    expect(approvalDeadlineOf('2026-02-28', 'EURL')).toEqual({ deadline: '2026-08-31', extendableByCourt: false })
    expect(approvalDeadlineOf('2026-02-28', 'SAS')).toEqual({ deadline: null, extendableByCourt: false })
    expect(approvalDeadlineOf('1990-12-31', 'SARL')).toBeNull()
    // GAPS 165: the dated examples of docs/approbation-des-comptes.md are the law's dates.
    expect(approvalDeadlineOf('2026-12-31', 'SASU')?.deadline).toBe('2027-06-30')
    expect(approvalDeadlineOf('2026-02-28', 'SASU')?.deadline).toBe('2026-08-31')
    const doc = readFileSync(join(__dirname, '..', '..', '..', 'docs', 'approbation-des-comptes.md'), 'utf8')
    expect(doc).toContain('exercice clos le 31 décembre 2026, approbation au plus tard le 30 juin 2027')
    expect(doc).toContain('clos le 28 février 2026, au plus tard le 31 août 2026')
    expect(filingDeadlineOf('2026-06-15', 'SARL', true)).toMatchObject({ required: true, deadline: '2026-08-15' })
  })

  it('shows the approval of a multi-partner SAS as indicative: L227-9 leaves its deadline to the statuts', () => {
    const deadlines = run({ company: { ...SAS, legalType: 'SAS' } })
    expect(byId(deadlines, 'approbation:2025-12-31')).toMatchObject({ date: '2026-06-30', estimated: true })
    expect(byId(run({ company: { ...SAS, legalType: 'SARL' } }), 'approbation:2025-12-31')).toMatchObject({ date: '2026-06-30', estimated: false })
  })

  it('counts the filing day to day from the approval (C. com. L232-21 to L232-23)', () => {
    // "dans le mois suivant l'approbation": 30 June gives 30 July, or 30 August online
    expect(filingDeadlineOf('2026-06-30', 'SARL', false)).toMatchObject({ required: true, deadline: '2026-07-30' })
    expect(filingDeadlineOf('2026-06-30', 'SA', true)).toMatchObject({ required: true, deadline: '2026-08-30' })
    expect(filingDeadlineOf('2026-01-31', 'SASU', false)).toMatchObject({ required: true, deadline: '2026-02-28' })
    expect(filingDeadlineOf('2027-12-31', 'EURL', true)).toMatchObject({ required: true, deadline: '2028-02-29' })
    // SNC: filed only when every partner with unlimited liability is a SARL or a société par actions (L232-21)
    expect(filingDeadlineOf('2026-06-30', 'SNC', false)?.required).toBe(false)
    expect(filingDeadlineOf('2026-06-30', 'SNC', false, true)?.required).toBe(true)
    const approvals = { 'fy-2025-12-31': { approvedOn: '2026-06-30', filedOn: null, equityBelowHalfCapital: true, equityDecisionBy: '2026-10-30', equityRestoreBy: '2028-12-31' } }
    const deadlines = run({ company: { ...SAS, legalType: 'SARL' }, approvals })
    expect(byId(deadlines, 'depot-comptes:2025-12-31')?.date).toBe('2026-07-30')
    expect(byId(deadlines, 'capitaux-propres-decision:2025-12-31')?.date).toBe('2026-10-30')
  })

  it('lists no approval or filing for forms without that obligation (EI, SCI)', () => {
    for (const legalType of ['EI', 'SCI']) {
      expect(run({ company: { ...SAS, legalType } }).filter((d) => d.category === 'juridique'), legalType).toEqual([])
    }
    expect(run({ company: { ...SAS, legalType: null } }).filter((d) => d.category === 'juridique')).toHaveLength(2)
  })
})

describe('SNC and SCS (C. com. L221-7, L222-2, L232-21)', () => {
  it('approve within six months of the closing, and file only when every partner in name is a SARL or a société par actions', () => {
    for (const legalType of ['SNC', 'SCS']) {
      const deadlines = run({ company: { ...SAS, legalType } })
      expect(byId(deadlines, 'approbation:2025-12-31'), legalType).toMatchObject({ date: '2026-06-30', note: 'Société de personnes\u00a0: six mois après la clôture (C. com. art. L221-7 et L222-2).' })
      expect(byId(deadlines, 'depot-comptes:2025-12-31'), legalType).toBeUndefined()
      const filing = run({ company: { ...SAS, legalType }, settings: { partnersAllLimitedCompanies: true } })
      expect(byId(filing, 'depot-comptes:2025-12-31')?.date, legalType).toBe('2026-07-30')
    }
    expect(RULES.approbation.sources.map((s) => s.label)).toContain('Code de commerce, art. L221-7 (SNC)')
    expect(RULES['depot-comptes'].sources.map((s) => s.label)).toContain('Code de commerce, art. L232-21 (SNC)')
  })
})

describe('range and projection', () => {
  it('keeps only deadlines dated within the range, both days included, in date order', () => {
    const deadlines = run({ from: '2026-05-05', to: '2026-05-15' })
    expect(deadlines.map((d) => d.id)).toEqual(['liasse:2025-12-31', 'is-solde:2025-12-31'])
    expect(run({ from: '2026-05-06', to: '2026-05-14' })).toEqual([])
    const all = run({ from: '2025-01-01', to: '2027-12-31' })
    expect(all.map((d) => d.date)).toEqual([...all.map((d) => d.date)].sort())
    expect(new Set(all.map((d) => d.id)).size).toBe(all.length)
  })

  it('extrapolates twelve-month exercices after the last one, flagged as projected', () => {
    const deadlines = run({ fiscalYears: [fy('2025-01-01', '2025-12-31')] })
    expect(byId(deadlines, 'is-solde:2025-12-31')?.projected).toBe(false)
    expect(ofRule(deadlines, 'is-acompte')).toHaveLength(4)
    expect(ofRule(deadlines, 'is-acompte').every((d) => d.projected)).toBe(true)
  })

  it('lists only calendar based deadlines without any fiscal year', () => {
    const deadlines = run({ fiscalYears: [] })
    expect(new Set(deadlines.map((d) => d.ruleId))).toEqual(new Set(['tva-ca3', 'cfe']))
  })

  it('cites a source for every rule, with French text without dashes', () => {
    for (const rule of Object.values(RULES)) {
      expect(rule.sources.length, rule.id).toBeGreaterThan(0)
      for (const source of rule.sources) expect(source.url, rule.id).toMatch(/^https:\/\/(www\.legifrance\.gouv\.fr|bofip\.impots\.gouv\.fr|www\.impots\.gouv\.fr|www\.anc\.gouv\.fr)\//)
      expect(rule.summary, rule.id).not.toMatch(/[–—]/)
      expect(rule.summary, rule.id).not.toMatch(/ :/)
    }
    for (const d of run({ from: '2025-01-01', to: '2027-12-31', settings: { das2: true, cvae: true, cfeAcompte: true } })) {
      expect(`${d.label} ${d.condition ?? ''} ${d.note ?? ''}`, d.id).not.toMatch(/[–—]| :/)
    }
  })
})

describe.each(['Pacific/Kiritimati', 'America/Los_Angeles', 'UTC'])('with TZ=%s', (zone) => {
  const original = process.env.TZ
  afterAll(() => {
    if (original === undefined) delete process.env.TZ
    else process.env.TZ = original
  })

  it('gives the same days whatever the server timezone', () => {
    process.env.TZ = zone
    const deadlines = run()
    expect(byId(deadlines, 'liasse:2025-12-31')?.date).toBe('2026-05-05')
    expect(byId(deadlines, 'is-acompte:2026-12-31:1')?.date).toBe('2026-03-16')
    expect(byId(deadlines, 'tva-ca3:2026-03')?.date).toBe('2026-04-20')
  })
})

describe('first exercice at IS after the impôt sur le revenu (CGI art. 1668, 1)', () => {
  // LEGIARTI000033836779: "les sociétés nouvellement créées ou nouvellement soumises, de plein droit ou sur option,
  // à l'impôt sur les sociétés sont dispensées du versement d'acomptes au cours de leur premier exercice"
  const optedIn2026 = (before: string): DeadlineCompany => ({
    ...SAS,
    legalType: 'SNC',
    regimeHistory: [
      { regimeType: 'corporateTax', regime: before, startDate: '2020-01-06', endDate: '2025-12-31' },
      { regimeType: 'corporateTax', regime: 'simplified', startDate: '2026-01-01', endDate: null },
    ],
  })

  it('lists no acompte in the first exercice at IS, then the usual four', () => {
    const company = optedIn2026('income_tax')
    expect(newlySubjectToCorporateTax(company, '2026-01-01')).toBe(true)
    expect(newlySubjectToCorporateTax(company, '2027-01-01')).toBe(false)
    expect(ofRule(run({ company }), 'is-acompte')).toEqual([])
    const next = run({ company, fiscalYears: [...CALENDAR_YEARS, fy('2027-01-01', '2027-12-31')], from: '2027-01-01', to: '2027-12-31' })
    expect(dates(next, 'is-acompte')).toEqual(['2027-03-15', '2027-06-15', '2027-09-15', '2027-12-15'])
  })

  it('treats the micro regime as not at IS, and a company always at IS as before', () => {
    expect(ofRule(run({ company: optedIn2026('micro') }), 'is-acompte')).toEqual([])
    expect(newlySubjectToCorporateTax(SAS, '2026-01-01')).toBe(false)
    expect(ofRule(run(), 'is-acompte')).toHaveLength(4)
  })
})

describe('CFE deadlines turned off (CGI art. 1447, I)', () => {
  it('lists no CFE deadline when the company says it owes none', () => {
    const created = { ...SAS, foundationDate: '2026-03-01' }
    const off = run({ company: created, settings: { cfe: false, cfeAcompte: true } })
    expect(off.filter((d) => d.category === 'cfe')).toEqual([])
    expect(run({ settings: { cfe: false, cfeAcompte: true } }).filter((d) => d.category === 'cfe')).toEqual([])
    expect(run().filter((d) => d.category === 'cfe').length).toBeGreaterThan(0)
  })
})

describe('annual return of the taxe sur les salaires', () => {
  it('gives the day admitted for the 2502 from the law (Cgian3_369.toleranceDeclarationAnnuelle)', () => {
    expect(RULES['ts-2502'].summary).toMatch(/il est admis qu'elle le soit jusqu'au 31 janvier\./)
  })
})

describe('DAS2 penalties', () => {
  it('cites the 15 € fine for paper filing (CGI art. 1738, 2) and the 50 % fine on sums not declared (CGI art. 1736, I, 1)', () => {
    expect(RULES.das2.summary).toMatch(/1738, 2/)
    expect(RULES.das2.summary).toMatch(/50\s%.*1736, I, 1/)
    expect(RULES.das2.sources.map((s) => s.url)).toEqual(expect.arrayContaining([expect.stringContaining('LEGIARTI000054373979'), expect.stringContaining('LEGIARTI000037312444')]))
  })
})

describe('dates and periods read from @kledg/law', () => {
  it('applies the CA3 rule of the 2027 text from 1 January 2027 (CGI art. 287, NOTA)', () => {
    expect(newCa3RuleOn('2026-12-01')).toBe(false)
    expect(newCa3RuleOn('2027-01-01')).toBe(true)
    expect(newCa3RuleOn('2020-01-01')).toBe(false)
  })

  it('files a period with import VAT on the 24th (CIBS art. A161-30)', () => {
    expect(importVatFilingDay('2026-05-15')).toBe(24)
    expect(importVatFiledOn24th('2026-05-15')).toBe(true)
  })

  it('dates the liasse on the second business day after 1 May, three months after another closing (CGI art. 223, 1)', () => {
    expect(lawLiasseLegalDate('2026-12-31')).toBe('2027-05-04')
    expect(lawLiasseLegalDate('2026-06-30')).toBe('2026-09-30')
    expect(lawLiasseLegalDate('2014-12-31')).toBe('2015-05-05')
  })
})

describe('DSN mensuelle (CSS art. R133-14, R243-6, dsnDeadline)', () => {
  it('the 15th of the next month under 50 employees, moved past a Sunday', () => {
    const dsn = ofRule(run({ dsnMonths: [{ month: '2026-02', headcount: 3, paymentDate: '2026-02-27', computed: true }] }), 'dsn')
    // 15 March 2026 is a Sunday
    expect(dsn).toEqual([expect.objectContaining({ id: 'dsn:2026-02', date: '2026-03-16', legalDate: '2026-03-15', label: 'DSN de février 2026', category: 'paie', form: 'DSN mensuelle', estimated: false })])
    expect(dsn[0].note).toMatch(/exportez la DSN/)
    expect(RULES.dsn.sources.map((s) => s.label).join(' ')).toMatch(/R133-14/)
  })

  it('the 5th from 50 employees when paid in the month, the 15th when paid the next month', () => {
    expect(dates(run({ dsnMonths: [{ month: '2026-01', headcount: 60, paymentDate: null, computed: true }] }), 'dsn')).toEqual(['2026-02-05'])
    expect(dates(run({ dsnMonths: [{ month: '2026-01', headcount: 60, paymentDate: '2026-02-02', computed: true }] }), 'dsn')).toEqual(['2026-02-16'])
  })

  it('an exported DSN stays in the calendar: the export is a step, the filing recorded settles it', () => {
    const [dsn] = ofRule(run({ dsnMonths: [{ month: '2026-02', headcount: 3, paymentDate: '2026-02-27', computed: true, exportedOn: '2026-03-02' }] }), 'dsn')
    expect(dsn).toMatchObject({ id: 'dsn:2026-02', date: '2026-03-16', estimated: false })
    expect(dsn.note).toMatch(/exportée le 02\/03\/2026\. L’export n’est pas le dépôt/)
    expect(dsn.note).toMatch(/marquez-la déposée/)
  })

  it('the other taxes reach the calendar with their rule and category (C3S, 2787, 3916-bis)', () => {
    const out = run({
      otherTaxes: [
        { key: '2026', ruleId: 'c3s', legalDate: '2026-05-15', postpone: true, label: 'C3S 2026', note: '9 600 €' },
        { key: '2026-11', ruleId: 'tsca-2787', legalDate: '2026-12-15', postpone: true, label: 'TSCA', condition: 'Sauf représentant fiscal' },
        { key: '2025-12-31', ruleId: '3916-bis', legalDate: '2026-05-05', label: '3916-bis' },
      ],
    })
    expect(ofRule(out, 'c3s')[0]).toMatchObject({ id: 'c3s:2026', category: 'taxes', date: '2026-05-15' })
    expect(ofRule(out, 'tsca-2787')[0]).toMatchObject({ id: 'tsca-2787:2026-11', category: 'taxes', date: '2026-12-15' })
    expect(ofRule(out, '3916-bis')[0]).toMatchObject({ id: '3916-bis:2025-12-31', category: 'liasse' })
    expect(RULES.c3s.sources.map((s) => s.label).join(' ')).toMatch(/L137-30/)
    expect(RULES.tascom.sources.map((s) => s.label).join(' ')).toMatch(/72-657/)
  })

  it('a month not computed yet is estimated and says to compute it; none without months', () => {
    const [dsn] = ofRule(run({ dsnMonths: [{ month: '2026-05', headcount: 1, paymentDate: null, computed: false }] }), 'dsn')
    expect(dsn).toMatchObject({ date: '2026-06-15', estimated: true })
    expect(dsn.note).toMatch(/Calculez la paie/)
    expect(ofRule(run(), 'dsn')).toEqual([])
  })
})

describe('signalements d’évènement of the DSN (CSS art. R133-14, II)', () => {
  it('shows each signalement still to send on the day lib/payroll took from @kledg/law, with what to do', () => {
    const events = ofRule(
      run({
        dsnEvents: [
          { key: 'stoppage:s1', label: 'Signalement de l’arrêt de Alice Martin', deadline: '2026-03-09', shortDeadline: true },
          { key: 'end:c1', label: 'Signalement de la fin du contrat de Bruno Durand', deadline: '2026-04-15', shortDeadline: false },
        ],
      }),
      'dsn-signalement',
    )
    expect(events).toEqual([
      expect.objectContaining({ id: 'dsn-signalement:stoppage:s1', date: '2026-03-09', legalDate: '2026-03-09', category: 'paie', form: 'Signalement DSN' }),
      expect.objectContaining({ id: 'dsn-signalement:end:c1', date: '2026-04-15' }),
    ])
    expect(events[0].note).toMatch(/Cinq jours ouvrés/)
    expect(events[1].note).toMatch(/DSN mensuelle/)
    expect(ofRule(run(), 'dsn-signalement')).toEqual([])
  })

  it('an exported signalement stays in the calendar: the export is a step, the filing recorded settles it (GAPS 218)', () => {
    const [event] = ofRule(run({ dsnEvents: [{ key: 'stoppage:s2', label: 'Signalement de l’arrêt de Alice Martin', deadline: '2026-03-09', shortDeadline: true, exportedOn: '2026-03-05' }] }), 'dsn-signalement')
    expect(event).toMatchObject({ id: 'dsn-signalement:stoppage:s2', date: '2026-03-09' })
    expect(event.note).toMatch(/exporté le 05\/03\/2026\. L’export n’est pas le dépôt/)
    expect(event.note).toMatch(/marquez-le déposé/)
  })
})

describe('closing of the periods (PCG art. 1031-4, periodClosingDeadline)', () => {
  const open = (lockedThrough: string | null) => [{ fiscalYearId: 'fy-2026', startDate: '2026-01-01', endDate: '2026-12-31', lockedThrough }]

  it('each month of an open year not closed yet, by the end of the next month; the last month closes with the year', () => {
    const closings = ofRule(run({ periodLocks: open(null) }), 'cloture-periode')
    expect(closings).toHaveLength(11)
    expect(closings[0]).toMatchObject({ date: '2026-02-28', label: 'Clôture de la période de janvier 2026', category: 'comptabilite', form: 'Clôture des périodes' })
    // November closes by 31 December; December has none (fiscal year closing)
    expect(closings.at(-1)).toMatchObject({ date: '2026-12-31', label: 'Clôture de la période de novembre 2026' })
    expect(RULES['cloture-periode'].sources[0].label).toContain('1031-4')
  })

  it('the months already closed are not listed; no deadline without the period locks', () => {
    expect(dates(run({ periodLocks: open('2026-09-30') }), 'cloture-periode')).toEqual(['2026-11-30', '2026-12-31'])
    expect(ofRule(run(), 'cloture-periode')).toEqual([])
  })

  it('says how the company closes its periods (automatic closing off by default)', () => {
    expect(ofRule(run({ periodLocks: open(null) }), 'cloture-periode')[0].note).toMatch(/page Exercices/)
    expect(ofRule(run({ periodLocks: open(null), settings: { periodAutoLock: 'monthly', periodAutoLockDelayDays: 10 } }), 'cloture-periode')[0].note).toMatch(/automatiquement 10 jours/)
  })

  it('a fiscal year starting mid-month: its first period runs to the end of that month', () => {
    const closings = ofRule(run({ periodLocks: [{ fiscalYearId: 'fy-x', startDate: '2026-03-15', endDate: '2027-03-14', lockedThrough: null }], to: '2027-12-31' }), 'cloture-periode')
    expect(closings[0]).toMatchObject({ label: 'Clôture de la période de mars 2026', date: '2026-04-30' })
    // February 2027 closes by the end of the last period, 14 March 2027
    expect(closings.at(-1)).toMatchObject({ label: 'Clôture de la période de février 2027', date: '2027-03-14' })
  })
})

describe('figures of the summaries from @kledg/law', () => {
  it('quotes the delays and fines the law functions give (CGI 223, 1668, 1736, 1738, ann. III 369; C. com. L223-26, L232-22, L225-248)', () => {
    expect(RULES['is-solde'].summary).toMatch(/au plus tard le 15 du quatrième mois qui suit la clôture/)
    expect(RULES.liasse.summary).toMatch(/dans les trois mois de la clôture, et le deuxième jour ouvré qui suit le 1er mai.*dernier jour du troisième mois/)
    expect(RULES.approbation.summary).toMatch(/dans les six mois de la clôture, sauf prolongation/)
    expect(RULES['depot-comptes'].summary).toMatch(/dans le mois qui suit l'approbation, ou dans les deux mois en cas de dépôt par voie électronique/)
    expect(RULES['capitaux-propres-decision'].summary).toMatch(/dans les quatre mois qui suivent l'approbation/)
    expect(RULES['capitaux-propres-reduction'].summary).toMatch(/dépasse 1 % du total du bilan.*clôture du deuxième exercice suivant cette échéance/)
    expect(RULES.das2.summary).toMatch(/amende de 15 € par bénéficiaire.*amende de 50 % de leur montant/)
    expect(RULES['ts-2502'].summary).toMatch(/au plus tard le 15 janvier.*dans les soixante jours\u00a0; après le décès de l'employeur, dans les six mois/)
  })

  it('quotes the end of the simplified regime, the CVAE days and the relevés 2501 from their functions (loi 2025-127 art. 38 and 62, CIBS A161-28, CGI 1679 septies, ann. III 369)', () => {
    // simplifiedVatRegimeEnd, vatReturnDueDate (second working day after 1 May 2027) and shiftedExerciceVatReturnDueDate
    expect(RULES['tva-ca12'].summary).toMatch(/pour un autre exercice, dans les trois mois de la clôture\. Le régime simplifié est supprimé au 1er janvier 2027\u00a0: la dernière CA12, celle de 2026, est due le 4 mai 2027\. .*qui comprend le 31 décembre 2026\./)
    // Cgi_1679_septies.acomptesCvae (15 June, 15 September) and Cgi_1586_ter.assujettissement, held up to 2029
    expect(RULES['cvae-acompte'].summary).toMatch(/au plus tard les 15 juin et 15 septembre .*Plus d'acompte à partir de 2030/)
    expect(RULES['cvae-solde'].summary).toMatch(/La dernière 1329-DEF est celle de 2029\./)
    expect(RULES.cvae.summary).toMatch(/supprimée à partir de 2030 .*celle de 2029, déposée en 2030\./)
    // payrollTaxPaymentDueDate: the 15th of the month after the period
    expect(RULES['ts-releve'].summary).toMatch(/dans les quinze premiers jours du mois qui suit, .*au plus tard les 15 avril, 15 juillet et 15 octobre/)
  })
})

describe('working day of May from the ranks of @kledg/law (CIBS art. A161-28; CGI art. 1586 octies, 1679 septies, 1477)', () => {
  it('dates the CA12 of a period ending on 31 December on the working day of the rank CIBS art. A161-28 gives (rangJourOuvreDeMai)', () => {
    const asOf = date('2026-01-01')
    expect(Number(Cibs_a161_28.echeanceDeclarative({ dateAppreciationIn: asOf, regimeIn: Cibs_a161_28.Regime.Simplifie(UNIT), periodeIn: Cibs_a161_28.Periode.AnneeCivile(UNIT), finPeriodeIn: asOf, clotureExerciceIn: asOf, jourA161_29In: integer(15) }).rangJourOuvreDeMai)).toBe(2)
    expect(ca12MayDueDate(2025)).toBe('2026-05-05')
    expect(ca12MayDueDate(2026)).toBe('2027-05-04')
    // Before CIBS art. A161-28 (2025): the same second working day, not held (LAW-MISSING)
    expect(ca12MayDueDate(2022)).toBe('2023-05-03')
  })

  it('writes the ranks of the CA12, 1330-CVAE, 1329-DEF and 1447-M in the summaries', () => {
    const word = (n: number) => ({ 1: 'premier', 2: 'deuxième', 3: 'troisième' })[n]
    const d = date('2026-01-01')
    const ranks = [
      Cgi_1586_octies.declarationValeurAjoutee({ dateAppreciationIn: d }).rangJourOuvre,
      Cgi_1679_septies.acomptesCvae({ dateAppreciationIn: d, cotisationAnneePrecedenteIn: money(0), cotisationDeReferenceIn: money(0) }).rangJourOuvre,
      Cgi_1477.declarationsCfe({ dateAppreciationIn: d }).rangJourOuvre,
    ]
    expect(ranks.map(Number)).toEqual([2, 2, 2])
    expect(RULES['tva-ca12'].summary).toContain(`CA12 due le ${word(2)} jour ouvré qui suit le 1er mai`)
    expect(RULES.cvae.summary).toContain(`déposée le ${word(2)} jour ouvré qui suit le 1er mai`)
    expect(RULES['cvae-solde'].summary).toContain(`1329-DEF au plus tard le ${word(2)} jour ouvré`)
    expect(RULES['cfe-1447m'].summary).toContain(`1447-M-SD est déposée au plus tard le ${word(2)} jour ouvré`)
  })
})

describe('returns filed online and taxes paid by télérèglement (CGI art. 1649 quater B quater, 1681 septies)', () => {
  it('says so on the rules of the IS, the CVAE, the taxe sur les salaires, the 2777 and the VAT while the CGI holds it', () => {
    const on = (id: keyof typeof RULES, asOf: string) => withOnlineObligations(RULES[id], asOf).summary
    expect(on('is-acompte', '2026-12-15')).toMatch(/télérèglement/)
    expect(on('liasse', '2026-12-15')).toMatch(/se dépose par voie électronique/)
    expect(on('ts-2502', '2026-12-15')).toMatch(/se dépose et l’impôt se paie par voie électronique/)
    expect(on('dividendes-2777', '2026-12-15')).toMatch(/se dépose et l’impôt se paie par voie électronique/)
    expect(on('cvae-acompte', '2026-12-15')).toMatch(/télérèglement/)
    expect(on('tva-ca3', '2026-12-15')).toMatch(/se dépose et l’impôt se paie par voie électronique/)
    expect(withOnlineObligations(RULES['is-solde'], '2026-12-15').sources.map((s) => s.url).join(' ')).toMatch(/legifrance/)
    // From 2027 the VAT is in the CIBS, not written in @kledg/law: nothing is said
    expect(on('tva-ca3', '2027-02-01')).toBe(RULES['tva-ca3'].summary)
    // The CFE is paid online by the large companies only, a status Kledg does not hold
    expect(on('cfe', '2026-12-15')).toBe(RULES.cfe.summary)
  })
})

describe('trade with other member states', () => {
  it('lists the états récapitulatifs of a month on the day @kledg/law gives (tenth working day of the next month)', () => {
    const deadlines = run({
      euStatements: [
        { statement: 'goods', month: '2026-03', dueDate: '2026-04-13', customers: 2 },
        { statement: 'services', month: '2026-03', dueDate: '2026-04-13', customers: 1 },
      ],
    })
    expect(byId(deadlines, 'tva-etat-biens:2026-03')).toMatchObject({ date: '2026-04-13', legalDate: '2026-04-13', category: 'tva', form: 'État récapitulatif TVA', label: 'État récapitulatif des livraisons intracommunautaires de mars 2026 (2 clients)' })
    expect(byId(deadlines, 'tva-des:2026-03')).toMatchObject({ date: '2026-04-13', form: 'DES', label: 'Déclaration européenne de services de mars 2026 (1 client)' })
    expect(RULES['tva-etat-biens'].sources.map((s) => s.label)).toEqual(['CGI, art. 289 B', 'CGI, annexe III, art. 96 K'])
    expect(RULES['tva-des'].sources.map((s) => s.label)).toEqual(['CGI, art. 289 B', 'CGI, annexe III, art. 96 N'])
    expect(ofRule(run(), 'tva-etat-biens')).toHaveLength(0)
  })

  it('reads the cessation from a transfer of a universality when none is recorded, on a condition (CGI art. 257 bis, 287, 4)', () => {
    const transferred = run({ businessTransfers: [{ day: '2026-06-30', beneficiaryContinues: true }] })
    const deadline = byId(transferred, 'tva-cessation:2026-06-30')
    // vatCessation: 30 days at the réel normal
    expect(deadline).toMatchObject({ legalDate: '2026-07-30', estimated: true })
    expect(deadline?.condition).toContain('porte sur toute l’activité')
    expect(deadline?.note).toContain('acquéreur continue la société')
    const notContinued = byId(run({ businessTransfers: [{ day: '2026-06-30', beneficiaryContinues: false }] }), 'tva-cessation:2026-06-30')
    // Goods held at the cessation: a deemed supply taxed on their purchase value (Ordonnance_2025_1247_49.taxeDetentionALaCessation), not a VAT reversal
    expect(notContinued?.note).toContain('livraison à soi-même, taxée sur leur prix d’achat (CGI, art. 257, II, 1, 4° et 266)')
    expect(notContinued?.note).not.toContain('reversez')
    // A cessation recorded wins over the transfer
    const recorded = run({ company: { ...SAS, vatActivityEndedOn: '2026-09-15' }, businessTransfers: [{ day: '2026-06-30', beneficiaryContinues: true }] })
    expect(byId(recorded, 'tva-cessation:2026-06-30')).toBeUndefined()
    expect(byId(recorded, 'tva-cessation:2026-09-15')?.condition).toBeUndefined()
    expect(ofRule(run(), 'tva-cessation')).toHaveLength(0)
  })

  it('claims the VAT paid in other member states by 30 September of the next year (CGI art. 289 D), with the minimum of a yearly claim', () => {
    const deadlines = run({ from: '2027-01-01', to: '2027-12-31', foreignVatByYear: [{ year: 2026, vatCents: 300_000_000_000 }, { year: 2025, vatCents: 4_000 }] })
    expect(byId(deadlines, 'tva-remboursement-ue:2026')).toMatchObject({ legalDate: '2027-09-30', category: 'tva' })
    expect(byId(deadlines, 'tva-remboursement-ue:2026')?.condition).toBeUndefined()
    expect(byId(deadlines, 'tva-remboursement-ue:2026')?.note).toContain('3 000 000 000,00 €')
    // 2025: due on 30 September 2026, outside the range
    expect(byId(deadlines, 'tva-remboursement-ue:2025')).toBeUndefined()
    const under = byId(run({ foreignVatByYear: [{ year: 2025, vatCents: 4_000 }] }), 'tva-remboursement-ue:2025')
    expect(under).toMatchObject({ legalDate: '2026-09-30' })
    expect(under?.condition).toContain('50,00')
    expect(RULES['tva-remboursement-ue'].summary).toContain('au plus tard le 30 septembre de l')
  })
})

describe('withholding at source on payments to non-residents: 2494-SD (CGI art. 1671 A)', () => {
  it('gives one deadline per quarter with withholdings, by the 15th of the month after it, and none for a month at or under the threshold', () => {
    const deadlines = run({
      nonResidentWithholdings: [
        { day: '2026-04-10', beneficiaryId: 's1', cents: 250_000 },
        { day: '2026-06-28', beneficiaryId: 's2', cents: 3_000_000_000 },
        // 5 € and 3 € to one supplier in August: 8 € do not exceed the threshold, nothing is due
        { day: '2026-08-03', beneficiaryId: 's1', cents: 500 },
        { day: '2026-08-20', beneficiaryId: 's1', cents: 300 },
        // 5 € in September, with 20 € the same month to that supplier: due
        { day: '2026-09-02', beneficiaryId: 's3', cents: 500 },
        { day: '2026-09-25', beneficiaryId: 's3', cents: 2_000 },
      ],
      to: '2027-01-31',
    })
    const rows = ofRule(deadlines, 'retenue-2494')
    expect(rows.map((d) => d.date)).toEqual(['2026-07-15', '2026-10-15'])
    expect(rows[0].label).toMatch(/deuxième trimestre 2026/)
    expect(rows[0].note).toBe('Montant à verser\u00a0: 30 002 500,00 €.')
    expect(rows[1].note).toBe('Montant à verser\u00a0: 25,00 €.')
    expect(RULES['retenue-2494'].summary).toContain('au plus tard le 15 du mois qui suit le trimestre civil')
    expect(RULES['retenue-2494'].sources.map((s) => s.label)).toEqual(expect.arrayContaining(['CGI, art. 1671 A', 'CGI, art. 182 B', 'CGI, art. 182 A bis']))
  })
})

describe('one-stop shop returns (CGI art. 298 sexdecies G; CGI ann. IV art. 41 nonies)', () => {
  it('lists each quarter from the first OSS sale on the last day of the next month, a nil return included', () => {
    const deadlines = run({ from: '2026-01-01', to: '2027-12-31', ossQuarters: [{ quarter: '2026-T3', vatCents: 300_000_000_000 }, { quarter: '2026-T4', vatCents: 0 }] })
    expect(byId(deadlines, 'tva-oss:2026-T3')).toMatchObject({ date: '2026-10-31', legalDate: '2026-10-31', category: 'tva', form: 'Déclaration OSS', label: 'Déclaration OSS (guichet unique) du 3e trimestre 2026' })
    expect(byId(deadlines, 'tva-oss:2026-T3')?.note).toContain('3 000 000 000,00')
    expect(byId(deadlines, 'tva-oss:2026-T4')).toMatchObject({ date: '2027-01-31', label: 'Déclaration OSS (guichet unique) du 4e trimestre 2026' })
    expect(byId(deadlines, 'tva-oss:2026-T4')?.note).toContain('déclaration néant')
    expect(RULES['tva-oss'].sources.map((s) => s.label)).toEqual(['CGI, art. 298 sexdecies G', 'CGI, annexe IV, art. 41 nonies', 'CGI, art. 298 sexdecies G, VIII'])
    expect(ofRule(run(), 'tva-oss')).toHaveLength(0)
  })
})

describe('yearly regularisation of the deduction coefficient (CGI ann. II art. 206, V, 2)', () => {
  it('is due by the day deductionCoefficient gives, for a company that deducts at a coefficient only', () => {
    const partial = run({ from: '2026-01-01', to: '2027-12-31', company: { ...SAS, partialVatDeduction: true } })
    expect(byId(partial, 'tva-coefficient:2026')).toMatchObject({ date: '2027-04-24', legalDate: '2027-04-24', category: 'tva', label: 'Coefficients de déduction définitifs 2026 et régularisation de la TVA déduite' })
    expect(byId(partial, 'tva-coefficient:2025')).toMatchObject({ date: '2026-04-24' })
    expect(RULES['tva-coefficient'].summary).toContain('au plus tard le 24 avril')
    expect(RULES['tva-coefficient'].sources.map((s) => s.label)).toEqual(['CGI, ann. II, art. 206'])
    expect(ofRule(run({ from: '2026-01-01', to: '2027-12-31' }), 'tva-coefficient')).toHaveLength(0)
  })
})

describe('No deadline before the company existed (gap 207, existenceStartOf)', () => {
  const everything = { das2: true, cvae: true, cvaeAcomptes: true, cvaeDue: true, cfeChanges: true }
  const periodEndOf = (d: Deadline): string | null => {
    const month = /^tva-ca3:(\d{4})-(\d{2})$/.exec(d.id)
    if (month) return new Date(Date.UTC(Number(month[1]), Number(month[2]), 0)).toISOString().slice(0, 10)
    const year = /^(das2|cvae|cvae-solde|cfe|cfe-acompte|tva-ca12):(\d{4})$/.exec(d.id)
    return year ? `${year[2]}-12-31` : null
  }

  it('starts on the creation day, else on the first fiscal year in Kledg', () => {
    expect(existenceStartOf({ company: { foundationDate: '2026-07-01' }, fiscalYears: [{ startDate: '2026-07-01' }] })).toBe('2026-07-01')
    expect(existenceStartOf({ company: { foundationDate: '2020-01-06' }, fiscalYears: [{ startDate: '2026-01-01' }] })).toBe('2020-01-06')
    expect(existenceStartOf({ company: { foundationDate: null }, fiscalYears: [{ startDate: '2027-01-01' }, { startDate: '2026-07-01' }] })).toBe('2026-07-01')
    expect(existenceStartOf({ company: { foundationDate: null }, fiscalYears: [] })).toBeNull()
  })

  it.each([
    ['founded on 1 July 2026', '2026-07-01'],
    ['with no creation day and a first fiscal year from 1 July 2026', null],
  ])('gives a company %s no deadline for a period before, whatever range is asked', (_, foundationDate) => {
    const company: DeadlineCompany = { ...SAS, foundationDate }
    const out = run({ company, fiscalYears: [fy('2026-07-01', '2027-06-30')], from: '2024-01-01', to: '2027-12-31', settings: everything })
    expect(out.length).toBeGreaterThan(0)
    expect(out.filter((d) => d.date < '2026-07-01')).toEqual([])
    expect(out.filter((d) => (periodEndOf(d) ?? '9999') < '2026-07-01').map((d) => d.id)).toEqual([])
    // The CA3 of June 2026, due in July, is of a month before the company: the first one is July's
    expect(byId(out, 'tva-ca3:2026-06')).toBeUndefined()
    expect(ofRule(out, 'tva-ca3')[0]?.id).toBe('tva-ca3:2026-07')
    expect(byId(out, 'das2:2025')).toBeUndefined()
    expect(byId(out, 'cfe:2025')).toBeUndefined()
  })

  it('keeps the CA3 of the month the company was founded in', () => {
    const out = run({ company: { ...SAS, foundationDate: '2026-07-15' }, fiscalYears: [fy('2026-07-15', '2027-06-30')], from: '2026-01-01', to: '2026-12-31' })
    expect(ofRule(out, 'tva-ca3').map((d) => d.id)).toEqual(['tva-ca3:2026-07', 'tva-ca3:2026-08', 'tva-ca3:2026-09', 'tva-ca3:2026-10', 'tva-ca3:2026-11'])
  })

  it("still gives an older company the previous year's returns when its first fiscal year in Kledg is this one", () => {
    const normal = run({ company: SAS, fiscalYears: [fy('2026-01-01', '2026-12-31')], from: '2026-01-01', to: '2026-12-31', settings: everything })
    expect(byId(normal, 'tva-ca3:2025-12')?.date).toBe('2026-01-19')
    expect(byId(normal, 'cvae:2025')).toBeDefined()
    expect(byId(normal, 'cfe-1447m:2026')).toBeDefined()
    const simplified = run({ company: { ...SAS, vatRegime: 'simplified' }, fiscalYears: [fy('2026-01-01', '2026-12-31')], from: '2026-01-01', to: '2026-12-31' })
    expect(byId(simplified, 'tva-ca12:2025')).toBeDefined()
  })
})
