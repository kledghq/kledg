/**
 * The PCG accounts the tables of the liasse read, from the compiled PCG
 * modules of @kledg/law (the list of art. 1121-1, with the articles of each
 * class). The subdivisions the notices (2032-NOT-SD, 2033-NOT-SD) attach to
 * a line and that no module lists stay with each table, marked PRODUCT (as
 * the paid-leave accounts of box ZT, form-2058b.ts).
 */

import * as Pcg_1211_15 from '@kledg/law/Pcg_1211_15'
import * as Pcg_1211_10 from '@kledg/law/Pcg_1211_10'
import * as Pcg_1211_12 from '@kledg/law/Pcg_1211_12'
import * as Pcg_1212_28 from '@kledg/law/Pcg_1212_28'
import * as Pcg_1212_29 from '@kledg/law/Pcg_1212_29'
import * as Pcg_1213_39 from '@kledg/law/Pcg_1213_39'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import * as Pcg_1214_45 from '@kledg/law/Pcg_1214_45'
import * as Pcg_1214_49 from '@kledg/law/Pcg_1214_49'
import * as Pcg_1215_59 from '@kledg/law/Pcg_1215_59'
import * as Pcg_1221_68 from '@kledg/law/Pcg_1221_68'
import * as Pcg_1222_78 from '@kledg/law/Pcg_1222_78'
import { optional, UNIT } from '@kledg/law/valeurs'

/** The heading of the income statement an allowance or reversal falls under (PCG art. 1212-28 and the articles of each class). */
export type AllowanceLevel = 'operating' | 'financial' | 'exceptional'

/** What a provision or impairment covers: a risk or charge (15), or the impairment of fixed assets (29), stocks (39), third-party accounts (49) or marketable securities (59). */
export type ProvisionItem = 'riskOrCharge' | 'fixedAssets' | 'stocks' | 'thirdParties' | 'securities'

const RUBRIQUES = { operating: 'Exploitation', financial: 'Financiere', exceptional: 'Exceptionnelle' } as const satisfies Record<AllowanceLevel, Pcg_1212_28.Rubrique['tag']>

const derogatory = { elementIn: Pcg_1221_68.Element.AmortissementDerogatoire(UNIT), rubriqueIn: Pcg_1212_28.Rubrique.Exceptionnelle(UNIT) }
const derogatoryAllowance = Pcg_1221_68.dotation(derogatory)
const derogatoryCredit = optional(derogatoryAllowance.compteCredite)
if (derogatoryCredit === null) throw new Error('PCG art. 1221-68 names no account for the derogatory depreciation')
/** Amortissements dérogatoires, 145 (PCG art. 1212-28 and 1221-68, `Pcg_1221_68.dotation`). */
export const DEROGATORY_ACCOUNT = String(derogatoryCredit)
/** Their allowance and reversal, 6872 and 7872 (PCG art. 1221-68 and 1222-78, `Pcg_1222_78.reprise`). */
export const DEROGATORY_ALLOWANCE_ACCOUNT = String(derogatoryAllowance.compteDebite)
export const DEROGATORY_REVERSAL_ACCOUNT = String(Pcg_1222_78.reprise(derogatory).compteCredite)

/** The accounts of a provision or impairment at a level: its account (the heading 59 for 590), its allowance and its reversal, from the article of its class. */
function provisionAccounts(item: ProvisionItem, level: AllowanceLevel): { account: bigint; allowance: bigint; reversal: bigint } {
  switch (item) {
    case 'riskOrCharge': {
      const r = Pcg_1211_15.compteDeProvision({ rubriqueIn: Pcg_1211_15.Rubrique[RUBRIQUES[level]](UNIT) }) // PCG art. 1211-15
      return { account: r.compte, allowance: r.compteDeDotation, reversal: r.compteDeReprise }
    }
    case 'fixedAssets': {
      const r = Pcg_1212_29.compteDeDepreciation({ rubriqueIn: Pcg_1212_29.Rubrique[RUBRIQUES[level]](UNIT) }) // PCG art. 1212-29
      return { account: r.compte, allowance: r.compteDeDotation, reversal: r.compteDeReprise }
    }
    case 'stocks': {
      const r = Pcg_1213_39.compteDeDepreciation({}) // PCG art. 1213-39
      return { account: r.compte, allowance: r.compteDeDotation, reversal: r.compteDeReprise }
    }
    case 'thirdParties': {
      const r = Pcg_1214_49.compteDeDepreciation({ exceptionnelleIn: level === 'exceptional' }) // PCG art. 1214-49
      return { account: r.compte, allowance: r.compteDeDotation, reversal: r.compteDeReprise }
    }
    case 'securities': {
      const r = Pcg_1215_59.compteDeDepreciation({}) // PCG art. 1215-59
      return { account: r.compteDeLaRubrique, allowance: r.compteDeDotation, reversal: r.compteDeReprise }
    }
  }
}

/** The account of a provision or impairment, by what it covers (PCG art. 1211-15, 1212-29, 1213-39, 1214-49, 1215-59): 15, 29, 39, 49, and 59 for the marketable securities (the heading of 590). */
export function provisionAccountOf(item: ProvisionItem): string {
  return String(provisionAccounts(item, 'operating').account)
}

/** The allowance and reversal accounts of a provision or impairment at a level (the same articles): 6817 and 7817 for third parties in operating, 6866 and 7866 for marketable securities... */
export function provisionAllowanceOf(item: ProvisionItem, level: AllowanceLevel): { allowance: string; reversal: string } {
  const accounts = provisionAccounts(item, level)
  return { allowance: String(accounts.allowance), reversal: String(accounts.reversal) }
}

/** État, impôts sur les bénéfices, 444 (PCG art. 1214-44, `Pcg_1214_44.impotSurLesBenefices`). */
export const INCOME_TAX_STATE_ACCOUNT = String(Pcg_1214_44.impotSurLesBenefices({}).compteDeLEtat)

const allocation = Pcg_1211_12.soldeDuResultat({ formeIn: Pcg_1211_12.FormeDeLEntite.Societe(UNIT), beneficeIn: true, comptes120Et129In: false, comptes110Et119In: false })
/** Allocation of the result (PCG art. 1211-10 to 1211-12, `Pcg_1211_12.soldeDuResultat`, `Pcg_1211_10.reserve`, `Pcg_1214_45.dividendesAPayer`): result 12, report à nouveau 11, reserves 106 and the legal reserve 1061. */
export const RESULT_ACCOUNT = String(allocation.compteDuResultat)
export const RETAINED_EARNINGS_ACCOUNT = String(allocation.compteDuSoldeNonAffecte)
export const RESERVES_ACCOUNT = String(Pcg_1214_45.dividendesAPayer({ origineIn: Pcg_1214_45.Origine.Reserves(UNIT), distributionInterditeIn: false }).compteDebite)
export const LEGAL_RESERVE_ACCOUNT = String(Pcg_1211_10.reserve({ reserveIn: Pcg_1211_10.NatureDeReserve.ReserveLegale(UNIT) }).subdivision)
/** Associés, dividendes à payer, 457 (PCG art. 1214-45, `Pcg_1214_45.dividendesAPayer`). */
export const DIVIDENDS_PAYABLE_ACCOUNT = String(Pcg_1214_45.dividendesAPayer({ origineIn: Pcg_1214_45.Origine.ResultatDeLExercice(UNIT), distributionInterditeIn: false }).compteCredite)
/** Contribution économique territoriale, 63511 (PCG art. 1214-44, `Pcg_1214_44.autresImpots`). */
export const CET_ACCOUNT = String(Pcg_1214_44.autresImpots({ impotIn: Pcg_1214_44.AutreImpot.ContributionEconomiqueTerritoriale(UNIT) }).compteDeCharge)
