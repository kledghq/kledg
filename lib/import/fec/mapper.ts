/**
 * Account mapping utilities for FEC import
 * 
 * This module handles account code simplification and parent account resolution
 * according to PCG (Plan Comptable Général) standards.
 */

import { classeDeCompte } from '@kledg/law/Pcg_1111_1';
import { compteDivisionnaire } from '@kledg/law/Pcg_1131_1';
import { zeroTerminal } from '@kledg/law/Pcg_1131_2';
import { optional } from '@kledg/law/valeurs';
import { getAccountByCode } from '@/lib/accounting/pcg-utils';
import { accountClassIn, currentChartDay, subdivisionIn } from '@/lib/accounting/pcg-labels';

/**
 * Simplifies an account code by removing its global trailing zeros: a
 * number of three digits and more ending 0 with no analysis below is the
 * upper account itself (Pcg_1131_2.zeroTerminal of @kledg/law, PCG art. 1131-2). An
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
  // LAW-IN-KLEDG: a zero of a number of the cadre comptable read by art. 1131-2 only (no sibling known), PCG art. 1111-1, 1131-2
  const globalZero = (number: string) =>
    classeDeCompte(accountClassIn(number)).dansLeCadreComptable &&
    number.endsWith('0') &&
    zeroTerminal({ nombreDeChiffresIn: BigInt(number.length), terminaisonIn: BigInt(0), comptesDeMemeNiveauIn: false }).signification.tag === 'Global';
  let simplified = code;
  while (simplified.length > 2 && globalZero(simplified)) simplified = simplified.slice(0, -1);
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

  // The account of the list it subdivides (Pcg_1131_1.compteDivisionnaire of @kledg/law, PCG art. 1131-1)
  const account = compteDivisionnaire(subdivisionIn(simplifiedCode, currentChartDay()));
  const parent = account.applicable ? optional(account.compteSubdivise) : null;
  if (parent !== null) {
    return String(parent);
  }

  // Class 8, which the list does not hold (pcg-data.ts, Pcg_1231_80 to Pcg_1231_89 of @kledg/law): the longest prefix Kledg seeds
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
