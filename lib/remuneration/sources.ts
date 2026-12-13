/**
 * Official sources of the "Rémunération et dividendes" simulator
 * (docs/remuneration-dividendes.md). Every rule of lib/remuneration names
 * one of these; the page, the exports and the MCP tool list them. Pure
 * data, usable on both sides. Checked on 13 December 2026: every article
 * links to its version in force (LEGIARTI), the one @kledg/law cites
 * (__tests__/law.test.ts compares them). The labels of articles in force
 * name what they set, not their rates or amounts: those come from
 * @kledg/law for the year simulated. Dated texts (a law, a decree, an
 * arrêté) keep the values they set.
 */

import { csgRate, socialSecurityCeiling } from '@kledg/law'

/** A value a dated text set, read from @kledg/law on its first day; throws when the law does not hold it (a bug: the text is in force there). */
function setBy<T extends { applicable: boolean }>(law: T, text: string): Extract<T, { applicable: true }> {
  if (!law.applicable) throw new Error(`@kledg/law holds no value of ${text}`)
  return law as Extract<T, { applicable: true }>
}
const frenchPercent = (rate: number) => `${(Math.round(rate * 10_000) / 100).toLocaleString('fr-FR')} %`
const frenchEuros = (cents: number) => `${Math.round(cents / 100).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} €`
/** CSG on investment income set by the LFSS 2026 from 1 January 2026 (CSS L136-8, `csgRate`). */
const CSG_INVESTMENT_2026 = setBy(csgRate({ asOf: '2026-01-01', kind: 'investment' }), 'CSS L136-8 on 2026-01-01').rate
/** Plafond of the social security of 2026, set by the arrêté of 22 December 2025 (`socialSecurityCeiling`). */
const PASS_2026 = setBy(socialSecurityCeiling({ asOf: '2026-01-01' }), 'the arrêté of 22 December 2025').yearlyCents

export interface RemunerationSource {
  label: string
  url: string
}

export const REMUNERATION_SOURCES = {
  lfi2026: { label: 'Loi n° 2026-103 du 19 février 2026 de finances pour 2026 (art. 4 : barème de l’impôt sur le revenu)', url: 'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000053508155' },
  lfss2026: { label: `Loi n° 2025-1403 du 30 décembre 2025 de financement de la sécurité sociale pour 2026 (art. 12 : CSG de ${frenchPercent(CSG_INVESTMENT_2026)} sur les revenus de capitaux)`, url: 'https://www.legifrance.gouv.fr/jorf/article_jo/JORFARTI000053226452' },
  cgi197: { label: 'CGI, art. 197 (barème, quotient familial et son plafonnement, décote)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542636' },
  cgi83: { label: 'CGI, art. 83, 3° et BOI-BAREME-000035 (déduction forfaitaire pour frais professionnels, son minimum et son maximum)', url: 'https://bofip.impots.gouv.fr/bofip/10855-PGP.html/identifiant=BOI-BAREME-000035-20260217' },
  cgi62: { label: 'CGI, art. 62 (rémunération des gérants majoritaires, imposée comme un salaire)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000019288260' },
  cgi200A: { label: 'CGI, art. 200 A (prélèvement forfaitaire unique et option globale pour le barème)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053546896' },
  cgi158: { label: 'CGI, art. 158, 3, 2° (abattement sur les dividendes imposés au barème)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054373673' },
  cgi154quinquies: { label: 'CGI, art. 154 quinquies, II (CSG déductible des dividendes imposés au barème)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054336634' },
  cgi219: { label: 'CGI, art. 219, I (taux normal de l’impôt sur les sociétés et taux réduit des PME)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542939' },
  ccomL232_10: { label: 'Code de commerce, art. L232-10 (réserve légale : dotation minimale sur le bénéfice et son plafond en part du capital)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051322888' },
  ccomL232_11: { label: 'Code de commerce, art. L232-11 (bénéfice distribuable)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006229026' },
  cssL131_6: { label: 'CSS, art. L131-6 (assiette des cotisations des travailleurs indépendants : celle de la CSG, art. L136-3)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048683707' },
  cssL136_3: { label: 'CSS, art. L136-3, II, 2° (dividendes du travailleur indépendant, de son conjoint ou partenaire de PACS et de ses enfants mineurs au-delà d’une part du capital, des primes d’émission et des comptes courants qu’ils détiennent)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051284498' },
  cssD633_2: { label: 'CSS, art. D633-2 (assiette minimale de la retraite de base, en SMIC horaires du 1er janvier)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048838330' },
  ctravL6331_48: { label: 'Code du travail, art. L6331-48 (contribution à la formation des indépendants, en part du plafond selon l’activité et le conjoint collaborateur)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044056633' },
  cssL136_2: { label: 'CSS, art. L136-2, I (CSG sur le salaire brut après la réduction pour frais professionnels jusqu’à quatre plafonds ; contribution patronale de prévoyance ajoutée sans réduction)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000042683568' },
  cchL813_5: { label: 'Code de la construction et de l’habitation, art. L813-5 (FNAL : taux sur le salaire plafonné sous le seuil d’effectif, sur la totalité au-delà)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000038839912' },
  cssL137_15: { label: 'CSS, art. L137-15 et L137-16 (forfait social sur la prévoyance, à partir du seuil d’effectif)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000047452686' },
  cgctL2333_64: { label: 'CGCT, art. L2333-64 (versement mobilité, à partir du seuil d’effectif, au taux local)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000042913444' },
  ctravL6331_3: { label: 'Code du travail, art. L6331-1 et L6331-3 (contribution à la formation, selon l’effectif)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044981918' },
  cgi223sexies: { label: 'CGI, art. 223 sexies (contribution exceptionnelle sur les hauts revenus, sur le revenu fiscal de référence)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000036427364' },
  cgi224: { label: 'CGI, art. 224 (contribution différentielle sur les hauts revenus, à partir des revenus de 2025)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053561826' },
  bofipCdhr: { label: 'BOI-IR-CDHR-10 (contribution différentielle : revenu de référence, calcul, exemple)', url: 'https://bofip.impots.gouv.fr/bofip/15095-PGP.html/identifiant=BOI-IR-CDHR-10-20260630' },
  cgi1417: { label: 'CGI, art. 1417, IV, 1° (revenu fiscal de référence : revenu net imposable, abattement sur les dividendes, autres montants)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054373249' },
  cssR242_2: { label: 'CSS, art. R242-2 (plafond de chaque paie, réduit pour les périodes non couvertes, régularisé chaque mois)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000039222466' },
  cgi1657: { label: 'CGI, art. 1657, 1 (base de l’impôt arrondie à l’euro le plus proche)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051219510' },
  cssL136_8: { label: 'CSS, art. L136-8 (taux de la CSG)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054336623' },
  // LAW-MISSING: the values the décret sets as values (health 8,5 % up to 3 PASS, CSS D621-1; abattement of 26 %, L136-3): selfEmployedHealthContribution and selfEmployedCsgBase return them only on a base and a ceiling
  decret2024_688: { label: 'Décret n° 2024-688 du 5 juillet 2024 (assiette unique et taux des cotisations des indépendants : maladie 8,5 % jusqu’à 3 PASS, retraite de base, abattement de 26 %)', url: 'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000049888566' },
  urssafTns: { label: 'URSSAF, réforme du calcul des cotisations des indépendants', url: 'https://www.urssaf.fr/accueil/independant/comprendre-payer-cotisations/reforme-cotisations-independants.html' },
  urssafRates: { label: 'URSSAF, taux de cotisations du secteur privé 2026', url: 'https://www.urssaf.fr/accueil/outils-documentation/taux-baremes/taux-cotisations-secteur-prive.html' },
  boss: { label: 'BOSS, assiette générale et CSG-CRDS des revenus d’activité (abattement pour frais professionnels)', url: 'https://boss.gouv.fr' },
  pass2026: { label: `Arrêté du 22 décembre 2025 (plafond de la sécurité sociale 2026 : ${frenchEuros(PASS_2026)})`, url: 'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000053143451' },
  agircArrco: { label: 'Agirc-Arrco, taux de cotisation 2026 (T1, T2, CEG, CET)', url: 'https://www.agirc-arrco.fr' },
  simulator: { label: 'Simulateur officiel de l’URSSAF (mon-entreprise.urssaf.fr), pour un calcul détaillé', url: 'https://mon-entreprise.urssaf.fr' },
} as const satisfies Record<string, RemunerationSource>

export type RemunerationSourceKey = keyof typeof REMUNERATION_SOURCES

/** Sources that apply to a status (every simulation cites the IS, the reserve, the dividends and the income tax). */
export function sourcesFor(status: 'assimile' | 'tns'): RemunerationSource[] {
  const common: RemunerationSourceKey[] = ['cgi219', 'ccomL232_10', 'ccomL232_11', 'cgi200A', 'cgi158', 'cgi154quinquies', 'lfss2026', 'cssL136_8', 'cgi197', 'cgi1657', 'cgi223sexies', 'cgi224', 'bofipCdhr', 'cgi1417', 'cgi83', 'lfi2026', 'pass2026']
  const own: RemunerationSourceKey[] =
    status === 'tns'
      ? ['cgi62', 'cssL131_6', 'cssL136_3', 'cssD633_2', 'ctravL6331_48', 'decret2024_688', 'urssafTns']
      : ['cssR242_2', 'cssL136_2', 'cchL813_5', 'cssL137_15', 'cgctL2333_64', 'ctravL6331_3', 'urssafRates', 'agircArrco', 'boss']
  const keys: RemunerationSourceKey[] = [...common, ...own, 'simulator']
  return keys.map((key) => REMUNERATION_SOURCES[key])
}
