/**
 * The account an expense report claimant is credited on, for copy: a partner
 * on the partners' current account of @kledg/law (`Pcg_1214_45.comptesCourants`,
 * PCG art. 1214-45); an employee and another director on Kledg's defaults
 * (lib/expense-reports/status.ts). Client-safe.
 */

import * as Pcg_1214_45 from '@kledg/law/Pcg_1214_45'
import { DEFAULT_CLAIMANT_ACCOUNT } from '@/lib/expense-reports/status'

export type ClaimantKind = keyof typeof DEFAULT_CLAIMANT_ACCOUNT

// LAW-MISSING: the accounts of an employee (421) and of a director neither employee nor partner (467) as expense
// claimants, and the advances account 425, PCG list art. 1121-1: no article assigns them; Kledg's defaults set them
export function claimantAccount(kind: ClaimantKind): string {
  return kind === 'ASSOCIE' ? String(Pcg_1214_45.comptesCourants({}).compteDesAssocies) : DEFAULT_CLAIMANT_ACCOUNT[kind].root
}
