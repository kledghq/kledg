/**
 * Forms of the impôt sur les sociétés and what stays to fill by hand
 * (docs/impot-societes.md). Pure data.
 *
 * - Régime simplifié: déclaration 2065-SD with the liasse 2033-SD, the
 *   tax result on the 2033-B-SD (lines 312 to 372, 2026 form);
 * - régime normal: 2065-SD with the liasse 2050, the tax result on the
 *   2058-A-SD (lines WA to XO, 2026 form);
 * - acomptes on the relevé 2571-SD, balance on the relevé 2572-SD.
 */

import type { CorporateTaxComputation, CorporateTaxRegime } from './compute'
import { CORPORATE_TAX_SOURCES, type CorporateTaxSource } from './sources'
import { carryBackCap } from './rules'

export const FORM_TITLES: Record<CorporateTaxRegime, string> = {
  simplified: 'Déclaration 2065-SD et tableau 2033-B-SD (régime simplifié)',
  normal: 'Déclaration 2065-SD et tableau 2058-A-SD (régime réel normal)',
}

/** What Kledg cannot read in the books: listed with every worksheet (page, PDF, CSV, MCP tool). */
export const NOT_FROM_THE_BOOKS: readonly string[] = [
  'Les opérations qui ne sont pas comptabilisées dans Kledg, et les écritures validées après la préparation.',
  'Dépenses somptuaires (chasse, pêche, yachts, résidences de plaisance) et charges non déductibles de l’article 39, 4 du CGI, dont le montant est soumis à l’approbation des associés (art. 223 quater).',
  'Amortissements excédentaires des véhicules de tourisme (CGI, art. 39, 4) : calculés pour les véhicules du registre possédés par la société et rattachés à une immobilisation. Pour un véhicule en crédit-bail ou loué plus de trois mois, la part du loyer à réintégrer est indiquée par le bailleur ; pour un véhicule hors du registre, ajoutez la ligne à la main.',
  'Avantages personnels non déductibles, rémunérations excessives, cadeaux au-delà des limites admises.',
  'Provisions non déductibles qui ne sont pas suivies dans les provisions de Kledg avec la case « non déductible » (tableau 2033-D ou 2058-B), et la neutralisation de leurs reprises déjà taxées.',
  'Amortissement d’un fonds commercial acquis auprès d’une entreprise liée ou contrôlée par la même personne physique (CGI, art. 39, 1, 2°).',
  'Taxe sur les actifs non professionnels (CGI, art. 235 ter C) : Kledg signale les sociétés qui peuvent la devoir, sans la calculer (elle porte sur la valeur vénale des actifs, que les comptes ne donnent pas).',
  'Intérêts excédentaires des comptes courants d’associés (CGI, art. 39, 1, 3°) : calculés quand vous indiquez les sommes moyennes laissées par les associés et le taux limite de l’exercice, publié chaque trimestre. La limite propre aux sociétés liées (art. 212) et le plafonnement des charges financières nettes (art. 212 bis) ne sont pas calculés.',
  'Plus-values à long terme imposées à 10 % (brevets, CGI, art. 238), 15 % (parts de fonds de capital-risque) ou 19 % (titres de sociétés immobilières cotées), et qualification des titres de participation : Kledg applique le taux de 0 % et la quote-part de 12 % aux plus-values et moins-values que vous saisissez comme telles.',
  'Dividendes d’une participation que les associés enregistrés ne montrent pas, ou détenue entre 2,5 % et 5 % du capital avec 5 % des droits de vote (CGI, art. 145).',
  'Réductions et crédits d’impôt : recherche, innovation, famille, apprentissage, investissements outre-mer (CGI, art. 244 quater W)... à ajouter comme lignes de crédit d’impôt. La réduction mécénat est calculée à partir des dons saisis.',
  'Formulaire 2039-SD du report en arrière d’un déficit : Kledg en calcule les montants (déficit, bénéfice d’imputation, déficit reporté, créance, CGI, art. 220 quinquies) sans reproduire ses cases. Régimes d’exonération (zones, jeunes entreprises innovantes), intégration fiscale.',
  'Contribution sur les revenus locatifs : Kledg applique 2,5 % aux loyers que vous indiquez comme soumis, sans les reconnaître dans les comptes. Estimation de l’impôt de l’exercice en cours pour le dernier acompte des sociétés dont le chiffre d’affaires atteint 250 M€, dispense d’acomptes des organismes sans but lucratif (chiffre d’affaires inférieur à 84 000 €) ou imposés au taux de l’article 219 bis, contributions exceptionnelles (2571 lignes B07 à B11, 2572 parties V et VI).',
  'Taxes annuelles sur les véhicules de tourisme (émissions de CO2 et de polluants, CIBS, art. L. 421-94 et suivants) : calculées à partir du registre des véhicules. Ne sont pas calculés les véhicules de salariés ou de dirigeants dont la société rembourse les frais (barème kilométrique et minoration de 15 000 €), la taxe incitative des flottes de 100 véhicules et plus, la taxe sur les véhicules lourds.',
]

export function sourcesFor(regime: CorporateTaxRegime): CorporateTaxSource[] {
  const s = CORPORATE_TAX_SOURCES
  return [
    regime === 'simplified' ? s.form2033 : s.form2050,
    s.form2065,
    regime === 'simplified' ? s.notice2033 : s.notice2032,
    s.form2571,
    s.notice2571,
    s.form2572,
    s.notice2572,
    s.cgi219,
    s.cgi219LongTerm,
    s.bofipLiqRate,
    s.cgi209,
    s.cgi220quinquies,
    s.bofipDeficits,
    s.cgi213,
    s.cgi39,
    s.cgi145,
    s.cgi216,
    s.bofipParent,
    s.cgi235terZC,
    s.cgi235terC,
    s.cgi238bis,
    s.cgi1668,
    s.cgiAnn3Art359,
    s.cgi1668D,
    s.bofipAcomptes,
    s.bofipNewCompanies,
  ]
}

/** A figure of form 2039-SD (report en arrière de déficit), in whole euros. */
export interface CarryBackFormLine {
  id: 'deficit' | 'previous-profit' | 'distributed' | 'excluded' | 'imputation-base' | 'legal-cap' | 'carried-back' | 'carried-forward' | 'receivable'
  label: string
  euros: number
}

export interface CarryBackForm {
  lines: CarryBackFormLine[]
  /** Last day of the five years after the year of the closing: the créance not used by then is refunded (CGI art. 220 quinquies, I, fifth paragraph). */
  refundAfter: string
}

const wholeEuros = (cents: number) => Math.round(cents / 100)

/**
 * The figures form 2039-SD asks for, from the carry-back of the worksheet
 * (CGI art. 220 quinquies, I, https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053560738):
 * the deficit, the profit of the exercice before and what is taken off it
 * (the part distributed; the part exempt or whose tax was paid with credits
 * or reductions), the profit the deficit may be set against, the deficit
 * carried back within 1 000 000 €, what stays carried forward, and the
 * créance. @kledg/law holds the article, not the form: the figures are
 * named, not mapped to the boxes of the cerfa. Null without the option or
 * when the previous profit is not known.
 */
export function carryBackForm2039(carryBack: CorporateTaxComputation['carryBack'], closing: string): CarryBackForm | null {
  if (!carryBack || !carryBack.previousKnown) return null
  const imputationBase = Math.max(carryBack.previousProfitCents - carryBack.distributedCents - carryBack.excludedCents, 0)
  const lines: CarryBackFormLine[] = [
    { id: 'deficit', label: 'Déficit de l’exercice', euros: wholeEuros(carryBack.deficitCents) },
    { id: 'previous-profit', label: 'Bénéfice déclaré de l’exercice précédent', euros: wholeEuros(carryBack.previousProfitCents) },
    { id: 'distributed', label: 'Fraction distribuée de ce bénéfice', euros: wholeEuros(carryBack.distributedCents) },
    { id: 'excluded', label: 'Bénéfice exonéré, ou dont l’impôt a été payé par des crédits ou réductions d’impôt', euros: wholeEuros(carryBack.excludedCents) },
    { id: 'imputation-base', label: 'Bénéfice d’imputation', euros: wholeEuros(imputationBase) },
    { id: 'legal-cap', label: 'Plafond légal', euros: wholeEuros(carryBackCap(closing)) },
    { id: 'carried-back', label: 'Déficit reporté en arrière', euros: wholeEuros(carryBack.carriedBackCents) },
    { id: 'carried-forward', label: 'Déficit restant reportable en avant', euros: wholeEuros(carryBack.deficitCents - carryBack.carriedBackCents) },
    { id: 'receivable', label: 'Créance née du report en arrière', euros: wholeEuros(carryBack.receivableCents) },
  ]
  // LAW-MISSING: refund of the unused créance after five years, CGI art. 220 quinquies, I, fifth paragraph
  return { lines, refundAfter: `${Number(closing.slice(0, 4)) + 5}-12-31` }
}
