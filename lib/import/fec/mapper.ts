/**
 * Account mapping utilities for FEC import
 * 
 * This module handles account code simplification and parent account resolution
 * according to PCG (Plan Comptable Général) standards.
 */

import { accountNumber, pcgAccount } from '@kledg/law';
import { getAccountByCode } from '@/lib/accounting/pcg-utils';
import { currentChartDay } from '@/lib/accounting/pcg-labels';

/**
 * Simplifies an account code by removing its global trailing zeros: a
 * number of three digits and more ending 0 with no analysis below is the
 * upper account itself (accountNumber of @kledg/law, PCG art. 1131-2). An
 * imported chart says nothing of the siblings, so every such zero is read
 * as global; a two-digit account is never shortened (art. 1111-1).
 *
 * @param code - Account code to simplify
 * @returns Simplified account code
 * @example
 * simplifyAccountCode("65110000") // returns "6511"
 * simplifyAccountCode("41100000") // returns "411"
 * simplifyAccountCode("6000") // returns "60"
 */
export function simplifyAccountCode(code: string): string {
  if (!code) return code;
  let simplified = code;
  while (simplified.length > 2 && accountNumber(simplified).ending === 'globalZero') simplified = simplified.slice(0, -1);
  return simplified;
}

/**
 * Determines the parent account code from an account code according to PCG
 * 
 * @param code - Account code to find parent for
 * @returns Parent account code or null if not found
 */
export function getParentAccountCode(code: string): string | null {
  if (!code || code.length <= 2) return null;

  // First simplify the code
  const simplifiedCode = simplifyAccountCode(code);

  // The account of the list it subdivides (pcgAccount of @kledg/law, PCG art. 1131-1)
  const account = pcgAccount(simplifiedCode, currentChartDay());
  if (account.applicable && account.parent) {
    return account.parent.number;
  }

  // Class 8, which the list does not hold (pcg-data.ts, pcgSpecialAccounts of @kledg/law): the longest prefix Kledg seeds
  // For an 8-digit code, the parent is 7 digits, then 6, etc.
  for (let i = simplifiedCode.length - 1; i >= 2; i--) {
    const parentCode = simplifiedCode.substring(0, i);
    const parentPcgAccount = getAccountByCode(parentCode);
    if (parentPcgAccount) {
      return parentCode;
    }
  }

  return null;
}
