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
  // Articles of the codes
  /** CGI, art. 213. */
  cgi213: article('LEGIARTI000054373444'),
  /** CGI, art. 223 A à 223 U (the section of the groupes de sociétés). */
  cgiGroupSection: section('LEGITEXT000006069577', 'LEGISCTA000006162535'),
  /** CGI, art. 1417. */
  cgi1417: article('LEGIARTI000054373249'),
  /** CMF, art. L561-2-2. */
  cmfL561_2_2: article('LEGIARTI000033517537'),
  /** Code du travail, art. R6352-22. */
  travailR6352_22: article('LEGIARTI000039355607'),
} as const
