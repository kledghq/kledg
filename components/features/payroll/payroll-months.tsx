'use client'

import * as React from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useJson } from '@/components/features/year-end/shared'
import type { PayMonthView } from '@/lib/payroll/pay-period.service'
import { LOAD_ERROR, monthLabel } from './payroll-format'

export interface PayMonths {
  current: string
  months: PayMonthView[]
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

/** The months of the payroll and the month to work on (GET .../payroll/months). */
export function usePayMonths(companyId: string, version: number, enabled = true) {
  return useJson<PayMonths>(enabled ? `/api/companies/${encodeURIComponent(companyId)}/payroll/months?v=${version}` : null, LOAD_ERROR)
}

/** The month of a payroll page, kept in the address (?mois=2026-03) so a link opens the same month. */
export function useMonthParam(): [string | null, (month: string) => void] {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const typed = params?.get('mois') ?? null
  const month = typed && MONTH.test(typed) ? typed : null
  const set = React.useCallback((next: string) => router.replace(`${pathname}?mois=${next}`, { scroll: false }), [router, pathname])
  return [month, set]
}

/** What a month of the list says of itself. */
export function monthStatus(m: Pick<PayMonthView, 'status' | 'source' | 'dsnExportedAt'>): { label: string; variant: 'muted' | 'info' | 'success' | 'warning' } {
  if (m.source === 'dsn') return { label: 'Importée d’une DSN', variant: 'muted' }
  if (m.status === 'closed') return { label: 'Clôturée', variant: 'success' }
  if (m.status === 'open') return m.dsnExportedAt ? { label: 'DSN exportée', variant: 'info' } : { label: 'Calculée', variant: 'info' }
  return { label: 'Non calculée', variant: 'warning' }
}

/** The month picker of the payroll pages: every month listed with its status. */
export function MonthSelect({ months, value, onChange }: { months: PayMonthView[]; value: string; onChange: (month: string) => void }) {
  const listed = months.some((m) => m.month === value) ? months : [{ month: value, status: 'none' as const, source: null, payslips: 0, dsnExportedAt: null }, ...months]
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="pay-month" className="text-sm">
        Mois
      </Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id="pay-month" size="sm" className="w-64">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {listed.map((m) => (
            <SelectItem key={m.month} value={m.month}>
              {monthLabel(m.month)} · {monthStatus(m).label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
