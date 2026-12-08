'use client'

import * as React from 'react'
import Link from 'next/link'
import { Tags } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, EmptyState, PageHeader, StatusBadge, formatDisplayDate } from '@/components/shared'
import { FiscalYearSelector } from '@/components/features/accounting/fiscal-year-selector'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { responseError } from '@/hooks/use-cursor-list'
import { docsUrl } from '@/lib/docs-links'
import { formatCentsFr } from '@/lib/utils/money'
import type { AnalyticAxisView } from '@/lib/analytics/manage-analytics.service'
import type { LinesToTag, TagLinesResult } from '@/lib/analytics/lines-to-tag.service'

type Show = 'untagged' | 'tagged' | 'all'

const SHOW_LABELS: Record<Show, string> = { untagged: 'Sans étiquette', tagged: 'Avec étiquette', all: 'Toutes' }

/** Waits `ms` after the last change, so typing does not send a request per key. */
function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = React.useState(value)
  React.useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return debounced
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`

/**
 * Lines to tag (#197): the charge and produit lines of a fiscal year without
 * a tag on an axis, filtered, to give many of them a tag or a key at once.
 */
export function LinesToTagPage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const canTag = can({ entries: ['update'] })
  const [axes, setAxes] = React.useState<AnalyticAxisView[] | null>(null)
  const [axisId, setAxisId] = React.useState('')
  const [fiscalYearId, setFiscalYearId] = React.useState('')
  const [startDate, setStartDate] = React.useState('')
  const [endDate, setEndDate] = React.useState('')
  const [account, setAccount] = React.useState('')
  const [search, setSearch] = React.useState('')
  const [show, setShow] = React.useState<Show>('untagged')
  const [page, setPage] = React.useState(1)
  const [data, setData] = React.useState<LinesToTag | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [selected, setSelected] = React.useState<Set<string>>(new Set())
  const [target, setTarget] = React.useState('')
  const [saving, setSaving] = React.useState(false)
  const [failed, setFailed] = React.useState<TagLinesResult['failed']>([])

  const debouncedAccount = useDebounced(account)
  const debouncedSearch = useDebounced(search)
  const axis = axes?.find((a) => a.id === axisId)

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

  const accountValid = debouncedAccount === '' || /^[67]\d{0,9}$/.test(debouncedAccount)
  const query = React.useMemo(() => {
    const params = new URLSearchParams({ companyId, axisId, show, page: String(page) })
    if (fiscalYearId) params.set('fiscalYearId', fiscalYearId)
    if (startDate) params.set('startDate', startDate)
    if (endDate) params.set('endDate', endDate)
    if (debouncedAccount && accountValid) params.set('account', debouncedAccount)
    if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim())
    return params.toString()
  }, [companyId, axisId, show, page, fiscalYearId, startDate, endDate, debouncedAccount, accountValid, debouncedSearch])

  // A new filter starts from the first page, with nothing selected
  React.useEffect(() => {
    setPage(1)
    setSelected(new Set())
  }, [axisId, show, fiscalYearId, startDate, endDate, debouncedAccount, debouncedSearch])

  React.useEffect(() => {
    setTarget('')
  }, [axisId])

  const loadLines = React.useCallback(async () => {
    if (!axisId || !fiscalYearId) return
    setLoading(true)
    setError(null)
    try {
      const response = await fetch(`/api/analytics/lines?${query}`)
      if (!response.ok) throw new Error(await responseError(response, 'Les lignes ne se sont pas chargées.'))
      setData((await response.json()) as LinesToTag)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Les lignes ne se sont pas chargées.')
    } finally {
      setLoading(false)
    }
  }, [axisId, fiscalYearId, query])

  React.useEffect(() => {
    void loadLines()
  }, [loadLines])

  const lines = data?.lines ?? []
  const editable = canTag && data !== null && !data.fiscalYear.isClosed
  const allOnPage = lines.length > 0 && lines.every((l) => selected.has(l.lineId))
  const someOnPage = lines.some((l) => selected.has(l.lineId))
  const toggle = (lineId: string, on: boolean) =>
    setSelected((current) => {
      const next = new Set(current)
      if (on) next.add(lineId)
      else next.delete(lineId)
      return next
    })
  const toggleAll = (on: boolean) =>
    setSelected((current) => {
      const next = new Set(current)
      for (const line of lines) {
        if (on) next.add(line.lineId)
        else next.delete(line.lineId)
      }
      return next
    })

  const tags = axis?.tags.filter((t) => !t.archived) ?? []
  const keys = axis?.keys.filter((k) => !k.archived) ?? []

  async function tagSelected() {
    if (!target || selected.size === 0) return
    const [kind, id] = target.split(':')
    setSaving(true)
    setFailed([])
    try {
      const response = await fetch('/api/analytics/lines/tag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, axisId, lineIds: [...selected], ...(kind === 'key' ? { keyId: id } : { tagId: id }) }),
      })
      if (!response.ok) throw new Error(await responseError(response, "Les lignes n'ont pas été étiquetées."))
      const result = (await response.json()) as TagLinesResult
      if (result.tagged > 0) toast.success(`${plural(result.tagged, 'ligne')} étiquetée${result.tagged > 1 ? 's' : ''}, dans ${plural(result.entries, 'écriture')}.`)
      setFailed(result.failed)
      // The lines refused stay selected, to try again once fixed
      setSelected(new Set(lines.filter((l) => result.failed.some((f) => f.entryId === l.entryId) && selected.has(l.lineId)).map((l) => l.lineId)))
      await loadLines()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Les lignes n'ont pas été étiquetées.")
    } finally {
      setSaving(false)
    }
  }

  const header = (
    <PageHeader
      title="Lignes à étiqueter"
      description="Les charges et les produits de l'exercice qui n'ont pas encore d'étiquette sur un axe. Cochez des lignes et donnez-leur une étiquette ou une clé de répartition en une fois."
      docsHref={docsUrl('analytics')}
      actions={
        <>
          <Button variant="outline" asChild>
            <Link href={`/${companyId}/analytique/axes`}>Axes et étiquettes</Link>
          </Button>
          <Button variant="outline" asChild>
            <Link href={`/${companyId}/analytique`}>Résultat analytique</Link>
          </Button>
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
          description="Créez un axe, par exemple Projet, avec ses étiquettes : ses lignes à étiqueter apparaîtront ici."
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

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  return (
    <div className="space-y-6">
      {header}
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="lines-axis">Axe</Label>
          <Select value={axisId} onValueChange={setAxisId} disabled={!axes}>
            <SelectTrigger id="lines-axis" size="sm" className="w-44">
              <SelectValue placeholder="Choisir un axe" />
            </SelectTrigger>
            <SelectContent>
              {(axes ?? []).map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.name}
                  {a.archived ? ' (archivé)' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lines-fiscal-year">Exercice</Label>
          <FiscalYearSelector
            id="lines-fiscal-year"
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
          <Label htmlFor="lines-show">Lignes</Label>
          <Select value={show} onValueChange={(v) => setShow(v as Show)}>
            <SelectTrigger id="lines-show" size="sm" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(SHOW_LABELS) as Show[]).map((s) => (
                <SelectItem key={s} value={s}>
                  {SHOW_LABELS[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lines-start">Du</Label>
          <DateInput id="lines-start" className="w-40" value={startDate} onValueChange={setStartDate} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lines-end">Au</Label>
          <DateInput id="lines-end" className="w-40" value={endDate} onValueChange={setEndDate} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lines-account">Compte</Label>
          <Input
            id="lines-account"
            className="h-8 w-28 font-mono"
            inputMode="numeric"
            placeholder="6, 6226..."
            value={account}
            onChange={(e) => setAccount(e.target.value.trim())}
            aria-invalid={!accountValid || undefined}
            aria-describedby={!accountValid ? 'lines-account-error' : undefined}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lines-search">Recherche</Label>
          <Input id="lines-search" className="h-8 w-56" placeholder="Libellé, tiers, n° d'écriture" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>
      {!accountValid ? (
        <p id="lines-account-error" className="text-destructive text-sm">
          Un numéro de compte de charges (6) ou de produits (7).
        </p>
      ) : null}

      {failed.length > 0 ? (
        <Card role="alert">
          <CardContent className="space-y-1 text-sm">
            <p className="font-medium">
              {plural(failed.length, 'écriture')} n&apos;{failed.length > 1 ? 'ont' : 'a'} pas été étiquetée{failed.length > 1 ? 's' : ''}&nbsp;:
            </p>
            <ul className="text-muted-foreground list-disc pl-5">
              {failed.slice(0, 10).map((f) => (
                <li key={f.entryId}>
                  <Link className="underline" href={`/${companyId}/entries/${f.entryId}`}>
                    {f.entryNumber}
                  </Link>
                  {'\u00a0'}: {f.error}
                </li>
              ))}
              {failed.length > 10 ? <li>et {failed.length - 10} autre{failed.length - 10 > 1 ? 's' : ''}</li> : null}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {error ? (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-3">
            <p className="text-muted-foreground text-sm">{error}</p>
            <Button size="sm" variant="outline" onClick={() => void (axes ? loadLines() : loadAxes())}>
              Réessayer
            </Button>
          </CardContent>
        </Card>
      ) : !data ? (
        <Skeleton className="h-64 w-full rounded-lg" aria-busy="true" />
      ) : (
        <Card>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-muted-foreground text-sm" aria-live="polite">
                {plural(data.total, 'ligne')}, {formatCentsFr(data.totalCents)} en tout (débit moins crédit)
                {data.fiscalYear.isClosed ? ". L'exercice est clôturé : ses étiquettes ne changent plus." : '.'}
              </p>
              {editable && selected.size > 0 ? (
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  <span className="text-sm">{plural(selected.size, 'ligne')} sélectionnée{selected.size > 1 ? 's' : ''}</span>
                  <Select value={target} onValueChange={setTarget}>
                    <SelectTrigger size="sm" className="w-56" aria-label={`Étiquette ou clé de l'axe ${axis?.name ?? ''}`}>
                      <SelectValue placeholder="Étiquette ou clé" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectLabel>Étiquettes</SelectLabel>
                        {tags.map((t) => (
                          <SelectItem key={t.id} value={`tag:${t.id}`}>
                            {t.name}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                      {keys.length > 0 ? (
                        <SelectGroup>
                          <SelectLabel>Clés de répartition</SelectLabel>
                          {keys.map((k) => (
                            <SelectItem key={k.id} value={`key:${k.id}`}>
                              {k.name}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      ) : null}
                    </SelectContent>
                  </Select>
                  <Button size="sm" onClick={() => void tagSelected()} disabled={!target || saving}>
                    {saving ? 'Étiquetage...' : 'Étiqueter'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} disabled={saving}>
                    Désélectionner
                  </Button>
                </div>
              ) : null}
            </div>
            <div className="rounded-lg border" aria-busy={loading || undefined}>
              <Table>
                <TableHeader>
                  <TableRow>
                    {editable ? (
                      <TableHead className="w-10">
                        <Checkbox
                          checked={allOnPage ? true : someOnPage ? 'indeterminate' : false}
                          onCheckedChange={(v) => toggleAll(v === true)}
                          aria-label="Sélectionner les lignes de la page"
                          disabled={lines.length === 0}
                        />
                      </TableHead>
                    ) : null}
                    <TableHead>Date</TableHead>
                    <TableHead>Écriture</TableHead>
                    <TableHead>Compte</TableHead>
                    <TableHead>Libellé</TableHead>
                    <TableHead numeric>Montant</TableHead>
                    <TableHead>{axis ? `Étiquettes ${axis.name}` : 'Étiquettes'}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={editable ? 7 : 6} className="text-muted-foreground whitespace-normal">
                        {show === 'untagged' ? 'Toutes les charges et les produits de ces filtres ont une étiquette sur cet axe.' : 'Aucune ligne pour ces filtres.'}
                      </TableCell>
                    </TableRow>
                  ) : (
                    lines.map((line) => (
                      <TableRow key={line.lineId} data-state={selected.has(line.lineId) ? 'selected' : undefined}>
                        {editable ? (
                          <TableCell>
                            <Checkbox
                              checked={selected.has(line.lineId)}
                              onCheckedChange={(v) => toggle(line.lineId, v === true)}
                              aria-label={`Sélectionner ${line.entryNumber}, ${line.accountCode}, ${formatCentsFr(line.amountCents)}`}
                            />
                          </TableCell>
                        ) : null}
                        <TableCell>{formatDisplayDate(line.date)}</TableCell>
                        <TableCell>
                          <Link className="underline-offset-2 hover:underline" href={`/${companyId}/entries/${line.entryId}`}>
                            {line.entryNumber}
                          </Link>
                          {line.status === 'draft' ? (
                            <>
                              {' '}
                              <StatusBadge tone="neutral">Brouillon</StatusBadge>
                            </>
                          ) : null}
                        </TableCell>
                        <TableCell className="whitespace-normal">
                          <span className="font-mono text-xs">{line.accountCode}</span> {line.accountLabel}
                        </TableCell>
                        <TableCell className="max-w-72 whitespace-normal">
                          {line.label ?? <span className="text-muted-foreground">Sans libellé</span>}
                          {line.thirdParty ? <span className="text-muted-foreground block text-xs">{line.thirdParty}</span> : null}
                        </TableCell>
                        <TableCell numeric>
                          <Amount value={line.amountCents / 100} />
                        </TableCell>
                        <TableCell className="whitespace-normal">
                          {line.tags.length === 0 ? (
                            <span className="text-muted-foreground">Aucune</span>
                          ) : (
                            line.tags.map((t) => (line.tags.length > 1 ? `${t.tagName} ${formatCentsFr(t.amountCents)}` : t.tagName)).join(', ')
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
            {pages > 1 ? (
              <div className="flex items-center justify-end gap-2">
                <span className="text-muted-foreground text-sm">
                  Page {data.page} sur {pages}
                </span>
                <Button size="sm" variant="outline" onClick={() => setPage((p) => p - 1)} disabled={data.page <= 1 || loading}>
                  Précédente
                </Button>
                <Button size="sm" variant="outline" onClick={() => setPage((p) => p + 1)} disabled={data.page >= pages || loading}>
                  Suivante
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
