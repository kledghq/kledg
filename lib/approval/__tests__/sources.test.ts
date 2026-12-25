/**
 * Citations of the approval pack and of the legal deadlines
 * (lib/approval/sources.ts, lib/deadlines/rules.ts): every article opens a
 * dated version on Légifrance (a LEGIARTI id, not the home page of its
 * code), and the id is the one of the version in force in the compiled
 * modules of @kledg/law (their `versions`, kledghq/law, DILA LEGI base).
 */

import { describe, expect, it } from 'vitest'
import { priorDividendsRecall, type Dated } from '@kledg/law'
import * as CcomD123200 from '@kledg/law/Ccom_d123_200'
import * as CcomL12316 from '@kledg/law/Ccom_l123_16'
import * as CcomL123161 from '@kledg/law/Ccom_l123_16_1'
import { textInForce, type Versioned } from '@kledg/law/valeurs'
import * as Ccom_l223_26 from '@kledg/law/Ccom_l223_26'
import * as Ccom_l223_27 from '@kledg/law/Ccom_l223_27'
import * as Ccom_l223_29 from '@kledg/law/Ccom_l223_29'
import * as Ccom_l223_30 from '@kledg/law/Ccom_l223_30'
import * as Ccom_l223_31 from '@kledg/law/Ccom_l223_31'
import * as Ccom_l223_42 from '@kledg/law/Ccom_l223_42'
import * as Ccom_l221_7 from '@kledg/law/Ccom_l221_7'
import * as Ccom_l225_98 from '@kledg/law/Ccom_l225_98'
import * as Ccom_l225_100 from '@kledg/law/Ccom_l225_100'
import * as Ccom_l225_248 from '@kledg/law/Ccom_l225_248'
import * as Ccom_l227_9 from '@kledg/law/Ccom_l227_9'
import * as Ccom_l232_1 from '@kledg/law/Ccom_l232_1'
import * as Ccom_l232_10 from '@kledg/law/Ccom_l232_10'
import * as Ccom_l232_11 from '@kledg/law/Ccom_l232_11'
import * as Ccom_l232_21 from '@kledg/law/Ccom_l232_21'
import * as Ccom_l232_22 from '@kledg/law/Ccom_l232_22'
import * as Ccom_l232_23 from '@kledg/law/Ccom_l232_23'
import * as Ccom_l232_25 from '@kledg/law/Ccom_l232_25'
import * as Ccom_l233_6 from '@kledg/law/Ccom_l233_6'
import * as Ccom_l233_16 from '@kledg/law/Ccom_l233_16'
import * as Civil_1852 from '@kledg/law/Civil_1852'
import * as Civil_1853 from '@kledg/law/Civil_1853'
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
/** The LEGIARTI ids of the versions the modules apply on `day` (their `versions`). */
function moduleIds(day: string, ...modules: Versioned<string>[]): string[] {
  return modules.map((m) => {
    const t = textInForce(m, day)
    if (!t?.text) throw new Error('no version')
    return t.text.source
  })
}
/** The modules of the approval deadline by form (approval-deadline.ts) and of the filing (lib/deadlines/engine.ts). */
const APPROVAL_MODULE = { SNC: Ccom_l221_7, SARL: Ccom_l223_26, EURL: Ccom_l223_31, SA: Ccom_l225_100, SASU: Ccom_l227_9 } as const
const FILING_MODULE = { SNC: Ccom_l232_21, SARL: Ccom_l232_22, SA: Ccom_l232_23 } as const
const EQUITY_MODULE = { SARL: Ccom_l223_42, SA: Ccom_l225_248 } as const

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
    // The 2023 wordings of L223-42 and L225-248 send to R223-37 and R225-166-1, which no module holds: the articles themselves are compared
    const cases: Array<[SourceKey[], string[]]> = [
      [['L223_26'], moduleIds(asOf, Ccom_l223_26)],
      [['L223_31'], moduleIds(asOf, Ccom_l223_31)],
      [['L225_100'], moduleIds(asOf, Ccom_l225_100)],
      [['L227_9'], moduleIds(asOf, Ccom_l227_9)],
      [['L223_27'], moduleIds(asOf, Ccom_l223_27)],
      [['L223_29'], moduleIds(asOf, Ccom_l223_29)],
      [['L223_30'], moduleIds(asOf, Ccom_l223_30)],
      [['L225_98'], moduleIds(asOf, Ccom_l225_98)],
      [['CIV_1852'], moduleIds(asOf, Civil_1852)],
      [['CIV_1853'], moduleIds(asOf, Civil_1853)],
      [['L223_42'], moduleIds(asOf, Ccom_l223_42)],
      [['L225_248'], moduleIds(asOf, Ccom_l225_248)],
      [['L223_42_2003'], moduleIds('2023-03-10', Ccom_l223_42)],
      [['L225_248_2000'], moduleIds('2023-03-10', Ccom_l225_248)],
      [['L232_10'], moduleIds(asOf, Ccom_l232_10)],
      [['L232_11'], moduleIds(asOf, Ccom_l232_11)],
      [['L232_22'], moduleIds(asOf, Ccom_l232_22)],
      [['L232_23'], moduleIds(asOf, Ccom_l232_23)],
      [['L232_25'], moduleIds(asOf, Ccom_l232_25)],
      [['L233_6'], moduleIds(asOf, Ccom_l233_6)],
      [['L233_16'], moduleIds(asOf, Ccom_l233_16)],
      [['CGI_243_BIS'], lawIds(priorDividendsRecall({ asOf, distributedCents: 100, eligibleCents: 40 }))],
    ]
    for (const [keys, ids] of cases) {
      expect(keys.map((k) => idOf(SOURCES[k].url)), keys.join(', ')).toEqual(ids)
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
      expect(ids('approbation'), form).toEqual(expect.arrayContaining(moduleIds(asOf, APPROVAL_MODULE[form])))
    }
    for (const form of ['SARL', 'SA', 'SNC'] as const) {
      expect(ids('depot-comptes'), form).toEqual(expect.arrayContaining(moduleIds(asOf, FILING_MODULE[form])))
    }
    for (const form of ['SARL', 'SA'] as const) {
      const law = moduleIds(asOf, EQUITY_MODULE[form])
      expect(ids('capitaux-propres-reduction'), form).toEqual(expect.arrayContaining(law))
      expect(ids('capitaux-propres-decision'), form).toContain(law[0])
      expect(ids('capitaux-propres-reconstitution'), form).toContain(law[0])
    }
  })

  it('cites the version in force on the day read for the articles whose versions differ for the rule applied (GAPS 58)', () => {
    // Each version held by @kledg/law, on its first day and on the eve of the next one
    const law: Record<DatedSourceKey, Versioned<string>> = { L223_27: Ccom_l223_27, L225_98: Ccom_l225_98, L232_1: Ccom_l232_1, L232_25: Ccom_l232_25 }
    const eve = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
    for (const key of Object.keys(DATED_VERSIONS) as DatedSourceKey[]) {
      const versions = DATED_VERSIONS[key].versions
      versions.forEach((version, index) => {
        const days = [version.from, ...(versions[index + 1] ? [eve(versions[index + 1].from)] : ['2031-06-30'])]
        for (const day of days) {
          expect(sourceOn(key, day), `${key} ${day}`).toBe(version.source)
          expect(moduleIds(day, law[key]), `${key} ${day}`).toContain(idOf(version.source.url))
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
