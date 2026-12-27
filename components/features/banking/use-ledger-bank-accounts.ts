'use client'

import { useEffect, useState } from 'react'
import type { LedgerAccountOption } from './types'
import * as Pcg_1215_51 from '@kledg/law/Pcg_1215_51'

/** A subdivision of 512 opened for a bank account (PCG art. 1215-51, Pcg_1215_51.compteBancaire of @kledg/law, read on the leading digits of the code, longest first). */
const isBank = (code: string) =>
  /^\d+$/.test(code) && Pcg_1215_51.compteBancaire({ debutsDuNumeroIn: Array.from({ length: code.length - 1 }, (_, i) => BigInt(code.slice(0, code.length - 1 - i))) }).subdivisionDe512
// LAW-MISSING: the other accounts a Stripe balance may use (517 autres organismes financiers, 467 autres comptes
// débiteurs ou créditeurs), a classification under the list of PCG art. 1121-1 that no @kledg/law function gives.
const STRIPE_BALANCE_ROOTS = ['517', '467']

/**
 * Ledger accounts of the active fiscal year for the mapping selects: the
 * bank accounts (512), and in `stripeAccounts` those a Stripe balance may
 * also use (517, 467; lib/banking/stripe-setup.service.ts).
 */
export function useLedgerBankAccounts(companyId: string | undefined): {
  accounts: LedgerAccountOption[]
  stripeAccounts: LedgerAccountOption[]
  loading: boolean
} {
  const [accounts, setAccounts] = useState<LedgerAccountOption[]>([])
  const [stripeAccounts, setStripeAccounts] = useState<LedgerAccountOption[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!companyId) return
    let cancelled = false
    fetch(`/api/accounts?companyId=${encodeURIComponent(companyId)}`)
      .then((response) => (response.ok ? response.json() : []))
      .then((rows: Array<{ id: string; code: string; label: string }>) => {
        if (cancelled) return
        const options = (Array.isArray(rows) ? rows : []).map((row) => ({ id: row.id, code: row.code, label: row.label }))
        setAccounts(options.filter((row) => isBank(row.code)))
        // Detailed accounts only: the parents of the Stripe balance accounts hold no entry
        setStripeAccounts(options.filter((row) => isBank(row.code) || STRIPE_BALANCE_ROOTS.some((root) => row.code.startsWith(root) && row.code.length > root.length)))
      })
      .catch(() => {
        if (!cancelled) {
          setAccounts([])
          setStripeAccounts([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [companyId])

  return { accounts, stripeAccounts, loading }
}
