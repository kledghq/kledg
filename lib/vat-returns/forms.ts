/**
 * The lines of the two VAT return forms Kledg prepares, with the box codes
 * printed next to them (the codes the online form and the EDI file use).
 * The box codes come from @kledg/law (`codeDeCase` of each cadre) for the
 * millésime below; the lines and labels follow the forms and their notices:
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

import * as Ca3_cadre_a from '@kledg/law/Ca3_cadre_a'
import * as Ca3_cadre_a_types from '@kledg/law/Ca3_cadre_a_types'
import * as Ca3_cadre_b from '@kledg/law/Ca3_cadre_b'
import * as Ca3_cadre_b_types from '@kledg/law/Ca3_cadre_b_types'
import * as Ca12_cadre_i from '@kledg/law/Ca12_cadre_i'
import * as Ca12_cadre_i_types from '@kledg/law/Ca12_cadre_i_types'
import * as Ca12_cadre_ii from '@kledg/law/Ca12_cadre_ii'
import * as Ca12_cadre_ii_types from '@kledg/law/Ca12_cadre_ii_types'
import * as Ca12_cadre_iii from '@kledg/law/Ca12_cadre_iii'
import * as Ca12_cadre_iii_types from '@kledg/law/Ca12_cadre_iii_types'
import * as Ca12_cadre_vi from '@kledg/law/Ca12_cadre_vi'
import * as Ca12_cadre_vi_types from '@kledg/law/Ca12_cadre_vi_types'
import { nearestHeldMillesime } from '@/lib/forms/millesime'
import { holdsMillesime, millesimeIn, type MillesimeDispatch } from '@/lib/law/millesime'
import { UNIT, decimal, integer, money, option, optional } from '@kledg/law/valeurs'
import * as Ca3_2026_cadre_a from '@kledg/law/Ca3_2026_cadre_a'
import * as Ca12_2026_cadre_i from '@kledg/law/Ca12_2026_cadre_i'
import * as A3310_2026_taxes from '@kledg/law/A3310_2026_taxes'
import * as Avis3514_2015_avis from '@kledg/law/Avis3514_2015_avis'
import * as Demande3519_2017_demande from '@kledg/law/Demande3519_2017_demande'
import type { VatForm } from './periods'
import * as Cgi_287 from '@kledg/law/Cgi_287'
import * as Cgi_293_b from '@kledg/law/Cgi_293_b'
import * as Cgian2_242_0_c from '@kledg/law/Cgian2_242_0_c'
import { lawText, type Citation, type TextSource } from '@/lib/law/text-source'

/**
 * The millésime of the forms these lines and box codes are read from: the
 * form-level modules Ca3_cadre_* and Ca12_cadre_* of @kledg/law run the
 * modules of this millésime, whose scopes also compute the totals
 * (compute.ts).
 */
export const VAT_FORMS_MILLESIME = 2026

/** VAT_FORMS_MILLESIME as `millesimeIn` of a form-level module; throws when the module does not hold it. */
export function vatFormsMillesimeIn(module: MillesimeDispatch, form: '3310-CA3-SD' | '3517-S-SD') {
  return millesimeIn(module, VAT_FORMS_MILLESIME, form)
}

/** A line of a module as printed: LigneA1 gives A1, Ligne9B gives 9B, L57 (cadre VI of the CA12) gives 57. */
export const printedLine = (line: { tag: string }) => line.tag.replace(/^Ligne|^L/, '')

/** Every line of a line enumeration of a module, with the box code the form prints next to it (without leading zeros), keyed by the line as printed. */
function codesOf<E extends { tag: string }>(lines: Record<string, (v: typeof UNIT) => E>, codeOf: (line: E) => bigint): Record<string, number> {
  return Object.fromEntries(Object.values(lines).map((ctor) => {
    const line = ctor(UNIT)
    return [printedLine(line), Number(codeOf(line))]
  }))
}

/** A source of the worksheet; an article @kledg/law holds is cited through its module (lawText), read on the last day of the period. */
export type VatSource = TextSource

export const VAT_SOURCES = {
  ca3Form: { label: `Formulaire ${Ca3_2026_cadre_a.formulaire.form} (cerfa n° ${Ca3_2026_cadre_a.formulaire.cerfa})`, url: Ca3_2026_cadre_a.formulaire.url },
  ca3Notice: { label: `Notice 3310-NOT-CA3-SD (n° ${Ca3_2026_cadre_a.formulaire.notice})`, url: Ca3_2026_cadre_a.formulaire.noticeUrl },
  ca12Form: { label: `Formulaire ${Ca12_2026_cadre_i.formulaire.form} CA12 (cerfa n° ${Ca12_2026_cadre_i.formulaire.cerfa})`, url: Ca12_2026_cadre_i.formulaire.url },
  ca12Notice: { label: `Notice 3517-S-NOT-SD (n° ${Ca12_2026_cadre_i.formulaire.notice})`, url: Ca12_2026_cadre_i.formulaire.noticeUrl },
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
  cgiAnn2Art2420C: lawText('CGI, annexe II, art. 242-0 C (montant minimal d’une demande de remboursement de crédit de TVA)', Cgian2_242_0_c),
  cgi287: lawText('CGI, art. 287', Cgi_287),
  cgi293B: lawText('CGI, art. 293 B (franchise en base)', Cgi_293_b),
  bofipFranchise: {
    label: 'BOI-TVA-DECLA-40 (franchise en base)',
    url: 'https://bofip.impots.gouv.fr/bofip/218-PGP.html/identifiant=BOI-TVA-DECLA-40-20170705',
  },
  pcg944: { label: 'PCG, art. 1214-44 (comptes de taxes sur le chiffre d’affaires)', url: 'https://www.anc.gouv.fr/normes-comptables-francaises/reglements-de-lanc' },
} as const satisfies Record<string, Citation>

/**
 * The forms of the documents that go with a return (annexes.ts, imports.ts),
 * as the worksheets cite them: cerfa, notice and PDF from the `formulaire` of
 * each form module; the wording of the label stays here.
 */
export const FORM_SOURCES = {
  a3310: [
    { label: `Formulaire ${A3310_2026_taxes.formulaire.form} (cerfa n° ${A3310_2026_taxes.formulaire.cerfa})`, url: A3310_2026_taxes.formulaire.url },
    { label: `Notice 3310-NOT-CA3-SD (n° ${A3310_2026_taxes.formulaire.notice}), VI`, url: A3310_2026_taxes.formulaire.noticeUrl },
  ],
  ca12: [
    { label: `Formulaire ${Ca12_2026_cadre_i.formulaire.form} CA12 / CA12E (cerfa n° ${Ca12_2026_cadre_i.formulaire.cerfa})`, url: Ca12_2026_cadre_i.formulaire.url },
    { label: `Notice 3517-S-NOT-SD (n° ${Ca12_2026_cadre_i.formulaire.notice})`, url: Ca12_2026_cadre_i.formulaire.noticeUrl },
  ],
  avis3514: [{ label: `Formulaire ${Avis3514_2015_avis.formulaire.form} (cerfa n° ${Avis3514_2015_avis.formulaire.cerfa})`, url: Avis3514_2015_avis.formulaire.url }],
  demande3519: [{ label: `Formulaire ${Demande3519_2017_demande.formulaire.form} (cerfa n° ${Demande3519_2017_demande.formulaire.cerfa})`, url: Demande3519_2017_demande.formulaire.url }],
} as const satisfies Record<string, readonly VatSource[]>

export interface FormLineDef {
  code: string
  /** Box code of the form (0207...), null for a total the form computes. */
  box: string | null
  label: string
  /** 'base-tax': base and tax columns; 'base': a base only; 'amount': one amount. */
  columns: 'base-tax' | 'base' | 'amount'
}

/** The box codes of the CA3 (cadres A and B) and of the CA12 (cadres I, II, III and VI), as the EDI-TVA and EFI channels take them (`codeDeCase` of each cadre). */
const CA3_BOX_CODES = {
  ...codesOf(Ca3_cadre_a_types.LigneDuCadreA, (l) => Ca3_cadre_a.codeDeCase({ millesimeIn: vatFormsMillesimeIn(Ca3_cadre_a, '3310-CA3-SD'), ligneIn: l }).code),
  ...codesOf(Ca3_cadre_b_types.LigneDuCadreB, (l) => Ca3_cadre_b.codeDeCase({ millesimeIn: vatFormsMillesimeIn(Ca3_cadre_b, '3310-CA3-SD'), ligneIn: l }).code),
}
const CA12_BOX_CODES = {
  ...codesOf(Ca12_cadre_i_types.LigneDuCadreI, (l) => Ca12_cadre_i.codeDeCase({ millesimeIn: vatFormsMillesimeIn(Ca12_cadre_i, '3517-S-SD'), ligneIn: l }).code),
  ...codesOf(Ca12_cadre_ii_types.LigneDuCadreII, (l) => Ca12_cadre_ii.codeDeCase({ millesimeIn: vatFormsMillesimeIn(Ca12_cadre_ii, '3517-S-SD'), ligneIn: l }).code),
  ...codesOf(Ca12_cadre_iii_types.LigneDuCadreIII, (l) => Ca12_cadre_iii.codeDeCase({ millesimeIn: vatFormsMillesimeIn(Ca12_cadre_iii, '3517-S-SD'), ligneIn: l }).code),
  ...codesOf(Ca12_cadre_vi_types.LigneDuCadreVI, (l) => Ca12_cadre_vi.codeDeCase({ millesimeIn: vatFormsMillesimeIn(Ca12_cadre_vi, '3517-S-SD'), ligneIn: l }).code),
}

/**
 * Where a VAT return puts the refund request and its neighbours, the energy
 * excise and the taxes assimilées, as the Catala of the form says
 * (`ouSeDeclarent` of Ca3_cadre_b and Ca12_cadre_vi): lines as
 * printed ('26', 'X4').
 */
export interface VatReturnLines {
  refund: {
    /** The line of the refund requested: CA3 26, CA12 50. */
    line: string
    /** The form the request is made on: 3519 for the CA3; null on the CA12, which holds it. */
    form: '3519' | null
    /** The cadre of the return that holds the request: VII on the CA12; null on the CA3. */
    cadre: 'VII' | null
    /** The credit the request may not exceed: CA3 25, CA12 49 (report of line 35). */
    creditLine: string
    /** The line of the statement the credit comes from: CA3 25, CA12 35. */
    statementLine: string
    /** The credit carried forward: CA3 27, CA12 51. */
    carriedLine: string
    /** Where the credit carried goes on the next return: CA3 22, CA12 24. */
    nextReturnLine: string
    /** The amounts are in whole euros (arrondis fiscaux of the notice). */
    unit: 'euro'
  }
  /** Energy excise totals the declarant reports (X4, Y4, Z4) and where they go (X5, Z5). */
  excise: { creditTotalLine: string; imputedLine: string; remainderTotalLine: string; dueTotalLine: string; dueLine: string }
  /** The line of the assimilated taxes (CA3 29, CA12 55) and the annex that computes them on the CA3 (3310 A). */
  assimilatedTaxes: { line: string; annex: '3310 A' | null }
  /** CA12: the line of the base of the next year's instalments (57); null on the CA3. */
  instalmentBaseLine: string | null
}

const ca3Where = Ca3_cadre_b.ouSeDeclarent({ millesimeIn: vatFormsMillesimeIn(Ca3_cadre_b, '3310-CA3-SD') })
const ca12Where = Ca12_cadre_vi.ouSeDeclarent({ millesimeIn: vatFormsMillesimeIn(Ca12_cadre_vi, '3517-S-SD') })

export const VAT_RETURN_LINES: Record<VatForm, VatReturnLines> = {
  CA3: {
    refund: {
      line: printedLine(ca3Where.ligneDuRemboursement),
      form: ca3Where.formulaireDeLaDemande.tag === 'Formulaire3519' ? '3519' : null,
      cadre: null,
      creditLine: printedLine(ca3Where.ligneDuCredit),
      statementLine: printedLine(ca3Where.ligneDuCredit),
      carriedLine: printedLine(ca3Where.ligneDuCreditReporte),
      nextReturnLine: printedLine(ca3Where.ligneDuReportSuivant),
      unit: 'euro',
    },
    excise: {
      creditTotalLine: printedLine(ca3Where.totalDuCreditDAccise),
      imputedLine: printedLine(ca3Where.ligneDuCreditDAcciseImpute),
      remainderTotalLine: printedLine(ca3Where.totalDuReliquatDAccise),
      dueTotalLine: printedLine(ca3Where.totalDeLAcciseDue),
      dueLine: printedLine(ca3Where.ligneDeLAcciseDue),
    },
    assimilatedTaxes: { line: printedLine(ca3Where.ligneDesTaxesAssimilees), annex: ca3Where.annexeDesTaxesAssimilees.tag === 'Annexe3310A' ? '3310 A' : null },
    instalmentBaseLine: null,
  },
  CA12: {
    refund: {
      line: printedLine(ca12Where.ligneDuRemboursement),
      form: null,
      cadre: ca12Where.cadreDeLaDemande.tag === 'CadreVII' ? 'VII' : null,
      creditLine: printedLine(ca12Where.ligneDuSoldeExcedentaire),
      statementLine: printedLine(ca12Where.ligneDuDecompte),
      carriedLine: printedLine(ca12Where.ligneDuCreditReporte),
      nextReturnLine: printedLine(ca12Where.ligneDuReportSuivant),
      unit: 'euro',
    },
    excise: {
      creditTotalLine: printedLine(ca12Where.totalDuCreditDAccise),
      imputedLine: printedLine(ca12Where.ligneDuCreditDAcciseImpute),
      remainderTotalLine: printedLine(ca12Where.totalDuReliquatDAccise),
      dueTotalLine: printedLine(ca12Where.totalDeLAcciseDue),
      dueLine: printedLine(ca12Where.ligneDeLAcciseDue),
    },
    assimilatedTaxes: { line: printedLine(ca12Where.ligneDesTaxesAssimilees), annex: null },
    instalmentBaseLine: printedLine(ca12Where.ligneDeLaBaseDesAcomptes),
  },
}

/** A line with the box code the form prints next to it (four digits, 0207), null for a total the form computes and numbers with no code. */
const lineOf = (codes: Record<string, number>) => (code: string, label: string, columns: FormLineDef['columns']): FormLineDef => ({
  code,
  box: codes[code] === undefined ? null : String(codes[code]).padStart(4, '0'),
  label,
  columns,
})
const ca3Line = lineOf(CA3_BOX_CODES)
const ca12Line = lineOf(CA12_BOX_CODES)

/** CA3 lines Kledg fills or lists, in the order of the form. */
// LAW-IN-KLEDG: the labels and columns of the lines of the 3310-CA3-SD 2026 (cerfa n° 10963*31), as printed: the modules Ca3_2026_cadre_a and Ca3_2026_cadre_b give the lines and their codes, not their labels
export const CA3_LINES = {
  A1: ca3Line('A1', 'Ventes, prestations de services', 'base'),
  A2: ca3Line('A2', 'Autres opérations imposables', 'base'),
  A3: ca3Line('A3', 'Achats de prestations de services réalisés auprès d’un assujetti non établi en France (article 283-2 du CGI)', 'base'),
  A4: ca3Line('A4', 'Importations (autres que les produits pétroliers)', 'base'),
  A5: ca3Line('A5', 'Sorties de régime fiscal suspensif (autres que les produits pétroliers) et sorties de régime particulier douanier uniquement lorsque des livraisons ont eu lieu en cours de régime', 'base'),
  B1: ca3Line('B1', 'Mises à la consommation de produits pétroliers', 'base'),
  B2: ca3Line('B2', 'Acquisitions intracommunautaires', 'base'),
  B3: ca3Line('B3', 'Achats d’électricité, de gaz naturel, de chaleur ou de froid imposables en France', 'base'),
  B4: ca3Line('B4', 'Achats de biens ou de prestations de services réalisés auprès d’un assujetti non établi en France (article 283-1 du CGI)', 'base'),
  B5: ca3Line('B5', 'Régularisations', 'base'),
  E1: ca3Line('E1', 'Exportations hors UE', 'base'),
  E2: ca3Line('E2', 'Autres opérations non imposables', 'base'),
  E3: ca3Line('E3', 'Ventes à distance taxables dans un autre État membre au profit des personnes non assujetties, ventes B to C', 'base'),
  E4: ca3Line('E4', 'Importations (autres que les produits pétroliers) non taxées', 'base'),
  E5: ca3Line('E5', 'Sorties de régime fiscal suspensif (autres que les produits pétroliers) non taxées', 'base'),
  E6: ca3Line('E6', 'Importations placées sous régime fiscal suspensif (autres que les produits pétroliers)', 'base'),
  F1: ca3Line('F1', 'Acquisitions intracommunautaires non taxées', 'base'),
  F2: ca3Line('F2', 'Livraisons intracommunautaires à destination d’une personne assujettie, ventes B to B', 'base'),
  F3: ca3Line('F3', 'Livraisons d’électricité, de gaz naturel, de chaleur ou de froid non imposables en France', 'base'),
  F4: ca3Line('F4', 'Mises à la consommation de produits pétroliers non taxées', 'base'),
  F5: ca3Line('F5', 'Importations de produits pétroliers placées sous régime fiscal suspensif', 'base'),
  F6: ca3Line('F6', 'Achats en franchise', 'base'),
  F7: ca3Line('F7', 'Ventes de biens ou prestations de services réalisées par un assujetti non établi en France (article 283-1 du CGI)', 'base'),
  F8: ca3Line('F8', 'Régularisations des opérations non taxées', 'base'),
  F9: ca3Line('F9', 'Opérations internes réalisées entre membres d’un assujetti unique', 'base'),
  L08: ca3Line('08', 'Taux normal 20 %', 'base-tax'),
  L09: ca3Line('09', 'Taux réduit 5,5 %', 'base-tax'),
  L9B: ca3Line('9B', 'Taux réduit 10 %', 'base-tax'),
  T2: ca3Line('T2', 'Opérations réalisées dans les DOM et imposables au taux de 1,05 %', 'base-tax'),
  T6: ca3Line('T6', 'Opérations réalisées en France continentale au taux de 2,1 %', 'base-tax'),
  I1: ca3Line('I1', 'Importations, taux normal 20 %', 'base-tax'),
  I2: ca3Line('I2', 'Importations, taux réduit 10 %', 'base-tax'),
  I3: ca3Line('I3', 'Importations, taux de 8,5 %', 'base-tax'),
  I4: ca3Line('I4', 'Importations, taux réduit 5,5 %', 'base-tax'),
  I5: ca3Line('I5', 'Importations, taux réduit 2,1 %', 'base-tax'),
  I6: ca3Line('I6', 'Importations, taux de 1,05 %', 'base-tax'),
  L15: ca3Line('15', 'TVA antérieurement déduite à reverser', 'amount'),
  L5B: ca3Line('5B', 'Sommes à ajouter, y compris acompte congés', 'amount'),
  L16: ca3Line('16', 'Total de la TVA brute due (lignes 08 à 5B)', 'amount'),
  L17: ca3Line('17', 'Dont TVA sur acquisitions intracommunautaires', 'amount'),
  L19: ca3Line('19', 'Biens constituant des immobilisations', 'amount'),
  L20: ca3Line('20', 'Autres biens et services', 'amount'),
  L21: ca3Line('21', 'Autre TVA à déduire', 'amount'),
  L22: ca3Line('22', 'Report du crédit apparaissant ligne 27 de la précédente déclaration', 'amount'),
  L2C: ca3Line('2C', 'Sommes à imputer, y compris acompte congés', 'amount'),
  L23: ca3Line('23', 'Total TVA déductible (lignes 19 à 2C)', 'amount'),
  L24: ca3Line('24', 'Dont TVA déductible sur importations hors produits pétroliers', 'amount'),
  L25: ca3Line('25', 'Crédit de TVA (ligne 23 - ligne 16)', 'amount'),
  TD: ca3Line('TD', 'TVA due (ligne 16 - ligne 23)', 'amount'),
  L26: ca3Line('26', 'Remboursement de crédit de TVA demandé sur formulaire n° 3519', 'amount'),
  AA: ca3Line('AA', 'Crédit de TVA transféré à la société tête de groupe sur la déclaration récapitulative 3310-CA3G', 'amount'),
  L27: ca3Line('27', 'Crédit de TVA à reporter (ligne 25 - ligne 26)', 'amount'),
  X4: ca3Line('X4', 'Total des crédits d’accise sur les énergies constatés par les consommateurs (lignes X1 à XA et M1 à M3, colonne a)', 'amount'),
  X5: ca3Line('X5', 'Crédit d’accise sur les énergies des consommateurs imputé sur la TVA (report de la ligne X4)', 'amount'),
  L28: ca3Line('28', 'TVA nette due (ligne TD - ligne X5)', 'amount'),
  L29: ca3Line('29', 'Taxes assimilées calculées sur l’annexe n° 3310 A', 'amount'),
  Z4: ca3Line('Z4', 'Total de l’accise sur les énergies due par les consommateurs (lignes Z1 à ZB)', 'amount'),
  Z5: ca3Line('Z5', 'Total de l’accise sur les énergies dû par les consommateurs (report de la ligne Z4)', 'amount'),
  AB: ca3Line('AB', 'Total à payer acquitté par la société tête de groupe sur la déclaration récapitulative 3310-CA3G (lignes 28 + 29 + Z5)', 'amount'),
  L32: ca3Line('32', 'Total à payer (lignes 28 + 29 + Z5 - AB)', 'amount'),
} as const

/** CA12 lines Kledg fills or lists, in the order of the form. */
// LAW-IN-KLEDG: the labels and columns of the lines of the 3517-S-SD 2026 (cerfa n° 11417*27), as printed: the modules Ca12_2026_cadre_* give the lines and their codes, not their labels
export const CA12_LINES = {
  L01: ca12Line('01', 'Achats en franchise', 'base'),
  L02: ca12Line('02', 'Exportations hors UE', 'base'),
  L03: ca12Line('03', 'Autres opérations non imposables', 'base'),
  L3A: ca12Line('3A', 'Ventes à distance taxables dans un autre État membre au profit de personnes non assujetties', 'base'),
  L3B: ca12Line('3B', 'Mises à la consommation de produits pétroliers', 'base'),
  L04: ca12Line('04', 'Livraisons intracommunautaires à destination d’une personne assujettie', 'base'),
  L4B: ca12Line('4B', 'Ventes de biens ou prestations de services réalisées par un assujetti non établi en France (article 283-1 du CGI)', 'base'),
  L4D: ca12Line('4D', 'Livraisons d’électricité, de gaz naturel, de chaleur ou de froid non imposables en France', 'base'),
  L5A: ca12Line('5A', 'Taux normal 20 %', 'base-tax'),
  L5B: ca12Line('5B', 'Taux normal 20 % sur les produits pétroliers', 'base-tax'),
  L06: ca12Line('06', 'Taux réduit 5,5 %', 'base-tax'),
  L6C: ca12Line('6C', 'Taux réduit 10 %', 'base-tax'),
  L07: ca12Line('07', 'DOM, taux normal 8,5 %', 'base-tax'),
  L08: ca12Line('08', 'DOM, taux réduit 2,1 %', 'base-tax'),
  L09: ca12Line('09', 'Opérations imposables à un taux particulier', 'base-tax'),
  L9A: ca12Line('9A', 'Taux réduit 13 % sur les produits pétroliers', 'base-tax'),
  L10: ca12Line('10', 'Anciens taux', 'base-tax'),
  AA: ca12Line('AA', 'Achats d’électricité, de gaz naturel, de chaleur ou de froid imposables en France', 'base-tax'),
  AB: ca12Line('AB', 'Achats de biens ou de prestations de services réalisés auprès d’un assujetti non établi en France (article 283-1 du CGI)', 'base-tax'),
  AC: ca12Line('AC', 'Achats de prestations de services auprès d’un assujetti non établi en France (article 283-2 du CGI)', 'base-tax'),
  L11: ca12Line('11', 'Cessions d’immobilisations', 'base-tax'),
  L12: ca12Line('12', 'Livraisons à soi-même', 'base-tax'),
  L13: ca12Line('13', 'Autres opérations imposables', 'base-tax'),
  L16: ca12Line('16', 'Total de la taxe due (lignes 5A à 13)', 'amount'),
  L17: ca12Line('17', 'Remboursements provisionnels obtenus en cours d’année ou d’exercice', 'amount'),
  L18: ca12Line('18', 'TVA antérieurement déduite à reverser', 'amount'),
  AD: ca12Line('AD', 'Sommes à ajouter', 'amount'),
  L19: ca12Line('19', 'Total de la TVA brute due (lignes 16 + 17 + 18 + AD)', 'amount'),
  L20: ca12Line('20', 'Déductions sur factures', 'amount'),
  L21: ca12Line('21', 'Déductions forfaitaires', 'amount'),
  L22: ca12Line('22', 'Total (lignes 20 + 21)', 'amount'),
  L23: ca12Line('23', 'TVA déductible sur immobilisations', 'amount'),
  L24: ca12Line('24', 'Crédit antérieur non imputé et non remboursé', 'amount'),
  L25: ca12Line('25', 'Omissions ou compléments de déductions', 'amount'),
  AE: ca12Line('AE', 'Sommes à imputer', 'amount'),
  L26: ca12Line('26', 'Total de la TVA déductible (lignes 22 + 23 + 24 + 25 + AE)', 'amount'),
  L2E: ca12Line('2E', 'Dont TVA déductible sur les produits pétroliers', 'amount'),
  L28: ca12Line('28', 'TVA due (ligne 19 - ligne 26)', 'amount'),
  L29: ca12Line('29', 'Crédit (ligne 26 - ligne 19)', 'amount'),
  L30: ca12Line('30', 'Acomptes payés et / ou restant dus', 'amount'),
  L33: ca12Line('33', 'Solde dû (ligne 28 - lignes 29 et 30)', 'amount'),
  L34: ca12Line('34', 'Excédent de versement (ligne 30 - ligne 28)', 'amount'),
  L35: ca12Line('35', 'Solde excédentaire (lignes 29 + 34)', 'amount'),
  L49: ca12Line('49', 'Solde excédentaire (report de la ligne 35)', 'amount'),
  L50: ca12Line('50', 'Remboursement de crédit de TVA demandé au cadre VII', 'amount'),
  L51: ca12Line('51', 'Crédit à reporter ligne 24 de la prochaine déclaration CA12', 'amount'),
  L52: ca12Line('52', 'Crédit imputé sur les prochains acomptes', 'amount'),
  X4: ca12Line('X4', 'Total des crédits d’accise sur les énergies constatés par les consommateurs (colonne a)', 'amount'),
  X5: ca12Line('X5', 'Crédit d’accise sur les énergies des consommateurs imputé sur la TVA (report de la ligne X4)', 'amount'),
  Y5: ca12Line('Y5', 'Remboursement de reliquat d’accise sur les énergies demandé par les consommateurs (report de la ligne Y4)', 'amount'),
  L54: ca12Line('54', 'TVA nette due (ligne 33 - ligne X5)', 'amount'),
  L55: ca12Line('55', 'Taxes assimilées (total lignes 36 à 94)', 'amount'),
  Z4: ca12Line('Z4', 'Total de l’accise sur les énergies due par les consommateurs', 'amount'),
  Z5: ca12Line('Z5', 'Total de l’accise sur les énergies dû par les consommateurs (report de la ligne Z4)', 'amount'),
  L56: ca12Line('56', 'Total à payer (lignes 54 + 55 + Z5)', 'amount'),
  L57: ca12Line('57', 'Base de calcul des acomptes dus au titre de l’exercice suivant : TVA [ligne 16 - (lignes 11 + 12 + 22)]', 'amount'),
  VIIa: ca12Line('VII a', 'Demande de remboursement : crédit remboursable dégagé à la clôture (ligne 29)', 'amount'),
  VIIb: ca12Line('VII b', 'Demande de remboursement : excédent de versement dégagé (ligne 34)', 'amount'),
  VIIc: ca12Line('VII c', 'Demande de remboursement : maximum remboursable (a + b)', 'amount'),
  VIId: ca12Line('VII d', 'Demande de remboursement : remboursement demandé', 'amount'),
  VIIe: ca12Line('VII e', 'Demande de remboursement : crédit reportable (c - d)', 'amount'),
} as const

/** The line of a form with that code: the law names a line Kledg does not list is a bug. */
function lineByCode(lines: Record<string, FormLineDef>, code: string, form: string): FormLineDef {
  const def = Object.values(lines).find((l) => l.code === code)
  if (!def) throw new Error(`Aucune ligne ${code} du formulaire ${form} dans Kledg.`)
  return def
}

/**
 * An operation whose line the notices of the CA3 and the CA12 name (the
 * `OperationParticuliere` of Ca3_cadre_a): a disposal of a fixed asset,
 * an import other than petroleum products, services bought from a supplier
 * not established in France (CGI 259, 1° and 283, 2), a taxable intra-EU
 * acquisition, a purchase of CGI 283, 1, second paragraph, services to a
 * customer established abroad, a distance sale taxable in the member state
 * of arrival, an exempt intra-EU supply.
 */
export type VatReturnOperation =
  | 'fixedAssetDisposal'
  | 'import'
  | 'serviceFromNonEstablished'
  | 'intraEuAcquisition'
  | 'purchaseFromNonEstablished283_1'
  | 'serviceToForeignCustomer'
  | 'distanceSaleTaxedElsewhere'
  | 'intraEuSupply'

const OPERATIONS: Record<VatReturnOperation, Ca3_cadre_a_types.OperationParticuliere> = {
  fixedAssetDisposal: Ca3_cadre_a_types.OperationParticuliere.CessionDImmobilisation(UNIT),
  import: Ca3_cadre_a_types.OperationParticuliere.Importation(UNIT),
  serviceFromNonEstablished: Ca3_cadre_a_types.OperationParticuliere.AchatDePrestationsAUnNonEtabli(UNIT),
  intraEuAcquisition: Ca3_cadre_a_types.OperationParticuliere.AcquisitionIntracommunautaire(UNIT),
  purchaseFromNonEstablished283_1: Ca3_cadre_a_types.OperationParticuliere.AchatAUnNonEtabliArticle283_1(UNIT),
  serviceToForeignCustomer: Ca3_cadre_a_types.OperationParticuliere.PrestationAUnPreneurEtabliALEtranger(UNIT),
  distanceSaleTaxedElsewhere: Ca3_cadre_a_types.OperationParticuliere.VenteADistanceTaxableDansUnAutreEtat(UNIT),
  intraEuSupply: Ca3_cadre_a_types.OperationParticuliere.LivraisonIntracommunautaire(UNIT),
}

/**
 * Where the CA3 of the millésime places an operation (`ligneDeLOperation` of
 * Ca3_cadre_a, notice 3310-NOT-CA3-SD): the line of its base (A2 for
 * a disposal of a fixed asset, A3 for services bought from a supplier not
 * established in France, A4 for an import, B2 for an intra-EU acquisition,
 * B4 for a purchase of CGI 283, 1, E2 for services to a customer established
 * abroad, E3 for distance sales taxable in another member state, F2 for
 * intra-EU supplies), the line of the VAT deducted on an import (24) and the
 * line of the VAT due on intra-EU acquisitions (17).
 */
export function ca3OperationLines(operation: VatReturnOperation): { base: FormLineDef; deductibleVat: FormLineDef | null; dueVat: FormLineDef | null } {
  const baseLine = printedLine(Ca3_cadre_a.ligneDeLOperation({ millesimeIn: vatFormsMillesimeIn(Ca3_cadre_a, '3310-CA3-SD'), operationIn: OPERATIONS[operation] }).ligne)
  // The VAT deducted on an import (24) and the VAT due on intra-EU acquisitions (17), cadre B
  const deductibleVat = operation === 'import' ? lineByCode(CA3_LINES, printedLine(Ca3_cadre_b.ligneDeLaTvaDeductibleSurImportations({ millesimeIn: vatFormsMillesimeIn(Ca3_cadre_b, '3310-CA3-SD') }).ligne), '3310-CA3-SD') : null
  const dueVat = operation === 'intraEuAcquisition' ? lineByCode(CA3_LINES, printedLine(Ca3_cadre_b.ligneDeLaTvaDesAcquisitionsIntracommunautaires({ millesimeIn: vatFormsMillesimeIn(Ca3_cadre_b, '3310-CA3-SD') }).ligne), '3310-CA3-SD') : null
  return { base: lineByCode(CA3_LINES, baseLine, '3310-CA3-SD'), deductibleVat, dueVat }
}

/** The line of the CA12 of the millésime for the disposals of fixed assets, left out of the base of the acomptes (`ligneDesCessionsDImmobilisations` of Ca12_cadre_i, notice 3517-S-NOT-SD: 11). */
export function ca12DisposalLineDef(): FormLineDef {
  return lineByCode(CA12_LINES, printedLine(Ca12_cadre_i.ligneDesCessionsDImmobilisations({ millesimeIn: vatFormsMillesimeIn(Ca12_cadre_i, '3517-S-SD') }).ligne), '3517-S-SD')
}

/** Line 58 of the CA12: the July and December acomptes line 30 deducts, with their year, ticked as the form asks. */
export interface Ca12Line58 {
  /** The year of the July acompte deducted, null when its box stays blank. */
  julyYear: number | null
  decemberYear: number | null
  /** A box is ticked exactly when line 30 carries an amount (`acomptesDeduits` of Ca12_cadre_vi). */
  consistent: boolean
}

/**
 * Line 58 of the CA12 of the millésime (`acomptesDeduits` of Ca12_cadre_vi,
 * form 3517-S-SD: « cochez les cases correspondant aux acomptes déduits
 * l. 30. Précisez l'année »), from the acomptes paid of line 30 (44581 net
 * debits) and their days. Which acompte a payment settles is Kledg's reading
 * of its day: December pays the acompte of December, July to November the
 * acompte of July of the same year, January to June the acompte of December
 * of the year before (paid late).
 */
export function ca12Line58(payments: ReadonlyArray<{ date: string; cents: number }>, line30Cents: number): Ca12Line58 {
  let julyYear: number | null = null
  let decemberYear: number | null = null
  for (const payment of payments) {
    if (payment.cents <= 0) continue
    const year = Number(payment.date.slice(0, 4))
    const month = Number(payment.date.slice(5, 7))
    if (month === 12) decemberYear = Math.max(decemberYear ?? year, year)
    else if (month >= 7) julyYear = Math.max(julyYear ?? year, year)
    else decemberYear = Math.max(decemberYear ?? year - 1, year - 1)
  }
  const year = (y: number | null, name: string) => option(y === null ? null : integer(y, name))
  const law = Ca12_cadre_vi.acomptesDeduits({
    millesimeIn: vatFormsMillesimeIn(Ca12_cadre_vi, '3517-S-SD'),
    anneeDeJuilletIn: year(julyYear, 'julyYear'),
    anneeDeDecembreIn: year(decemberYear, 'decemberYear'),
    ligne30In: money(Math.max(line30Cents, 0), 'line30Cents'),
  })
  return { julyYear: law.ligne58Juillet ? julyYear : null, decemberYear: law.ligne58Decembre ? decemberYear : null, consistent: law.ligne58Coherente }
}

/** A VAT regularisation, as the notices of the CA3 and the CA12 sort them (`Regularisation` of Ca3_cadre_b and Ca12_cadre_ii). */
export type VatRegularisation = 'deductedVatToRepay' | 'additionalDeduction' | 'collectedVatToRecover' | 'flatRateCoefficient'

const REGULARISATIONS = {
  deductedVatToRepay: 'ReversementDeTaxeDeduite',
  additionalDeduction: 'ComplementDeDeduction',
  collectedVatToRecover: 'TaxeCollecteeARecuperer',
  flatRateCoefficient: 'CoefficientDeTaxationForfaitaire',
} as const satisfies Record<VatRegularisation, Ca3_cadre_b_types.Regularisation['tag']>

const CA12_REGULARISATION_LINES = { Ligne18DuCadreI: '18', Ligne25DuCadreII: '25', CadreDeLaLigne25A: '25A' } as const

/** Where a regularisation goes on the CA3 and on the CA12 of a millésime. */
export interface RegularisationLines {
  /** CA3: 15 (VAT deducted before, to repay), 21 (additional deduction, VAT collected to recover), null for the flat-rate coefficient, which has the frame of line 22A and no amount box. */
  ca3: { line: string | null; frame22A: boolean; collectedVat: boolean }
  /** CA12: line 18 of cadre I, line 25 of cadre II, or the frame of line 25A (flat-rate coefficient). */
  ca12: { line: '18' | '25' | '25A' }
}

/**
 * Where a regularisation goes (`ligneDeRegularisation` of the cadre B of the
 * CA3, `ligneDeLaRegularisation` of the cadre II of the CA12), on the forms
 * of `millesime`: 2025, or 2026 for any later year.
 */
export function regularisationLines(regularisation: VatRegularisation, millesime: number = VAT_FORMS_MILLESIME): RegularisationLines {
  const kind = REGULARISATIONS[regularisation]
  // The millésime held nearest to `millesime` (a later year takes the last one held)
  const ca3Millesime = nearestHeldMillesime(millesime, (m) => holdsMillesime(Ca3_cadre_b, m))
  const ca12Millesime = nearestHeldMillesime(millesime, (m) => holdsMillesime(Ca12_cadre_ii, m))
  if (!ca3Millesime || !ca12Millesime) throw new Error(`Kledg ne connaît pas les formulaires 3310-CA3-SD et 3517-S-SD (millésime ${millesime}).`)
  const ca3 = Ca3_cadre_b.ligneDeRegularisation({ millesimeIn: millesimeIn(Ca3_cadre_b, ca3Millesime.millesime, '3310-CA3-SD'), regularisationIn: Ca3_cadre_b_types.Regularisation[kind](UNIT) })
  const ca12 = Ca12_cadre_ii.ligneDeLaRegularisation({ millesimeIn: millesimeIn(Ca12_cadre_ii, ca12Millesime.millesime, '3517-S-SD'), regularisationIn: Ca12_cadre_ii_types.Regularisation[kind](UNIT) })
  const ca3Line = optional(ca3.ligne)
  return {
    ca3: { line: ca3Line === null ? null : printedLine(ca3Line), frame22A: ca3.cadre22a, collectedVat: ca3.dontTvaCollectee },
    ca12: { line: CA12_REGULARISATION_LINES[ca12.ligne.tag] },
  }
}

/** A rate line of the forms: which of the rates in force (classify.ts, declaredRates) it declares. */
export type RateLineKind = 'normal' | 'reduced' | 'intermediate' | 'superReduced'

/** The kinds of rate lines, in the order of the form (CA3 08, 09, 9B, T6; CA12 5A, 06, 6C, 09). */
export const RATE_LINE_KINDS: ReadonlyArray<RateLineKind> = ['normal', 'reduced', 'intermediate', 'superReduced']

/**
 * The gross VAT line of a rate on the form (`ligneDuTaux` of
 * Ca3_cadre_b and Ca12_cadre_i): CA3 08, 09, 9B, T6 in mainland France, I1 to I6 for
 * imports, T2 for 1,05 % overseas; CA12 5A, 06, 6C, 09. `rateBp` in basis
 * points. null when no line of the form names the rate (line 13 « Anciens
 * taux », left to the declarant) or the line is not one Kledg lists.
 */
export function rateLineOf(form: VatForm, rateBp: number, place: 'mainland' | 'overseas' | 'import' = 'mainland'): FormLineDef | null {
  // The rate as the forms print it, in percent (20, 5.5, 2.1)
  const tauxIn = decimal(rateBp / 100)
  const ca3Places = { mainland: Ca3_cadre_b_types.Lieu.FranceContinentale(UNIT), overseas: Ca3_cadre_b_types.Lieu.Dom(UNIT), import: Ca3_cadre_b_types.Lieu.Importation(UNIT) }
  const found =
    form === 'CA3'
      ? optional(Ca3_cadre_b.ligneDuTaux({ millesimeIn: vatFormsMillesimeIn(Ca3_cadre_b, '3310-CA3-SD'), lieuIn: ca3Places[place], tauxIn }).ligne)
      : place === 'import'
        ? null
        : optional(Ca12_cadre_i.ligneDuTaux({ millesimeIn: vatFormsMillesimeIn(Ca12_cadre_i, '3517-S-SD'), lieuIn: place === 'mainland' ? Ca12_cadre_i_types.Lieu.FranceMetropolitaine(UNIT) : Ca12_cadre_i_types.Lieu.Dom(UNIT), corseIn: false, tauxIn }).ligne)
  if (found === null) return null
  const code = printedLine(found)
  const lines: Record<string, FormLineDef> = form === 'CA3' ? CA3_LINES : CA12_LINES
  return Object.values(lines).find((l) => l.code === code) ?? null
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
    'Les achats auprès d’un assujetti non établi en France de l’article 283-1 (ligne B4) : Kledg les lit sur le sous-compte 44576 (44528 avant), où les comptabilise une facture d’achat en autoliquidation « Bien situé en France vendu par un assujetti non établi en France » ; comptabilisés au 4452 sans sous-compte, ils comptent comme des acquisitions intracommunautaires (B2) ou des services (A3). Les importations (A4, I1 à I6) : Kledg les lit sur le sous-compte 44575 (44527 avant), avec une base en charges (6) ou immobilisations (2) dans la même écriture, taux de 8,5 % et 1,05 % (I3, I6) compris pour une société des DOM ; sans base dans l’écriture (TVA de la déclaration en douane comptabilisée seule), Kledg la déclare au taux normal sur une base reconstituée, à comparer avec la déclaration en douane.',
    'Les régularisations des lignes 5B et 2C et la demande de remboursement (ligne 26, à indiquer avec le dépôt).',
    'Les régimes particuliers : TVA sur la marge (biens d’occasion, agences de voyage, terrains à bâtir), opérations dans les DOM ou en Corse, produits pétroliers, droits d’auteur, anciens taux.',
    'Les déductions limitées (véhicules de tourisme, logement) : Kledg reprend la TVA comptabilisée en 4456. Le coefficient de taxation d’un assujetti partiel (ligne 22A) est celui de la page Coefficient de déduction de TVA.',
    'Les taxes assimilées de l’annexe 3310 A (ligne 29) autres que les taxes sur les véhicules de tourisme, que Kledg calcule depuis le registre des véhicules sur la déclaration de décembre ou du 4e trimestre, l’accise sur les énergies (lignes X à Z), l’option pour le paiement consolidé d’un groupe (lignes AA et AB) et les opérations des lignes A5, B1, B3, E4 à E6, F1, F3 à F7 et F9 (régimes suspensifs, produits pétroliers, énergie achetée ou vendue hors de France, achats en franchise, assujetti unique) : ni les comptes ni les factures ne les distinguent. Saisissez-les dans « Montants hors comptabilité » : les taxes assimilées et l’accise due s’ajoutent au total à payer (ligne 32), le crédit d’accise imputé diminue la ligne 28. Sans saisie, Kledg calcule ces deux lignes sans eux.',
  ],
  CA12: [
    'Les opérations qui ne sont pas comptabilisées dans Kledg, ou comptabilisées après la préparation.',
    'La ventilation des ventes sans TVA entre exportations (02), livraisons intracommunautaires (04) et autres opérations non imposables (03) : Kledg les place en 03.',
    'Les cessions d’immobilisations (ligne 11) et les livraisons à soi-même (ligne 12) : Kledg les compte avec les ventes au taux correspondant. Seules une cession comptabilisée seule dans son écriture au compte 757 ou 775 (ligne 11) et une livraison à soi-même d’immobilisation comptabilisée seule dans son écriture au compte 72 (ligne 12) y sont portées et retirées de la base des acomptes (ligne 57).',
    'Les importations : la CA12 n’a pas de ligne d’importation. Kledg porte la TVA à l’importation autoliquidée (sous-compte 44575, 44527 avant) sur les lignes de taux avec les autres opérations imposables, et sa déduction en ligne 20 ; sans base dans l’écriture, au taux normal sur une base reconstituée, à comparer avec la déclaration en douane.',
    'Les achats auprès d’un assujetti non établi en France de l’article 283-1 (ligne AB) : Kledg les lit sur le sous-compte 44576 (44528 avant), où les comptabilise une facture d’achat en autoliquidation « Bien situé en France vendu par un assujetti non établi en France » ; comptabilisés au 4452 sans sous-compte, ils comptent comme des acquisitions intracommunautaires (lignes de taux) ou des services (AC).',
    'Les régimes particuliers : TVA sur la marge, opérations dans les DOM ou en Corse, produits pétroliers, anciens taux.',
    'La déduction forfaitaire (ligne 21) et les déductions limitées : Kledg reprend la TVA comptabilisée en 4456. Le coefficient de taxation d’un assujetti partiel (ligne 25A) est celui de la page Coefficient de déduction de TVA.',
    'Les taxes assimilées (lignes 36 à 94) autres que les taxes sur les véhicules de tourisme (lignes 70B et 70C, que Kledg calcule depuis le registre des véhicules), l’accise sur les énergies et les opérations des lignes 01, 3B, 4B et 4D (achats en franchise, produits pétroliers, ventes d’un assujetti non établi en France, énergie vendue hors de France) : ni les comptes ni les factures ne les distinguent. Saisissez-les dans « Montants hors comptabilité » : les taxes assimilées et l’accise due s’ajoutent au total à payer (ligne 56), le crédit d’accise imputé diminue la ligne 54. Sans saisie, Kledg calcule ces deux lignes sans eux.',
    'Les remboursements provisionnels (ligne 17), les sommes des lignes AD et AE, le crédit imputé sur les prochains acomptes (ligne 52, imprimé n° 3516), la demande de remboursement (cadre VII, à indiquer avec le dépôt).',
    'Les acomptes restant dus (colonne 2 de la ligne 30) : Kledg reprend les acomptes payés, comptabilisés au compte 44581.',
  ],
}
