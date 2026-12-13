/**
 * Official texts the approval pack relies on (docs/approbation-des-comptes.md).
 * Checked on 4 October 2026 against the consolidated Code de commerce and
 * Code civil (Légifrance data, codes.droit.org export of 1 October 2026);
 * the LEGIARTI ids were checked again on 13 December 2026 against the
 * versions held by @kledg/law (kledghq/law, DILA LEGI base): each link
 * opens the version in force that day, and a test compares the ids with the
 * sources the Catala rules return (__tests__/sources.test.ts).
 * Pure data: shown next to each rule in the UI and in the generated
 * documents' notes.
 *
 * Every entry cites the version in force today. The rules that read an
 * earlier version for an earlier day cite it: equity below half the capital
 * (L223-42 and L225-248 before 11 March 2023), size thresholds (D123-200
 * for fiscal years opened before 2024). The other articles are cited in
 * their current version whatever the closing date.
 */

export interface LegalSource {
  /** "C. com., art. L223-26" */
  label: string
  url: string
}

const ARTICLE = 'https://www.legifrance.gouv.fr/codes/article_lc/'

const com = (article: string, id: string): LegalSource => ({ label: `C. com., art. ${article}`, url: `${ARTICLE}${id}` })
/** An earlier version of an article, cited when the day read falls under it. */
const versioned = (article: string, version: string, id: string): LegalSource => ({ label: `C. com., art. ${article} (${version})`, url: `${ARTICLE}${id}` })
const civ = (article: string, id: string): LegalSource => ({ label: `C. civ., art. ${article}`, url: `${ARTICLE}${id}` })

export const SOURCES = {
  // Approval within six months, documents, assemblies
  L223_26: com('L223-26', 'LEGIARTI000048535091'),
  L223_27: com('L223-27', 'LEGIARTI000049720548'),
  L223_29: com('L223-29', 'LEGIARTI000038799356'),
  L223_31: com('L223-31', 'LEGIARTI000019291719'),
  L223_19: com('L223-19', 'LEGIARTI000006223120'),
  L223_22: com('L223-22', 'LEGIARTI000006223141'),
  L225_38: com('L225-38 à L225-40', 'LEGIARTI000029329315'),
  L225_98: com('L225-98', 'LEGIARTI000042339455'),
  L225_100: com('L225-100', 'LEGIARTI000048535138'),
  L225_253: com('L225-253', 'LEGIARTI000006226340'),
  L225_37: com('L225-37', 'LEGIARTI000049720518'),
  // Equity below half the share capital
  L223_30: com('L223-30', 'LEGIARTI000038799345'),
  L223_42: com('L223-42', 'LEGIARTI000047292166'),
  /** In force from 2003-08-05 to 2023-03-10: approvals before the capital reduction duty of loi n° 2023-171. */
  L223_42_2003: versioned('L223-42', 'version du 5 août 2003', 'LEGIARTI000006223372'),
  R223_37: com('R223-37', 'LEGIARTI000047883222'),
  L225_96: com('L225-96', 'LEGIARTI000042339458'),
  L225_248: com('L225-248', 'LEGIARTI000047292156'),
  /** In force from 2000-09-21 to 2023-03-10. */
  L225_248_2000: versioned('L225-248', 'version du 21 septembre 2000', 'LEGIARTI000006226307'),
  R225_166_1: com('R225-166-1', 'LEGIARTI000047883225'),
  L227_1: com('L227-1', 'LEGIARTI000048535177'),
  L227_9: com('L227-9', 'LEGIARTI000051322706'),
  L227_10: com('L227-10', 'LEGIARTI000034584108'),
  R223_18: com('R223-18', 'LEGIARTI000048877368'),
  R223_20: com('R223-20', 'LEGIARTI000036665390'),
  R223_24: com('R223-24', 'LEGIARTI000020316738'),
  R223_26: com('R223-26', 'LEGIARTI000039412425'),
  R221_3: com('R221-3', 'LEGIARTI000039412365'),
  R225_69: com('R225-69', 'LEGIARTI000022391100'),
  R225_95: com('R225-95', 'LEGIARTI000036665438'),
  R225_100: com('R225-100', 'LEGIARTI000006261145'),
  R225_106: com('R225-106', 'LEGIARTI000039371637'),
  // Accounts, management report, size categories
  L232_1: com('L232-1', 'LEGIARTI000051559593'),
  L233_6: com('L233-6', 'LEGIARTI000006229196'),
  L232_10: com('L232-10', 'LEGIARTI000051322888'),
  L232_11: com('L232-11', 'LEGIARTI000006229026'),
  L123_16: com('L123-16', 'LEGIARTI000038611029'),
  L123_16_1: com('L123-16-1', 'LEGIARTI000028556285'),
  L123_16_2: com('L123-16-2', 'LEGIARTI000043757746'),
  L230_1: com('L230-1', 'LEGIARTI000048521044'),
  D123_200: com('D123-200', 'LEGIARTI000049216681'),
  /** Thresholds of décret n° 2020-101: fiscal years opened before 1 January 2024. */
  D123_200_2020: versioned('D123-200', 'décret n° 2020-101', 'LEGIARTI000041553396'),
  // Filing and publication
  L232_22: com('L232-22', 'LEGIARTI000048535223'),
  L232_23: com('L232-23', 'LEGIARTI000051559583'),
  L232_25: com('L232-25', 'LEGIARTI000038611013'),
  L233_16: com('L233-16', 'LEGIARTI000030927205'),
  R123_111: com('R123-111', 'LEGIARTI000029479712'),
  R123_111_1: com('R123-111-1', 'LEGIARTI000039413652'),
  R247_3: com('R247-3', 'LEGIARTI000006265627'),
  L123_5_1: com('L123-5-1', 'LEGIARTI000006219291'),
  L241_5: com('L241-5', 'LEGIARTI000025559695'),
  // Sociétés civiles
  CIV_1852: civ('1852', 'LEGIARTI000006444292'),
  CIV_1853: civ('1853', 'LEGIARTI000049720558'),
  CIV_1856: civ('1856', 'LEGIARTI000006444320'),
  D78_704: { label: 'Décret n° 78-704 du 3 juillet 1978, art. 40 et 41', url: 'https://www.legifrance.gouv.fr/loda/id/JORFTEXT000000886605' },
  // Tax mentions of the minutes
  CGI_243_BIS: { label: 'CGI, art. 243 bis', url: `${ARTICLE}LEGIARTI000006304154` },
  CGI_223_QUATER: { label: 'CGI, art. 223 quater et 39, 4', url: `${ARTICLE}LEGIARTI000006308744` },
  // Filing channel
  GUICHET_UNIQUE: { label: 'Guichet unique des formalités des entreprises (INPI)', url: 'https://formalites.entreprises.gouv.fr' },
} as const satisfies Record<string, LegalSource>

export type SourceKey = keyof typeof SOURCES
