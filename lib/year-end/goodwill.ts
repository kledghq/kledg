/**
 * Yearly impairment test of goodwill with an unlimited useful life (PCG
 * art. 214-15, al. 2, règlement ANC n° 2014-03, consolidation of 1 January
 * 2026, page 25): "Pour les fonds commerciaux dont la durée d'utilisation
 * est non limitée, ce test de dépréciation est réalisé au moins une fois
 * par exercice qu'il existe ou non un indice de perte de valeur."
 *
 * Kledg cannot run the test (the current value is the company's estimate,
 * art. 214-6): it reminds the user at each closing, and reads the test as
 * done once an impairment of the asset carries an assessment for the
 * fiscal year, even of zero (Saisie, Dépréciations). Whether a test is due
 * is `Pcg_214_15.obligationDeTest` of @kledg/law, so this module stays out of client
 * bundles (components import its types only).
 */

import * as Pcg2019_932_1 from '@kledg/law/Pcg2019_932_1'
import * as Pcg_1121_1 from '@kledg/law/Pcg_1121_1'
import * as Pcg_214_15 from '@kledg/law/Pcg_214_15'
import { date, UNIT } from '@kledg/law/valeurs'
import { roleAccount } from '@/lib/accounting/pcg-labels'
import { LawNotHeldError } from '@/lib/corporate-tax/rules'
import { ValidationError } from '@/lib/accounting/errors'

/** The account of the fonds commercial in the list of the PCG for a closing on `asOf` (art. 1121-1; 932-1 for fiscal years opened 2019 to 2024): 207. */
export function goodwillAccount(asOf: string): string {
  const account = roleAccount(Pcg_1121_1.compteDuRole({ dateAppreciationIn: date(asOf), roleIn: Pcg_1121_1.Role.FondsCommercial(UNIT) }), () => Pcg2019_932_1.compteDuRole({ dateAppreciationIn: date(asOf), roleIn: Pcg2019_932_1.Role.FondsCommercial(UNIT) }))
  if (!account) throw new ValidationError(new LawNotHeldError('le compte du fonds commercial (PCG, art. 1121-1)', asOf).message)
  return account.number
}

export interface GoodwillAsset {
  id: string
  label: string
  accountCode: string
  /** yyyy-mm-dd */
  acquiredOn: string
  disposedOn: string | null
  /** The asset follows a depreciation plan: its useful life is limited. */
  depreciated: boolean
  netBookValueCents: number
  /** Fiscal years for which an impairment of this asset carries an assessment. */
  assessedFiscalYearIds: readonly string[]
}

export interface GoodwillTest {
  assetId: string
  label: string
  accountCode: string
  netBookValueCents: number
  /** An impairment of the asset was assessed for this closing. */
  tested: boolean
}

/** The goodwill held at the end of the year whose impairment test is due whatever the indications. */
export function goodwillTests(assets: readonly GoodwillAsset[], year: { id: string; endDate: string }): GoodwillTest[] {
  const account = goodwillAccount(year.endDate)
  return assets
    .filter((a) => a.accountCode.startsWith(account))
    .filter((a) => a.acquiredOn <= year.endDate && (a.disposedOn === null || a.disposedOn > year.endDate))
    .filter((a) => Pcg_214_15.obligationDeTest({ indiceDePerteDeValeurIn: false, fondsCommercialDureeNonLimiteeIn: !a.depreciated, valeurActuelleIsoleeDeterminableIn: true }).testRequis)
    .map((a) => ({ assetId: a.id, label: a.label, accountCode: a.accountCode, netBookValueCents: a.netBookValueCents, tested: a.assessedFiscalYearIds.includes(year.id) }))
}
