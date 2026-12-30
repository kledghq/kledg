/**
 * Which penalty regime each deadline of the calendar (lib/deadlines/rules.ts)
 * falls under when it is missed, and where the user files or pays it. This
 * is Kledg's classing of its own deadlines over the penalty articles: the
 * rates, amounts and day counts of each regime come from @kledg/law through
 * ./law.ts, never from here.
 *
 * - tax-return: a return that sets duties (CGI 1728 on late filing, 1727
 *   interest, LPF L66 to L68 official assessment);
 * - tax-payment: a sum paid to the comptable public (CGI 1731 surcharge,
 *   1727 interest);
 * - tax-document: a document other than a return of CGI 1728 (CGI 1729 B);
 * - statement-1763: a statement of CGI 1763, I (relevé des frais généraux);
 * - vat-statement: a VAT statement of intra-EU trade (CGI 1788 A);
 * - third-party-return: DAS2 and IFU (CGI 1736, I, 1 and 2: the fine on the
 *   sums not declared, undeclaredSumsFine);
 * - accounts-approval, accounts-filing: approval and filing of the accounts
 *   (C. com.);
 * - social: the DSN and the contributions it declares (CSS R243-12, R243-16,
 *   R243-20);
 * - other: an obligation whose sanction Kledg does not compute yet.
 *
 * Pure and client-safe.
 */

import type { FinedDocument, OfficialAssessmentReturn, ReassessedWithholding, RecoveredTax, StatementFineDocument } from './law'

export type PenaltyRegime =
  | 'tax-return'
  | 'tax-payment'
  | 'tax-document'
  | 'statement-1763'
  | 'vat-statement'
  | 'third-party-return'
  | 'accounts-approval'
  | 'accounts-filing'
  | 'social'
  | 'other'

/** Where the obligation is filed or paid. */
export interface Counter {
  label: string
  url: string
}

export interface RegimeOf {
  regime: PenaltyRegime
  /** The tax recovered (latePaymentSurcharge, reassessmentLimit). */
  tax?: RecoveredTax
  /** The return kind (officialAssessment). */
  returnKind?: OfficialAssessmentReturn
  /** tax 'withholding': which withholding the return declares (reassessmentLimit). */
  withholding?: ReassessedWithholding
  /** third-party-return: the return of CGI 242 ter (IFU), whose fine is capped for income wrongly declared not eligible to the 40 % allowance (CGI 1736, I, 2). */
  distributions?: boolean
  /** tax-document: the document of CGI 1729 B. */
  document?: FinedDocument
  /** statement-1763: the document of CGI 1763, I. */
  statement?: StatementFineDocument
  /**
   * The texts of the obligation and its sanction, which @kledg/law does not
   * compute (regime other): shown as a notice, no amount.
   */
  unmapped?: string
  counter: Counter
  /** Who the letters are addressed to. */
  addressee: 'sie' | 'urssaf' | 'greffe' | null
}

export const IMPOTS_PRO: Counter = { label: 'Espace professionnel impots.gouv.fr', url: 'https://www.impots.gouv.fr/professionnel' }
const GUICHET_UNIQUE: Counter = { label: 'Guichet unique des formalités (INPI)', url: 'https://formalites.entreprises.gouv.fr' }
const NET_ENTREPRISES: Counter = { label: 'net-entreprises.fr', url: 'https://www.net-entreprises.fr' }
const URSSAF: Counter = { label: 'Espace en ligne URSSAF', url: 'https://www.urssaf.fr' }
const KLEDG: Counter = { label: 'Kledg', url: '' }

const taxReturn = (tax: RecoveredTax, returnKind: OfficialAssessmentReturn, withholding?: ReassessedWithholding): RegimeOf => ({ regime: 'tax-return', tax, returnKind, ...(withholding ? { withholding } : {}), counter: IMPOTS_PRO, addressee: 'sie' })
const taxPayment = (tax: RecoveredTax): RegimeOf => ({ regime: 'tax-payment', tax, counter: IMPOTS_PRO, addressee: 'sie' })
const other = (text: string, counter: Counter = IMPOTS_PRO, addressee: RegimeOf['addressee'] = null): RegimeOf => ({ regime: 'other', unmapped: text, counter, addressee })

/**
 * The regime of each rule of the calendar. Rules absent here are not
 * obligations that can be late: the closing of an accounting period (an
 * internal step) and a refund claim (a right).
 */
const REGIMES: Record<string, RegimeOf> = {
  'tva-ca3': taxReturn('vat', 'vat'),
  'tva-ca12': taxReturn('vat', 'vat'),
  'tva-acompte': taxPayment('vat'),
  'taxes-vehicules': taxReturn('vehicle-taxes', 'vehicle-taxes'),
  'is-acompte': taxPayment('is'),
  'is-solde': taxPayment('is'),
  // The taxe sur les actifs non professionnels is paid with the IS balance and declared like it (CGI 235 ter C, VII, 1°)
  'taxe-actifs-non-professionnels': taxPayment('is'),
  'is-cessation': taxReturn('is', 'is'),
  liasse: taxReturn('is', 'is'),
  // The 1330-CVAE declares the value added and the employees, with a fine per employee (CGI 1770 decies).
  cvae: other('CGI, art. 1770 decies'),
  'cvae-acompte': taxPayment('cvae'),
  'cvae-solde': taxReturn('cvae', 'cvae'),
  'cfe-acompte': taxPayment('cfe'),
  cfe: taxPayment('cfe'),
  // The 1447-C and 1447-M declare the elements of the CFE base (CGI 1728 applies to such a declaration).
  'cfe-1447c': taxReturn('cfe', 'cfe'),
  'cfe-1447m': taxReturn('cfe', 'cfe'),
  'ts-releve': taxReturn('payroll-tax', 'payroll-tax'),
  'ts-2502': taxReturn('payroll-tax', 'payroll-tax'),
  // The 2777 of the dividends declares the prélèvement of CGI 117 quater (L169 A, 2°) and the retenue of 119 bis of non-residents (L169 A, last paragraph): the same limit without a hidden activity.
  'dividendes-2777': taxReturn('withholding', 'withholding', 'levy-117-quater-125-a'),
  // The 2494 declares the retenues of CGI 182 A, 182 A bis, 182 A ter and 182 B (BOI-CF-PGR-10-20, § 290: the limit of LPF L169).
  'retenue-2494': taxReturn('withholding', 'withholding', 'non-resident-182'),
  'retenue-2494-bis': taxReturn('withholding', 'withholding', 'non-resident-182'),
  '2067': { regime: 'statement-1763', statement: 'expenses-statement', counter: IMPOTS_PRO, addressee: 'sie' },
  // The rents of professional premises are declared with the return of results (CGI 1498 bis): a document of CGI 1729 B.
  decloyer: { regime: 'tax-document', document: 'ordinary', counter: IMPOTS_PRO, addressee: 'sie' },
  '2062': { regime: 'tax-document', document: 'ordinary', counter: IMPOTS_PRO, addressee: 'sie' },
  'etats-gains-actions': { regime: 'tax-document', document: 'ordinary', counter: IMPOTS_PRO, addressee: 'sie' },
  'prix-transfert-2257': { regime: 'tax-document', document: 'ordinary', counter: IMPOTS_PRO, addressee: 'sie' },
  'investissement-outre-mer': { regime: 'tax-document', document: 'return-242-sexies', counter: IMPOTS_PRO, addressee: 'sie' },
  das2: { regime: 'third-party-return', counter: IMPOTS_PRO, addressee: 'sie' },
  'dividendes-ifu': { regime: 'third-party-return', distributions: true, counter: IMPOTS_PRO, addressee: 'sie' },
  'tva-etat-biens': { regime: 'vat-statement', counter: { label: 'Portail de la douane (EMEBI)', url: 'https://www.douane.gouv.fr' }, addressee: null },
  'tva-des': { regime: 'vat-statement', counter: IMPOTS_PRO, addressee: 'sie' },
  'tva-existence': other('CGI, art. 286 (déclaration d’existence)'),
  'reponse-117': other('CGI, art. 1759 (page Contrôle fiscal)'),
  'etat-ir-pme': other('CGI, art. 1729 B'),
  approbation: { regime: 'accounts-approval', counter: KLEDG, addressee: null },
  'depot-comptes': { regime: 'accounts-filing', counter: GUICHET_UNIQUE, addressee: 'greffe' },
  'capitaux-propres-decision': other('C. com., art. L225-248 par L227-1', KLEDG),
  'capitaux-propres-reconstitution': other('C. com., art. L225-248 par L227-1', KLEDG),
  'capitaux-propres-reduction': other('C. com., art. L225-248 par L227-1', KLEDG),
  'dividendes-paiement': other('C. com., art. L232-13 (mise en paiement des dividendes)', KLEDG),
  'liberation-capital': other('C. com., art. L225-144 par L227-1', KLEDG),
  'modification-societe': other('C. com., art. R123-66', GUICHET_UNIQUE),
  'beneficiaires-effectifs': other('Code monétaire et financier (registre des bénéficiaires effectifs)', GUICHET_UNIQUE),
  vigilance: other('C. trav., art. L8222-2', KLEDG),
  bpf: other('Code du travail (bilan pédagogique et financier)', { label: 'Mon activité formation', url: 'https://www.monactiviteformation.emploi.gouv.fr' }),
  'facturation-reception': other('CGI, art. 1737'),
  'facturation-emission': other('CGI, art. 1737'),
  'facturation-e-reporting': other('CGI, art. 1737'),
  'facturation-encaissements': other('CGI, art. 1737'),
  // VAT additions: the OSS return is filed on the one-stop shop; the coefficient regularisation goes on a CA3.
  'tva-oss': other('CGI, art. 298 sexdecies G (déclaration OSS)', { label: 'Guichet unique OSS (impots.gouv.fr)', url: 'https://www.impots.gouv.fr/professionnel' }),
  'tva-coefficient': other('CGI, ann. II, art. 206 (régularisation sur la déclaration de TVA)'),
  // Real-estate taxes: their surcharges and fines are computed on the Locaux page (Cgi_1730.majoration, Cgi_1770_terdecies.amende, Cgi_1729_c.amende).
  'taxe-fonciere': other('CGI, art. 1730 (majoration de 10 %, page Locaux)'),
  'taxe-habitation-rs': other('CGI, art. 1730 (majoration de 10 %, page Locaux)'),
  'taxe-logements-vacants': other('CGI, art. 1730 (majoration de 10 %, page Locaux)'),
  'occupation-logements': other('CGI, art. 1770 terdecies (amende, page Locaux)'),
  'declaration-1406': other('CGI, art. 1406 et 1729 C (page Locaux)'),
  'taxe-bureaux-idf': other('CGI, art. 231 ter (déclaration 6705-B)'),
  '2746': other('CGI, art. 990 D (déclaration 2746)'),
  tascom: other('Décret n° 95-85, art. 3, et loi n° 72-657, art. 4 (déclaration 3350-SD, intérêt de retard et majorations du CGI)'),
  'taxe-friches': other('CGI, art. 1530, VII, et 1730 (majoration de 10 %, page Locaux)'),
  'taxe-amenagement': other('CGI, art. 1635 quater P et 1728 (déclaration dans Gérer mes biens immobiliers)'),
  // Other taxes (page Taxes diverses): C3S surcharges are computed by c3sContribution, the 3916-bis fine by cryptoAssetAccountsFine
  c3s: other('CSS, art. L137-35 et L137-36 (majorations, page Taxes diverses)', NET_ENTREPRISES, 'urssaf'),
  'tsca-2787': other('CGI, art. 1001 et 1727, 1728 (déclaration 2787)'),
  // The tax on printed advertising is declared and paid with the VAT return that carries it (CIBS art. D454-9): its sanctions are those of that return
  'imprimes-publicitaires': taxReturn('vat', 'vat'),
  '3916-bis': other('CGI, art. 1649 bis C et 1736, X (amende, page Taxes diverses)'),
  // The IFER is declared on the 1447-M and recovered with the CFE, on the same avis (CGI art. 1635-0 quinquies).
  'ifer-1447m': taxReturn('cfe', 'cfe'),
  // The TGAP is recovered under the procedures and sanctions of the taxes on turnover (CGI art. 299 septies, II).
  tgap: taxReturn('vat', 'vat'),
  'tgap-acompte': taxPayment('vat'),
  // The taxes on waste of the CIBS go on the common return of the taxes on goods and services (D161-27): Kledg does not compute their sanctions.
  'taxes-dechets': other('CIBS, art. L433-70, L433-103 et D161-27 (taxes sur les déchets)'),
  // The last VAT return after a cessation is a VAT return (CGI 287); registration declarations bear the interest and surcharges of CGI 1727 and 1728 on the duty, not computed here yet.
  'tva-cessation': taxReturn('vat', 'vat'),
  'enregistrement-cession-titres': other('CGI, art. 1727 et 1728 (droits d’enregistrement, formulaire 2759)'),
  'enregistrement-acte': other('CGI, art. 1727 et 1728 (droits d’enregistrement)'),
  'enregistrement-fonds': other('CGI, art. 1727 et 1728 (droits d’enregistrement, formulaire 2672)'),
  // Documents de gestion prévisionnelle (lib/approval/provisional-documents.ts): no sanction Kledg computes.
  'previsionnel-compte-resultat': other('C. com., art. L232-2 et R232-3 (documents de gestion prévisionnelle)', KLEDG),
  'previsionnel-compte-resultat-revision': other('C. com., art. L232-2 et R232-3 (documents de gestion prévisionnelle)', KLEDG),
  'previsionnel-plan-financement': other('C. com., art. L232-2 et R232-3 (documents de gestion prévisionnelle)', KLEDG),
  'previsionnel-situation-s1': other('C. com., art. L232-2 et R232-3 (documents de gestion prévisionnelle)', KLEDG),
  'previsionnel-situation-s2': other('C. com., art. L232-2 et R232-3 (documents de gestion prévisionnelle)', KLEDG),
  'previsionnel-tableau-financement': other('C. com., art. L232-2 et R232-3 (documents de gestion prévisionnelle)', KLEDG),
  dsn: { regime: 'social', counter: NET_ENTREPRISES, addressee: 'urssaf' },
  'dsn-signalement': { regime: 'social', counter: NET_ENTREPRISES, addressee: 'urssaf' },
  // Yearly payroll obligations (lib/payroll/annual): their sanctions are not computed by @kledg/law yet.
  'paie-oeth': other('C. trav., art. L5212-9 et L5212-10 (contribution annuelle, DSN)', NET_ENTREPRISES, 'urssaf'),
  'paie-csa': other('C. trav., art. L6242-1 et L6131-3 (contribution recouvrée par l’URSSAF)', NET_ENTREPRISES, 'urssaf'),
  'paie-c2p': other('C. trav., art. L4163-16 (contrôle des expositions déclarées)', NET_ENTREPRISES, 'urssaf'),
  'paie-peec-investissement': other('CCH, art. L313-5 (cotisation de 2 % sur le montant non investi)', { label: 'Action Logement', url: 'https://www.actionlogement.fr' }),
  'paie-peec-2485': other('CCH, art. L313-4 et CGI, art. 1727 et 1728 (bordereau 2485-SD)'),
  'paie-taxe-etrangers': other('CESEDA, art. L436-10 et CGI, art. 1727 et 1728 (taxe déclarée avec la TVA)'),
  'paie-contrat-apprentissage': other('C. trav., art. L6224-1 (refus de dépôt par l’OPCO : pas de prise en charge ni d’aide)', { label: 'Plateforme de l’OPCO', url: 'https://www.francecompetences.fr' }),
}

/** The regime of a deadline rule, or null when a missed deadline of that rule is not a late obligation. */
export function regimeOf(ruleId: string): RegimeOf | null {
  return REGIMES[ruleId] ?? null
}

/** The rules a late deadline can come from (for the tests and the docs). */
export const LATE_OBLIGATION_RULES: readonly string[] = Object.keys(REGIMES)

/** The URSSAF counter, for the payment of contributions declared by the DSN. */
export const URSSAF_COUNTER = URSSAF
