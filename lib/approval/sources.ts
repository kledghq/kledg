/**
 * Official texts the approval pack relies on (docs/approbation-des-comptes.md).
 * Pure data: shown next to each rule in the UI and in the generated
 * documents' notes.
 *
 * An article @kledg/law holds is cited through its module (its `versions`):
 * every entry of SOURCES cites the version in force today, and the rules
 * that read an earlier version for an earlier day cite it: equity below
 * half the capital (L223-42 and L225-248 before 11 March 2023), size
 * thresholds (D123-200 for fiscal years opened before 2024), and the four
 * articles of DATED_VERSIONS, whose versions differ for the rule Kledg
 * applies (sourceOn): L223-27 (written consultation on the accounts, from
 * 14 September 2024) and L225-98 (majority of the votes cast, from
 * 21 July 2019) on the day of the decision, L232-1 (items of the report
 * from 2025, exemption of micro companies, mécénat from 2027) on the day
 * the report is drawn up, L232-25 (simplified publication of medium
 * companies, from 24 May 2019) on the day of the filing. The articles the
 * package does not hold link through lib/law/unheld-texts.ts.
 *
 * The other articles with several versions held by @kledg/law keep their
 * current version whatever the day, their versions saying the same for the
 * rule Kledg applies (compared on 13 December 2026): L223-26, L225-100,
 * L232-22 and L232-23 (sustainability report and listed companies only),
 * L223-29, L223-30 and L227-9 (the sentence on nullity moved to the Code
 * civil), L232-10 (same levy, nullity reworded), C. civ. 1853 (electronic
 * consultation added).
 */

import * as Ccom_d123_200 from '@kledg/law/Ccom_d123_200'
import * as Ccom_l123_16 from '@kledg/law/Ccom_l123_16'
import * as Ccom_l123_16_1 from '@kledg/law/Ccom_l123_16_1'
import * as Ccom_l123_5_1 from '@kledg/law/Ccom_l123_5_1'
import * as Ccom_l223_26 from '@kledg/law/Ccom_l223_26'
import * as Ccom_l223_27 from '@kledg/law/Ccom_l223_27'
import * as Ccom_l223_29 from '@kledg/law/Ccom_l223_29'
import * as Ccom_l223_30 from '@kledg/law/Ccom_l223_30'
import * as Ccom_l223_31 from '@kledg/law/Ccom_l223_31'
import * as Ccom_l223_42 from '@kledg/law/Ccom_l223_42'
import * as Ccom_l225_100 from '@kledg/law/Ccom_l225_100'
import * as Ccom_l225_248 from '@kledg/law/Ccom_l225_248'
import * as Ccom_l225_37 from '@kledg/law/Ccom_l225_37'
import * as Ccom_l225_96 from '@kledg/law/Ccom_l225_96'
import * as Ccom_l225_98 from '@kledg/law/Ccom_l225_98'
import * as Ccom_l227_1 from '@kledg/law/Ccom_l227_1'
import * as Ccom_l227_10 from '@kledg/law/Ccom_l227_10'
import * as Ccom_l227_9 from '@kledg/law/Ccom_l227_9'
import * as Ccom_l232_1 from '@kledg/law/Ccom_l232_1'
import * as Ccom_l232_10 from '@kledg/law/Ccom_l232_10'
import * as Ccom_l232_11 from '@kledg/law/Ccom_l232_11'
import * as Ccom_l232_22 from '@kledg/law/Ccom_l232_22'
import * as Ccom_l232_23 from '@kledg/law/Ccom_l232_23'
import * as Ccom_l232_25 from '@kledg/law/Ccom_l232_25'
import * as Ccom_l233_16 from '@kledg/law/Ccom_l233_16'
import * as Ccom_l233_6 from '@kledg/law/Ccom_l233_6'
import * as Ccom_r221_3 from '@kledg/law/Ccom_r221_3'
import * as Ccom_r223_18 from '@kledg/law/Ccom_r223_18'
import * as Ccom_r223_20 from '@kledg/law/Ccom_r223_20'
import * as Ccom_r223_24 from '@kledg/law/Ccom_r223_24'
import * as Ccom_r223_26 from '@kledg/law/Ccom_r223_26'
import * as Ccom_r225_106 from '@kledg/law/Ccom_r225_106'
import * as Ccom_r225_69 from '@kledg/law/Ccom_r225_69'
import * as Ccom_r225_95 from '@kledg/law/Ccom_r225_95'
import * as Ccom_r247_3 from '@kledg/law/Ccom_r247_3'
import * as Cgi_223_quater from '@kledg/law/Cgi_223_quater'
import * as Cgi_243_bis from '@kledg/law/Cgi_243_bis'
import * as Civil_1852 from '@kledg/law/Civil_1852'
import * as Civil_1853 from '@kledg/law/Civil_1853'
import * as Civil_1856 from '@kledg/law/Civil_1856'
import type { Versioned } from '@kledg/law/valeurs'
import { nearestTextSource } from '@/lib/law/text-source'
import { LEGIFRANCE } from '@/lib/law/unheld-texts'

export interface LegalSource {
  /** "C. com., art. L223-26" */
  label: string
  url: string
}

/** Day the entries of SOURCES are read: each cites the version in force today (nearestTextSource). */
const TODAY = new Date().toISOString().slice(0, 10)

const com = (article: string, module: Versioned<string>): LegalSource => nearestTextSource(`C. com., art. ${article}`, module, TODAY)
const comUnheld = (article: string, url: string): LegalSource => ({ label: `C. com., art. ${article}`, url })
/** A version of an article other than today's, cited when the day read falls under it: the version of `module` in force on `from`. */
const versioned = (article: string, version: string, module: Versioned<string>, from: string): LegalSource => nearestTextSource(`C. com., art. ${article} (${version})`, module, from)
/** The version of an article in force on `from`, under its plain label (a version of DATED_VERSIONS that is or was today's). */
const dated = (article: string, module: Versioned<string>, from: string): LegalSource => nearestTextSource(`C. com., art. ${article}`, module, from)
const civ = (article: string, module: Versioned<string>): LegalSource => nearestTextSource(`C. civ., art. ${article}`, module, TODAY)

export const SOURCES = {
  // Approval within six months, documents, assemblies
  L223_26: com('L223-26', Ccom_l223_26),
  L223_27: com('L223-27', Ccom_l223_27),
  L223_29: com('L223-29', Ccom_l223_29),
  L223_31: com('L223-31', Ccom_l223_31),
  L223_19: comUnheld('L223-19', LEGIFRANCE.ccomL223_19),
  L223_22: comUnheld('L223-22', LEGIFRANCE.ccomL223_22),
  L225_38: comUnheld('L225-38 à L225-40', LEGIFRANCE.ccomL225_38),
  L225_98: com('L225-98', Ccom_l225_98),
  L225_100: com('L225-100', Ccom_l225_100),
  L225_253: comUnheld('L225-253', LEGIFRANCE.ccomL225_253),
  L225_37: com('L225-37', Ccom_l225_37),
  // Equity below half the share capital
  L223_30: com('L223-30', Ccom_l223_30),
  L223_42: com('L223-42', Ccom_l223_42),
  /** In force from 2003-08-05 to 2023-03-10: approvals before the capital reduction duty of loi n° 2023-171. */
  L223_42_2003: versioned('L223-42', 'version du 5 août 2003', Ccom_l223_42, '2003-08-05'),
  R223_37: comUnheld('R223-37', LEGIFRANCE.ccomR223_37),
  L225_96: com('L225-96', Ccom_l225_96),
  L225_248: com('L225-248', Ccom_l225_248),
  /** In force from 2000-09-21 to 2023-03-10. */
  L225_248_2000: versioned('L225-248', 'version du 21 septembre 2000', Ccom_l225_248, '2000-09-21'),
  R225_166_1: comUnheld('R225-166-1', LEGIFRANCE.ccomR225_166_1),
  L227_1: com('L227-1', Ccom_l227_1),
  L227_9: com('L227-9', Ccom_l227_9),
  L227_10: com('L227-10', Ccom_l227_10),
  R223_18: com('R223-18', Ccom_r223_18),
  R223_20: com('R223-20', Ccom_r223_20),
  R223_24: com('R223-24', Ccom_r223_24),
  R223_26: com('R223-26', Ccom_r223_26),
  R221_3: com('R221-3', Ccom_r221_3),
  R225_69: com('R225-69', Ccom_r225_69),
  R225_95: com('R225-95', Ccom_r225_95),
  R225_100: comUnheld('R225-100', LEGIFRANCE.ccomR225_100),
  R225_106: com('R225-106', Ccom_r225_106),
  // Accounts, management report, size categories
  L232_1: com('L232-1', Ccom_l232_1),
  L233_6: com('L233-6', Ccom_l233_6),
  L232_10: com('L232-10', Ccom_l232_10),
  L232_11: com('L232-11', Ccom_l232_11),
  L123_16: com('L123-16', Ccom_l123_16),
  L123_16_1: com('L123-16-1', Ccom_l123_16_1),
  L123_16_2: comUnheld('L123-16-2', LEGIFRANCE.ccomL123_16_2),
  L230_1: comUnheld('L230-1', LEGIFRANCE.ccomL230_1),
  D123_200: com('D123-200', Ccom_d123_200),
  /** Thresholds of décret n° 2020-101: fiscal years opened before 1 January 2024. */
  D123_200_2020: versioned('D123-200', 'décret n° 2020-101', Ccom_d123_200, '2020-02-09'),
  // Filing and publication
  L232_22: com('L232-22', Ccom_l232_22),
  L232_23: com('L232-23', Ccom_l232_23),
  L232_25: com('L232-25', Ccom_l232_25),
  L233_16: com('L233-16', Ccom_l233_16),
  R123_111: comUnheld('R123-111', LEGIFRANCE.ccomR123_111),
  R123_111_1: comUnheld('R123-111-1', LEGIFRANCE.ccomR123_111_1),
  R247_3: com('R247-3', Ccom_r247_3),
  L123_5_1: com('L123-5-1', Ccom_l123_5_1),
  L241_5: comUnheld('L241-5', LEGIFRANCE.ccomL241_5),
  // Sociétés civiles
  CIV_1852: civ('1852', Civil_1852),
  CIV_1853: civ('1853', Civil_1853),
  CIV_1856: civ('1856', Civil_1856),
  D78_704: { label: 'Décret n° 78-704 du 3 juillet 1978, art. 40 et 41', url: LEGIFRANCE.decret78_704 },
  // Tax mentions of the minutes
  CGI_243_BIS: nearestTextSource('CGI, art. 243 bis', Cgi_243_bis, TODAY),
  CGI_223_QUATER: nearestTextSource('CGI, art. 223 quater et 39, 4', Cgi_223_quater, TODAY),
  // Filing channel
  GUICHET_UNIQUE: { label: 'Guichet unique des formalités des entreprises (INPI)', url: 'https://formalites.entreprises.gouv.fr' },
} as const satisfies Record<string, LegalSource>

export type SourceKey = keyof typeof SOURCES

/** Which day picks the version of an article: the decision, the management report, the filing. */
export type SourceDayKind = 'decision' | 'report' | 'filing'

interface DatedVersions {
  day: SourceDayKind
  /** Versions held, oldest first: each applies from `from` (yyyy-mm-dd) until the next one. */
  versions: ReadonlyArray<{ from: string; source: LegalSource }>
}

/**
 * Articles cited in the version in force on the day read, keyed by their
 * current entry of SOURCES. Each version is read from the module on its
 * first day, so its link is the one @kledg/law holds. A day before the
 * first version held cites that first version.
 */
export const DATED_VERSIONS = {
  L223_27: {
    day: 'decision',
    versions: [
      { from: '2017-05-06', source: versioned('L223-27', 'version du 6 mai 2017', Ccom_l223_27, '2017-05-06') },
      { from: '2019-07-21', source: versioned('L223-27', 'version du 21 juillet 2019', Ccom_l223_27, '2019-07-21') },
      { from: '2024-09-14', source: dated('L223-27', Ccom_l223_27, '2024-09-14') },
    ],
  },
  L225_98: {
    day: 'decision',
    versions: [
      { from: '2009-04-01', source: versioned('L225-98', 'version du 1er avril 2009', Ccom_l225_98, '2009-04-01') },
      { from: '2019-07-21', source: versioned('L225-98', 'version du 21 juillet 2019', Ccom_l225_98, '2019-07-21') },
      { from: '2021-01-01', source: dated('L225-98', Ccom_l225_98, '2021-01-01') },
    ],
  },
  L232_1: {
    day: 'report',
    versions: [
      { from: '2018-08-12', source: versioned('L232-1', 'version du 12 août 2018', Ccom_l232_1, '2018-08-12') },
      { from: '2025-01-01', source: versioned('L232-1', 'version du 1er janvier 2025', Ccom_l232_1, '2025-01-01') },
      { from: '2025-05-03', source: dated('L232-1', Ccom_l232_1, '2025-05-03') },
      { from: '2027-01-01', source: versioned('L232-1', 'version du 1er janvier 2027', Ccom_l232_1, '2027-01-01') },
    ],
  },
  L232_25: {
    day: 'filing',
    versions: [
      { from: '2015-08-08', source: versioned('L232-25', 'version du 8 août 2015', Ccom_l232_25, '2015-08-08') },
      { from: '2019-05-24', source: dated('L232-25', Ccom_l232_25, '2019-05-24') },
    ],
  },
} as const satisfies Partial<Record<SourceKey, DatedVersions>>

export type DatedSourceKey = keyof typeof DATED_VERSIONS

/** The version of a dated article in force on `day` (yyyy-mm-dd). */
export function sourceOn(key: DatedSourceKey, day: string): LegalSource {
  const versions: DatedVersions['versions'] = DATED_VERSIONS[key].versions
  let found = versions[0].source
  for (const version of versions) if (day >= version.from) found = version.source
  return found
}

/**
 * The same citations with the dated articles replaced by the version in
 * force on the day each one reads; the others are returned as they are.
 */
export function sourcesOn(sources: readonly LegalSource[], days: Record<SourceDayKind, string>): LegalSource[] {
  return sources.map((source) => {
    for (const key of Object.keys(DATED_VERSIONS) as DatedSourceKey[]) {
      if (SOURCES[key].url === source.url) return sourceOn(key, days[DATED_VERSIONS[key].day])
    }
    return source
  })
}
