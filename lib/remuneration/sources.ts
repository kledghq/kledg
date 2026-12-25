/**
 * Official sources of the "Rémunération et dividendes" simulator
 * (docs/remuneration-dividendes.md). Every rule of lib/remuneration names
 * one of these; the page, the exports and the MCP tool list them. Pure
 * data, usable on both sides. Checked on 13 December 2026: every article
 * links to its version in force (LEGIARTI), the one @kledg/law cites
 * (__tests__/law.test.ts compares them). The labels name what the texts
 * set, not their rates or amounts: the texts of the year simulated (the
 * arrêté of the ceiling, the CSG rate, the prélèvement de solidarité) come
 * from @kledg/law with their figures (sourcesFor).
 */

import * as Securite_sociale_d136_5 from '@kledg/law/Securite_sociale_d136_5'
import * as Securite_sociale_d621_1 from '@kledg/law/Securite_sociale_d621_1'
import * as Securite_sociale_l136_3 from '@kledg/law/Securite_sociale_l136_3'
import * as Securite_sociale_l136_8 from '@kledg/law/Securite_sociale_l136_8'
import { cents, date, decimal, money, textInForce, UNIT } from '@kledg/law/valeurs'
import { LawNotHeldError } from '@/lib/corporate-tax/rules'
import { bpOf } from '@/lib/law/numbers'
import { socialSecurityCeiling } from '@/lib/payroll/social-security-ceiling'
import { dividendLevies } from './rules'

const frenchPercent = (bp: number) => `${(bp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}\u00a0%`
const frenchEuros = (cents: number) => `${Math.round(cents / 100).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, '\u00a0')}\u00a0€`

export interface RemunerationSource {
  label: string
  url: string
}

export const REMUNERATION_SOURCES = {
  lfi2026: { label: 'Loi n° 2026-103 du 19 février 2026 de finances pour 2026 (art. 4 : barème de l’impôt sur le revenu)', url: 'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000053508155' },
  lfss2026: { label: 'Loi n° 2025-1403 du 30 décembre 2025 de financement de la sécurité sociale pour 2026 (art. 12 : taux de la CSG sur les revenus de capitaux)', url: 'https://www.legifrance.gouv.fr/jorf/article_jo/JORFARTI000053226452' },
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
  /** The figures of the year simulated are added by sourcesFor (selfEmployedFigures). */
  decret2024_688: { label: 'Décret n° 2024-688 du 5 juillet 2024 (assiette unique et taux des cotisations des indépendants : maladie, retraite de base, abattement d’assiette)', url: 'https://www.legifrance.gouv.fr/jorf/id/JORFTEXT000049888566' },
  urssafTns: { label: 'URSSAF, réforme du calcul des cotisations des indépendants', url: 'https://www.urssaf.fr/accueil/independant/comprendre-payer-cotisations/reforme-cotisations-independants.html' },
  urssafRates: { label: 'URSSAF, taux de cotisations du secteur privé 2026', url: 'https://www.urssaf.fr/accueil/outils-documentation/taux-baremes/taux-cotisations-secteur-prive.html' },
  boss: { label: 'BOSS, assiette générale et CSG-CRDS des revenus d’activité (abattement pour frais professionnels)', url: 'https://boss.gouv.fr' },
  agircArrco: { label: 'Agirc-Arrco, taux de cotisation 2026 (T1, T2, CEG, CET)', url: 'https://www.agirc-arrco.fr' },
  simulator: { label: 'Simulateur officiel de l’URSSAF (mon-entreprise.urssaf.fr), pour un calcul détaillé', url: 'https://mon-entreprise.urssaf.fr' },
} as const satisfies Record<string, RemunerationSource>

export type RemunerationSourceKey = keyof typeof REMUNERATION_SOURCES

/** What the sources of a simulation depend on besides the status: the year of its rules and the dividends it gives the director. */
export interface SimulatedYear {
  year: number
  /** The dividends of the simulation (the largest of its scenarios), the base the prélèvement de solidarité is read on. */
  dividendsCents: number
}

/**
 * The texts of the year simulated, as @kledg/law cites them, with the figures it applies: the arrêté of the
 * social security ceiling of the year (`socialSecurityCeiling`) and the prélèvements sociaux on the dividends
 * of the simulation (`investmentIncomeSocialLevies`: CSG of CSS art. L136-8, prélèvement de solidarité of CGI
 * art. 235 ter).
 */
function yearSources({ year, dividendsCents }: SimulatedYear): RemunerationSource[] {
  const january = `${year}-01-01`
  const ceiling = socialSecurityCeiling(january)
  if (!ceiling) throw new LawNotHeldError('le plafond de la sécurité sociale', january)
  const levies = dividendLevies(year, dividendsCents)
  const figure = (label: string) =>
    /L136-8/.test(label)
      ? ` (taux de la CSG sur les revenus du capital en ${year}\u00a0: ${frenchPercent(levies.csgBp)})`
      : /235 ter/.test(label)
        ? ` (prélèvement de solidarité sur les revenus du capital en ${year}\u00a0: ${frenchPercent(levies.solidarityBp)})`
        : /L136-7/.test(label)
          ? ` (prélèvements sociaux sur les dividendes en ${year}\u00a0: ${frenchPercent(levies.totalBp)})`
          : ''
  return [
    ...ceiling.sources.map((s, i) => (i === 0 ? { label: `${s.label} (plafond ${year}\u00a0: ${frenchEuros(ceiling.yearlyCents)})`, url: s.url } : s)),
    ...levies.sources.map((s) => ({ label: `${s.label}${figure(s.label)}`, url: s.url })),
  ]
}

/**
 * The figures décret n° 2024-688 sets for the year simulated, from @kledg/law: the rate of the health contribution up
 * to its threshold (CSS D621-1, the threshold in ceilings of the year) and the
 * abatement of the single base (CSS L136-3 and D136-5, its share read on one ceiling, between its
 * floor and cap). Null when the law holds no such rule for the year (the single base starts with 2025).
 */
export function selfEmployedFigures(year: number): { healthRateBp: number; thresholdCeilings: number; abatementBp: number } | null {
  const january = `${year}-01-01`
  const ceiling = socialSecurityCeiling(january)
  if (!ceiling) return null
  if (!textInForce(Securite_sociale_d621_1, january) || !textInForce(Securite_sociale_l136_3, january)) return null
  const day = date(january)
  const pass = money(ceiling.yearlyCents)
  // The base rate and the threshold do not depend on the rate under the threshold (D621-2), read here as nil.
  const health = Securite_sociale_d621_1.cotisationMaladie({ dateAppreciationIn: day, assietteIn: money(0), plafondIn: pass, tauxSousLeSeuilIn: decimal(0) })
  // LAW-IN-KLEDG: the bounds of the abatement of CSS D136-5 fed into the base of L136-3, III.
  const bounds = Securite_sociale_d136_5.bornesAbattement({ dateAppreciationIn: day, plafondIn: pass })
  const base = Securite_sociale_l136_3.assietteContribution({ dateAppreciationIn: day, montantIn: pass, plancherIn: bounds.plancher, plafondAbattementIn: bounds.plafondAbattement })
  if (!base.abattementApplicable) return null
  return {
    healthRateBp: bpOf(health.tauxBase),
    thresholdCeilings: cents(health.seuil) / ceiling.yearlyCents,
    abatementBp: Math.round((cents(base.abattement) / ceiling.yearlyCents) * 10_000),
  }
}

/** The label of a source with the figures of the year simulated, when @kledg/law gives them. */
function withFigures(key: RemunerationSourceKey, year: number): RemunerationSource {
  const source = REMUNERATION_SOURCES[key]
  if (key === 'decret2024_688') {
    const figures = selfEmployedFigures(year)
    if (!figures) return source
    const ceilings = figures.thresholdCeilings.toLocaleString('fr-FR', { maximumFractionDigits: 2 })
    return { ...source, label: source.label.replace(/\)$/, `\u00a0; en ${year}, maladie de ${frenchPercent(figures.healthRateBp)} jusqu’à ${ceilings}\u00a0plafonds, abattement d’assiette de ${frenchPercent(figures.abatementBp)})`) }
  }
  if (key === 'lfss2026') {
    // The CSG rate on investment income the law set from 1 January 2026, read on that day (CSS art. L136-8)
    if (!textInForce(Securite_sociale_l136_8, '2026-01-01')) return source
    const csg = Securite_sociale_l136_8.tauxContribution({ dateAppreciationIn: date('2026-01-01'), natureIn: Securite_sociale_l136_8.NatureRevenu.ProduitPlacement(UNIT) })
    return { ...source, label: source.label.replace(/\)$/, `, portée à ${frenchPercent(bpOf(csg.taux))})`) }
  }
  return source
}

/** Sources that apply to a status and the year simulated (every simulation cites the IS, the reserve, the dividends and the income tax). */
export function sourcesFor(status: 'assimile' | 'tns', simulated: SimulatedYear): RemunerationSource[] {
  const common: RemunerationSourceKey[] = ['cgi219', 'ccomL232_10', 'ccomL232_11', 'cgi200A', 'cgi158', 'cgi154quinquies', 'lfss2026', 'cgi197', 'cgi1657', 'cgi223sexies', 'cgi224', 'bofipCdhr', 'cgi1417', 'cgi83', 'lfi2026']
  const own: RemunerationSourceKey[] =
    status === 'tns'
      ? ['cgi62', 'cssL131_6', 'cssL136_3', 'cssD633_2', 'ctravL6331_48', 'decret2024_688', 'urssafTns']
      : ['cssR242_2', 'cssL136_2', 'cchL813_5', 'cssL137_15', 'cgctL2333_64', 'ctravL6331_3', 'urssafRates', 'agircArrco', 'boss']
  const of = (key: RemunerationSourceKey) => withFigures(key, simulated.year)
  return [...common.map(of), ...yearSources(simulated), ...own.map(of), REMUNERATION_SOURCES.simulator]
}
