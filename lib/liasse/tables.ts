/**
 * The tables of the liasse fiscale of each regime (pure data, usable by the
 * client), with where Kledg prepares them:
 * - here: on the Liasse fiscale page (lib/liasse);
 * - page: on another page of Kledg (balance sheet, income statement,
 *   impôt sur les sociétés, fixed assets), linked;
 * - manual: not prepared by Kledg, to fill by hand.
 * The relevé des frais généraux (2067-SD), the DAS2, the 2062, the
 * DECLOYER and the statement of the passenger cars (CGI art. 54 bis), filed
 * with the 2065 when they are due, close each list.
 * Some tables prepared here or on a page take figures the user types
 * (answers.ts): Kledg stores them and computes the totals.
 *
 * Régime simplifié (CGI art. 302 septies A bis): declaration 2065-SD with
 * the tables 2033-A-SD to 2033-G-SD (liasse 2033-SD 2026, notice
 * 2033-NOT-SD). Régime réel normal (CGI art. 53 A): 2065-SD with the tables
 * 2050-SD to 2059-G-SD (liasse 2050 2026, notice 2032-NOT-SD).
 *
 * Kledg prepares the liasse; it does not file it. The declaration is filed
 * online (CGI art. 1649 quater B quater), through the professional space on
 * impots.gouv.fr (EFI mode, typed in) or through an EDI partner approved by
 * the DGFiP (EDI-TDFC): the figures are copied from Kledg's page or exports.
 */

import type { Document } from '@kledg/law/Cgian3_38'
import { formulaires as form2065ByMillesime } from '@kledg/law/F2065_2065'
import { formulaires as form2033ByMillesime } from '@kledg/law/F2033_2033_a'
import { formulaires as form2050ByMillesime } from '@kledg/law/F2050_2050'
import type { CorporateTaxRegime } from '@/lib/corporate-tax/compute'

/** The forms cited, of the millésime of each (`formulaires` of the form-level modules). */
const form2065 = form2065ByMillesime[2026]
const form2033 = form2033ByMillesime[2026]
const form2050 = form2050ByMillesime[2026]

/** A document of CGI ann. III art. 38, as the Catala names it (Cgian3_38.Document). */
export type ReturnDocument = Document['tag']

export type TableStatus = 'here' | 'page' | 'manual'

export interface LiasseTableDef {
  id: string
  number: string
  title: string
  status: TableStatus
  /** Company-relative URL of the page that prepares it (status page). */
  href: string | null
  note: string | null
  /** The documents of CGI ann. III art. 38 the table carries (@kledg/law Cgian3_38.documentsJoints names them). */
  documents: readonly ReturnDocument[]
}

const t = (id: string, number: string, title: string, status: TableStatus, documents: readonly ReturnDocument[], href: string | null = null, note: string | null = null): LiasseTableDef => ({
  id,
  number,
  title,
  status,
  href,
  note,
  documents,
})

const COVER = t('2065', '2065-SD', 'Déclaration de résultat (impôt sur les sociétés) et annexe 2065 bis-SD', 'here', [])

const VEHICLES_54_BIS = t('54-bis', 'CGI art. 54 bis', 'État des véhicules de tourisme (s\'il est dû)', 'page', [], '/impot-societes/vehicules', 'Joint à la déclaration de résultat quand un véhicule de tourisme a figuré à l\'actif ou que la société en a supporté les frais pendant l\'exercice : affectation de chacun (CGI art. 54 bis et 223, 3).')

// LAW-MISSING: which DGFiP table carries each document of CGI ann. III art. 38 (forms 2033-SD, 2050-LIASSE, 2065-SD; Cgian3_38.documentsJoints lists the documents, not the tables)
export const LIASSE_TABLES: Record<CorporateTaxRegime, readonly LiasseTableDef[]> = {
  simplified: [
    COVER,
    t('2033-A', '2033-A-SD', 'Bilan simplifié', 'page', ['BilanSimplifie'], '/reports/balance-sheet', 'Présentation simplifiée du bilan, cases 010 à 180.'),
    t('2033-A-renvois', '2033-A-SD', 'Bilan simplifié : renvois et case 018 du 2033-B-SD', 'here', []),
    t('2033-B', '2033-B-SD', 'Compte de résultat simplifié de l\'exercice', 'page', ['CompteDeResultatSimplifie'], '/reports/income-statement', 'Cadre A (résultat comptable) : compte de résultat en présentation simplifiée.'),
    t('2033-B-fiscal', '2033-B-SD', 'Compte de résultat simplifié : cadre B, résultat fiscal', 'page', [], '/impot-societes', 'Lignes 310 à 372 : réintégrations, déductions et déficits.'),
    t('2033-C', '2033-C-SD', 'Immobilisations, amortissements, plus-values, moins-values', 'page', ['TableauDesImmobilisations', 'TableauDesAmortissements', 'TableauDesPlusValuesEtMoinsValues'], '/reports/fixed-asset-movements', 'Cadres I, II et III (plus et moins-values des sorties enregistrées au registre).'),
    t('2033-D', '2033-D-SD', 'Relevé des provisions, amortissements dérogatoires, déficits reportables, divers', 'here', ['ReleveDesProvisions', 'ReleveDesProvisionsNonDeductibles', 'EtatDesDeficits']),
    t('2033-E', '2033-E-SD', 'Détermination des effectifs et de la valeur ajoutée', 'here', ['TableauDeLaValeurAjoutee']),
    t('2033-F', '2033-F-SD', 'Composition du capital social', 'here', ['ListeDesDetenteursDAuMoinsDixPourCent']),
    t('2033-G', '2033-G-SD', 'Filiales et participations', 'here', ['ListeDesFilialesEtParticipations']),
    t('2067', '2067-SD', 'Relevé détaillé des frais généraux (s\'il est dû)', 'page', [], '/frais-generaux', 'Déposé avec la déclaration de résultat quand une catégorie de l\'article 4 J de l\'annexe IV au CGI dépasse son seuil (CGI art. 54 quater).'),
    t('DAS2', 'DAS2', 'Déclaration des honoraires versés (si elle est due)', 'page', [], '/honoraires-das2', 'Déposée avec la déclaration de résultat, pour l\'année civile écoulée (CGI art. 240), quand un bénéficiaire a reçu plus que le seuil de l\'année.'),
    t('2062', '2062', 'Déclaration des contrats de prêts (si elle est due)', 'page', [], '/emprunts', 'Déposée avec la déclaration de résultat par la société qui a emprunté dans l\'année civile écoulée, hors prêts bancaires et sous le seuil (CGI ann. III art. 49 B).'),
    t('DECLOYER', 'DECLOYER', 'Déclaration des loyers des locaux professionnels (si elle est due)', 'page', [], '/locaux', 'Déposée en ligne à la date de la déclaration de résultat, pour les locaux loués au 1er janvier (CGI art. 1498 bis).'),
    VEHICLES_54_BIS,
  ],
  normal: [
    COVER,
    t('2050', '2050-SD', 'Bilan : actif', 'page', ['Bilan'], '/reports/balance-sheet', 'Présentation complète du bilan.'),
    t('2051', '2051-SD', 'Bilan : passif avant répartition', 'page', ['Bilan'], '/reports/balance-sheet', 'Présentation complète du bilan.'),
    t('2050-renvois', '2050-SD et 2051-SD', 'Bilan : renvois', 'here', []),
    t('2052', '2052-SD', 'Compte de résultat de l\'exercice (en liste)', 'page', ['CompteDeResultat'], '/reports/income-statement', 'Présentation complète.'),
    t('2053', '2053-SD', 'Compte de résultat de l\'exercice (suite)', 'page', ['CompteDeResultat'], '/reports/income-statement', 'Présentation complète.'),
    t('2053-renvois', '2053-SD', 'Compte de résultat : renvois', 'here', []),
    t('2054', '2054-SD', 'Immobilisations', 'page', ['TableauDesImmobilisations'], '/reports/fixed-asset-movements', "La valeur d'origine des immobilisations réévaluées (cadre B, colonne 4) et les composants se saisissent sur la page."),
    t('2054-bis', '2054 bis-SD', 'Tableau des écarts de réévaluation sur immobilisations amortissables', 'here', ['TableauDesEcartsDeReevaluation']),
    t('2055', '2055-SD', 'Amortissements : cadre A', 'page', ['TableauDesAmortissements'], '/reports/fixed-asset-movements', 'Amortissements techniques.'),
    t('2055-BC', '2055-SD', 'Amortissements : cadres B et C', 'here', ['TableauDesAmortissements']),
    t('2056', '2056-SD', 'Provisions inscrites au bilan', 'here', ['TableauDesProvisions']),
    t('2057', '2057-SD', 'État des échéances des créances et des dettes à la clôture de l\'exercice', 'here', ['EtatDesEcheancesDesCreancesEtDesDettes']),
    t('2058-A', '2058-A-SD', 'Détermination du résultat fiscal', 'page', ['TableauDeDeterminationDuResultatFiscal'], '/impot-societes', 'Lignes WA à XO.'),
    t('2058-B', '2058-B-SD', 'Déficits, indemnités pour congés à payer et provisions non déductibles', 'here', ['EtatDesDeficitsEtDesProvisionsNonDeductibles']),
    t('2058-C', '2058-C-SD', 'Tableau d\'affectation du résultat et renseignements divers', 'here', ['EtatDesRenseignementsDivers']),
    t('2059-A', '2059-A-SD', 'Détermination des plus et moins-values', 'page', ['TableauDesPlusValuesEtMoinsValues'], '/reports/fixed-asset-movements', 'Lignes 1 à 12 : sorties enregistrées au registre. La valeur nette réévaluée, les autres amortissements et les lignes 13 à 20 se saisissent sur la page.'),
    t('2059-B', '2059-B-SD', 'Suivi des plus-values à court terme et des plus-values de fusion ou d\'apport', 'here', ['TableauDesPlusValuesEtMoinsValues']),
    t('2059-C', '2059-C-SD', 'Suivi des moins-values à long terme', 'manual', ['TableauDesPlusValuesEtMoinsValues'], null, "À l'IS, le cadre II ne suit que les moins-values à long terme à 15 % ou 19 % (titres de FCPR, de SCR, de sociétés immobilières cotées) : Kledg ne les suit pas. À l'IR, la moins-value nette à long terme de l'exercice (cadre I, ligne N) est sur la page Immobilisations et amortissements."),
    t('2059-D', '2059-D-SD', 'Réserve spéciale des plus-values à long terme', 'here', ['TableauDesPlusValuesEtMoinsValues']),
    t('2059-E', '2059-E-SD', 'Détermination des effectifs et de la valeur ajoutée', 'here', ['TableauDeLaValeurAjoutee']),
    t('2059-F', '2059-F-SD', 'Composition du capital social', 'here', ['ListeDesDetenteursDAuMoinsDixPourCent']),
    t('2059-G', '2059-G-SD', 'Filiales et participations', 'here', ['ListeDesFilialesEtParticipations']),
    t('2067', '2067-SD', 'Relevé détaillé des frais généraux (s\'il est dû)', 'page', [], '/frais-generaux', 'Déposé avec la déclaration de résultat quand une catégorie de l\'article 4 J de l\'annexe IV au CGI dépasse son seuil (CGI art. 54 quater).'),
    t('DAS2', 'DAS2', 'Déclaration des honoraires versés (si elle est due)', 'page', [], '/honoraires-das2', 'Déposée avec la déclaration de résultat, pour l\'année civile écoulée (CGI art. 240), quand un bénéficiaire a reçu plus que le seuil de l\'année.'),
    t('2062', '2062', 'Déclaration des contrats de prêts (si elle est due)', 'page', [], '/emprunts', 'Déposée avec la déclaration de résultat par la société qui a emprunté dans l\'année civile écoulée, hors prêts bancaires et sous le seuil (CGI ann. III art. 49 B).'),
    t('DECLOYER', 'DECLOYER', 'Déclaration des loyers des locaux professionnels (si elle est due)', 'page', [], '/locaux', 'Déposée en ligne à la date de la déclaration de résultat, pour les locaux loués au 1er janvier (CGI art. 1498 bis).'),
    VEHICLES_54_BIS,
  ],
}

/** The documents of CGI ann. III art. 38, as the article names them (for the notices). */
export const RETURN_DOCUMENT_LABELS: Record<ReturnDocument, string> = {
  Bilan: 'le bilan',
  CompteDeResultat: 'le compte de résultat',
  BilanSimplifie: 'le bilan simplifié',
  CompteDeResultatSimplifie: 'le compte de résultat simplifié',
  TableauDesImmobilisations: 'le tableau des immobilisations',
  TableauDesAmortissements: 'le tableau des amortissements',
  TableauDesProvisions: 'le tableau des provisions',
  EtatDesEcheancesDesCreancesEtDesDettes: 'l’état des échéances des créances et des dettes',
  ListeDesDetenteursDAuMoinsDixPourCent: 'la liste des personnes détenant au moins 10 % du capital',
  ListeDesFilialesEtParticipations: 'la liste des filiales et participations',
  TableauDeLaValeurAjoutee: 'le tableau de calcul de la valeur ajoutée',
  InformationDetaillee: 'l’information détaillée sur les dérogations aux prescriptions comptables, les changements de méthode, les produits à recevoir et charges à payer et les comptes de régularisation (4°)',
  TableauDeDeterminationDuResultatFiscal: 'le tableau de détermination du résultat fiscal',
  EtatDesDeficitsEtDesProvisionsNonDeductibles: 'l’état des déficits et des provisions non déductibles',
  EtatDesRenseignementsDivers: 'l’état des renseignements divers',
  TableauDesPlusValuesEtMoinsValues: 'le tableau des plus-values et moins-values',
  TableauDesEcartsDeReevaluation: 'le tableau des écarts de réévaluation',
  ReleveDesProvisions: 'le relevé des provisions',
  ReleveDesProvisionsNonDeductibles: 'le relevé des provisions non déductibles',
  EtatDesDeficits: 'l’état des déficits',
}

export interface LiasseSource {
  label: string
  url: string
}

/** Official forms and notices, 2026 editions, as published on impots.gouv.fr. */
export const LIASSE_SOURCES = {
  form2065: { label: 'Formulaire n° 2065-SD 2026 et annexe 2065 bis-SD, avec leur notice', url: form2065.url },
  form2033: { label: 'Liasse n° 2033-SD 2026, tableaux 2033-A-SD à 2033-G-SD', url: form2033.url },
  notice2033: { label: 'Notice n° 2033-NOT-SD 2026', url: form2033.noticeUrl },
  form2050: { label: 'Liasse n° 2050 2026, tableaux 2050-SD à 2059-G-SD', url: form2050.url },
  notice2032: { label: 'Notice n° 2032-NOT-SD 2026', url: form2050.noticeUrl },
} as const satisfies Record<string, LiasseSource>

export function liasseSources(regime: CorporateTaxRegime): LiasseSource[] {
  const s = LIASSE_SOURCES
  return regime === 'simplified' ? [s.form2065, s.form2033, s.notice2033] : [s.form2065, s.form2050, s.notice2032]
}

/** How the liasse is filed: Kledg prepares, the user or an EDI partner files. */
export const FILING_NOTE =
  "Kledg prépare la liasse, il ne la dépose pas : la déclaration se dépose par voie électronique, en recopiant les montants dans l'espace professionnel sur impots.gouv.fr (mode EFI) ou en les transmettant à un partenaire EDI agréé par la DGFiP (EDI-TDFC)."
