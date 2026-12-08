'use client'

import * as React from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronRight, Download, ListTree, Tags } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DateInput } from '@/components/ui/date-input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, EmptyState, PageHeader, SegmentedControl, StatusBadge, formatDisplayDate } from '@/components/shared'
import { FiscalYearSelector } from '@/components/features/accounting/fiscal-year-selector'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { responseError } from '@/hooks/use-cursor-list'
import { docsUrl } from '@/lib/docs-links'
import { monthLabel, type AnalyticReportRow } from '@/lib/analytics/report'
import type { AnalyticAxisView } from '@/lib/analytics/manage-analytics.service'
import type { AnalyticReport } from '@/lib/analytics/get-analytic-report.service'
import { UNTAGGED_TAG_ID } from './analytic-tag-filter'

type ViewChoice = 'total' | 'monthly' | 'compare' | 'cross'

const VIEW_OPTIONS: ReadonlyArray<{ value: ViewChoice; label: string }> = [
  { value: 'total', label: 'Par étiquette' },
  { value: 'monthly', label: 'Par mois' },
  { value: 'compare', label: 'Comparé à N-1' },
  { value: 'cross', label: 'Croisé avec un axe' },
]

/**
 * The grand livre of the lines behind a row: the share of each line the tag
 * received, or the lines no tag of the axis received (tagId "none"), over
 * the period of the report (the fiscal year when the report covers all of it).
 */
export function ledgerHrefOf(companyId: string, report: Pick<AnalyticReport, 'axis' | 'fiscalYear' | 'period'>, tagId: string | null): string {
  const params = new URLSearchParams()
  if (report.period.startDate === report.fiscalYear.startDate && report.period.endDate === report.fiscalYear.endDate) {
    params.set('fiscalYearId', report.fiscalYear.id)
  } else {
    params.set('startDate', report.period.startDate)
    params.set('endDate', report.period.endDate)
  }
  params.set('axisId', report.axis.id)
  params.set('tagId', tagId ?? UNTAGGED_TAG_ID)
  return `/${companyId}/reports/grand-livre?${params.toString()}`
}

function TagName({ row }: { row: { tagId: string | null; name: string; archived: boolean } }) {
  return (
    <>
      {row.tagId === null ? <span className="text-muted-foreground">{row.name}</span> : row.name}
      {row.archived ? (
        <>
          {' '}
          <StatusBadge tone="neutral">Archivée</StatusBadge>
        </>
      ) : null}
    </>
  )
}

function ReportRow({ row, ledgerHref }: { row: AnalyticReportRow; ledgerHref: string }) {
  const [open, setOpen] = React.useState(false)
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
            <TagName row={row} />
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
        <TableCell className="w-10 text-right">
          {row.accounts.length > 0 ? (
            <Button variant="ghost" size="icon-sm" asChild>
              <Link href={ledgerHref} aria-label={`Voir les lignes de ${row.name} dans le grand livre`} title="Voir les lignes dans le grand livre">
                <ListTree aria-hidden />
              </Link>
            </Button>
          ) : null}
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
              <TableCell />
            </TableRow>
          ))
        : null}
    </>
  )
}

const signed = (cents: number) => <Amount value={cents / 100} tone="signed" />

function TotalTable({ report, companyId }: { report: AnalyticReport; companyId: string }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Étiquette</TableHead>
          <TableHead numeric>Produits</TableHead>
          <TableHead numeric>Charges</TableHead>
          <TableHead numeric>Résultat</TableHead>
          <TableHead className="w-10">
            <span className="sr-only">Lignes</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {report.rows.length === 0 ? (
          <TableRow>
            <TableCell colSpan={5} className="text-muted-foreground whitespace-normal">
              Aucune charge ni aucun produit validé sur la période.
            </TableCell>
          </TableRow>
        ) : (
          report.rows.map((row) => <ReportRow key={row.tagId ?? 'none'} row={row} ledgerHref={ledgerHrefOf(companyId, report, row.tagId)} />)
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
          <TableCell numeric>{signed(report.totals.resultatCents)}</TableCell>
          <TableCell />
        </TableRow>
      </TableFooter>
    </Table>
  )
}

function MonthlyTable({ report }: { report: AnalyticReport }) {
  const monthly = report.monthly
  if (!monthly) return null
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Étiquette</TableHead>
          {monthly.months.map((month) => (
            <TableHead key={month} numeric>
              {monthLabel(month)}
            </TableHead>
          ))}
          <TableHead numeric>Total</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {monthly.rows.map((row) => (
          <TableRow key={row.tagId ?? 'none'}>
            <TableCell className="min-w-40 whitespace-normal">
              <TagName row={row} />
            </TableCell>
            {row.monthsCents.map((cents, i) => (
              <TableCell key={monthly.months[i]} numeric>
                {signed(cents)}
              </TableCell>
            ))}
            <TableCell numeric>{signed(row.resultatCents)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell>Total</TableCell>
          {monthly.totals.monthsCents.map((cents, i) => (
            <TableCell key={monthly.months[i]} numeric>
              {signed(cents)}
            </TableCell>
          ))}
          <TableCell numeric>{signed(monthly.totals.resultatCents)}</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  )
}

function ComparisonTable({ report }: { report: AnalyticReport }) {
  const comparison = report.comparison
  if (!comparison?.rows || !comparison.totals) return null
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Étiquette</TableHead>
          <TableHead numeric>Résultat N</TableHead>
          <TableHead numeric>Résultat N-1</TableHead>
          <TableHead numeric>Variation</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {comparison.rows.map((row) => (
          <TableRow key={row.tagId ?? 'none'}>
            <TableCell className="whitespace-normal">
              <TagName row={row} />
            </TableCell>
            <TableCell numeric>{signed(row.current.resultatCents)}</TableCell>
            <TableCell numeric>{signed(row.previous.resultatCents)}</TableCell>
            <TableCell numeric>{signed(row.variationCents)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell>Total</TableCell>
          <TableCell numeric>{signed(comparison.totals.current.resultatCents)}</TableCell>
          <TableCell numeric>{signed(comparison.totals.previous.resultatCents)}</TableCell>
          <TableCell numeric>{signed(comparison.totals.variationCents)}</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  )
}

function CrossTable({ report }: { report: AnalyticReport }) {
  const cross = report.cross
  if (!cross) return null
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>
            {report.axis.name} / {cross.axis.name}
          </TableHead>
          {cross.columns.map((column) => (
            <TableHead key={column.tagId ?? 'none'} numeric className="whitespace-normal">
              {column.name}
              {column.archived ? ' (archivée)' : ''}
            </TableHead>
          ))}
          <TableHead numeric>Total</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {cross.rows.map((row) => (
          <TableRow key={row.tagId ?? 'none'}>
            <TableCell className="min-w-40 whitespace-normal">
              <TagName row={row} />
            </TableCell>
            {row.cellsCents.map((cents, j) => (
              <TableCell key={cross.columns[j].tagId ?? 'none'} numeric>
                {signed(cents)}
              </TableCell>
            ))}
            <TableCell numeric>{signed(row.resultatCents)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter>
        <TableRow>
          <TableCell>Total</TableCell>
          {cross.totals.cellsCents.map((cents, j) => (
            <TableCell key={cross.columns[j].tagId ?? 'none'} numeric>
              {signed(cents)}
            </TableCell>
          ))}
          <TableCell numeric>{signed(cross.totals.resultatCents)}</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  )
}

/**
 * Result per tag of an analytic axis (#197): the validated entries of a
 * fiscal year or a period of it, closing entries excluded, with what no tag
 * received on its own row so the total is the result of the period. Views:
 * per tag (each row opens the grand livre of its lines), per month, against
 * the previous fiscal year, and crossed with a second axis.
 */
export function AnalyticReportPage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const [axes, setAxes] = React.useState<AnalyticAxisView[] | null>(null)
  const [axisId, setAxisId] = React.useState('')
  const [crossAxisId, setCrossAxisId] = React.useState('')
  const [view, setView] = React.useState<ViewChoice>('total')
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

  // The second axis of the cross view: any other axis, the first active one by default
  const otherAxes = React.useMemo(() => (axes ?? []).filter((a) => a.id !== axisId), [axes, axisId])
  const effectiveCrossAxisId = otherAxes.some((a) => a.id === crossAxisId) ? crossAxisId : (otherAxes.find((a) => !a.archived)?.id ?? otherAxes[0]?.id ?? '')
  const crossUnavailable = view === 'cross' && !effectiveCrossAxisId

  const query = React.useMemo(() => {
    const params = new URLSearchParams({ companyId, axisId })
    if (fiscalYearId) params.set('fiscalYearId', fiscalYearId)
    if (startDate) params.set('startDate', startDate)
    if (endDate) params.set('endDate', endDate)
    if (view === 'monthly' || view === 'compare') params.set('view', view)
    if (view === 'cross' && effectiveCrossAxisId) params.set('crossAxisId', effectiveCrossAxisId)
    return params.toString()
  }, [companyId, axisId, fiscalYearId, startDate, endDate, view, effectiveCrossAxisId])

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

  const periodSentence = report ? (
    <>
      Écritures validées de l&apos;exercice {report.fiscalYear.year} du {formatDisplayDate(report.period.startDate)} au {formatDisplayDate(report.period.endDate)}, hors écriture de clôture.
    </>
  ) : null

  let content: React.ReactNode
  if (!report) {
    content = null
  } else if (view === 'monthly' && report.monthly) {
    content = (
      <Card>
        <CardHeader>
          <CardTitle>Par mois, axe {report.axis.name}</CardTitle>
          <CardDescription>{periodSentence} Le résultat de chaque étiquette mois par mois&nbsp;; le total de chaque ligne est son résultat sur la période.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border">
            <MonthlyTable report={report} />
          </div>
        </CardContent>
      </Card>
    )
  } else if (view === 'compare' && report.comparison) {
    const { previousFiscalYear, previousPeriod } = report.comparison
    content = (
      <Card>
        <CardHeader>
          <CardTitle>Comparé à l&apos;exercice précédent, axe {report.axis.name}</CardTitle>
          <CardDescription>
            {periodSentence}{' '}
            {previousFiscalYear && previousPeriod
              ? `Comparé à l'exercice ${previousFiscalYear.year} du ${formatDisplayDate(previousPeriod.startDate)} au ${formatDisplayDate(previousPeriod.endDate)}.`
              : null}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {previousFiscalYear ? (
            <div className="rounded-lg border">
              <ComparisonTable report={report} />
            </div>
          ) : (
            <EmptyState title="Aucun exercice précédent" description={`La société n'a pas d'exercice avant l'exercice ${report.fiscalYear.year} : il n'y a rien à comparer.`} />
          )}
        </CardContent>
      </Card>
    )
  } else if (view === 'cross') {
    content = crossUnavailable ? (
      <EmptyState
        bordered
        icon={Tags}
        title="Un seul axe analytique"
        description="Créez un second axe, par exemple Établissement, pour croiser ses étiquettes avec celles de cet axe."
        action={
          <Button size="sm" asChild>
            <Link href={`/${companyId}/analytique/axes`}>Créer un axe</Link>
          </Button>
        }
      />
    ) : report.cross ? (
      <Card>
        <CardHeader>
          <CardTitle>
            Axe {report.axis.name} croisé avec l&apos;axe {report.cross.axis.name}
          </CardTitle>
          <CardDescription>
            {periodSentence} Le résultat de chaque paire d&apos;étiquettes&nbsp;; les totaux des lignes et des colonnes sont les résultats par étiquette de chaque axe.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border">
            <CrossTable report={report} />
          </div>
        </CardContent>
      </Card>
    ) : null
  } else if (view === 'total') {
    content = (
      <Card>
        <CardHeader>
          <CardTitle>Par étiquette, axe {report.axis.name}</CardTitle>
          <CardDescription>{periodSentence} Le total est le résultat du compte de résultat sur la même période.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-lg border">
            <TotalTable report={report} companyId={companyId} />
          </div>
        </CardContent>
      </Card>
    )
  }

  // The report shown answers the view asked (a view switch waits for its own answer)
  const stale = !report || (view === 'monthly' && !report.monthly) || (view === 'compare' && !report.comparison) || (view === 'cross' && !crossUnavailable && report.cross?.axis.id !== effectiveCrossAxisId)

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
      <div className="flex flex-wrap items-end gap-3">
        <SegmentedControl label="Présentation du résultat" options={VIEW_OPTIONS} value={view} onValueChange={setView} />
        {view === 'cross' && otherAxes.length > 0 ? (
          <div className="space-y-1.5">
            <Label htmlFor="analytic-cross-axis">Second axe</Label>
            <Select value={effectiveCrossAxisId} onValueChange={setCrossAxisId}>
              <SelectTrigger id="analytic-cross-axis" size="sm" className="w-48">
                <SelectValue placeholder="Choisir un axe" />
              </SelectTrigger>
              <SelectContent>
                {otherAxes.map((axis) => (
                  <SelectItem key={axis.id} value={axis.id}>
                    {axis.name}
                    {axis.archived ? ' (archivé)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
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
      ) : crossUnavailable ? (
        content
      ) : stale || loading ? (
        <Skeleton className="h-64 w-full rounded-lg" aria-busy="true" />
      ) : (
        content
      )}
    </div>
  )
}
