/**
 * The line of the tax result table on which an adjustment Kledg books is
 * added back or deducted: 2033-B-SD (régime simplifié) and 2058-A-SD
 * (régime réel normal), with the « dont » box it is also shown in
 * (`ligneDuRetraitement` of the 2033-B and 2058-A modules). The millésime is the closing's
 * (`liasseMillesimeOf`), else the nearest one held until its
 * forms are published (lib/forms/millesime.ts; the worksheet says so through
 * `tableMillesime`). Pure, shared by the client (named import).
 */

import * as F2033_2033_b from '@kledg/law/F2033_2033_b'
import * as F2033_2033_b_types from '@kledg/law/F2033_2033_b_types'
import * as F2050_2058_a from '@kledg/law/F2050_2058_a'
import * as F2050_2058_a_types from '@kledg/law/F2050_2058_a_types'
import { UNIT, optional } from '@kledg/law/valeurs'
import { nearestHeldMillesime } from '@/lib/forms/millesime'
import { holdsMillesime, millesimeIn } from '@/lib/law/millesime'
import { liasseMillesimeOf } from './rules'
import { LawNotHeldError } from '@/lib/law/held'

/** An adjustment of the tax result, as the `Retraitement` of the tables. */
const RETRAITEMENTS = {
  corporateTax: 'ImpotSurLesSocietes',
  companyVehicleTax: 'TaxeSurLesVehiculesDesSocietes',
  excessDepreciation: 'AmortissementsExcedentaires',
  nonDeductiblePersonalBenefits: 'AvantagesPersonnelsNonDeductibles',
  finesAndPenalties: 'AmendesEtPenalites',
  excessCurrentAccountInterest: 'InteretsExcedentairesDesComptesCourants',
  carryBackClaim: 'CreanceDeReportEnArriere',
  nonDeductibleProvisions: 'ProvisionsNonDeductibles',
  nonDeductibleProvisionReversals: 'ReprisesDeProvisionsNonDeductibles',
  parentSubsidiaryDividends: 'ProduitsDesSocietesMeres',
  parentSubsidiaryCostShare: 'QuotePartDeFraisEtCharges',
  corporateTaxRefund: 'DegrevementDImpotSurLesSocietes',
  nonProfessionalAssetsTax: 'TaxeSurLesActifsNonProfessionnels',
  participationNetGain: 'PlusValueNetteParticipations',
  participationNetLoss: 'MoinsValueNetteParticipations',
  participationCostShare: 'QuotePartSurPlusValues',
  otherAddBack: 'ReintegrationDiverse',
  otherDeduction: 'DeductionDiverse',
  controlledForeignCompanyProfit: 'BeneficesArticle209B',
  sumptuaryExpenses: 'DepensesSomptuaires',
} as const satisfies Record<string, keyof typeof F2033_2033_b_types.Retraitement & keyof typeof F2050_2058_a_types.Retraitement>

export type LiasseAdjustment = keyof typeof RETRAITEMENTS

/** Line 2033-B: the « dont » box is an option of the line it names. */
const dont2033B = (r: { ligne: { tag: string }; dont: { tag: string } | null; reintegration: boolean }) => ({
  line: r.ligne.tag.replace(/^Ligne/, ''),
  dont: r.dont ? r.dont.tag.replace(/^Ligne/, '') : null,
  addBack: r.reintegration,
})
/** Line 2058-A: the « dont » boxes ZI, 2A and M8 are flags. */
const dont2058A = (r: { ligne: { tag: string }; dontZi: boolean; case2a: boolean; dontM8: boolean; reintegration: boolean }) => ({
  line: r.ligne.tag.replace(/^Ligne/, ''),
  dont: r.dontZi ? 'ZI' : r.case2a ? '2A' : r.dontM8 ? 'M8' : null,
  addBack: r.reintegration,
})

/** The line of an adjustment on a table of a millésime (`ligneDuRetraitement` of the 2033-B and 2058-A modules). */
const TABLES = {
  simplified: {
    module: F2033_2033_b,
    lineOf: (millesime: number, a: LiasseAdjustment) => {
      const r = F2033_2033_b.ligneDuRetraitement({ millesimeIn: millesimeIn(F2033_2033_b, millesime, '2033-B-SD'), retraitementIn: F2033_2033_b_types.Retraitement[RETRAITEMENTS[a]](UNIT) })
      return dont2033B({ ...r, dont: optional(r.dont) })
    },
  },
  normal: {
    module: F2050_2058_a,
    lineOf: (millesime: number, a: LiasseAdjustment) => dont2058A(F2050_2058_a.ligneDuRetraitement({ millesimeIn: millesimeIn(F2050_2058_a, millesime, '2058-A-SD'), retraitementIn: F2050_2058_a_types.Retraitement[RETRAITEMENTS[a]](UNIT) })),
  },
}

export interface LiasseLines {
  /** The line of each table. */
  form: { simplified: string; normal: string }
  /** The « dont » box of each table, null when none. */
  memo: { simplified: string | null; normal: string | null }
  /** Added back (réintégration); false for a deduction. */
  addBack: boolean
}

function lineOn(millesime: number, regime: 'simplified' | 'normal', adjustment: LiasseAdjustment) {
  const table = TABLES[regime]
  const held = nearestHeldMillesime(millesime, (m) => holdsMillesime(table.module, m))
  return held ? table.lineOf(held.millesime, adjustment) : null
}

/** The lines of an adjustment on both tables for an exercice closed on `closingDate`. Throws LawNotHeldError on a millésime no table is held for. */
export function liasseLinesOf(closingDate: string, adjustment: LiasseAdjustment): LiasseLines {
  const millesime = liasseMillesimeOf(closingDate)
  const simplified = lineOn(millesime, 'simplified', adjustment)
  const normal = lineOn(millesime, 'normal', adjustment)
  if (!simplified || !normal) throw new LawNotHeldError('les tableaux 2033-B-SD et 2058-A-SD', closingDate)
  return {
    form: { simplified: simplified.line, normal: normal.line },
    memo: { simplified: simplified.dont, normal: normal.dont },
    addBack: simplified.addBack,
  }
}
