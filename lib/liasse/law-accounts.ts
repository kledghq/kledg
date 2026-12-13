/**
 * The PCG accounts the tables of the liasse read, as @kledg/law names them
 * (PCG art. 1121-1 list, with the articles of each class). The subdivisions
 * the notices (2032-NOT-SD, 2033-NOT-SD) attach to a line and that no
 * function of @kledg/law lists stay with each table, marked LAW-MISSING.
 */

import { corporateTaxAccounts, depreciationAllowanceAccounts, dividendsPayableAccounts, otherTaxAccounts, provisionAccounts, resultAllocationAccounts, reversalAccounts, type AllowanceLevel, type ProvisionItem } from '@kledg/law'

const derogatory = depreciationAllowanceAccounts({ element: 'derogatoryDepreciation', level: 'exceptional' })
if (!derogatory.credit) throw new Error('@kledg/law names no account for the derogatory depreciation')
/** Amortissements dérogatoires, 145 (PCG art. 1212-28, `depreciationAllowanceAccounts`). */
export const DEROGATORY_ACCOUNT = derogatory.credit.number
/** Their allowance and reversal, 6872 and 7872 (PCG art. 1221-68 and 1222-78). */
export const DEROGATORY_ALLOWANCE_ACCOUNT = derogatory.debit.number
export const DEROGATORY_REVERSAL_ACCOUNT = reversalAccounts({ element: 'derogatoryDepreciation', level: 'exceptional' }).credit.number

/** The account of a provision or impairment, by what it covers (PCG, `provisionAccounts`): 15, 29, 39, 49, and 59 for the marketable securities (the heading of 590). */
export function provisionAccountOf(item: ProvisionItem): string {
  const accounts = provisionAccounts({ item })
  return (accounts.heading ?? accounts.account).number
}

/** The allowance and reversal accounts of a provision or impairment at a level (PCG art. 1221-68 and 1222-78, `provisionAccounts`): 6817 and 7817 for third parties in operating, 6866 and 7866 for marketable securities... */
export function provisionAllowanceOf(item: ProvisionItem, level: AllowanceLevel): { allowance: string; reversal: string } {
  const accounts = provisionAccounts({ item, level })
  return { allowance: accounts.allowance.number, reversal: accounts.reversal.number }
}

/** État, impôts sur les bénéfices, 444 (PCG art. 1214-44, `corporateTaxAccounts`). */
export const INCOME_TAX_STATE_ACCOUNT = corporateTaxAccounts().state.number

const allocation = resultAllocationAccounts({ form: 'company', profit: true, uses120And129: false, retainedEarningsSplit: false })
/** Allocation of the result (PCG art. 1211-10 to 1211-12, `resultAllocationAccounts`): result 12, report à nouveau 11, reserves 106 and the legal reserve 1061. */
export const RESULT_ACCOUNT = allocation.result.number
export const RETAINED_EARNINGS_ACCOUNT = allocation.unallocated.number
export const RESERVES_ACCOUNT = allocation.dividendsFromReserves.number
export const LEGAL_RESERVE_ACCOUNT = allocation.reserves.legal.number
/** Associés, dividendes à payer, 457 (PCG art. 1214-45, `dividendsPayableAccounts`). */
export const DIVIDENDS_PAYABLE_ACCOUNT = dividendsPayableAccounts({ from: 'result' }).credit.number
/** Contribution économique territoriale, 63511 (PCG art. 1214-44, `otherTaxAccounts`). */
export const CET_ACCOUNT = otherTaxAccounts('cet').charge.number
