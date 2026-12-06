'use client'

import * as React from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronRight, Download, Tags } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DateInput } from '@/components/ui/date-input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, EmptyState, PageHeader, StatusBadge, formatDisplayDate } from '@/components/shared'
import { FiscalYearSelector } from '@/components/features/accounting/fiscal-year-selector'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { responseError } from '@/hooks/use-cursor-list'
import { docsUrl } from '@/lib/docs-links'
import type { AnalyticAxisView } from '@/lib/analytics/manage-analytics.service'
import type { AnalyticReport } from '@/lib/analytics/get-analytic-report.service'
import type { AnalyticReportRow } from '@/lib/analytics/report'

function ReportRow({ row }: { row: AnalyticReportRow }) {
  const [open, setOpen] = React.useState(false)
  const name = row.tagId === null ? <span className="text-muted-foreground">{row.name}</span> : row.name
  return (
    <>
      <TableRow>
        <TableCell className="whitespace-normal">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 text-left disabled:cursor-default"
            onClick={() => setOpen((o) => !o)}
            disabled={row.accounts.length === 0}
            aria-expanded={row.accounts.length > 0 ? open : undefined}
          >
            {row.accounts.length > 0 ? (
              open ? <ChevronDown aria-hidden className="size-4 shrink-0" /> : <ChevronRight aria-hidden className="size-4 shrink-0" />
            ) : (
              <span className="size-4 shrink-0" aria-hidden />
            )}
            {name}
            {row.archived ? <StatusBadge tone="neutral">Archivée</StatusBadge> : null}
          </button>
        </TableCell>
        <TableCell numeric>
          <Amount value={row.produitsCents / 100} />
        </TableCell>
        <TableCell numeric>
          <Amount value={row.chargesCents / 100} />
        </TableCell>
        <TableCell numeric>
          <Amount value={row.resultatCents / 100} tone="signed" />
        </TableCell>
      </TableRow>
      {open
        ? row.accounts.map((account) => (
            <TableRow key={account.code} className="text-muted-foreground">
              <TableCell className="pl-10 whitespace-normal">
                <span className="font-mono text-xs">{account.code}</span> {account.label}
              </TableCell>
              <TableCell numeric>{account.side === 'produits' ? <Amount value={account.amountCents / 100} /> : null}</TableCell>
              <TableCell numeric>{account.side === 'charges' ? <Amount value={account.amountCents / 100} /> : null}</TableCell>
              <TableCell />
            </TableRow>
          ))
        : null}
    </>
  )
}

/**
 * Result per tag of an analytic axis (#197): the validated entries of a
 * fiscal year or a period of it, closing entries excluded, with what no tag
 * received on its own row so the total is the result of the period.
 */
export function AnalyticReportPage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const [axes, setAxes] = React.useState<AnalyticAxisView[] | null>(null)
  const [axisId, setAxisId] = React.useState('')
  const [fiscalYearId, setFiscalYearId] = React.useState('')
  const [startDate, setStartDate] = React.useState('')
  const [endDate, setEndDate] = React.useState('')
  const [report, setReport] = React.useState<AnalyticReport | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const loadAxes = React.useCallback(async () => {
    setError(null)
    try {
      const response = await fetch(`/api/analytics/axes?companyId=${encodeURIComponent(companyId)}`)
      if (!response.ok) throw new Error(await responseError(response, 'Les axes analytiques ne se sont pas chargés.'))
      const list = (await response.json()) as AnalyticAxisView[]
      setAxes(list)
      setAxisId((current) => current || list.find((a) => !a.archived)?.id || list[0]?.id || '')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Les axes analytiques ne se sont pas chargés.')
    }
  }, [companyId])

  React.useEffect(() => {
    void loadAxes()
  }, [loadAxes])

  const query = React.useMemo(() => {
    const params = new URLSearchParams({ companyId, axisId })
    if (fiscalYearId) params.set('fiscalYearId', fiscalYearId)
    if (startDate) params.set('startDate', startDate)
    if (endDate) params.set('endDate', endDate)
    return params.toString()
  }, [companyId, axisId, fiscalYearId, startDate, endDate])

  const loadReport = React.useCallback(async () => {
    if (!axisId || !fiscalYearId) return
    setLoading(true)
    setError(null)
    try {
      const response = await fetch(`/api/reports/analytic?${query}`)
      if (!response.ok) throw new Error(await responseError(response, 'Le résultat analytique ne s’est pas chargé.'))
      setReport((await response.json()) as AnalyticReport)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Le résultat analytique ne s’est pas chargé.')
    } finally {
      setLoading(false)
    }
  }, [axisId, fiscalYearId, query])

  React.useEffect(() => {
    void loadReport()
  }, [loadReport])

  const header = (
    <PageHeader
      title="Résultat analytique"
      description="Le résultat de chaque projet, activité ou établissement, d'après les étiquettes données aux charges et aux produits des écritures validées."
      docsHref={docsUrl('analytics')}
      actions={
        <>
          <Button variant="outline" asChild>
            <Link href={`/${companyId}/analytique/axes`}>Axes et étiquettes</Link>
          </Button>
          {report && can({ reports: ['export'] }) ? (
            <Button variant="outline" asChild>
              <a href={`/api/reports/analytic/export-excel?${query}`} download>
                <Download aria-hidden />
                Exporter en Excel
              </a>
            </Button>
          ) : null}
        </>
      }
    />
  )

  if (axes !== null && axes.length === 0) {
    return (
      <div className="space-y-6">
        {header}
        <EmptyState
          bordered
          icon={Tags}
          title="Aucun axe analytique"
          description="Créez un axe, par exemple Projet, avec ses étiquettes, puis donnez les charges et les produits de vos écritures à ces étiquettes depuis la page de chaque écriture."
          docsHref={docsUrl('analytics')}
          action={
            <Button size="sm" asChild>
              <Link href={`/${companyId}/analytique/axes`}>Créer un axe</Link>
            </Button>
          }
        />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {header}
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="analytic-axis">Axe</Label>
          <Select value={axisId} onValueChange={setAxisId} disabled={!axes}>
            <SelectTrigger id="analytic-axis" size="sm" className="w-48">
              <SelectValue placeholder="Choisir un axe" />
            </SelectTrigger>
            <SelectContent>
              {(axes ?? []).map((axis) => (
                <SelectItem key={axis.id} value={axis.id}>
                  {axis.name}
                  {axis.archived ? ' (archivé)' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="analytic-fiscal-year">Exercice</Label>
          <FiscalYearSelector
            id="analytic-fiscal-year"
            companyId={companyId}
            showLabel={false}
            showPeriod={false}
            value={fiscalYearId}
            onValueChange={(id) => {
              setFiscalYearId(id)
              setStartDate('')
              setEndDate('')
            }}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="analytic-start">Du</Label>
          <DateInput id="analytic-start" className="w-40" value={startDate} onValueChange={setStartDate} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="analytic-end">Au</Label>
          <DateInput id="analytic-end" className="w-40" value={endDate} onValueChange={setEndDate} />
        </div>
      </div>

      {error ? (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-3">
            <p className="text-muted-foreground text-sm">{error}</p>
            <Button size="sm" variant="outline" onClick={() => void (axes ? loadReport() : loadAxes())}>
              Réessayer
            </Button>
          </CardContent>
        </Card>
      ) : !report || loading ? (
        <Skeleton className="h-64 w-full rounded-lg" aria-busy="true" />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Par étiquette, axe {report.axis.name}</CardTitle>
            <CardDescription>
              Écritures validées de l&apos;exercice {report.fiscalYear.year} du {formatDisplayDate(report.period.startDate)} au{' '}
              {formatDisplayDate(report.period.endDate)}, hors écriture de clôture. Le total est le résultat du compte de résultat sur la même période.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Étiquette</TableHead>
                    <TableHead numeric>Produits</TableHead>
                    <TableHead numeric>Charges</TableHead>
                    <TableHead numeric>Résultat</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.rows.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-muted-foreground whitespace-normal">
                        Aucune charge ni aucun produit validé sur la période.
                      </TableCell>
                    </TableRow>
                  ) : (
                    report.rows.map((row) => <ReportRow key={row.tagId ?? 'none'} row={row} />)
                  )}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell>Total</TableCell>
                    <TableCell numeric>
                      <Amount value={report.totals.produitsCents / 100} />
                    </TableCell>
                    <TableCell numeric>
                      <Amount value={report.totals.chargesCents / 100} />
                    </TableCell>
                    <TableCell numeric>
                      <Amount value={report.totals.resultatCents / 100} tone="signed" />
                    </TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
