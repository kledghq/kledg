'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Plus, Tags, Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, formatDisplayDate } from '@/components/shared'
import { AccessNotice, useCompanyAccess } from '@/components/features/companies/company-access'
import { responseError } from '@/hooks/use-cursor-list'
import { basisPointsOf, shareToPercent } from '@/lib/analytics/allocations'
import type { AnalyticHistoryItem, EntryAnalytics, EntryAnalyticsLine } from '@/lib/analytics/set-entry-analytics.service'
import type { AnalyticAxisView } from '@/lib/analytics/manage-analytics.service'

interface ShareDraft {
  tagId: string
  /** Percent as typed ("33,33"). */
  percent: string
}

type Drafts = Record<string, Record<string, ShareDraft[]>>

const formatPercent = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })
const parsePercent = (value: string) => {
  const normalized = value.replace(/\s/g, '').replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null
  return Number(normalized)
}

function sharesOf(line: EntryAnalyticsLine, axisId: string): ShareDraft[] {
  return line.allocations
    .filter((a) => a.axisId === axisId)
    .map((a) => ({ tagId: a.tagId, percent: formatPercent(shareToPercent(a.amountCents, line.amountCents)) }))
}

function draftsOf(data: EntryAnalytics): Drafts {
  const drafts: Drafts = {}
  for (const line of data.lines.filter((l) => l.eligible)) {
    drafts[line.id] = {}
    for (const axis of data.axes) drafts[line.id][axis.id] = sharesOf(line, axis.id)
  }
  return drafts
}

/** What is wrong with the shares of a line on an axis, or null. */
function sharesError(shares: ShareDraft[]): string | null {
  if (shares.length === 0) return null
  if (shares.some((s) => !s.tagId)) return 'Choisissez une étiquette pour chaque part.'
  if (new Set(shares.map((s) => s.tagId)).size !== shares.length) return 'Une étiquette apparaît deux fois.'
  let total = 0
  for (const share of shares) {
    const percent = parsePercent(share.percent)
    const bp = percent === null ? null : basisPointsOf(percent)
    if (bp === null || bp <= 0) return 'Chaque part est un pourcentage positif, avec deux décimales au plus.'
    total += bp
  }
  return total === 10_000 ? null : `Les parts font ${formatPercent(total / 100)} %, et non 100 %.`
}

const sameShares = (a: ShareDraft[], b: ShareDraft[]) =>
  a.length === b.length && a.every((s, i) => s.tagId === b[i].tagId && parsePercent(s.percent) === parsePercent(b[i].percent))

function tagLabel(line: EntryAnalyticsLine, axisId: string): React.ReactNode {
  const shares = line.allocations.filter((a) => a.axisId === axisId)
  if (shares.length === 0) return <span className="text-muted-foreground">Sans étiquette</span>
  if (shares.length === 1) return shares[0].tagName
  return shares.map((s) => `${s.tagName} ${formatPercent(shareToPercent(s.amountCents, line.amountCents))} %`).join(', ')
}

function AxisShares({
  axis,
  line,
  shares,
  usedTagIds,
  onChange,
}: {
  axis: AnalyticAxisView
  line: EntryAnalyticsLine
  shares: ShareDraft[]
  usedTagIds: Set<string>
  onChange: (shares: ShareDraft[]) => void
}) {
  // Archived tags stay selectable only on the lines that already have them
  const tags = axis.tags.filter((t) => !t.archived || usedTagIds.has(t.id))
  const keys = axis.keys.filter((k) => !k.archived)
  const error = sharesError(shares)
  const lineLabel = `${line.accountCode}${line.description ? `, ${line.description}` : ''}`
  const set = (index: number, patch: Partial<ShareDraft>) => onChange(shares.map((s, i) => (i === index ? { ...s, ...patch } : s)))

  return (
    <fieldset className="space-y-2">
      <legend className="text-muted-foreground flex w-full items-center justify-between gap-2 text-xs font-medium">
        <span>{axis.name}</span>
        {keys.length > 0 ? (
          // A key fills the shares in percent; they can still be adjusted before saving
          <Select
            value=""
            onValueChange={(keyId) => {
              const key = keys.find((k) => k.id === keyId)
              if (key) onChange(key.shares.map((sh) => ({ tagId: sh.tagId, percent: formatPercent(sh.percent) })))
            }}
          >
            <SelectTrigger size="sm" className="w-48" aria-label={`Appliquer une clé de répartition, ${axis.name}, ${lineLabel}`}>
              <SelectValue placeholder="Appliquer une clé" />
            </SelectTrigger>
            <SelectContent>
              {keys.map((key) => (
                <SelectItem key={key.id} value={key.id}>
                  {key.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </legend>
      {shares.length === 0 ? <p className="text-muted-foreground text-sm">Sans étiquette</p> : null}
      {shares.map((share, index) => (
        <div key={index} className="flex items-center gap-2">
          <Select value={share.tagId} onValueChange={(tagId) => set(index, { tagId, ...(shares.length === 1 ? { percent: '100' } : {}) })}>
            <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={`Étiquette ${axis.name}, ${lineLabel}, part ${index + 1}`}>
              <SelectValue placeholder="Choisir une étiquette" />
            </SelectTrigger>
            <SelectContent>
              {tags.map((tag) => (
                <SelectItem key={tag.id} value={tag.id}>
                  {tag.name}
                  {tag.archived ? ' (archivée)' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex w-24 shrink-0 items-center gap-1">
            <Input
              inputMode="decimal"
              className="h-8 text-right"
              value={share.percent}
              onChange={(e) => set(index, { percent: e.target.value })}
              aria-label={`Pourcentage, ${axis.name}, ${lineLabel}, part ${index + 1}`}
            />
            <span className="text-muted-foreground text-sm" aria-hidden>
              %
            </span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="hover:text-destructive"
            aria-label={`Retirer la part ${index + 1}`}
            title="Retirer"
            onClick={() => onChange(shares.filter((_, i) => i !== index))}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="link"
        size="xs"
        disabled={tags.length === 0}
        onClick={() => onChange(shares.length === 0 ? [{ tagId: '', percent: '100' }] : [...shares, { tagId: '', percent: '' }])}
      >
        <Plus aria-hidden />
        {shares.length === 0 ? 'Ajouter une étiquette' : 'Répartir sur une autre étiquette'}
      </Button>
      {error ? (
        <p className="text-destructive text-xs" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  )
}

function EntryAnalyticsSheet({
  open,
  onOpenChange,
  entryId,
  data,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  entryId: string
  data: EntryAnalytics
  onSaved: (data: EntryAnalytics) => void
}) {
  // Mounted when opened (see EntryAnalyticsCard): the drafts start from the saved tags
  const [drafts, setDrafts] = React.useState<Drafts>(() => draftsOf(data))
  const [saving, setSaving] = React.useState(false)
  const initial = React.useMemo(() => draftsOf(data), [data])

  const lines = data.lines.filter((l) => l.eligible)
  const axes = data.axes.filter((axis) => !axis.archived || lines.some((l) => l.allocations.some((a) => a.axisId === axis.id)))
  const invalid = lines.some((l) => axes.some((a) => sharesError(drafts[l.id]?.[a.id] ?? []) !== null))

  const save = async () => {
    const body = {
      lines: lines
        .map((line) => ({
          lineId: line.id,
          axes: axes
            .filter((axis) => !sameShares(drafts[line.id][axis.id], initial[line.id][axis.id]))
            .map((axis) => ({ axisId: axis.id, shares: drafts[line.id][axis.id].map((s) => ({ tagId: s.tagId, percent: parsePercent(s.percent)! })) })),
        }))
        .filter((l) => l.axes.length > 0),
    }
    if (body.lines.length === 0) {
      onOpenChange(false)
      return
    }
    setSaving(true)
    try {
      const response = await fetch(`/api/entries/${entryId}/analytics`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (!response.ok) {
        toast.error(await responseError(response, "Les étiquettes n'ont pas été enregistrées. Réessayez dans un instant."))
        return
      }
      onSaved((await response.json()) as EntryAnalytics)
      toast.success('Étiquettes enregistrées')
      onOpenChange(false)
    } catch {
      toast.error("Le serveur n'a pas répondu. Vérifiez votre connexion puis réessayez.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Étiquettes analytiques</SheetTitle>
          <SheetDescription>
            Donnez chaque ligne de charges ou de produits à une étiquette, ou répartissez-la en pourcentages, à la main ou avec une clé de répartition. L&apos;écriture elle-même ne change pas.
          </SheetDescription>
        </SheetHeader>
        <div className="space-y-5 px-4">
          {lines.map((line) => {
            const used = new Set(line.allocations.map((a) => a.tagId))
            return (
              <section key={line.id} className="space-y-3 rounded-lg border p-3" aria-label={`Ligne ${line.accountCode}`}>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 text-sm">
                    <span className="font-mono text-xs">{line.accountCode}</span> {line.description || line.accountLabel}
                  </p>
                  <Amount value={Math.abs(line.amountCents) / 100} className="shrink-0 text-sm" />
                </div>
                {axes.map((axis) => (
                  <AxisShares
                    key={axis.id}
                    axis={axis}
                    line={line}
                    usedTagIds={used}
                    shares={drafts[line.id]?.[axis.id] ?? []}
                    onChange={(shares) => setDrafts((d) => ({ ...d, [line.id]: { ...d[line.id], [axis.id]: shares } }))}
                  />
                ))}
              </section>
            )
          })}
        </div>
        <SheetFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button onClick={save} loading={saving} disabled={invalid}>
            Enregistrer les étiquettes
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

/**
 * Analytic tags of the income and expense lines of an entry (#197): shown
 * on the entry page, draft or validated, and edited in a sheet while the
 * fiscal year is open. Hidden when the entry has no class 6 or 7 line.
 */
export function EntryAnalyticsCard({ companyId, entryId }: { companyId: string; entryId: string }) {
  const { can, denied } = useCompanyAccess()
  const [data, setData] = React.useState<EntryAnalytics | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [open, setOpen] = React.useState(false)

  const load = React.useCallback(async () => {
    setError(null)
    try {
      const response = await fetch(`/api/entries/${entryId}/analytics`)
      if (!response.ok) throw new Error(await responseError(response, 'Les étiquettes analytiques ne se sont pas chargées.'))
      setData((await response.json()) as EntryAnalytics)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Les étiquettes analytiques ne se sont pas chargées.')
    }
  }, [entryId])

  React.useEffect(() => {
    void load()
  }, [load])

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Analytique</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <p className="text-muted-foreground text-sm">{error}</p>
          <Button size="sm" variant="outline" onClick={() => void load()}>
            Réessayer
          </Button>
        </CardContent>
      </Card>
    )
  }
  if (!data) {
    return <Skeleton className="h-40 w-full rounded-lg" aria-busy="true" />
  }

  const lines = data.lines.filter((l) => l.eligible)
  if (lines.length === 0) return null
  const axes = data.axes.filter((axis) => !axis.archived || lines.some((l) => l.allocations.some((a) => a.axisId === axis.id)))
  const canEdit = can({ entries: ['update'] })

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle>Analytique</CardTitle>
          <CardDescription>Les projets, activités ou établissements auxquels vont les charges et les produits de l&apos;écriture.</CardDescription>
        </div>
        {axes.length > 0 && data.editable && canEdit ? (
          <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
            <Tags aria-hidden />
            Modifier les étiquettes
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        {!data.editable ? (
          <AccessNotice>
            L&apos;exercice est clôturé&nbsp;: les étiquettes de ses écritures ne changent plus.
          </AccessNotice>
        ) : !canEdit && axes.length > 0 ? (
          <AccessNotice>{denied('modifier les étiquettes analytiques')}</AccessNotice>
        ) : null}
        {axes.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            Aucun axe analytique pour l&apos;instant.{' '}
            <Link className="text-link underline-offset-4 hover:underline" href={`/${companyId}/analytique/axes`}>
              Créez vos axes et vos étiquettes
            </Link>{' '}
            (projets, activités...) pour suivre le résultat de chacun.
          </p>
        ) : (
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Compte</TableHead>
                  <TableHead numeric>Montant</TableHead>
                  {axes.map((axis) => (
                    <TableHead key={axis.id}>{axis.name}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {lines.map((line) => (
                  <TableRow key={line.id}>
                    <TableCell className="min-w-40 whitespace-normal">
                      <span className="font-mono text-xs">{line.accountCode}</span> {line.description || line.accountLabel}
                    </TableCell>
                    <TableCell numeric>
                      <Amount value={Math.abs(line.amountCents) / 100} />
                    </TableCell>
                    {axes.map((axis) => (
                      <TableCell key={axis.id} className="whitespace-normal">
                        {tagLabel(line, axis.id)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {data.history.length > 0 ? (
          <details className="text-sm">
            <summary className="text-muted-foreground cursor-pointer">Historique des étiquettes ({data.history.length})</summary>
            <ul className="mt-2 space-y-2">
              {data.history.map((item) => (
                <li key={item.at} className="text-muted-foreground text-xs">
                  <span className="text-foreground">{formatDisplayDate(item.at, 'datetime')}</span>
                  {item.source ? sourceText(item.source) : item.by ? `, par ${item.by}` : ''}&nbsp;:{' '}
                  {item.changes
                    .map((c) => {
                      const side = (shares: typeof c.before) => (shares.length === 0 ? 'sans étiquette' : shares.map((s) => s.tagName).join(' + '))
                      return `${c.accountCode} (${c.axisName}) ${side(c.before)} → ${side(c.after)}${c.keyName ? ` (clé « ${c.keyName} »)` : ''}`
                    })
                    .join(' ; ')}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </CardContent>
      {open && data.editable && canEdit && axes.length > 0 ? (
        <EntryAnalyticsSheet open={open} onOpenChange={setOpen} entryId={entryId} data={{ ...data, axes }} onSaved={setData} />
      ) : null}
    </Card>
  )
}

/** Who tagged the entry it created, after the date of a change in the history. */
function sourceText(source: NonNullable<AnalyticHistoryItem['source']>): string {
  if (source.kind === 'rule') return `, par la règle « ${source.ruleName} »`
  if (source.kind === 'invoice') return `, d’après la facture ${source.number}`
  return `, d’après la note de frais ${source.number}`
}
