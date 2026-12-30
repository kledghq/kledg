/**
 * PCG 2026 checks of one accounting entry: double entry (art. 1031-1,
 * Pcg_1031_1.ecriture of @kledg/law: debits equal credits on two lines at
 * least) and no netting (art. 112-2). Pure module without disk access:
 * lib/accounting/validator.ts imports it on the request path of the app's
 * routes.
 */

import { toCents } from '@/lib/utils/money'
import { entryBalance } from '@/lib/accounting/entry-balance'

/**
 * Vérifie la conformité d'une écriture comptable
 */
export function checkEntryCompliance(entry: {
  date: Date
  description?: string
  lines: Array<{ accountId: string; debit: number; credit: number }>
}): {
  compliant: boolean
  violations: Array<{ ruleId: string; message: string; severity: 'error' | 'warning' }>
} {
  const violations: Array<{ ruleId: string; message: string; severity: 'error' | 'warning' }> = []

  // Double entry (PCG art. 1031-1), in cents (lib/utils/money.ts): a one cent imbalance is an imbalance
  const balance = entryBalance(entry.lines.map((line) => ({ debitCents: toCents(line.debit || 0) ?? 0, creditCents: toCents(line.credit || 0) ?? 0 })))

  if (!balance.sidesEqual) {
    violations.push({
      ruleId: '1031-1',
      message: 'L\'écriture n\'est pas équilibrée (débit ≠ crédit)',
      severity: 'error',
    })
  }
  
  // Vérifier la non-compensation (Art. 112-2)
  for (const line of entry.lines) {
    if (line.debit > 0 && line.credit > 0) {
      violations.push({
        ruleId: '112-2',
        message: 'Compensation interdite: une ligne ne peut avoir débit et crédit simultanément',
        severity: 'error',
      })
    }
  }
  
  // Partie double: two lines at least (PCG art. 1031-1)
  if (!balance.atLeastTwoLines) {
    violations.push({
      ruleId: '1031-1',
      message: 'Principe de la partie double: minimum 2 lignes requises',
      severity: 'error',
    })
  }
  
  return {
    compliant: violations.filter(v => v.severity === 'error').length === 0,
    violations,
  }
}
