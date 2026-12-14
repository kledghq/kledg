'use client'

import * as React from 'react'
import Link from 'next/link'
import { CircleAlert, TriangleAlert } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { COMPANY_CHECKS_READ } from '@/lib/company-checks/permissions'
import type { CompanyCheck } from '@/lib/company-checks/rules'

/**
 * The standing checks of the company on its dashboard (docs/controle-fiscal.md,
 * lib/company-checks): no bank account, an associé current account in
 * debit. Asked once the page is displayed; nothing while loading, on an
 * error, without the right to read the books, or when all is well.
 */
export function CompanyChecksCard({ companyId }: { companyId: string }) {
  const access = useCompanyAccess()
  const allowed = access.can(COMPANY_CHECKS_READ)
  const [checks, setChecks] = React.useState<CompanyCheck[]>([])

  React.useEffect(() => {
    if (!allowed) return
    let cancelled = false
    fetch(`/api/company-checks?${new URLSearchParams({ companyId })}`)
      .then((response) => (response.ok ? (response.json() as Promise<{ checks: CompanyCheck[] }>) : { checks: [] }))
      .then((data) => !cancelled && setChecks(Array.isArray(data?.checks) ? data.checks : []))
      .catch(() => !cancelled && setChecks([]))
    return () => {
      cancelled = true
    }
  }, [allowed, companyId])

  if (checks.length === 0) return null
  return (
    <div className="space-y-3" data-slot="company-checks">
      {checks.map((check) => {
        const Icon = check.severity === 'danger' ? CircleAlert : TriangleAlert
        return (
          <Alert key={`${check.id}-${check.title}`} variant={check.severity === 'danger' ? 'destructive' : 'default'} className={check.severity === 'warning' ? 'border-warning/50' : undefined}>
            <Icon aria-hidden className={check.severity === 'warning' ? 'text-warning' : undefined} />
            <AlertTitle>{check.title}</AlertTitle>
            <AlertDescription>
              <p>{check.message}</p>
              <p className="text-muted-foreground text-xs">{check.sources.map((s) => s.label).join(' ; ')}</p>
              {check.action ? (
                <Button asChild size="sm" variant="outline" className="mt-1">
                  <Link href={`/${encodeURIComponent(companyId)}/${check.action.path}`}>{check.action.label}</Link>
                </Button>
              ) : null}
            </AlertDescription>
          </Alert>
        )
      })}
    </div>
  )
}
