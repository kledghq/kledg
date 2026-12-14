/**
 * The figures of the declaration of fees (DAS2, CGI art. 240 and 241) that
 * @kledg/law does not give yet. Each one is isolated here, behind a
 * function shaped like the law function expected from kledghq/law, with a
 * LAW-MISSING note: swapping a provisional value for the law is a change of
 * this file only. Pure and client-safe.
 *
 * What already comes from @kledg/law is not restated: the columns of the
 * form, their words and zones (das2Columns, called by feeColumns), the
 * amount of a zone (das2AmountToDeclare: paid in the year, VAT included,
 * less the withholding), whether a beneficiary is listed (das2BeneficiaryListed,
 * else feesReturnThreshold: doctrine, 2 400 € from the payments of 2024,
 * 1 200 € before), the due days (feesReturnDue), the fines
 * (undeclaredSumsFine, thirdPartyReturnPaperFine) and the labels of the
 * accounts (pcgAccount).
 */

import { das2Columns, pcgAccount, type Das2ColumnId, type LawSource } from '@kledg/law'

const LEGIFRANCE = 'https://www.legifrance.gouv.fr/codes/article_lc/'
const BOFIP = 'https://bofip.impots.gouv.fr/bofip/8661-PGP.html/identifiant=BOI-BIC-DECLA-30-70-20-20250212'
const source = (label: string, id: string): LawSource => ({ label, url: `${LEGIFRANCE}${id}` })

export const CGI_240 = source('CGI, art. 240', 'LEGIARTI000030751913')
export const CGI_241 = source('CGI, art. 241', 'LEGIARTI000030751910')
export const CGI_ANN3_47 = source('CGI, annexe III, art. 47', 'LEGIARTI000021659461')
export const BOI_DAS2 = (paragraphs: string): LawSource => ({ label: `BOI-BIC-DECLA-30-70-20, ${paragraphs}`, url: BOFIP })

/**
 * The columns Kledg fills: the natures of the case « Nat. » (zones 4 and 5)
 * and zones 6 and 7 of the form, as @kledg/law das2Columns names them. The
 * net VAT on author rights (zone 8) and the withholding of a beneficiary
 * domiciled outside France (zone 9) are not read from the books.
 */
export type FeeNature = Exclude<Das2ColumnId, 'authorRightsNetVat' | 'withholding'>
/** The ids of the columns Kledg fills, in the order of the form (das2Columns). */
export const FEE_NATURES = ['fees', 'commissions', 'brokerage', 'rebates', 'directorsFees', 'authorRights', 'inventorRights', 'other', 'benefitsInKind', 'allowances'] as const satisfies readonly FeeNature[]

export interface FeeColumn {
  nature: FeeNature
  /** The words of the form. */
  label: string
  /** The code of the case « Nat. » (H, C, CO...), null for zones 6 and 7. */
  natureCode: string | null
  /** The zones of the form the column fills. */
  zones: number[]
}

/**
 * The columns of the DAS2 of the sums paid in `year`, in the order and
 * words of the form (@kledg/law das2Columns, millésime = year of payment).
 * When @kledg/law holds no form for that year, the columns of the closest
 * millésime it holds, and `heldMillesime` says which: the caller shows it.
 * Throws when it holds none.
 */
export function feeColumns(year: number): { millesime: number; heldMillesime: number; columns: FeeColumn[]; sources: LawSource[] } {
  for (let gap = 0; gap <= 20; gap++) {
    for (const millesime of gap === 0 ? [year] : [year - gap, year + gap]) {
      const law = das2Columns({ millesime })
      if (!law.available) continue
      const byId = new Map(law.columns.map((c) => [c.id, c]))
      const columns = FEE_NATURES.map((nature) => {
        const column = byId.get(nature)
        if (!column) throw new RangeError(`No DAS2 column ${nature} on the form of ${millesime}`)
        return { nature, label: column.label, natureCode: column.natureCode, zones: column.zones }
      })
      return { millesime: year, heldMillesime: millesime, columns, sources: law.sources }
    }
  }
  throw new RangeError(`No DAS2 form held near ${year}`)
}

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
 * The online form takes one sending of 50 beneficiaries at most; above, the
 * declaration is a file (TD/bilatéral) or the DSN (BOI § 365).
 */
// LAW-MISSING: the 50 beneficiaries of the online DAS2 (BOI-BIC-DECLA-30-70-20 § 365; no function in @kledg/law): provisional 50
export function onlineFormLimit(): { beneficiaries: number; sources: LawSource[] } {
  return { beneficiaries: 50, sources: [BOI_DAS2('§ 365')] }
}
