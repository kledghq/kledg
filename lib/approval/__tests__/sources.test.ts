/**
 * Citations of the approval pack and of the legal deadlines
 * (lib/approval/sources.ts, lib/deadlines/rules.ts): every article opens a
 * dated version on Légifrance (a LEGIARTI id, not the home page of its
 * code), and the id is the one of the version in force that the Catala
 * rules of @kledg/law return (kledghq/law, DILA LEGI base).
 */

import { describe, expect, it } from 'vitest'
import {
  accountsApprovalDeadline,
  accountsConfidentiality,
  accountsFiling,
  civilCompanyDecision,
  civilCompanyWrittenConsultation,
  control,
  managementReport,
  distributionLimit,
  equityBelowHalfCapital,
  legalReserve,
  priorDividendsRecall,
  sarlOrdinaryVote,
  sarlStatutesAmendment,
  sarlWrittenConsultationAllowed,
  saOrdinaryMeetingVote,
  stakeTaken,
  type Dated,
} from '@kledg/law'
import * as CcomD123200 from '@kledg/law/Ccom_d123_200'
import * as CcomL12316 from '@kledg/law/Ccom_l123_16'
import * as CcomL123161 from '@kledg/law/Ccom_l123_16_1'
import { textInForce, type Versioned } from '@kledg/law/valeurs'
import { RULES } from '@/lib/deadlines/rules'
import { buildApprovalPack } from '../pack'
import { ApprovalDetailsSchema } from '../schemas'
import { DATED_VERSIONS, SOURCES, sourceOn, sourcesOn, type DatedSourceKey, type SourceKey } from '../sources'
import { COMPLETE, contextFor } from './fixtures'

/** Day the citations were checked: each cites the version in force then. */
const asOf = '2026-12-13'

const idOf = (url: string) => /LEGIARTI\d{12}/.exec(url)?.[0]
function lawIds(result: Dated<unknown>): string[] {
  if (!result.applicable) throw new Error('no rule')
  return result.sources.map((s) => idOf(s.url)).filter((id): id is string => Boolean(id))
}

describe('citations of company law (GAPS 58)', () => {
  it('cites a dated version of every article, never the home page of a code', () => {
    const outsideCodes: SourceKey[] = ['D78_704', 'GUICHET_UNIQUE']
    for (const [key, source] of Object.entries(SOURCES)) {
      if (outsideCodes.includes(key as SourceKey)) continue
      expect(source.url, key).toMatch(/^https:\/\/www\.legifrance\.gouv\.fr\/codes\/article_lc\/LEGIARTI\d{12}$/)
    }
    for (const id of ['approbation', 'depot-comptes', 'capitaux-propres-decision', 'capitaux-propres-reconstitution', 'capitaux-propres-reduction'] as const) {
      for (const source of RULES[id].sources) expect(source.url, `${id} ${source.label}`).toMatch(/LEGIARTI\d{12}$/)
    }
  })

  it('cites the versions in force that the Catala rules of @kledg/law return', () => {
    const cases: Array<[SourceKey[], Dated<unknown>]> = [
      [['L223_26'], accountsApprovalDeadline({ form: 'SARL', closing: asOf })],
      [['L223_31'], accountsApprovalDeadline({ form: 'EURL', closing: asOf })],
      [['L225_100'], accountsApprovalDeadline({ form: 'SA', closing: asOf })],
      [['L227_9'], accountsApprovalDeadline({ form: 'SASU', closing: asOf })],
      [['L223_27'], sarlWrittenConsultationAllowed({ asOf, statutesAllowIt: true, accountsApproval: true })],
      [['L223_29'], sarlOrdinaryVote({ asOf, totalParts: 10, votesFor: 6, votesAgainst: 0 })],
      [['L223_30'], sarlStatutesAmendment({ asOf, decision: 'other', formedOn: '2010-01-01', totalParts: 10, presentParts: 10, votesFor: 10 })],
      [['L225_98'], saOrdinaryMeetingVote({ asOf, votingShares: 10, presentShares: 10, votesFor: 6, votesAgainst: 1 })],
      [['CIV_1852'], civilCompanyDecision({ asOf, statutesSetRule: false, totalAssociates: 2, associatesFor: 2 })],
      [['CIV_1853'], civilCompanyWrittenConsultation({ asOf, statutesProvideIt: true })],
      [['L223_42', 'R223_37'], equityBelowHalfCapital({ asOf, form: 'SARL', equityCents: 0, shareCapitalCents: 100, lossesNotedYearEnd: '2026-12-31' })],
      [['L225_248', 'R225_166_1'], equityBelowHalfCapital({ asOf, form: 'SA', equityCents: 0, shareCapitalCents: 100, lossesNotedYearEnd: '2026-12-31' })],
      [['L223_42_2003'], equityBelowHalfCapital({ asOf: '2023-03-10', form: 'SARL', equityCents: 0, shareCapitalCents: 100, lossesNotedYearEnd: '2023-12-31' })],
      [['L225_248_2000'], equityBelowHalfCapital({ asOf: '2023-03-10', form: 'SA', equityCents: 0, shareCapitalCents: 100, lossesNotedYearEnd: '2023-12-31' })],
      [['L232_10'], legalReserve({ asOf, subject: true, profitCents: 100, priorLossesCents: 0, legalReserveCents: 0, shareCapitalCents: 1000 })],
      [['L232_11'], distributionLimit({ asOf, equityCents: 1, shareCapitalCents: 1, nonDistributableReservesCents: 0, distributionCents: 0 })],
      [['L232_22'], accountsFiling({ asOf, form: 'SARL', online: true })],
      [['L232_23'], accountsFiling({ asOf, form: 'SA', online: true })],
      [['L232_25'], accountsConfidentiality({ asOf, category: 'micro', excludedEntity: false, holdsSecurities: false, groupMember: false })],
      [['L233_6'], stakeTaken({ asOf, openingBasisPoints: 0, closingBasisPoints: 600, seatInFrance: true })],
      [['L233_16'], control({ asOf, votingRightsBasisPoints: 6000, largestOtherHolderBasisPoints: 100, heldTwoSuccessiveYears: true })],
      [['CGI_243_BIS'], priorDividendsRecall({ asOf, distributedCents: 100, eligibleCents: 40 })],
    ]
    for (const [keys, result] of cases) {
      expect(keys.map((k) => idOf(SOURCES[k].url)), keys.join(', ')).toEqual(lawIds(result))
    }
    // The size categories: the versions of the modules of L123-16, L123-16-1 and D123-200 in force on the day
    const inForceIds = (day: string, modules: Versioned<string>[]) => modules.map((m) => idOf(textInForce(m, day)?.text?.url ?? ''))
    expect(['L123_16', 'L123_16_1'].map((k) => idOf(SOURCES[k as SourceKey].url))).toEqual(inForceIds(asOf, [CcomL12316, CcomL123161]))
    expect([idOf(SOURCES.D123_200_2020.url)]).toEqual(inForceIds('2023-12-31', [CcomD123200]))
    // D123-200 in force since 2024 (LEGIARTI000049216681): the version Ccom2024 of the module carries the link of the 2020 version
    expect(textInForce(CcomD123200, asOf)?.version).toBe('Ccom2024')
  })

  it('cites the same versions in the deadline calendar', () => {
    const ids = (rule: keyof typeof RULES) => RULES[rule].sources.map((s) => idOf(s.url))
    for (const form of ['SARL', 'EURL', 'SA', 'SASU', 'SNC'] as const) {
      expect(ids('approbation'), form).toEqual(expect.arrayContaining(lawIds(accountsApprovalDeadline({ form, closing: asOf }))))
    }
    for (const form of ['SARL', 'SA', 'SNC'] as const) {
      expect(ids('depot-comptes'), form).toEqual(expect.arrayContaining(lawIds(accountsFiling({ asOf, form, online: true }))))
    }
    for (const form of ['SARL', 'SA'] as const) {
      const law = lawIds(equityBelowHalfCapital({ asOf, form, equityCents: 0, shareCapitalCents: 100, lossesNotedYearEnd: '2026-12-31' }))
      expect(ids('capitaux-propres-reduction'), form).toEqual(expect.arrayContaining(law))
      expect(ids('capitaux-propres-decision'), form).toContain(law[0])
      expect(ids('capitaux-propres-reconstitution'), form).toContain(law[0])
    }
  })

  it('cites the version in force on the day read for the articles whose versions differ for the rule applied (GAPS 58)', () => {
    const report = { category: 'medium' as const, excludedEntity: false, holdsSecurities: false }
    const confidentiality = { category: 'micro' as const, excludedEntity: false, holdsSecurities: false, groupMember: false }
    // Each version held by @kledg/law, on its first day and on the eve of the next one
    const law: Record<DatedSourceKey, (day: string) => Dated<unknown>> = {
      L223_27: (day) => sarlWrittenConsultationAllowed({ asOf: day, statutesAllowIt: true, accountsApproval: true }),
      L225_98: (day) => saOrdinaryMeetingVote({ asOf: day, votingShares: 10, presentShares: 10, votesFor: 6, votesAgainst: 1 }),
      L232_1: (day) => managementReport({ asOf: day, ...report }),
      L232_25: (day) => accountsConfidentiality({ asOf: day, ...confidentiality }),
    }
    const eve = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
    for (const key of Object.keys(DATED_VERSIONS) as DatedSourceKey[]) {
      const versions = DATED_VERSIONS[key].versions
      versions.forEach((version, index) => {
        const days = [version.from, ...(versions[index + 1] ? [eve(versions[index + 1].from)] : ['2031-06-30'])]
        for (const day of days) {
          expect(sourceOn(key, day), `${key} ${day}`).toBe(version.source)
          expect(lawIds(law[key](day)), `${key} ${day}`).toContain(idOf(version.source.url))
        }
      })
      // The current entry of SOURCES is the version in force on the day the citations were checked
      expect(sourceOn(key, asOf)).toBe(SOURCES[key])
      // A day before the first version held cites that first version
      expect(sourceOn(key, '1990-01-01')).toBe(versions[0].source)
    }
  })

  it('leaves the other articles on their current version, and reads each dated article on its own day', () => {
    const days = { decision: '2019-07-20', report: '2025-02-01', filing: '2019-05-23' }
    const cited = sourcesOn([SOURCES.L223_26, SOURCES.L223_27, SOURCES.L225_98, SOURCES.L232_1, SOURCES.L232_25, SOURCES.L227_9], days)
    expect(cited.map((s) => idOf(s.url))).toEqual([
      'LEGIARTI000048535091',
      'LEGIARTI000034584094',
      'LEGIARTI000020148456',
      'LEGIARTI000048535240',
      'LEGIARTI000031013036',
      'LEGIARTI000051322706',
    ])
    expect(cited[1].label).toBe('C. com., art. L223-27 (version du 6 mai 2017)')
  })

  it('cites in the pack the versions of the decision day, of the report day and of the filing day', () => {
    const idsOf = (sources: Array<{ url: string }>) => sources.map((s) => idOf(s.url))
    // SARL deciding on 30 June 2024: L223-27 as in force before 14 September 2024
    const sarl = buildApprovalPack(
      contextFor('SARL', { today: '2024-07-01', fiscalYear: { id: 'fy23', year: 2023, startDate: '2023-01-01', endDate: '2023-12-31', isClosed: true } }),
      ApprovalDetailsSchema.parse({ ...COMPLETE, meeting: { ...COMPLETE.meeting, date: '2024-06-30', convocationDate: '2024-06-10' }, size: { category: 'medium', employees: 60 } }),
    )
    expect(idsOf(sarl.deadlines.sources)).toContain('LEGIARTI000038799336')
    expect(idsOf(sarl.documents.find((d) => d.id === 'decision')!.sources)).toContain('LEGIARTI000038799336')
    // Its report, drawn up on 10 June 2024, cites L232-1 as in force until 31 December 2024
    expect(idsOf(sarl.managementReport.sources)).toContain('LEGIARTI000037313425')
    // The same company deciding today cites the current versions
    const now = buildApprovalPack(contextFor('SARL'), ApprovalDetailsSchema.parse({ ...COMPLETE, size: { category: 'medium', employees: 60 } }))
    expect(idsOf(now.deadlines.sources)).toContain('LEGIARTI000049720548')
    expect(idsOf(now.managementReport.sources)).toContain('LEGIARTI000051559593')
    // A report drawn up from 1 January 2027 cites the version that adds the mécénat item
    const later = buildApprovalPack(
      contextFor('SA', { today: '2027-03-01', fiscalYear: { id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: true } }),
      ApprovalDetailsSchema.parse({ ...COMPLETE, meeting: { ...COMPLETE.meeting, date: '2027-06-15', convocationDate: '2027-05-20' }, size: { category: 'medium', employees: 60 } }),
    )
    expect(idsOf(later.managementReport.sources)).toContain('LEGIARTI000054140365')
    expect(idsOf(later.deadlines.sources)).toContain('LEGIARTI000042339455')
    // A simplified publication did not exist for accounts filed before 24 May 2019
    const old = buildApprovalPack(
      contextFor('SAS', { today: '2019-05-20', fiscalYear: { id: 'fy18', year: 2018, startDate: '2018-01-01', endDate: '2018-12-31', isClosed: true } }),
      ApprovalDetailsSchema.parse({ ...COMPLETE, meeting: { ...COMPLETE.meeting, date: '2019-05-02', convocationDate: '2019-04-10' }, approvedOn: '2019-05-02', filedOn: '2019-05-20', size: { category: 'medium', employees: 60 }, groupMember: false, confidentiality: 'simplified' }),
    )
    const simplified = old.confidentiality.choices.find((c) => c.value === 'simplified')!
    expect(simplified.available).toBe(false)
    expect(simplified.reason).toMatch(/L. 232-25 du Code de commerce en vigueur le 20 mai 2019 n’ouvre pas cette option/)
    expect(idsOf(old.documents.find((d) => d.id === 'confidentiality')!.sources)).toContain('LEGIARTI000031013036')
  })
})
