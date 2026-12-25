/**
 * Accounts of the PCG read from @kledg/law, for the invoice postings. Pure
 * module (named imports of @kledg/law only).
 *
 * - vatAccount: the subdivision of 4456 or 4457 PCG art. 1214-44 and the
 *   list of art. 1121-1 name for a VAT movement (`Pcg_1214_44.compteDeTaxe`);
 * - listedAccount: an account of the list of art. 1121-1 with its label
 *   there (`Pcg_1121_1.compteDuPlan`);
 * - openedSubdivision: a subdivision the list does not name, which an
 *   entity may open under art. 1131-1 (44574, 44579, 44588), checked
 *   against its parent (`Pcg_1131_1.compteDivisionnaire`).
 * Each throws when the law does not give the account: a posting never
 * falls back to a number of its own.
 */

import { compteDuPlan } from '@kledg/law/Pcg_1121_1'
import { compteDivisionnaire } from '@kledg/law/Pcg_1131_1'
import { compteDeTaxe, Taxe } from '@kledg/law/Pcg_1214_44'
import { date, optional, UNIT } from '@kledg/law/valeurs'
import { accountNumberIn, listedOrNull, listLabel, subdivisionIn } from '@/lib/accounting/pcg-labels'

/** A VAT movement, as Kledg names it, and the case of `Pcg_1214_44.Taxe` it is. */
const VAT_TAXES = {
  collected: 'Collectee',
  collectedOtherTaxes: 'AssimileeCollectee',
  deductibleFixedAssets: 'DeductibleSurImmobilisations',
  deductibleGoodsAndServices: 'DeductibleSurAutresBiensEtServices',
  deductibleOtherTaxes: 'AssimileeDeductible',
  intraCommunityDue: 'DueIntracommunautaire',
  reverseChargePayable: 'AutoliquideeAPayer',
  reverseChargeDeductible: 'AutoliquideeARecuperer',
  transferredByOtherEntities: 'TransfereeParDAutresEntites',
  toPay: 'ADecaisser',
  creditCarriedForward: 'CreditAReporter',
  pending: 'ARegulariserOuEnAttente',
  simplifiedRegimeInstalments: 'AcomptesRegimeSimplifie',
  refundRequested: 'RemboursementDemande',
} as const satisfies Record<string, Taxe['tag']>

export type VatAccountKind = keyof typeof VAT_TAXES

export interface LedgerAccountDef {
  root: string
  label: string
}

/** First day of the list of accounts of PCG art. 1121-1 that Kledg reads (ANC 2022-06). */
const PCG_LIST_DAY = '2025-01-01'

/** The subdivision of the list for a VAT movement (44571, 44562, 44566...). */
export function vatAccount(kind: VatAccountKind): LedgerAccountDef {
  const subdivision = listedOrNull(compteDeTaxe({ taxeIn: Taxe[VAT_TAXES[kind]](UNIT) }).subdivision)
  if (!subdivision) throw new Error(`PCG art. 1214-44 names no subdivision for ${kind}`)
  return { root: subdivision.number, label: subdivision.label }
}

/** An account of the list of PCG art. 1121-1, with its label there. */
export function listedAccount(code: string): LedgerAccountDef {
  const account = compteDuPlan({ dateAppreciationIn: date(PCG_LIST_DAY), numeroIn: accountNumberIn(code) })
  const label = listLabel(code)
  if (!account.applicable || !account.dansLaListe || !label) throw new Error(`${code} is not in the list of PCG art. 1121-1`)
  return { root: code, label }
}

/** A subdivision of `parent` the list does not name, opened by Kledg with `label` (PCG art. 1131-1). */
export function openedSubdivision(code: string, parent: string, label: string): LedgerAccountDef {
  const account = compteDivisionnaire(subdivisionIn(code, PCG_LIST_DAY))
  if (!account.applicable || !account.subdivisionAdmise || String(optional(account.compteSubdivise)) !== parent) throw new Error(`${code} is not a subdivision of ${parent} an entity may open (PCG art. 1131-1)`)
  return { root: code, label }
}
