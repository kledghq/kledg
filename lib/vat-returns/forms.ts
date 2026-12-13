/**
 * The lines of the two VAT return forms Kledg prepares, with the box codes
 * printed next to them (the codes the online form and the EDI file use).
 * Pure data, checked against the 2026 forms and their notices:
 * - 3310-CA3-SD, cerfa n° 10963*31, notice 3310-NOT-CA3-SD n° 50449#29
 *   (réel normal and mini réel);
 * - 3517-S-SD CA12, cerfa n° 11417*27, notice 3517-S-NOT-SD n° 51306#18
 *   (réel simplifié).
 * Every line of cadre A of the CA3 and of cadres I, II, III, VI and VII of
 * the CA12 is listed, with the code printed on the form; the lines of the
 * taxes assimilées (annex 3310 A, CA12 lines 36 to 94) and of the energy
 * excise by product (X1 to ZB) are totals to carry (CA3 29, X5, Z5; CA12
 * 55, X5, Z5).
 * Rules of liquidation: BOI-TVA-DECLA-20-20 (declaration and payment),
 * BOI-TVA-DECLA-20-20-20-10 (content of the returns), BOI-TVA-DECLA-20-20-30-10
 * (régime simplifié).
 */

import type { VatForm } from './periods'

/** The millésime of the forms these lines and box codes are read from: the totals are computed by `ca3Totals` and `ca12Totals` of @kledg/law for it. */
export const VAT_FORMS_MILLESIME = 2026

export interface VatSource {
  label: string
  url: string
}

export const VAT_SOURCES = {
  ca3Form: {
    label: 'Formulaire 3310-CA3-SD (cerfa n° 10963*31)',
    url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/3310-ca3-sd/2026/3310-ca3-sd_5377.pdf',
  },
  ca3Notice: {
    label: 'Notice 3310-NOT-CA3-SD (n° 50449#29)',
    url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/3310-ca3-sd/2026/3310-ca3-sd_5426.pdf',
  },
  ca12Form: {
    label: 'Formulaire 3517-S-SD CA12 (cerfa n° 11417*27)',
    url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/3517-s-sd/2026/3517-s-sd_5291.pdf',
  },
  ca12Notice: {
    label: 'Notice 3517-S-NOT-SD (n° 51306#18)',
    url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/3517-s-sd/2026/3517-s-sd_5424.pdf',
  },
  bofipDecla: {
    label: 'BOI-TVA-DECLA-20-20 (déclaration des opérations et paiement de la taxe)',
    url: 'https://bofip.impots.gouv.fr/bofip/911-PGP.html/identifiant=BOI-TVA-DECLA-20-20-20220216',
  },
  bofipContent: {
    label: 'BOI-TVA-DECLA-20-20-20-10 (contenu des déclarations)',
    url: 'https://bofip.impots.gouv.fr/bofip/2883-PGP.html/identifiant=BOI-TVA-DECLA-20-20-20-10-20150603',
  },
  bofipSimplified: {
    label: 'BOI-TVA-DECLA-20-20-30-10 (régime simplifié)',
    url: 'https://bofip.impots.gouv.fr/bofip/2418-PGP.html/identifiant=BOI-TVA-DECLA-20-20-30-10-20230118',
  },
  cgiAnn2Art2420C: {
    label: 'CGI, annexe II, art. 242-0 C (montant minimal d’une demande de remboursement de crédit de TVA)',
    url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000030066036',
  },
  cgi287: { label: 'CGI, art. 287', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048826856' },
  cgi293B: { label: 'CGI, art. 293 B (franchise en base)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000052488142' },
  bofipFranchise: {
    label: 'BOI-TVA-DECLA-40 (franchise en base)',
    url: 'https://bofip.impots.gouv.fr/bofip/218-PGP.html/identifiant=BOI-TVA-DECLA-40-20170705',
  },
  pcg944: { label: 'PCG, art. 1214-44 (comptes de taxes sur le chiffre d’affaires)', url: 'https://www.anc.gouv.fr/normes-comptables-francaises/reglements-de-lanc' },
} as const satisfies Record<string, VatSource>

export interface FormLineDef {
  code: string
  /** Box code of the form (0207...), null for a total the form computes. */
  box: string | null
  label: string
  /** 'base-tax': base and tax columns; 'base': a base only; 'amount': one amount. */
  columns: 'base-tax' | 'base' | 'amount'
}

const line = (code: string, box: string | null, label: string, columns: FormLineDef['columns']): FormLineDef => ({ code, box, label, columns })

// LAW-MISSING: the box codes of the lines of the CA3, form 3310-CA3-SD (cerfa n° 10963*31, 2026) and notice n° 50449#29
/** CA3 lines Kledg fills or lists, in the order of the form. */
export const CA3_LINES = {
  A1: line('A1', '0979', 'Ventes, prestations de services', 'base'),
  A2: line('A2', '0981', 'Autres opérations imposables', 'base'),
  A3: line('A3', '0044', 'Achats de prestations de services réalisés auprès d’un assujetti non établi en France (article 283-2 du CGI)', 'base'),
  A4: line('A4', '0056', 'Importations (autres que les produits pétroliers)', 'base'),
  A5: line('A5', '0051', 'Sorties de régime fiscal suspensif (autres que les produits pétroliers) et sorties de régime particulier douanier uniquement lorsque des livraisons ont eu lieu en cours de régime', 'base'),
  B1: line('B1', '0048', 'Mises à la consommation de produits pétroliers', 'base'),
  B2: line('B2', '0031', 'Acquisitions intracommunautaires', 'base'),
  B3: line('B3', '0030', 'Achats d’électricité, de gaz naturel, de chaleur ou de froid imposables en France', 'base'),
  B4: line('B4', '0040', 'Achats de biens ou de prestations de services réalisés auprès d’un assujetti non établi en France (article 283-1 du CGI)', 'base'),
  B5: line('B5', '0036', 'Régularisations', 'base'),
  E1: line('E1', '0032', 'Exportations hors UE', 'base'),
  E2: line('E2', '0033', 'Autres opérations non imposables', 'base'),
  E3: line('E3', '0047', 'Ventes à distance taxables dans un autre État membre au profit des personnes non assujetties, ventes B to C', 'base'),
  E4: line('E4', '0052', 'Importations (autres que les produits pétroliers) non taxées', 'base'),
  E5: line('E5', '0053', 'Sorties de régime fiscal suspensif (autres que les produits pétroliers) non taxées', 'base'),
  E6: line('E6', '0054', 'Importations placées sous régime fiscal suspensif (autres que les produits pétroliers)', 'base'),
  F1: line('F1', '0055', 'Acquisitions intracommunautaires non taxées', 'base'),
  F2: line('F2', '0034', 'Livraisons intracommunautaires à destination d’une personne assujettie, ventes B to B', 'base'),
  F3: line('F3', '0029', 'Livraisons d’électricité, de gaz naturel, de chaleur ou de froid non imposables en France', 'base'),
  F4: line('F4', '0049', 'Mises à la consommation de produits pétroliers non taxées', 'base'),
  F5: line('F5', '0050', 'Importations de produits pétroliers placées sous régime fiscal suspensif', 'base'),
  F6: line('F6', '0037', 'Achats en franchise', 'base'),
  F7: line('F7', '0043', 'Ventes de biens ou prestations de services réalisées par un assujetti non établi en France (article 283-1 du CGI)', 'base'),
  F8: line('F8', '0039', 'Régularisations des opérations non taxées', 'base'),
  F9: line('F9', '0061', 'Opérations internes réalisées entre membres d’un assujetti unique', 'base'),
  L08: line('08', '0207', 'Taux normal 20 %', 'base-tax'),
  L09: line('09', '0105', 'Taux réduit 5,5 %', 'base-tax'),
  L9B: line('9B', '0151', 'Taux réduit 10 %', 'base-tax'),
  T2: line('T2', '1110', 'Opérations réalisées dans les DOM et imposables au taux de 1,05 %', 'base-tax'),
  T6: line('T6', '1010', 'Opérations réalisées en France continentale au taux de 2,1 %', 'base-tax'),
  I1: line('I1', '0210', 'Importations, taux normal 20 %', 'base-tax'),
  I2: line('I2', '0211', 'Importations, taux réduit 10 %', 'base-tax'),
  I4: line('I4', '0213', 'Importations, taux réduit 5,5 %', 'base-tax'),
  I5: line('I5', '0214', 'Importations, taux réduit 2,1 %', 'base-tax'),
  L15: line('15', '0600', 'TVA antérieurement déduite à reverser', 'amount'),
  L5B: line('5B', '0602', 'Sommes à ajouter, y compris acompte congés', 'amount'),
  L16: line('16', null, 'Total de la TVA brute due (lignes 08 à 5B)', 'amount'),
  L17: line('17', '0035', 'Dont TVA sur acquisitions intracommunautaires', 'amount'),
  L19: line('19', '0703', 'Biens constituant des immobilisations', 'amount'),
  L20: line('20', '0702', 'Autres biens et services', 'amount'),
  L21: line('21', '0059', 'Autre TVA à déduire', 'amount'),
  L22: line('22', '8001', 'Report du crédit apparaissant ligne 27 de la précédente déclaration', 'amount'),
  L2C: line('2C', '0603', 'Sommes à imputer, y compris acompte congés', 'amount'),
  L23: line('23', null, 'Total TVA déductible (lignes 19 à 2C)', 'amount'),
  L24: line('24', '0710', 'Dont TVA déductible sur importations hors produits pétroliers', 'amount'),
  L25: line('25', '0705', 'Crédit de TVA (ligne 23 - ligne 16)', 'amount'),
  TD: line('TD', '8900', 'TVA due (ligne 16 - ligne 23)', 'amount'),
  L26: line('26', '8002', 'Remboursement de crédit de TVA demandé sur formulaire n° 3519', 'amount'),
  AA: line('AA', '8005', 'Crédit de TVA transféré à la société tête de groupe sur la déclaration récapitulative 3310-CA3G', 'amount'),
  L27: line('27', '8003', 'Crédit de TVA à reporter (ligne 25 - ligne 26)', 'amount'),
  X5: line('X5', '8103', 'Crédit d’accise sur les énergies des consommateurs imputé sur la TVA (report de la ligne X4)', 'amount'),
  L28: line('28', '8901', 'TVA nette due (ligne TD - ligne X5)', 'amount'),
  L29: line('29', '9979', 'Taxes assimilées calculées sur l’annexe n° 3310 A', 'amount'),
  Z5: line('Z5', '8123', 'Total de l’accise sur les énergies dû par les consommateurs (report de la ligne Z4)', 'amount'),
  AB: line('AB', '9991', 'Total à payer acquitté par la société tête de groupe sur la déclaration récapitulative 3310-CA3G (lignes 28 + 29 + Z5)', 'amount'),
  L32: line('32', '9992', 'Total à payer (lignes 28 + 29 + Z5 - AB)', 'amount'),
} as const

// LAW-MISSING: the box codes of the lines of the CA12, form 3517-S-SD (cerfa n° 11417*27, 2026) and notice n° 51306#18
/** CA12 lines Kledg fills or lists, in the order of the form. */
export const CA12_LINES = {
  L01: line('01', '0037', 'Achats en franchise', 'base'),
  L02: line('02', '0032', 'Exportations hors UE', 'base'),
  L03: line('03', '0033', 'Autres opérations non imposables', 'base'),
  L3A: line('3A', '0047', 'Ventes à distance taxables dans un autre État membre au profit de personnes non assujetties', 'base'),
  L3B: line('3B', '0049', 'Mises à la consommation de produits pétroliers', 'base'),
  L04: line('04', '0034', 'Livraisons intracommunautaires à destination d’une personne assujettie', 'base'),
  L4B: line('4B', '0043', 'Ventes de biens ou prestations de services réalisées par un assujetti non établi en France (article 283-1 du CGI)', 'base'),
  L4D: line('4D', '0029', 'Livraisons d’électricité, de gaz naturel, de chaleur ou de froid non imposables en France', 'base'),
  L5A: line('5A', '0207', 'Taux normal 20 %', 'base-tax'),
  L5B: line('5B', '0208', 'Taux normal 20 % sur les produits pétroliers', 'base-tax'),
  L06: line('06', '0105', 'Taux réduit 5,5 %', 'base-tax'),
  L6C: line('6C', '0151', 'Taux réduit 10 %', 'base-tax'),
  L07: line('07', '0201', 'DOM, taux normal 8,5 %', 'base-tax'),
  L08: line('08', '0100', 'DOM, taux réduit 2,1 %', 'base-tax'),
  L09: line('09', '0950', 'Opérations imposables à un taux particulier', 'base-tax'),
  L9A: line('9A', '0152', 'Taux réduit 13 % sur les produits pétroliers', 'base-tax'),
  L10: line('10', '0900', 'Anciens taux', 'base-tax'),
  AA: line('AA', '0030', 'Achats d’électricité, de gaz naturel, de chaleur ou de froid imposables en France', 'base-tax'),
  AB: line('AB', '0040', 'Achats de biens ou de prestations de services réalisés auprès d’un assujetti non établi en France (article 283-1 du CGI)', 'base-tax'),
  AC: line('AC', '0044', 'Achats de prestations de services auprès d’un assujetti non établi en France (article 283-2 du CGI)', 'base-tax'),
  L11: line('11', '0970', 'Cessions d’immobilisations', 'base-tax'),
  L12: line('12', '0980', 'Livraisons à soi-même', 'base-tax'),
  L13: line('13', '0981', 'Autres opérations imposables', 'base-tax'),
  L16: line('16', null, 'Total de la taxe due (lignes 5A à 13)', 'amount'),
  L17: line('17', '0983', 'Remboursements provisionnels obtenus en cours d’année ou d’exercice', 'amount'),
  L18: line('18', '0600', 'TVA antérieurement déduite à reverser', 'amount'),
  AD: line('AD', '0602', 'Sommes à ajouter', 'amount'),
  L19: line('19', null, 'Total de la TVA brute due (lignes 16 + 17 + 18 + AD)', 'amount'),
  L20: line('20', '0702', 'Déductions sur factures', 'amount'),
  L21: line('21', '0704', 'Déductions forfaitaires', 'amount'),
  L22: line('22', null, 'Total (lignes 20 + 21)', 'amount'),
  L23: line('23', '0703', 'TVA déductible sur immobilisations', 'amount'),
  L24: line('24', '0058', 'Crédit antérieur non imputé et non remboursé', 'amount'),
  L25: line('25', '0059', 'Omissions ou compléments de déductions', 'amount'),
  AE: line('AE', '0603', 'Sommes à imputer', 'amount'),
  L26: line('26', null, 'Total de la TVA déductible (lignes 22 + 23 + 24 + 25 + AE)', 'amount'),
  L2E: line('2E', '0711', 'Dont TVA déductible sur les produits pétroliers', 'amount'),
  L28: line('28', '8900', 'TVA due (ligne 19 - ligne 26)', 'amount'),
  L29: line('29', '0705', 'Crédit (ligne 26 - ligne 19)', 'amount'),
  L30: line('30', '0018', 'Acomptes payés et / ou restant dus', 'amount'),
  L33: line('33', null, 'Solde dû (ligne 28 - lignes 29 et 30)', 'amount'),
  L34: line('34', null, 'Excédent de versement (ligne 30 - ligne 28)', 'amount'),
  L35: line('35', '0020', 'Solde excédentaire (lignes 29 + 34)', 'amount'),
  L49: line('49', null, 'Solde excédentaire (report de la ligne 35)', 'amount'),
  L50: line('50', '8002', 'Remboursement de crédit de TVA demandé au cadre VII', 'amount'),
  L51: line('51', '8003', 'Crédit à reporter ligne 24 de la prochaine déclaration CA12', 'amount'),
  L52: line('52', '8004', 'Crédit imputé sur les prochains acomptes', 'amount'),
  X5: line('X5', '8103', 'Crédit d’accise sur les énergies des consommateurs imputé sur la TVA (report de la ligne X4)', 'amount'),
  Y5: line('Y5', '8113', 'Remboursement de reliquat d’accise sur les énergies demandé par les consommateurs (report de la ligne Y4)', 'amount'),
  L54: line('54', '8901', 'TVA nette due (ligne 33 - ligne X5)', 'amount'),
  L55: line('55', null, 'Taxes assimilées (total lignes 36 à 94)', 'amount'),
  Z5: line('Z5', '8123', 'Total de l’accise sur les énergies dû par les consommateurs (report de la ligne Z4)', 'amount'),
  L56: line('56', '9992', 'Total à payer (lignes 54 + 55 + Z5)', 'amount'),
  L57: line('57', null, 'Base de calcul des acomptes dus au titre de l’exercice suivant : TVA [ligne 16 - (lignes 11 + 12 + 22)]', 'amount'),
  VIIa: line('VII a', null, 'Demande de remboursement : crédit remboursable dégagé à la clôture (ligne 29)', 'amount'),
  VIIb: line('VII b', null, 'Demande de remboursement : excédent de versement dégagé (ligne 34)', 'amount'),
  VIIc: line('VII c', null, 'Demande de remboursement : maximum remboursable (a + b)', 'amount'),
  VIId: line('VII d', null, 'Demande de remboursement : remboursement demandé', 'amount'),
  VIIe: line('VII e', null, 'Demande de remboursement : crédit reportable (c - d)', 'amount'),
} as const

/** A rate line of the forms: which of the rates in force (classify.ts, declaredRates) it declares. */
export type RateLineKind = 'normal' | 'reduced' | 'intermediate' | 'superReduced'

// LAW-MISSING: which rate goes on which line (CA3 08, 9B, 09, T6; CA12 5A, 6C, 06, 09), forms 3310-CA3-SD and 3517-S-SD 2026
/** The rate lines of each form, in the order of the form: CA3 08, 09, 9B, T6; CA12 5A, 06, 6C, 09. */
export const RATE_LINES: Record<VatForm, ReadonlyArray<readonly [RateLineKind, FormLineDef]>> = {
  CA3: [
    ['normal', CA3_LINES.L08],
    ['reduced', CA3_LINES.L09],
    ['intermediate', CA3_LINES.L9B],
    ['superReduced', CA3_LINES.T6],
  ],
  CA12: [
    ['normal', CA12_LINES.L5A],
    ['reduced', CA12_LINES.L06],
    ['intermediate', CA12_LINES.L6C],
    ['superReduced', CA12_LINES.L09],
  ],
}

/**
 * Lines of operations neither the books nor the invoices tell apart: the
 * user types their base for the period (adjustments.service.ts), in the
 * order of the form. CA3 cadre A (notice 3310-NOT-CA3-SD): A5, E5 and E6
 * customs and tax warehouse regimes (CGI art. 277 A), B1, F4 and F5
 * petroleum products (payers of the excise only), B3 and F3 electricity,
 * gas, heat or cold bought from or sold to a business not established in
 * France, E4 imports whose VAT is nil, F1 intra-Community acquisitions not
 * taxed, F6 purchases without VAT under CGI art. 275, F7 sales of a
 * business not established in France, F9 operations inside an assujetti
 * unique (CGI art. 256 C). CA12: the same operations on lines 01, 3B, 4B
 * and 4D. Bases only: the form adds nothing there, their tax, when there
 * is one, is on the rate lines from the books.
 */
export const TYPED_BASE_LINES: Record<VatForm, readonly FormLineDef[]> = {
  CA3: [CA3_LINES.A5, CA3_LINES.B1, CA3_LINES.B3, CA3_LINES.E4, CA3_LINES.E5, CA3_LINES.E6, CA3_LINES.F1, CA3_LINES.F3, CA3_LINES.F4, CA3_LINES.F5, CA3_LINES.F6, CA3_LINES.F7, CA3_LINES.F9],
  CA12: [CA12_LINES.L01, CA12_LINES.L3B, CA12_LINES.L4B, CA12_LINES.L4D],
}

export const FORM_TITLES: Record<VatForm, string> = {
  CA3: 'Déclaration 3310-CA3-SD (régime réel normal)',
  CA12: 'Déclaration annuelle 3517-S-SD CA12 (régime simplifié)',
}

/**
 * What Kledg cannot know from the books, the same for every period of a
 * form: shown with the worksheet so the user completes the return.
 */
export const NOT_FROM_THE_BOOKS: Record<VatForm, string[]> = {
  CA3: [
    'Les opérations qui ne sont pas comptabilisées dans Kledg, ou comptabilisées après la préparation.',
    'La ventilation des ventes sans TVA entre exportations (E1), livraisons intracommunautaires (F2) et autres opérations non imposables (E2) : Kledg les place en E2.',
    'Les autres opérations imposables de la ligne A2 (cessions d’immobilisations, livraisons à soi-même, sous-traitance du BTP en autoliquidation) : Kledg les compte en A1, sauf une cession d’immobilisation comptabilisée seule dans son écriture au compte 757 ou 775, une livraison à soi-même d’immobilisation comptabilisée seule dans son écriture au compte 72, et un achat en France dont la société est redevable, autoliquidé au sous-compte 44573 (44526 avant), portés en A2.',
    'Les achats auprès d’un assujetti non établi en France de l’article 283-1 (ligne B4) : Kledg les lit sur le sous-compte 44576 (44528 avant) ; comptabilisés au 4452 sans sous-compte, ils comptent comme des acquisitions intracommunautaires (B2) ou des services (A3). Les importations (A4, I1 à I6) : Kledg les lit sur le sous-compte 44575 (44527 avant), avec une base en charges (6) ou immobilisations (2) dans la même écriture ; les taux de 8,5 % et 1,05 % (I3, I6) se remplissent à la main.',
    'Les régularisations des lignes 5B et 2C et la demande de remboursement (ligne 26, à indiquer avec le dépôt).',
    'Les régimes particuliers : TVA sur la marge (biens d’occasion, agences de voyage, terrains à bâtir), opérations dans les DOM ou en Corse, produits pétroliers, droits d’auteur, anciens taux.',
    'Les déductions limitées (véhicules de tourisme, logement) : Kledg reprend la TVA comptabilisée en 4456. Le coefficient de taxation d’un assujetti partiel (ligne 22A) est celui de la page Coefficient de déduction de TVA.',
    'Les taxes assimilées de l’annexe 3310 A (ligne 29), l’accise sur les énergies (lignes X à Z), l’option pour le paiement consolidé d’un groupe (lignes AA et AB) et les opérations des lignes A5, B1, B3, E4 à E6, F1, F3 à F7 et F9 (régimes suspensifs, produits pétroliers, énergie achetée ou vendue hors de France, achats en franchise, assujetti unique) : ni les comptes ni les factures ne les distinguent. Saisissez-les dans « Montants hors comptabilité » : les taxes assimilées et l’accise due s’ajoutent au total à payer (ligne 32), le crédit d’accise imputé diminue la ligne 28. Sans saisie, Kledg calcule ces deux lignes sans eux.',
  ],
  CA12: [
    'Les opérations qui ne sont pas comptabilisées dans Kledg, ou comptabilisées après la préparation.',
    'La ventilation des ventes sans TVA entre exportations (02), livraisons intracommunautaires (04) et autres opérations non imposables (03) : Kledg les place en 03.',
    'Les cessions d’immobilisations (ligne 11) et les livraisons à soi-même (ligne 12) : Kledg les compte avec les ventes au taux correspondant. Seules une cession comptabilisée seule dans son écriture au compte 757 ou 775 (ligne 11) et une livraison à soi-même d’immobilisation comptabilisée seule dans son écriture au compte 72 (ligne 12) y sont portées et retirées de la base des acomptes (ligne 57).',
    'Les importations : la CA12 n’a pas de ligne d’importation, une société qui importe déclare au réel normal (CGI, art. 287). La TVA du sous-compte 44575 (44527 avant) reste à répartir.',
    'Les achats auprès d’un assujetti non établi en France de l’article 283-1 (ligne AB) : Kledg les lit sur le sous-compte 44576 (44528 avant) ; comptabilisés au 4452 sans sous-compte, ils comptent comme des acquisitions intracommunautaires (lignes de taux) ou des services (AC).',
    'Les régimes particuliers : TVA sur la marge, opérations dans les DOM ou en Corse, produits pétroliers, anciens taux.',
    'La déduction forfaitaire (ligne 21) et les déductions limitées : Kledg reprend la TVA comptabilisée en 4456. Le coefficient de taxation d’un assujetti partiel (ligne 25A) est celui de la page Coefficient de déduction de TVA.',
    'Les taxes assimilées (lignes 36 à 94), l’accise sur les énergies et les opérations des lignes 01, 3B, 4B et 4D (achats en franchise, produits pétroliers, ventes d’un assujetti non établi en France, énergie vendue hors de France) : ni les comptes ni les factures ne les distinguent. Saisissez-les dans « Montants hors comptabilité » : les taxes assimilées et l’accise due s’ajoutent au total à payer (ligne 56), le crédit d’accise imputé diminue la ligne 54. Sans saisie, Kledg calcule ces deux lignes sans eux.',
    'Les remboursements provisionnels (ligne 17), les sommes des lignes AD et AE, le crédit imputé sur les prochains acomptes (ligne 52, imprimé n° 3516), la demande de remboursement (cadre VII, à indiquer avec le dépôt).',
    'Les acomptes restant dus (colonne 2 de la ligne 30) : Kledg reprend les acomptes payés, comptabilisés au compte 44581.',
  ],
}
