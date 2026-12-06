'use client'

import * as React from 'react'
import Link from 'next/link'

import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { AnalyticAxisView } from '@/lib/analytics/manage-analytics.service'
import { logger } from '@/lib/logger'
import { RuleSection } from './rule-section'
import type { RuleAnalytic } from './rule-form'

const NONE = 'none'
const formatPercent = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })

/** The value of a rule axis in its select: "tag:<id>", "key:<id>" or none. */
const valueOf = (a: RuleAnalytic | undefined) => (a?.tagId ? `tag:${a.tagId}` : a?.keyId ? `key:${a.keyId}` : NONE)

/**
 * "Analytique" section of the rule editor (#197 phase 2): per axis, the tag
 * or the allocation key the rule gives to the class 6 and 7 lines of the
 * entries it creates. Hidden while the company has no active axis and the
 * rule no analytics.
 */
export function RuleAnalytics({ companyId, analytics, onChange }: { companyId: string; analytics: RuleAnalytic[]; onChange: (analytics: RuleAnalytic[]) => void }) {
  const [axes, setAxes] = React.useState<AnalyticAxisView[] | null>(null)

  React.useEffect(() => {
    let cancelled = false
    fetch(`/api/analytics/axes?companyId=${encodeURIComponent(companyId)}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data: AnalyticAxisView[]) => {
        if (!cancelled) setAxes(Array.isArray(data) ? data : [])
      })
      .catch((error) => {
        logger.warn('Analytic axes of the rule editor not loaded', { error })
        if (!cancelled) setAxes([])
      })
    return () => {
      cancelled = true
    }
  }, [companyId])

  if (axes === null) return null
  const active = axes.filter((a) => !a.archived && a.tags.some((t) => !t.archived))
  // Axes the rule uses that are no longer offered still show, so the rule can drop them
  const orphans = analytics.filter((a) => !active.some((axis) => axis.id === a.axisId))
  if (active.length === 0 && orphans.length === 0) return null

  const byAxis = new Map(analytics.map((a) => [a.axisId, a]))
  const set = (axisId: string, value: string) => {
    const others = analytics.filter((a) => a.axisId !== axisId)
    if (value === NONE) return onChange(others)
    const [kind, id] = value.split(':')
    onChange([...others, kind === 'tag' ? { axisId, tagId: id } : { axisId, keyId: id }])
  }

  return (
    <RuleSection
      id="rule-analytics"
      title="Analytique"
      description={
        <>
          Les lignes de charges et de produits (classes 6 et 7) des écritures créées par la règle reçoivent ces étiquettes. Une clé partage chaque ligne entre plusieurs
          étiquettes. Les axes se gèrent dans <Link href={`/${companyId}/analytique/axes`} className="underline underline-offset-2">Analytique</Link>.
        </>
      }
    >
      {active.map((axis) => {
        const current = byAxis.get(axis.id)
        const value = valueOf(current)
        const tags = axis.tags.filter((t) => !t.archived)
        const keys = axis.keys.filter((k) => !k.archived)
        const known = value === NONE || tags.some((t) => `tag:${t.id}` === value) || keys.some((k) => `key:${k.id}` === value)
        return (
          <div key={axis.id} className="grid gap-1.5 sm:grid-cols-[10rem_1fr] sm:items-center">
            <label htmlFor={`rule-axis-${axis.id}`} className="text-sm font-medium">
              {axis.name}
            </label>
            <Select value={value} onValueChange={(v) => set(axis.id, v)}>
              <SelectTrigger id={`rule-axis-${axis.id}`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Aucune étiquette</SelectItem>
                {!known ? <SelectItem value={value}>{current?.label ?? 'Archivée'} (archivée)</SelectItem> : null}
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
      {orphans.length > 0 ? (
        <p className="text-muted-foreground text-xs">
          {orphans.length === 1 ? 'Un axe de la règle est archivé' : `${orphans.length} axes de la règle sont archivés`}&nbsp;: la règle l&apos;ignore.{' '}
          <button type="button" className="underline underline-offset-2" onClick={() => onChange(analytics.filter((a) => !orphans.includes(a)))}>
            Retirer
          </button>
        </p>
      ) : null}
    </RuleSection>
  )
}
