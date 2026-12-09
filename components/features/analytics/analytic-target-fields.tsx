'use client'

import * as React from 'react'

import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { AnalyticAxisView } from '@/lib/analytics/manage-analytics.service'
import { logger } from '@/lib/logger'

/** One axis of a rule or a document: a tag or a key of that axis, with the name loaded to show what was archived since. */
export interface AnalyticTargetValue {
  axisId: string
  tagId?: string
  keyId?: string
  /** Name of the tag or key when loaded. */
  label?: string
}

const NONE = 'none'
const formatPercent = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })
const valueOf = (a: AnalyticTargetValue | undefined) => (a?.tagId ? `tag:${a.tagId}` : a?.keyId ? `key:${a.keyId}` : NONE)

/**
 * The analytic axes of a company, null while they load ([] on error: the
 * fields then hide). `enabled: false` loads nothing and answers [].
 */
export function useAnalyticAxes(companyId: string, { enabled = true }: { enabled?: boolean } = {}): AnalyticAxisView[] | null {
  const [axes, setAxes] = React.useState<AnalyticAxisView[] | null>(null)
  React.useEffect(() => {
    if (!enabled) return
    let cancelled = false
    fetch(`/api/analytics/axes?companyId=${encodeURIComponent(companyId)}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data: AnalyticAxisView[]) => {
        if (!cancelled) setAxes(Array.isArray(data) ? data : [])
      })
      .catch((error) => {
        logger.warn('Analytic axes not loaded', { error })
        if (!cancelled) setAxes([])
      })
    return () => {
      cancelled = true
    }
  }, [companyId, enabled])
  return enabled ? axes : []
}

/** Active axes with an active tag, and the chosen axes no longer offered. */
export function offeredAxes(axes: AnalyticAxisView[], value: AnalyticTargetValue[]) {
  const active = axes.filter((a) => !a.archived && a.tags.some((t) => !t.archived))
  const orphans = value.filter((a) => !active.some((axis) => axis.id === a.axisId))
  return { active, orphans }
}

/**
 * The select of one axis: no tag, one of its active tags (all of the line)
 * or one of its active allocation keys. A choice archived since still
 * shows, marked, so it can be kept or changed.
 */
export function AnalyticTargetSelect({
  id,
  axis,
  value,
  onChange,
  disabled,
  size,
  'aria-label': ariaLabel,
}: {
  id: string
  axis: AnalyticAxisView
  value: AnalyticTargetValue | undefined
  onChange: (value: AnalyticTargetValue | undefined) => void
  disabled?: boolean
  size?: 'sm' | 'default'
  'aria-label'?: string
}) {
  const choice = valueOf(value)
  const tags = axis.tags.filter((t) => !t.archived)
  const keys = axis.keys.filter((k) => !k.archived)
  const known = choice === NONE || tags.some((t) => `tag:${t.id}` === choice) || keys.some((k) => `key:${k.id}` === choice)
  const set = (next: string) => {
    if (next === choice) return
    if (next === NONE) return onChange(undefined)
    const [kind, targetId] = next.split(':')
    onChange(kind === 'tag' ? { axisId: axis.id, tagId: targetId } : { axisId: axis.id, keyId: targetId })
  }
  return (
    <Select value={choice} onValueChange={set} disabled={disabled}>
      <SelectTrigger id={id} size={size} className="w-full" aria-label={ariaLabel}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>Aucune étiquette</SelectItem>
        {!known ? <SelectItem value={choice}>{value?.label ?? 'Archivée'} (archivée)</SelectItem> : null}
        <SelectGroup>
          <SelectLabel>Étiquettes</SelectLabel>
          {tags.map((tag) => (
            <SelectItem key={tag.id} value={`tag:${tag.id}`}>
              {tag.name}
            </SelectItem>
          ))}
        </SelectGroup>
        {keys.length > 0 ? (
          <SelectGroup>
            <SelectLabel>Clés de répartition</SelectLabel>
            {keys.map((key) => (
              <SelectItem key={key.id} value={`key:${key.id}`}>
                {key.name} ({key.shares.map((s) => `${s.tagName} ${formatPercent(s.percent)} %`).join(', ')})
              </SelectItem>
            ))}
          </SelectGroup>
        ) : null}
      </SelectContent>
    </Select>
  )
}

/**
 * Per active axis, a select of its tags and allocation keys (#197): what a
 * rule or a document gives to the class 6 and 7 lines of the entries it
 * creates. An archived choice still shows, marked, so it can be changed.
 */
export function AnalyticTargetFields({
  idPrefix,
  axes,
  value,
  onChange,
  disabled,
}: {
  idPrefix: string
  axes: AnalyticAxisView[]
  value: AnalyticTargetValue[]
  onChange: (value: AnalyticTargetValue[]) => void
  disabled?: boolean
}) {
  const { active, orphans } = offeredAxes(axes, value)
  const byAxis = new Map(value.map((a) => [a.axisId, a]))
  const set = (axisId: string, next: AnalyticTargetValue | undefined) => {
    const others = value.filter((a) => a.axisId !== axisId)
    onChange(next ? [...others, next] : others)
  }

  return (
    <>
      {active.map((axis) => (
        <div key={axis.id} className="grid gap-1.5 sm:grid-cols-[10rem_1fr] sm:items-center">
          <label htmlFor={`${idPrefix}-${axis.id}`} className="text-sm font-medium">
            {axis.name}
          </label>
          <AnalyticTargetSelect id={`${idPrefix}-${axis.id}`} axis={axis} value={byAxis.get(axis.id)} onChange={(next) => set(axis.id, next)} disabled={disabled} />
        </div>
      ))}
      {orphans.length > 0 && !disabled ? (
        <p className="text-muted-foreground text-xs">
          {orphans.length === 1 ? 'Un axe choisi est archivé' : `${orphans.length} axes choisis sont archivés`}&nbsp;: il est ignoré.{' '}
          <button type="button" className="underline underline-offset-2" onClick={() => onChange(value.filter((a) => !orphans.includes(a)))}>
            Retirer
          </button>
        </p>
      ) : null}
    </>
  )
}
