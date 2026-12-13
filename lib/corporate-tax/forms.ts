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

import type { CorporateTaxRegime } from './compute'
import { CORPORATE_TAX_SOURCES, type CorporateTaxSource } from './sources'

export const FORM_TITLES: Record<CorporateTaxRegime, string> = {
  simplified: 'Déclaration 2065-SD et tableau 2033-B-SD (régime simplifié)',
  normal: 'Déclaration 2065-SD et tableau 2058-A-SD (régime réel normal)',
}

/** What Kledg cannot read in the books: listed with every worksheet (page, PDF, CSV, MCP tool). */
export const NOT_FROM_THE_BOOKS: readonly string[] = [
  'Les opérations qui ne sont pas comptabilisées dans Kledg, et les écritures validées après la préparation.',
  'Dépenses somptuaires (chasse, pêche, yachts, résidences de plaisance) et charges non déductibles de l’article 39, 4 du CGI, dont le montant est soumis à l’approbation des associés (art. 223 quater).',
  'Amortissements excédentaires des voitures particulières au-delà du plafond de l’article 39, 4 (il dépend du taux de CO2 et de la date d’acquisition du véhicule, que Kledg ne tient pas).',
  'Avantages personnels non déductibles, rémunérations excessives, cadeaux au-delà des limites admises.',
  'Provisions non déductibles qui ne sont pas suivies dans les provisions de Kledg avec la case « non déductible » (tableau 2033-D ou 2058-B), et la neutralisation de leurs reprises déjà taxées.',
  'Amortissement d’un fonds commercial acquis auprès d’une entreprise liée ou contrôlée par la même personne physique (CGI, art. 39, 1, 2°).',
  'Taxe sur les actifs non professionnels (CGI, art. 235 ter C) : Kledg signale les sociétés qui peuvent la devoir, sans la calculer.',
  'Intérêts excédentaires des comptes courants d’associés (CGI, art. 39, 1, 3° et 212) : le taux limite est publié chaque trimestre, Kledg signale seulement le compte 6615.',
  'Plus-values à long terme imposées à 10 % (brevets, CGI, art. 238), 15 % (parts de fonds de capital-risque) ou 19 % (titres de sociétés immobilières cotées), et qualification des titres de participation : Kledg applique le taux de 0 % et la quote-part de 12 % aux plus-values et moins-values que vous saisissez comme telles.',
  'Dividendes d’une participation que les associés enregistrés ne montrent pas, ou détenue entre 2,5 % et 5 % du capital avec 5 % des droits de vote (CGI, art. 145).',
  'Réductions et crédits d’impôt : recherche, innovation, famille, apprentissage, investissements outre-mer (CGI, art. 244 quater W)... à ajouter comme lignes de crédit d’impôt. La réduction mécénat est calculée à partir des dons saisis.',
  'Formulaire 2039-SD du report en arrière d’un déficit (Kledg calcule le montant reporté et la créance, CGI, art. 220 quinquies), régimes d’exonération (zones, jeunes entreprises innovantes), intégration fiscale.',
  'Contribution sur les revenus locatifs (2,5 % des loyers qui y sont soumis), estimation de l’impôt de l’exercice en cours pour le dernier acompte des sociétés dont le chiffre d’affaires atteint 250 M€, dispense d’acomptes des organismes sans but lucratif (chiffre d’affaires inférieur à 84 000 €) ou imposés au taux de l’article 219 bis.',
  'Taxes annuelles sur les véhicules de tourisme (émissions de CO2 et de polluants, CIBS, art. L. 421-94 et suivants) : Kledg ne tient pas les caractéristiques des véhicules.',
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
