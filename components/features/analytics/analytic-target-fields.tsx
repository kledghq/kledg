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

/** The analytic axes of a company, null while they load ([] on error: the fields then hide). */
export function useAnalyticAxes(companyId: string): AnalyticAxisView[] | null {
  const [axes, setAxes] = React.useState<AnalyticAxisView[] | null>(null)
  React.useEffect(() => {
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
  }, [companyId])
  return axes
}

/** Active axes with an active tag, and the chosen axes no longer offered. */
export function offeredAxes(axes: AnalyticAxisView[], value: AnalyticTargetValue[]) {
  const active = axes.filter((a) => !a.archived && a.tags.some((t) => !t.archived))
  const orphans = value.filter((a) => !active.some((axis) => axis.id === a.axisId))
  return { active, orphans }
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
  const set = (axisId: string, choice: string) => {
    const others = value.filter((a) => a.axisId !== axisId)
    if (choice === NONE) return onChange(others)
    const [kind, id] = choice.split(':')
    onChange([...others, kind === 'tag' ? { axisId, tagId: id } : { axisId, keyId: id }])
  }

  return (
    <>
      {active.map((axis) => {
        const current = byAxis.get(axis.id)
        const choice = valueOf(current)
        const tags = axis.tags.filter((t) => !t.archived)
        const keys = axis.keys.filter((k) => !k.archived)
        const known = choice === NONE || tags.some((t) => `tag:${t.id}` === choice) || keys.some((k) => `key:${k.id}` === choice)
        return (
          <div key={axis.id} className="grid gap-1.5 sm:grid-cols-[10rem_1fr] sm:items-center">
            <label htmlFor={`${idPrefix}-${axis.id}`} className="text-sm font-medium">
              {axis.name}
            </label>
            <Select value={choice} onValueChange={(v) => set(axis.id, v)} disabled={disabled}>
              <SelectTrigger id={`${idPrefix}-${axis.id}`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Aucune étiquette</SelectItem>
                {!known ? <SelectItem value={choice}>{current?.label ?? 'Archivée'} (archivée)</SelectItem> : null}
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
          </div>
        )
      })}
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
