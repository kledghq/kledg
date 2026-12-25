/**
 * The rules of the declaration of loan contracts (2062, CGI art. 242 ter,
 * 3; ann. III art. 49 B; ann. IV art. 23 L) that @kledg/law does not give
 * yet (0.15.0). Each one is isolated here behind a function shaped like the
 * law function expected from kledghq/law, with a LAW-MISSING note: swapping
 * a provisional value for the law is a change of this file only. Pure and
 * client-safe.
 */

import { compteDivisionnaire } from '@kledg/law/Pcg_1131_1'
import { listLabel, subdivisionIn } from '@/lib/accounting/pcg-labels'
import type { TextSource } from '@/lib/law/text-source'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const BOFIP_LOANS = 'https://bofip.impots.gouv.fr/bofip/8665-PGP.html/identifiant=BOI-RPPM-PVBMI-40-30-65-20130715'
const source = (label: string, id: string): TextSource => ({ label, url: `${LEGIFRANCE}${id}` })

export const CGI_242_TER = source('CGI, art. 242 ter, 3', 'LEGIARTI000047622843')
export const CGI_ANN3_49B = source('CGI, annexe III, art. 49 B', 'LEGIARTI000025624877')
export const CGI_ANN4_23L = source('CGI, annexe IV, art. 23 L', 'LEGIARTI000042369846')
export const BOI_LOANS = (paragraphs: string): TextSource => ({ label: `BOI-RPPM-PVBMI-40-30-65, ${paragraphs}`, url: BOFIP_LOANS })

/** Who lent: a credit institution, the associé (current account or loan), another lender. */
export const LOAN_KINDS = ['bank', 'associate-current-account', 'associate-loan', 'other-loan'] as const
export type LoanKind = (typeof LOAN_KINDS)[number]

export const LOAN_KIND_LABELS: Record<LoanKind, string> = {
  bank: 'Prêt bancaire',
  'associate-current-account': 'Compte courant d’associé',
  'associate-loan': 'Prêt de l’associé',
  'other-loan': 'Autre prêteur (famille, société, plateforme)',
}

/**
 * Who the lender is to the company for CGI art. 212, I: the cases of
 * `Cgi_212.Preteur` of @kledg/law (EntrepriseLiee, EntrepriseAssociee,
 * AutrePreteur), which reads the article; only the French labels are Kledg's.
 */
export const LENDER_LINKS = ['related', 'associate', 'other'] as const
export type LenderLink = (typeof LENDER_LINKS)[number]

export const LENDER_LINK_LABELS: Record<LenderLink, string> = {
  related: 'Entreprise liée (elle contrôle la société ou est sous le même contrôle, CGI, art. 39, 12)',
  associate: 'Entreprise associée, sans être liée',
  other: 'Ni l’un ni l’autre (associé personne physique, banque, autre prêteur)',
}

/** How the principal comes back: monthly constant instalments, constant principal, all at the end, on demand. */
export const REPAYMENTS = ['constant-instalments', 'linear', 'in-fine', 'on-demand'] as const
export type Repayment = (typeof REPAYMENTS)[number]

export const REPAYMENT_LABELS: Record<Repayment, string> = {
  'constant-instalments': 'Échéances mensuelles constantes',
  linear: 'Amortissement constant du capital (mensuel)',
  'in-fine': 'Remboursement in fine',
  'on-demand': 'À la demande (compte courant)',
}

/**
 * Contracts dispensed of the declaration (ann. IV art. 23 L): those where a
 * credit institution is the lender (4°), and those whose principal does
 * not exceed the amount of 1°, unless several contracts of the same
 * debtor in the year exceed it together (ann. III art. 49 B, 2, b): then
 * all are declared. The State and public bodies (3°) and public issues
 * (5°) are not the simple case.
 */
// LAW-MISSING: the threshold of the declaration of loan contracts (CGI ann. IV art. 23 L, 1°, 5 000 € since the arrêté of 2020-09-27; not in @kledg/law): provisional 500 000 cents, a principal above it is declared
export function loanContractThreshold(input: { concludedOn: string }): { thresholdCents: number; sources: TextSource[] } {
  void input.concludedOn
  return { thresholdCents: 500_000, sources: [CGI_ANN4_23L, CGI_ANN3_49B] }
}

// LAW-MISSING: the contracts dispensed whoever the amount (CGI ann. IV art. 23 L, 4°: a credit institution lends; BOI-RPPM-PVBMI-40-30-65 § 60): provisional, the kind bank
export function exemptKind(kind: LoanKind): { exempt: boolean; reason: string | null } {
  if (kind === 'bank') return { exempt: true, reason: 'Prêt d’un établissement de crédit : dispensé de déclaration (CGI, annexe IV, art. 23 L, 4°).' }
  return { exempt: false, reason: null }
}

/**
 * The current account of an associé is declared once, when it opens: its
 * date, the correspondents and the conditions of the account, not each
 * advance (BOI-RPPM-PVBMI-40-30-65 § 230). Kledg applies the threshold of
 * 23 L, 1° to the sums advanced in the year of the opening, the principal
 * the user enters: no text says what the principal of a current account is.
 */
// LAW-MISSING: the current account of an associé declared once at its opening (BOI-RPPM-PVBMI-40-30-65 § 230) and the threshold applied to the advances of that year (no text): provisional, Kledg's reading
export const CURRENT_ACCOUNT_RULE = { declaredOnce: true, sources: [BOI_LOANS('§ 230')] } as const

/**
 * Who files and when: the intermediary, else the debtor (ann. III art. 49
 * B, 3), the debtor with its return of results, for the contracts of the
 * previous calendar year. Kledg dates it like the DAS2: with the return of
 * the exercice closed on 31 December of the year of the contracts, else of
 * the first one closed in the next year. No 15 days for an online filing:
 * that extension does not apply to the returns filed with the return of
 * results (BOI-BIC-DECLA-30-20-10 § 230 names only the 1330-CVAE and the
 * DECLOYER). BOFiP § 190 (15 February) is the date of the intermediaries.
 */
// LAW-MISSING: the 2062 of a debtor filed with its return of results for the contracts of the previous year (CGI ann. III art. 49 B, 3; not in @kledg/law): provisional, the due day of the 2065 that covers the year
export const LOAN_RETURN_FILING = { withResultsReturn: true, onlineExtension: false, sources: [CGI_ANN3_49B, BOI_LOANS('§ 180 et § 190')] } as const

/**
 * The account roots that hold loans in the books (PCG art. 932-1): 164
 * "Emprunts auprès des établissements de crédit", 168 "Autres emprunts et
 * dettes assimilées", 455 "Associés, comptes courants". A credit on them
 * outside the opening and closing entries is money lent to the company.
 */
// LAW-MISSING: the accounts of the loans received and the kind each suggests (PCG art. 932-1; no posting scheme in @kledg/law): provisional 164 bank, 168 other lender, 455 current account of an associé
export function loanAccounts(asOf: string): Array<{ number: string; label: string; kind: LoanKind }> {
  const label = (number: string) => {
    const account = compteDivisionnaire(subdivisionIn(number, asOf))
    return (account.applicable && account.dansLaListe && listLabel(number)) || number
  }
  return [
    { number: '164', label: label('164'), kind: 'bank' },
    { number: '168', label: label('168'), kind: 'other-loan' },
    { number: '455', label: label('455'), kind: 'associate-current-account' },
  ]
}

/**
 * What the 2062 (CERFA 10142) asks of each contract (ann. III art. 49 B, 1;
 * BOI-RPPM-PVBMI-40-30-65 § 210): the lender and the borrower (name and
 * address), the intermediary, the date and term, the principal and the
 * share of it repaid each calendar year, the rate and the interest of each
 * calendar year, the particular conditions.
 */
// LAW-MISSING: the fields of the form 2062 (CERFA 10142; BOI-RPPM-PVBMI-40-30-65 § 210; not in @kledg/law): provisional list
export function loanReturnFields(): string[] {
  return [
    'Prêteur : nom ou raison sociale, adresse',
    'Emprunteur : raison sociale, adresse du siège',
    'Intermédiaire éventuel : nom, profession, adresse',
    'Date et durée du prêt',
    'Montant du principal et fraction remboursée chaque année civile',
    'Taux des intérêts et montant des intérêts de chaque année civile',
    'Conditions particulières (condition suspensive ou résolutoire, clause d’indexation)',
  ]
}
