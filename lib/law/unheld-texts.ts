/**
 * The Légifrance links Kledg writes by hand: texts it cites that no compiled
 * module of @kledg/law holds (a law or décret as published, an article the
 * package has no Catala for, a collective agreement on KALI). A text the
 * package holds is cited through its module instead (lawText in
 * ./text-source.ts), so its link follows the version in force; the
 * architecture tests refuse a Légifrance link anywhere else in the code. When
 * the package comes to hold one of these, cite its module and drop the line.
 * Pure data, usable on both sides.
 */

const article = (id: string) => `https://www.legifrance.gouv.fr/codes/article_lc/${id}`
const jorfText = (id: string) => `https://www.legifrance.gouv.fr/jorf/id/${id}`
const jorfArticle = (id: string) => `https://www.legifrance.gouv.fr/jorf/article_jo/${id}`
const section = (code: string, id: string) => `https://www.legifrance.gouv.fr/codes/section_lc/${code}/${id}/`
const loda = (id: string) => `https://www.legifrance.gouv.fr/loda/id/${id}`
const kali = (id: string) => `https://www.legifrance.gouv.fr/conv_coll/id/${id}`

/** The Légifrance page of a LEGIARTI article, for an article cited by its id only. */
export const legifranceArticle = article

export const LEGIFRANCE = {
  // Laws and décrets as published
  /** Loi n° 2026-103 du 19 février 2026 de finances pour 2026. */
  lfi2026: jorfText('JORFTEXT000053508155'),
  /** Loi n° 2025-1403 du 30 décembre 2025 de financement de la sécurité sociale pour 2026, art. 12. */
  lfss2026Art12: jorfArticle('JORFARTI000053226452'),
  /** Décret n° 2024-688 du 5 juillet 2024 (assiette unique des cotisations des indépendants). */
  decret2024_688: jorfText('JORFTEXT000049888566'),
  /** Décret n° 2020-1545 du 9 décembre 2020 (DREETS et DRIEETS). */
  decret2020_1545: jorfText('JORFTEXT000042636412'),
  /** Loi n° 2025-127 du 14 février 2025 de finances pour 2025, art. 62 (CVAE). */
  lf2025Art62: jorfArticle('JORFARTI000051168728'),
  // Articles of the codes
  /** CGI, annexe II, art. 36. */
  cgiAnn2Art36: article('LEGIARTI000006293719'),
  /** CGI, art. 256 C. */
  cgi256C: article('LEGIARTI000046872949'),
  /** CGI, art. 241. */
  cgi241: article('LEGIARTI000030751910'),
  /** CGI, art. 213. */
  cgi213: article('LEGIARTI000054373444'),
  /** CGI, art. 223 A à 223 U (the section of the groupes de sociétés). */
  cgiGroupSection: section('LEGITEXT000006069577', 'LEGISCTA000006162535'),
  /** CGI, art. 1586 ter à 1586 nonies (the section of the CVAE). */
  cgiCvaeSection: section('LEGITEXT000006069577', 'LEGISCTA000021576521'),
  /** CGI, art. 1417. */
  cgi1417: article('LEGIARTI000054373249'),
  /** C. com., art. L222-2. */
  ccomL222_2: article('LEGIARTI000006222687'),
  /** C. com., art. L225-146 (certificate of the depositary of the funds). */
  ccomL225_146: article('LEGIARTI000042339695'),
  /** C. com., art. R123-103 (acts filed at the constitution). */
  ccomR123_103: article('LEGIARTI000042959600'),
  /** C. com., art. L227-11. */
  ccomL227_11: article('LEGIARTI000024039876'),
  /** C. com., art. R223-37. */
  ccomR223_37: article('LEGIARTI000047883222'),
  /** C. com., art. R225-166-1. */
  ccomR225_166_1: article('LEGIARTI000047883225'),
  /** CMF, art. L561-2-2. */
  cmfL561_2_2: article('LEGIARTI000033517537'),
  /** Code du travail, art. R6352-22. */
  travailR6352_22: article('LEGIARTI000039355607'),
  /** C. com., art. L123-16-2. */
  ccomL123_16_2: article('LEGIARTI000043757746'),
  /** C. com., art. L223-19. */
  ccomL223_19: article('LEGIARTI000006223120'),
  /** C. com., art. L223-22. */
  ccomL223_22: article('LEGIARTI000006223141'),
  /** C. com., art. L225-253. */
  ccomL225_253: article('LEGIARTI000006226340'),
  /** C. com., art. L225-38 à L225-40. */
  ccomL225_38: article('LEGIARTI000029329315'),
  /** C. com., art. L230-1. */
  ccomL230_1: article('LEGIARTI000048521044'),
  /** C. com., art. L241-5. */
  ccomL241_5: article('LEGIARTI000025559695'),
  /** C. com., art. R123-111. */
  ccomR123_111: article('LEGIARTI000029479712'),
  /** C. com., art. R123-111-1. */
  ccomR123_111_1: article('LEGIARTI000039413652'),
  /** C. com., art. R225-100. */
  ccomR225_100: article('LEGIARTI000006261145'),
  /** Décret n° 78-704 du 3 juillet 1978 (sociétés civiles). */
  decret78_704: loda('JORFTEXT000000886605'),
  /** C. pén., art. 441-1 (faux). */
  cpen441_1: article('LEGIARTI000006418753'),
  // Collective agreements on KALI: the agreements Kledg holds, and the list by IDCC for the others
  /** IDCC 1486 (Syntec). */
  kaliIdcc1486: kali('KALICONT000005635173'),
  /** IDCC 1979 (Hôtels, cafés, restaurants). */
  kaliIdcc1979: kali('KALICONT000005635534'),
  /** IDCC 2216 (commerce de détail et de gros à prédominance alimentaire). */
  kaliIdcc2216: kali('KALICONT000005635085'),
  /** The list of the agreements by IDCC. */
  kaliIdccList: 'https://www.legifrance.gouv.fr/liste/idcc',
} as const
