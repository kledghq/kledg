/**
 * The figures of the declaration of fees (DAS2, CGI art. 240 and 241) that
 * @kledg/law does not give yet. Each one is isolated here, behind a
 * function shaped like the law function expected from kledghq/law, with a
 * LAW-MISSING note: swapping a provisional value for the law is a change of
 * this file only. Pure and client-safe.
 *
 * What already comes from @kledg/law is not restated: the threshold per
 * beneficiary and year (feesReturnThreshold: doctrine, 2 400 € from the
 * payments of 2024, 1 200 € before), the due days (feesReturnDue), the
 * fines (undeclaredSumsFine, thirdPartyReturnPaperFine), the labels of the
 * accounts (pcgAccount) and the natures of the sums of art. 240, 1 and
 * 1 bis (feesReturnAmounts, called by feeNatureLabels).
 */

import { feesReturnAmounts, pcgAccount, type LawSource } from '@kledg/law'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const BOFIP = 'https://bofip.impots.gouv.fr/bofip/8661-PGP.html/identifiant=BOI-BIC-DECLA-30-70-20-20250212'
const source = (label: string, id: string): LawSource => ({ label, url: `${LEGIFRANCE}${id}` })

export const CGI_240 = source('CGI, art. 240', 'LEGIARTI000030751913')
export const CGI_241 = source('CGI, art. 241', 'LEGIARTI000030751910')
export const CGI_ANN3_47 = source('CGI, annexe III, art. 47', 'LEGIARTI000021659461')
export const BOI_DAS2 = (paragraphs: string): LawSource => ({ label: `BOI-BIC-DECLA-30-70-20, ${paragraphs}`, url: BOFIP })

/** The columns of the declaration, in the order of the online form DAS2 and of the DGFiP file. */
export const FEE_NATURES = ['fees', 'commissions', 'brokerage', 'rebates', 'directorsFees', 'authorRights', 'inventorRights', 'other', 'allowances', 'benefitsInKind'] as const
export type FeeNature = (typeof FEE_NATURES)[number]

/**
 * The labels of the columns of the declaration. The natures of the text
 * come from feesReturnAmounts of @kledg/law, in its words (CGI art. 240, 1:
 * commissions, courtages, ristournes, vacations, honoraires, gratifications
 * et autres rémunérations; 1 bis, apart: the allowances or reimbursements
 * of costs and the real value of the benefits in kind). The form groups
 * the honoraires and the vacations in one column, and has three columns the
 * text does not name (jetons de présence, droits d'auteur, droits
 * d'inventeur: art. 241 is for the bodies that collect them).
 */
export function feeNatureLabels(asOf: string): Record<FeeNature, string> {
  const law = feesReturnAmounts({ asOf })
  if (!law.applicable) throw new RangeError(`No version of CGI art. 240 on ${asOf}`)
  const nature = (id: (typeof law.natures)[number]['id']) => law.natures.find((n) => n.id === id)?.label ?? id
  const separate = (id: (typeof law.separate)[number]['id']) => law.separate.find((n) => n.id === id)?.label ?? id
  return {
    fees: feesColumnLabel(nature('fees'), nature('attendanceFees')),
    commissions: nature('commissions'),
    brokerage: nature('brokerage'),
    rebates: nature('rebates'),
    ...FORM_ONLY_COLUMNS,
    other: nature('other'),
    allowances: separate('allowances'),
    benefitsInKind: separate('benefitsInKind'),
  }
}

/** The column of the form holding the honoraires and the vacations of art. 240, 1. */
// LAW-MISSING: the DAS2 column grouping honoraires and vacations (form DAS2 and DGFiP specifications, BOI-BIC-DECLA-30-70-20 § 380; not in feesReturnAmounts of @kledg/law): provisional, the two labels of the text joined
export function feesColumnLabel(fees: string, attendanceFees: string): string {
  return `${fees} et ${attendanceFees.toLowerCase()}`
}

/** The columns of the form the text does not name. */
// LAW-MISSING: the DAS2 columns of jetons de présence, droits d'auteur and droits d'inventeur (form DAS2 and DGFiP specifications, BOI-BIC-DECLA-30-70-20 § 380; not in CGI art. 240, art. 241 is for collecting bodies): provisional labels of the form
export const FORM_ONLY_COLUMNS = {
  directorsFees: 'Jetons de présence',
  authorRights: 'Droits d’auteur',
  inventorRights: 'Droits d’inventeur',
} as const satisfies Partial<Record<FeeNature, string>>

export interface FeesAccount {
  /** Account root: a line on an account starting with it counts (the longest root wins). */
  number: string
  label: string
  nature: FeeNature
}

/**
 * The PCG accounts whose lines Kledg declares, with the column of each:
 * 6226 "Honoraires" (fees), 6221 and 6222 "Commissions et courtages" on
 * purchases and sales (commissions), 6228 "Divers" of 622 (other
 * remuneration), 6516 "Droits d'auteur et de reproduction" (author rights),
 * 6511 "Redevances pour concessions, brevets, licences..." (inventor
 * rights: a software subscription is not one, the user leaves such a
 * supplier out), 653 "Rémunérations de l'activité des administrateurs et
 * des gérants" (directors' fees). Not declared: 6224 (transitaires, whose
 * customs commissions the doctrine excuses, BOI § 200), 6225 (affacturage),
 * 6227 (frais d'actes). No text maps the columns to accounts.
 */
// LAW-MISSING: the PCG accounts declared on the DAS2 and the column of each (CGI art. 240, 241; PCG art. 932-1; no posting scheme in @kledg/law): provisional 6226 fees, 6221 and 6222 commissions, 6228 other, 6516 author rights, 6511 inventor rights, 653 directors' fees
export function feesAccounts(asOf: string): FeesAccount[] {
  const label = (number: string) => {
    const account = pcgAccount(number, asOf)
    return account.applicable && account.label ? account.label : number
  }
  const account = (number: string, nature: FeeNature): FeesAccount => ({ number, label: label(number), nature })
  return [account('6226', 'fees'), account('6221', 'commissions'), account('6222', 'commissions'), account('6228', 'other'), account('6516', 'authorRights'), account('6511', 'inventorRights'), account('653', 'directorsFees')]
}

/**
 * The accounts of the costs a beneficiary of fees bills with them (travel,
 * missions, receptions: 625 "Déplacements, missions et réceptions"): on an
 * invoice that also bills fees, they are the "indemnités ou remboursements
 * pour frais" the declaration shows apart (CGI art. 240, 1 bis; BOI § 310:
 * forfaitaires or réels, alike).
 */
// LAW-MISSING: the accounts of the reimbursed costs of a beneficiary of fees (CGI art. 240, 1 bis; BOI-BIC-DECLA-30-70-20 § 310; no posting scheme in @kledg/law): provisional 625 on an invoice that bills fees
export function feesAllowanceAccounts(asOf: string): Array<{ number: string; label: string }> {
  const account = pcgAccount('625', asOf)
  return [{ number: '625', label: account.applicable && account.label ? account.label : '625' }]
}

/**
 * How the amounts are counted: what was put at the beneficiary's disposal
 * in the calendar year (BOI § 160: paid, or credited to an account in its
 * name it may draw on), gross (BOI § 170), so with the VAT billed. Kledg
 * reads the payments of the supplier's account in the year and gives each
 * one to the invoices it settles, the VAT included in the share of fees.
 */
// LAW-MISSING: the amounts of the DAS2 counted paid in the year and VAT included (BOI-BIC-DECLA-30-70-20 § 160 and § 170; not in @kledg/law): provisional, payments of the year, VAT included
export const FEES_COUNTING = { basis: 'paid', vatIncluded: true, sources: [BOI_DAS2('§ 160 et § 170')] } as const

/**
 * The online form takes one sending of 50 beneficiaries at most; above, the
 * declaration is a file (TD/bilatéral) or the DSN (BOI § 365).
 */
// LAW-MISSING: the 50 beneficiaries of the online DAS2 (BOI-BIC-DECLA-30-70-20 § 365; no function in @kledg/law): provisional 50
export function onlineFormLimit(): { beneficiaries: number; sources: LawSource[] } {
  return { beneficiaries: 50, sources: [BOI_DAS2('§ 365')] }
}
