/**
 * The returns Kledg prepares that can be corrected once filed, and the
 * conducts of CGI art. 1729 the user states for an error: Kledg's classing
 * of its calendar rules, no figure of the law. Pure and client-safe (the
 * page imports it without the law).
 */

import type { TaxConduct } from '@kledg/law'

/** The returns Kledg prepares that can be corrected once filed. */
export type CorrectableKind = 'vat' | 'is' | 'cfe-1447' | 'das2' | 'withholding-2777'

/** The rule of the calendar of each return, and what the company files to correct it. */
export const CORRECTABLE_RULES: Readonly<Record<string, { kind: CorrectableKind; forms: string; duties: boolean }>> = {
  'tva-ca3': { kind: 'vat', forms: 'Déclaration CA3 rectificative (3310-CA3-SD)', duties: true },
  'tva-ca12': { kind: 'vat', forms: 'Déclaration CA12 rectificative (3517-S-SD)', duties: true },
  liasse: { kind: 'is', forms: '2065 et liasse rectificatives, avec le relevé de solde 2572 rectificatif', duties: true },
  'cfe-1447c': { kind: 'cfe-1447', forms: 'Déclaration 1447-C-SD rectificative', duties: false },
  'cfe-1447m': { kind: 'cfe-1447', forms: 'Déclaration 1447-M-SD rectificative', duties: false },
  das2: { kind: 'das2', forms: 'DAS2 rectificative (honoraires versés)', duties: false },
  'dividendes-2777': { kind: 'withholding-2777', forms: 'Déclaration 2777-SD rectificative', duties: true },
}

export const CONDUCTS: readonly TaxConduct[] = ['good-faith', 'deliberate', 'abuse-of-law', 'fraud']

export const CONDUCT_LABELS: Record<TaxConduct, string> = {
  'good-faith': 'Erreur de bonne foi',
  deliberate: 'Manquement délibéré',
  'abuse-of-law': 'Abus de droit',
  fraud: 'Manœuvres frauduleuses',
}

