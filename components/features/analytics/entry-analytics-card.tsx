'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Plus, Tags, Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, formatDisplayDate } from '@/components/shared'
import { AccessNotice, useCompanyAccess } from '@/components/features/companies/company-access'
import { responseError } from '@/hooks/use-cursor-list'
import { basisPointsOf, sharesInCents, shareToPercent } from '@/lib/analytics/allocations'
import type { AnalyticHistoryItem, EntryAnalytics, EntryAnalyticsLine } from '@/lib/analytics/set-entry-analytics.service'
import type { AnalyticAxisView, AnalyticTagView } from '@/lib/analytics/manage-analytics.service'
import { formatAmountInput, formatCentsFr, parseAmount } from '@/lib/utils/money'

/** Shares of a line on an axis, typed in percent or in euros (all shares of an axis in the same unit). */
type ShareMode = 'percent' | 'amount'

interface ShareDraft {
  tagId: string
  /** Percent ("33,33") or euros ("1 250,00") as typed, depending on the mode. */
  value: string
}

interface AxisDraft {
  mode: ShareMode
  shares: ShareDraft[]
}

type Drafts = Record<string, Record<string, AxisDraft>>

/** A share without a tag yet: shown as a hint, not an error (the share was just added). */
const MISSING_TAG = 'Choisissez une étiquette pour chaque part.'

/** The value of the tag select that opens the new tag field. */
const NEW_TAG = '__new__'

const formatPercent = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })
const parsePercent = (value: string) => {
  const normalized = value.replace(/\s/g, '').replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null
  return Number(normalized)
}
/** Positive cents typed in euros, or null. */
const parseEuros = (value: string) => {
  const parsed = parseAmount(value)
  return parsed.ok && parsed.cents !== null && parsed.cents > 0 ? parsed.cents : null
}

const savedShares = (line: EntryAnalyticsLine, axisId: string) => line.allocations.filter((a) => a.axisId === axisId)

/**
 * The saved shares as a draft: in percent when two decimals of percent give
 * back the saved cents, in euros otherwise (shares saved as amounts, such as
 * 1 000,00 € of a 3 000,00 € line, are 33,33 % only roughly).
 */
function axisDraftOf(line: EntryAnalyticsLine, axisId: string): AxisDraft {
  const saved = savedShares(line, axisId)
  const percents = saved.map((a) => ({ tagId: a.tagId, value: formatPercent(shareToPercent(a.amountCents, line.amountCents)) }))
  const result = draftCents(line, { mode: 'percent', shares: percents })
  if ('cents' in result && result.cents.every((c, i) => c === saved[i].amountCents)) return { mode: 'percent', shares: percents }
  return { mode: 'amount', shares: saved.map((a) => ({ tagId: a.tagId, value: formatAmountInput(Math.abs(a.amountCents)) })) }
}

function draftsOf(data: EntryAnalytics): Drafts {
  const drafts: Drafts = {}
  for (const line of data.lines.filter((l) => l.eligible)) {
    drafts[line.id] = {}
    for (const axis of data.axes) drafts[line.id][axis.id] = axisDraftOf(line, axis.id)
  }
  return drafts
}

/** The signed cents of each share of a draft, or what is wrong with it. */
function draftCents(line: EntryAnalyticsLine, draft: AxisDraft): { cents: number[] } | { error: string } {
  const { mode, shares } = draft
  if (shares.length === 0) return { cents: [] }
  if (shares.some((s) => !s.tagId)) return { error: MISSING_TAG }
  if (new Set(shares.map((s) => s.tagId)).size !== shares.length) return { error: 'Une étiquette apparaît deux fois.' }
  if (mode === 'percent') {
    const percents = shares.map((s) => parsePercent(s.value))
    const basisPoints = percents.map((p) => (p === null ? null : basisPointsOf(p)))
    if (basisPoints.some((bp) => bp === null || bp <= 0)) return { error: 'Chaque part est un pourcentage positif, avec deux décimales au plus.' }
    const total = basisPoints.reduce<number>((a, b) => a + b!, 0)
    if (total !== 10_000) return { error: `Les parts font ${formatPercent(total / 100)} %, et non 100 %.` }
    const result = sharesInCents(line.amountCents, shares.map((s, i) => ({ tagId: s.tagId, percent: percents[i]! })))
    return 'cents' in result ? result : { error: sentence(result.error) }
  }
  const amounts = shares.map((s) => parseEuros(s.value))
  if (amounts.some((c) => c === null)) return { error: 'Chaque part est un montant positif, avec deux décimales au plus.' }
  const lineCents = Math.abs(line.amountCents)
  const total = amounts.reduce<number>((a, b) => a + b!, 0)
  if (total !== lineCents) {
    const gap = lineCents - total
    const rest = gap > 0 ? `reste ${formatCentsFr(gap)} à répartir` : `${formatCentsFr(-gap)} de trop`
    return { error: `Les parts font ${formatCentsFr(total)}, et non ${formatCentsFr(lineCents)} (${rest}).` }
  }
  const result = sharesInCents(line.amountCents, shares.map((s, i) => ({ tagId: s.tagId, amountCents: amounts[i]! })))
  return 'cents' in result ? result : { error: sentence(result.error) }
}

const sentence = (message: string) => `${message.charAt(0).toUpperCase()}${message.slice(1)}.`

/** The draft differs from the saved shares (same tags and cents in another unit is no change). */
function draftChanged(line: EntryAnalyticsLine, axisId: string, draft: AxisDraft): boolean {
  const result = draftCents(line, draft)
  if (!('cents' in result)) return true
  const saved = savedShares(line, axisId)
  return saved.length !== draft.shares.length || saved.some((a, i) => a.tagId !== draft.shares[i].tagId || a.amountCents !== result.cents[i])
}

/** The same shares in the other unit, as far as they can be read. */
function convertDraft(line: EntryAnalyticsLine, draft: AxisDraft, mode: ShareMode): AxisDraft {
  if (draft.mode === mode) return draft
  const lineCents = Math.abs(line.amountCents)
  const result = draftCents(line, draft)
  const shares = draft.shares.map((share, i) => {
    if (mode === 'amount') {
      const percent = parsePercent(share.value)
      const cents = 'cents' in result ? Math.abs(result.cents[i]) : percent === null ? null : Math.round((lineCents * percent) / 100)
      return { ...share, value: cents === null ? '' : formatAmountInput(cents) }
    }
    const cents = parseEuros(share.value)
    return { ...share, value: cents === null ? '' : formatPercent(shareToPercent(cents, lineCents)) }
  })
  return { mode, shares }
}

/** What is left to give after the other shares: the default of a new share. */
function restValue(line: EntryAnalyticsLine, draft: AxisDraft): string {
  if (draft.mode === 'percent') {
    const total = draft.shares.reduce((sum, s) => sum + (basisPointsOf(parsePercent(s.value) ?? NaN) ?? 0), 0)
    return total < 10_000 ? formatPercent((10_000 - total) / 100) : ''
  }
  const lineCents = Math.abs(line.amountCents)
  const total = draft.shares.reduce((sum, s) => sum + (parseEuros(s.value) ?? 0), 0)
  return total < lineCents ? formatAmountInput(lineCents - total) : ''
}

const fullValue = (line: EntryAnalyticsLine, mode: ShareMode) => (mode === 'percent' ? '100' : formatAmountInput(Math.abs(line.amountCents)))

function tagLabel(line: EntryAnalyticsLine, axisId: string): React.ReactNode {
  const shares = savedShares(line, axisId)
  if (shares.length === 0) return <span className="text-muted-foreground">Sans étiquette</span>
  if (shares.length === 1) return shares[0].tagName
  // Amounts first: shares given in euros are only roughly a percentage
  return shares.map((s) => `${s.tagName} ${formatCentsFr(Math.abs(s.amountCents))} (${formatPercent(shareToPercent(s.amountCents, line.amountCents))} %)`).join(', ')
}

/** A field to name a new tag of the axis, in place of a share's tag select. */
function NewTagField({
  axis,
  label,
  onCreated,
  onCancel,
}: {
  axis: AnalyticAxisView
  label: string
  onCreated: (tag: AnalyticTagView) => void
  onCancel: () => void
}) {
  const [name, setName] = React.useState('')
  const [creating, setCreating] = React.useState(false)

  const create = async () => {
    if (!name.trim()) return
    setCreating(true)
    try {
      const response = await fetch(`/api/analytics/axes/${axis.id}/tags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      })
      if (!response.ok) {
        toast.error(await responseError(response, "L'étiquette n'a pas été créée. Réessayez dans un instant."))
        return
      }
      const tag = (await response.json()) as AnalyticTagView
      toast.success(`Étiquette « ${tag.name} » créée`)
      onCreated(tag)
    } catch {
      toast.error("Le serveur n'a pas répondu. Vérifiez votre connexion puis réessayez.")
    } finally {
      setCreating(false)
    }
  }

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <Input
        autoFocus
        className="h-8 min-w-0 flex-1"
        value={name}
        maxLength={80}
        placeholder={`Nouvelle étiquette ${axis.name}`}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            void create()
          } else if (e.key === 'Escape') {
            e.stopPropagation()
            onCancel()
          }
        }}
        aria-label={label}
      />
      <Button type="button" size="sm" onClick={() => void create()} loading={creating} disabled={!name.trim()}>
        Créer
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
        Annuler
      </Button>
    </div>
  )
}

function AxisShares({
  axis,
  line,
  draft,
  usedTagIds,
  canCreateTag,
  onChange,
  onTagCreated,
}: {
  axis: AnalyticAxisView
  line: EntryAnalyticsLine
  draft: AxisDraft
  usedTagIds: Set<string>
  canCreateTag: boolean
  onChange: (draft: AxisDraft) => void
  onTagCreated: (tag: AnalyticTagView) => void
}) {
  // Archived tags stay selectable only on the lines that already have them
  const tags = axis.tags.filter((t) => !t.archived || usedTagIds.has(t.id))
  const keys = axis.keys.filter((k) => !k.archived)
  // An archived axis takes no new tag (refused by the API)
  const creatable = canCreateTag && !axis.archived
  const [naming, setNaming] = React.useState<number | null>(null)
  // Back to the previous unit without an edit in between: the values as typed, not rounded twice
  const lastSwitch = React.useRef<{ from: AxisDraft; to: AxisDraft } | null>(null)
  const switchMode = (m: ShareMode) => {
    if (m === draft.mode) return
    const last = lastSwitch.current
    const next = last && last.to === draft && last.from.mode === m ? last.from : convertDraft(line, draft, m)
    lastSwitch.current = { from: draft, to: next }
    onChange(next)
  }
  const { mode, shares } = draft
  const result = draftCents(line, draft)
  const error = 'error' in result ? result.error : null
  const lineLabel = `${line.accountCode}${line.description ? `, ${line.description}` : ''}`
  const setShares = (next: ShareDraft[]) => onChange({ mode, shares: next })
  const set = (index: number, patch: Partial<ShareDraft>) => setShares(shares.map((s, i) => (i === index ? { ...s, ...patch } : s)))
  const pickTag = (index: number, tagId: string) => set(index, { tagId, ...(shares.length === 1 ? { value: fullValue(line, mode) } : {}) })

  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-muted-foreground flex w-full flex-wrap items-center justify-between gap-2 text-xs font-medium">
        <span>{axis.name}</span>
        <span className="flex items-center gap-2">
          {shares.length > 0 ? (
            <span className="inline-flex rounded-md border p-0.5" role="group" aria-label={`Unité des parts, ${axis.name}, ${lineLabel}`}>
              {(['percent', 'amount'] as const).map((m) => (
                <Button
                  key={m}
                  type="button"
                  size="xs"
                  variant={mode === m ? 'secondary' : 'ghost'}
                  aria-pressed={mode === m}
                  title={m === 'percent' ? 'Parts en pourcentages' : 'Parts en euros'}
                  onClick={() => switchMode(m)}
                >
                  {m === 'percent' ? '%' : '€'}
                </Button>
              ))}
            </span>
          ) : null}
          {keys.length > 0 ? (
            // A key fills the shares in percent; they can still be adjusted before saving
            <Select
              value=""
              onValueChange={(keyId) => {
                const key = keys.find((k) => k.id === keyId)
                if (key) onChange({ mode: 'percent', shares: key.shares.map((sh) => ({ tagId: sh.tagId, value: formatPercent(sh.percent) })) })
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
        </span>
      </legend>
      {shares.length === 0 ? <p className="text-muted-foreground text-sm">Sans étiquette</p> : null}
      {shares.map((share, index) => (
        <div key={index} className="flex items-center gap-2">
          {naming === index ? (
            <NewTagField
              axis={axis}
              label={`Nom de la nouvelle étiquette, ${axis.name}, ${lineLabel}, part ${index + 1}`}
              onCancel={() => setNaming(null)}
              onCreated={(tag) => {
                onTagCreated(tag)
                setNaming(null)
                pickTag(index, tag.id)
              }}
            />
          ) : (
            <Select value={share.tagId} onValueChange={(tagId) => (tagId === NEW_TAG ? setNaming(index) : pickTag(index, tagId))}>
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
                {creatable ? (
                  <>
                    {tags.length > 0 ? <SelectSeparator /> : null}
                    <SelectItem value={NEW_TAG}>
                      <Plus aria-hidden />
                      Nouvelle étiquette...
                    </SelectItem>
                  </>
                ) : null}
              </SelectContent>
            </Select>
          )}
          <div className={`flex shrink-0 items-center gap-1 ${mode === 'percent' ? 'w-20 sm:w-24' : 'w-28 sm:w-36'}`}>
            <Input
              inputMode="decimal"
              className="h-8 text-right"
              value={share.value}
              onChange={(e) => set(index, { value: e.target.value })}
              aria-label={`${mode === 'percent' ? 'Pourcentage' : 'Montant'}, ${axis.name}, ${lineLabel}, part ${index + 1}`}
            />
            <span className="text-muted-foreground text-sm" aria-hidden>
              {mode === 'percent' ? '%' : '€'}
            </span>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="hover:text-destructive"
            aria-label={`Retirer la part ${index + 1}`}
            title="Retirer"
            onClick={() => {
              setNaming(null)
              setShares(shares.filter((_, i) => i !== index))
            }}
          >
            <Trash2 aria-hidden />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="link"
        size="xs"
        disabled={tags.length === 0 && !creatable}
        onClick={() =>
          setShares(shares.length === 0 ? [{ tagId: '', value: fullValue(line, mode) }] : [...shares, { tagId: '', value: restValue(line, draft) }])
        }
      >
        <Plus aria-hidden />
        {shares.length === 0 ? 'Ajouter une étiquette' : 'Répartir sur une autre étiquette'}
      </Button>
      {error === MISSING_TAG ? (
        <p className="text-muted-foreground text-xs">{error}</p>
      ) : error ? (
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
  canCreateTag,
  onSaved,
  onTagCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  entryId: string
  data: EntryAnalytics
  canCreateTag: boolean
  onSaved: (data: EntryAnalytics) => void
  onTagCreated: (tag: AnalyticTagView) => void
}) {
  // Mounted when opened (see EntryAnalyticsCard): the drafts start from the saved tags
  const [drafts, setDrafts] = React.useState<Drafts>(() => draftsOf(data))
  const [saving, setSaving] = React.useState(false)

  const lines = data.lines.filter((l) => l.eligible)
  const axes = data.axes.filter((axis) => !axis.archived || lines.some((l) => l.allocations.some((a) => a.axisId === axis.id)))
  const draftOf = (line: EntryAnalyticsLine, axisId: string) => drafts[line.id]?.[axisId] ?? { mode: 'percent' as const, shares: [] }
  const invalid = lines.some((l) => axes.some((a) => 'error' in draftCents(l, draftOf(l, a.id))))

  const save = async () => {
    const body = {
      lines: lines
        .map((line) => ({
          lineId: line.id,
          axes: axes
            .filter((axis) => draftChanged(line, axis.id, draftOf(line, axis.id)))
            .map((axis) => {
              const { mode, shares } = draftOf(line, axis.id)
              return {
                axisId: axis.id,
                // In euros, the amounts are kept as typed; in percent, the server rounds to the cent
                shares: shares.map((s) => (mode === 'percent' ? { tagId: s.tagId, percent: parsePercent(s.value)! } : { tagId: s.tagId, amountCents: parseEuros(s.value)! })),
              }
            }),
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
            Donnez chaque ligne de charges ou de produits à une étiquette, ou répartissez-la en pourcentages ou en euros, à la main ou avec une clé de répartition. L&apos;écriture elle-même ne change pas.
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
                    canCreateTag={canCreateTag}
                    draft={draftOf(line, axis.id)}
                    onChange={(draft) => setDrafts((d) => ({ ...d, [line.id]: { ...d[line.id], [axis.id]: draft } }))}
                    onTagCreated={onTagCreated}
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
  const canCreateTag = can({ ledger: ['manage'] })
  // A tag created from the sheet joins its axis at once, kept when the sheet is closed without saving
  const addTag = (tag: AnalyticTagView) =>
    setData((d) => (d ? { ...d, axes: d.axes.map((axis) => (axis.id === tag.axisId ? { ...axis, tags: [...axis.tags, tag].sort((a, b) => a.name.localeCompare(b.name, 'fr')) } : axis)) } : d))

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
                      const side = (shares: typeof c.before) =>
                        shares.length === 0
                          ? 'sans étiquette'
                          : shares.length === 1
                            ? shares[0].tagName
                            : shares.map((s) => `${s.tagName} ${formatCentsFr(Math.abs(s.amountCents))}`).join(' + ')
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
        <EntryAnalyticsSheet
          open={open}
          onOpenChange={setOpen}
          entryId={entryId}
          data={{ ...data, axes }}
          canCreateTag={canCreateTag}
          onSaved={setData}
          onTagCreated={addTag}
        />
      ) : null}
    </Card>
  )
}

/** Who tagged the entry it created, after the date of a change in the history. */
function sourceText(source: NonNullable<AnalyticHistoryItem['source']>): string {
  if (source.kind === 'rule') return `, par la règle « ${source.ruleName} »`
  if (source.kind === 'invoice') return `, d’après la facture ${source.number}`
  if (source.kind === 'import') return `, par l’import du fichier ${source.fileName}`
  return `, d’après la note de frais ${source.number}`
}
