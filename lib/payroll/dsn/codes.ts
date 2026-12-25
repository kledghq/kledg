/**
 * Codes of the DSN norm (NEODeS) that Kledg writes and reads. These are the
 * identifiers of a file format, not legal values: no rate, ceiling or
 * threshold lives here (those come from @kledg/law through the payslips).
 *
 * Sources, read for norm P26V01:
 * - CT: cahier technique DSN 2026.1.2 of 24 December 2025, GIP-MDS
 *   (https://www.net-entreprises.fr/media/documentation/dsn-cahier-technique-2026.1.pdf):
 *   rubrics, usages in a DSN mensuelle and enumerations;
 * - CTP: table des codes types de personnel of the URSSAF of 27 November 2026
 *   (https://fichierdirect.declaration.urssaf.fr/TablesReference.htm) and the
 *   URSSAF guide "Comment déclarer et régulariser les cotisations Urssaf en
 *   DSN" v5.2 of 19 October 2026: the CTP of each contribution, its qualifiant
 *   d'assiette and the matching individual codes (dataset "équivalence DIDA",
 *   open.urssaf.fr);
 * - AA: AGIRC-ARRCO "Cahier d'aide à la codification" CT2026 v1.0.
 *
 * A DSN must be checked with DSN-val (net-entreprises) before it is filed.
 *
 * The codes of the forfait social at 20 % and of the employer contribution of CSS art. L137-12, by DSN period:
 * lawUrssafCodes below.
 */

/** S10.G00.00.006: the norm of the months of 2026 (CT p. 129). P27V01 applies from January 2027. */
export const NORM_BY_YEAR: Record<number, string> = { 2026: 'P26V01' }

export const SOFTWARE = { name: 'Kledg', editor: 'Kledg' }

/** S10.G00.00.005 (CT): 01 test file, 02 real file. */
export const SENDING = { test: '01', real: '02' } as const

/** S20.G00.05 (CT): 001 nature 01 DSN mensuelle, 002 type 01 normale, 003 fraction 11 (not split), 008 champ 01 totale, 010 devise 01 euro. */
export const DECLARATION = { nature: '01', type: '01', fraction: '11', scope: '01', currency: '01' } as const

/** S20.G00.07.004 (CT): 04 contact for the contributions collected by the URSSAF. */
export const CONTACT_TYPE = '04'

/**
 * S21.G00.40 (CT p. 185 to 197) for a private-law contract of the régime
 * général, or a mandat social (nature 80) of a corporate officer affiliated
 * as an employee: no working time, so unit 99 with quotités at 0.00 (CCH-11
 * of .012 forbids zero only for units up to 21) and modalité 99.
 */
export const CONTRACT = {
  /** .003 statut catégoriel retraite complémentaire: 01 cadre (art. 4 and 4 bis), 04 non cadre. */
  pensionCategory: { executive: '01', other: '04' },
  /** .002 statut conventionnel, when the contract does not give one: 03 cadre dirigeant (a corporate officer), 04 other cadres, 06 employé (CCH-11 of .003: a cadre is 03 or 04). */
  defaultConventionalStatus: { officer: '03', executive: '04', other: '06' },
  /** .007 nature: 01 CDI, 02 CDD of private law, 80 mandat social. */
  nature: { permanent: '01', fixed_term: '02', corporate_officer: '80' },
  /** .008 dispositif de politique publique: 99 non concerné. */
  publicScheme: '99',
  /** .011 unité de mesure de la quotité: 10 heure, 99 salarié non concerné (a mandat social). */
  hourUnit: '10',
  noUnit: '99',
  /** .014 modalité du temps de travail: 10 temps plein, 20 temps partiel, 99 salarié non concerné. */
  fullTime: '10',
  partTime: '20',
  noWorkingTime: '99',
  /** .016 complément de base au régime obligatoire: 99 non applicable (no Alsace-Moselle). */
  baseComplement: '99',
  /** .017 convention collective, without one. */
  noAgreement: '9999',
  /** .018 maladie, .020 vieillesse, .039 accident du travail: 200 régime général. */
  generalScheme: '200',
  /** .024 travailleur à l'étranger, .026 statut d'emploi: 99 non concerné. */
  notConcerned: '99',
  /** .036 emplois multiples, .037 employeurs multiples: 03 situation non connue. */
  unknownSituation: '03',
} as const

/** S21.G00.71.002 (CT, AA): régime unifié AGIRC-ARRCO. */
export const PENSION_SCHEME = 'RUAA'

/** S21.G00.50.007 (CT): 01 rate sent by the DGFiP, 13 barème mensuel métropole (the neutral rate); with 01 the identifier of the rate (.008) is required (CCH-11), the one the DGFiP's compte rendu gives. */
export const WITHHOLDING_TYPE = { transmitted: '01', grid: '13' } as const

/** S21.G00.51.011 (CT): types required on every payment (001, 002, 003, 010; 0.00 when nil) and overtime. */
export const REMUNERATION = { gross: '001', unemploymentGross: '002', restored: '003', base: '010', overtime: '017' } as const

/**
 * S21.G00.53.001 (CT p. 255): 01 travail rémunéré, 02 absence partiellement ou pas du tout rémunérée. The
 * block is required under the remuneration of type 002 when the quotité is in hours (CCH-15 of S21.G00.40.011),
 * its unit then that of the contract (.003 absent).
 */
export const ACTIVITY = { paidWork: '01', unpaidAbsence: '02' } as const

/** S21.G00.52.001 (CT): 011 indemnité légale de fin de CDD, 027 prime liée à l'activité avec période de rattachement. */
export const BONUS = { endOfContract: '011', bonus: '027' } as const

/** S21.G00.54.001 (CT): 06 avantage en nature, autres. */
export const BENEFIT_IN_KIND = '06'

/** S21.G00.58.003 (CT): 01 heures supplémentaires exonérées fiscalement, 03 montant net social. */
export const NET_ELEMENT = { exemptOvertime: '01', netSocial: '03' } as const

/** S21.G00.78.001 (CT): bases; 31 éléments de cotisation prévoyance (its 78.004 is always 0.00, CCH-11), 57 assiette du versement mobilité. */
export const BASE = { capped: '02', uncapped: '03', csg: '04', forfaitSocial: '05', unemployment: '07', deathCover: '31', mobility: '57' } as const

/** S21.G00.23.002 (CT): qualifiant d'assiette, 921 plafonnée, 920 autre assiette. */
export const QUALIFIER = { capped: '921', other: '920' } as const

/**
 * The CTP of the bordereau (S21.G00.23.001) and the individual code (S21.G00.81.001) of each payslip line
 * collected by the URSSAF, with the base it is declared on (S21.G00.78.001) and its qualifiant. A
 * deduction (format F or R of the CTP table) carries its amount in S21.G00.23.005, without sign.
 * Maladie and allocations familiales: CTP 100 at the reduced rates, plus the complements 635 and 430,
 * which every employer eligible to the réduction générale declares from 2026 (URSSAF guide v5.2, p. 35).
 */
export interface UrssafCode {
  ctp: string
  qualifier: string
  base: string
  individual: string
  deduction?: boolean
  /** Declared by commune, with its rate and INSEE code (S21.G00.23.003 and .006, S21.G00.81.005): the versement mobilité. */
  byCommune?: boolean
}

export const URSSAF_CODES: Record<string, UrssafCode[]> = {
  maladie: [
    { ctp: '100', qualifier: QUALIFIER.other, base: BASE.uncapped, individual: '075' },
    { ctp: '635', qualifier: QUALIFIER.other, base: BASE.uncapped, individual: '907' },
  ],
  'vieillesse-plafonnee': [{ ctp: '100', qualifier: QUALIFIER.capped, base: BASE.capped, individual: '076' }],
  'vieillesse-deplafonnee': [{ ctp: '100', qualifier: QUALIFIER.other, base: BASE.uncapped, individual: '076' }],
  'allocations-familiales': [
    { ctp: '100', qualifier: QUALIFIER.other, base: BASE.uncapped, individual: '074' },
    { ctp: '430', qualifier: QUALIFIER.other, base: BASE.uncapped, individual: '102' },
  ],
  'dialogue-social': [{ ctp: '027', qualifier: QUALIFIER.other, base: BASE.uncapped, individual: '100' }],
  csa: [{ ctp: '100', qualifier: QUALIFIER.other, base: BASE.uncapped, individual: '068' }],
  atmp: [{ ctp: '100', qualifier: QUALIFIER.other, base: BASE.uncapped, individual: '045' }],
  'fnal-plafonne': [{ ctp: '332', qualifier: QUALIFIER.capped, base: BASE.capped, individual: '049' }],
  'fnal-totalite': [{ ctp: '236', qualifier: QUALIFIER.other, base: BASE.uncapped, individual: '049' }],
  'csg-deductible': [{ ctp: '260', qualifier: QUALIFIER.other, base: BASE.csg, individual: '072' }],
  'csg-non-deductible': [{ ctp: '260', qualifier: QUALIFIER.other, base: BASE.csg, individual: '072' }],
  crds: [{ ctp: '260', qualifier: QUALIFIER.other, base: BASE.csg, individual: '079' }],
  chomage: [{ ctp: '772', qualifier: QUALIFIER.other, base: BASE.unemployment, individual: '040' }],
  ags: [{ ctp: '937', qualifier: QUALIFIER.other, base: BASE.unemployment, individual: '048' }],
  // The forfait social at 8 % on the prévoyance and health cover contributions (CTP 479, base 05); the one at 20 % on
  // the intéressement and participation comes from lawUrssafCodes.
  'forfait-social': [{ ctp: '479', qualifier: QUALIFIER.other, base: BASE.forfaitSocial, individual: '071' }],
  'formation-moins-11': [{ ctp: '959', qualifier: QUALIFIER.other, base: BASE.uncapped, individual: '128' }],
  'formation-11': [{ ctp: '971', qualifier: QUALIFIER.other, base: BASE.uncapped, individual: '128' }],
  'taxe-apprentissage': [{ ctp: '992', qualifier: QUALIFIER.other, base: BASE.uncapped, individual: '130' }],
  // CTP 900, base 57, individual code 081 with the INSEE code of the commune (DIDA; CCH-11 of S21.G00.23.006).
  'versement-mobilite': [{ ctp: '900', qualifier: QUALIFIER.other, base: BASE.mobility, individual: '081', byCommune: true }],
  'cpf-cdd': [{ ctp: '987', qualifier: QUALIFIER.other, base: BASE.uncapped, individual: '129' }],
  'reduction-generale-urssaf': [{ ctp: '668', qualifier: QUALIFIER.capped, base: BASE.uncapped, individual: '018', deduction: true }],
  'reduction-salariale-hs': [{ ctp: '003', qualifier: QUALIFIER.capped, base: BASE.uncapped, individual: '114', deduction: true }],
  'deduction-patronale-hs': [{ ctp: '004', qualifier: QUALIFIER.capped, base: BASE.uncapped, individual: '021', deduction: true }],
}

/**
 * - `forfait_social_20`: forfait social at 20 % (CSS art. L137-15, L137-16);
 * - `termination_employer_contribution`: employer contribution on the indemnities of mise à la retraite and rupture
 *   conventionnelle (CSS art. L137-12).
 */
type DsnContribution = 'forfait_social_20' | 'termination_employer_contribution'

// LAW-IN-KLEDG: the DSN codes of the forfait social at 20 % and of the employer contribution of CSS art. L137-12, from
// the data types of the cahier technique of the DSN (net-entreprises.fr, CT2026 and CT2027, the same codes in both;
// not a law text) and the CTP the URSSAF publishes (forfait social at 20 %, CTP 012; rupture conventionnelle, CTP 719).
// No compiled module of @kledg/law holds them: a Catala table of the cahier technique by DSN period would replace it.
// No table before the cahier of 2026.
const DSN_TABLES_FROM = '2026-01-01'
const DSN_CODES: Record<DsnContribution, { individual: string; base: string | null; ctp: string }> = {
  forfait_social_20: { individual: '071', base: '14', ctp: '012' },
  termination_employer_contribution: { individual: '093', base: null, ctp: '719' },
}

/** The payslip lines whose DSN codes come from the table above. */
const LAW_CONTRIBUTIONS: Record<string, DsnContribution> = {
  'forfait-social-interessement': 'forfait_social_20',
  'forfait-social-participation': 'forfait_social_20',
  'contribution-patronale-rupture': 'termination_employer_contribution',
}

/**
 * The URSSAF codes of a payslip line of the DSN of `month` (yyyy-mm) from the cahier technique table: the forfait social at 20 %
 * (individual code 071 on base 14, CTP 012) and the employer contribution of CSS art. L137-12 (individual code 093,
 * CTP 719). The cahier gives no base for the latter: it goes with the uncapped base 03, its own base in
 * S21.G00.81.003. Undefined when the line is not one of them, null before the cahier of 2026.
 */
export function lawUrssafCodes(key: string, month: string): UrssafCode[] | null | undefined {
  const contribution = LAW_CONTRIBUTIONS[key]
  if (!contribution) return undefined
  if (`${month}-01` < DSN_TABLES_FROM) return null
  const codes = DSN_CODES[contribution]
  return [{ ctp: codes.ctp, qualifier: QUALIFIER.other, base: codes.base ?? BASE.uncapped, individual: codes.individual }]
}

/** The individual codes lawUrssafCodes may give, for reading a DSN back (the cahier of the period of `month`). */
export function lawUrssafIndividualCodes(month: string): string[] {
  return Object.keys(LAW_CONTRIBUTIONS).flatMap((key) => lawUrssafCodes(key, month)?.map((c) => c.individual) ?? [])
}

/** S21.G00.81.001 (AA): AGIRC-ARRCO, retraite with CEG and CET together (131), APEC (132), réduction générale part (106). */
export const PENSION_CODES = { contribution: '131', apec: '132', reduction: '106' } as const

/** S21.G00.20 (CT): DGFiP for the prélèvement à la source, payment mode 05 prélèvement SEPA. */
export const PAYMENT = { dgfip: 'DGFIP', dgfipEntity: 'DGFIP_PAS', sepa: '05' } as const

/**
 * Solde of the taxe d'apprentissage of the previous year, declared once with the DSN of April (DIDA, CTP 995 "Solde
 * de la TA (versement libératoire)"): its base on the bordereau (S21.G00.23.004, qualifiant 920) and its amount as a
 * cotisation établissement (S21.G00.82, code 076 "Solde de la taxe d'apprentissage versé en numéraire", référence the
 * SIRET of the URSSAF).
 */
export const APPRENTICESHIP_BALANCE = { ctp: '995', establishmentCode: '076' } as const

/**
 * Prévoyance (CT, S21.G00.15, S21.G00.70, S21.G00.78 and S21.G00.81): one adhésion of the establishment to the
 * death-cover contract, with personnel couvert 01; one affiliation of each covered contract, both identified by 1 in
 * the message; the contribution under base 31 (amount 0.00) as individual code 059, without organism nor base.
 */
export const DEATH_COVER = { covered: '01', adhesionId: '1', affiliationId: '1', individual: '059' } as const

/** S21.G00.62.002 (CT): 031 fin de CDD. */
export const END_OF_FIXED_TERM = '031'

/** S20.G00.05.001, nature of the declaration (CT p. 135): 01 DSN mensuelle; 04, 05 and 07 the signalements of a work stoppage, of an early return and of the end of a contract (fin du contrat de travail unique, FCTU). */
export const NATURE = { monthly: '01', workStoppage: '04', workReturn: '05', endOfContract: '07' } as const

/**
 * S20.G00.05.002, type of the declaration: 01 normale, 03 annule et remplace intégral, 04 annule (CT §1.4.3.3, 1.4.3.4,
 * CCH-13: 04 only for a FCTU; a DSN mensuelle is never cancelled, only replaced). S20.G00.05.006 names the replaced or
 * cancelled one: the day its file was made (JJMMAAAA) followed by its order number.
 */
export const DECLARATION_TYPE = { normal: '01', replace: '03', cancel: '04' } as const

/**
 * The window of a DSN mensuelle "annule et remplace intégral" (CT §1.4.2 and 1.4.3.3): until midnight, Paris time, of
 * the day before the due date of the DSN; after it, a correction goes into the pay of a later month. A rule of the
 * cahier technique, not of a legal text: the due date itself is Securite_sociale_r133_14.echeanceDsn of @kledg/law. A signalement has no such
 * limit (CT §1.4.3.4).
 */
export const MONTHLY_REPLACEMENT_DAYS_BEFORE_DUE = 1

/** S21.G00.60.001, motif de l'arrêt (CT): the motifs of an employee of the private sector Kledg declares. */
export const STOPPAGE_REASONS: Record<string, string> = {
  '01': 'maladie',
  '02': 'maternité',
  '03': 'paternité, accueil de l’enfant',
  '04': 'accident de trajet',
  '05': 'maladie professionnelle',
  '06': 'accident du travail',
  '07': 'femme enceinte dispensée de travail',
  '09': 'adoption',
  '19': 'deuil d’enfant',
  '20': 'congé supplémentaire de naissance',
}
/** Motifs for which S21.G00.60.012, the day of the accident or of the first medical finding, is required (CCH-11). */
export const ACCIDENT_REASONS = ['04', '05', '06']

/** S21.G00.60.011, motif de la reprise: 02 (temps partiel thérapeutique) is forbidden in a signalement of nature 05 (CCH-12). */
export const RETURN_REASONS: Record<string, string> = { '01': 'reprise normale', '03': 'reprise à temps partiel pour raison personnelle' }

/** S21.G00.60.004: 01 oui, 02 non. */
export const SUBROGATION = { yes: '01', no: '02' } as const

/** S21.G00.63.001, type réalisation et paiement du préavis (CT). */
export const NOTICE_TYPES: Record<string, string> = {
  '01': 'préavis effectué et payé',
  '02': 'préavis non effectué et payé',
  '03': 'préavis non effectué et non payé',
  '10': 'préavis non effectué non payé (contrat de sécurisation professionnelle)',
  '50': 'préavis non effectué et payé (congé de reclassement)',
  '51': 'préavis non effectué et payé (congé de mobilité)',
  '60': 'délai de prévenance',
  '61': 'préavis non effectué et non payé (parcours d’accompagnement personnalisé)',
  '90': 'pas de clause de préavis applicable',
}

/**
 * The signalement of the end of a contract (FCTU) carries the blocks of the employee as in the DSN mensuelle of the
 * month of the end (model "DSN SIGNAL FIN CONTRAT UNIQUE", CT p. 122): no payment, bordereau, cotisation
 * d'établissement nor net element, and the rubrics its column of the usage table forbids (CT p. 363 and
 * following). S21.G00.50.020 and S21.G00.62.020 tie it to the DSN mensuelle of that month (01: its elements);
 * S21.G00.62.008, transaction en cours, is 02 (non).
 */
export const END_OF_CONTRACT = {
  blocks: ['S10.G00.00', 'S10.G00.01', 'S10.G00.02', 'S20.G00.05', 'S20.G00.07', 'S21.G00.06', 'S21.G00.11', 'S21.G00.15', 'S21.G00.30', 'S21.G00.40', 'S21.G00.60', 'S21.G00.62', 'S21.G00.63', 'S21.G00.70', 'S21.G00.71', 'S21.G00.50', 'S21.G00.51', 'S21.G00.52', 'S21.G00.53', 'S21.G00.54', 'S21.G00.78', 'S21.G00.81'],
  forbidden: new Set(['S20.G00.05.005', 'S20.G00.05.008', 'S20.G00.05.011', 'S20.G00.05.012', 'S20.G00.05.013', 'S21.G00.06.015', 'S21.G00.11.019', 'S21.G00.11.020', 'S21.G00.11.023', 'S21.G00.11.024', 'S21.G00.11.025', 'S21.G00.15.004', 'S21.G00.30.022', 'S21.G00.30.023', 'S21.G00.30.024', 'S21.G00.30.025', 'S21.G00.30.030', 'S21.G00.40.035', 'S21.G00.40.039', 'S21.G00.40.040', 'S21.G00.40.041', 'S21.G00.40.042', 'S21.G00.40.043', 'S21.G00.40.044', 'S21.G00.40.045', 'S21.G00.40.052', 'S21.G00.40.053', 'S21.G00.40.054', 'S21.G00.40.055', 'S21.G00.40.056', 'S21.G00.40.057', 'S21.G00.40.058', 'S21.G00.40.059', 'S21.G00.40.060', 'S21.G00.40.061', 'S21.G00.40.062', 'S21.G00.40.063', 'S21.G00.40.064', 'S21.G00.40.065', 'S21.G00.40.066', 'S21.G00.40.067', 'S21.G00.40.068', 'S21.G00.40.069', 'S21.G00.40.070', 'S21.G00.40.071', 'S21.G00.40.073', 'S21.G00.40.074', 'S21.G00.40.075', 'S21.G00.40.076', 'S21.G00.40.077', 'S21.G00.40.078', 'S21.G00.40.079', 'S21.G00.40.080', 'S21.G00.40.081', 'S21.G00.40.082', 'S21.G00.40.083', 'S21.G00.50.002', 'S21.G00.50.004', 'S21.G00.50.006', 'S21.G00.50.007', 'S21.G00.50.008', 'S21.G00.50.009', 'S21.G00.50.011', 'S21.G00.50.012', 'S21.G00.50.013', 'S21.G00.51.014', 'S21.G00.51.020', 'S21.G00.60.004', 'S21.G00.60.005', 'S21.G00.60.006', 'S21.G00.60.007', 'S21.G00.60.008', 'S21.G00.60.012', 'S21.G00.60.600', 'S21.G00.62.017', 'S21.G00.62.019', 'S21.G00.78.005', 'S21.G00.78.006', 'S21.G00.78.007', 'S21.G00.81.006']),
  monthElements: '01',
  noTransaction: '02',
} as const
