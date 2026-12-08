'use client'

import Link from 'next/link'

import type { AnalyticAxisView } from '@/lib/analytics/manage-analytics.service'
import { AnalyticTargetSelect, type AnalyticTargetValue } from './analytic-target-fields'

/**
 * Analytic tags of one class 6 or 7 line of the entry form (#197): per
 * active axis, the whole line to one tag or an allocation key. A line split
 * between several tags (made on the entry page) shows its split read-only,
 * with a link to the card where it is edited: the form sends nothing for
 * that axis, so the split is kept.
 */
export function EntryLineAnalytics({
  index,
  axes,
  value,
  onChange,
  splits,
  cardHref,
}: {
  /** Position of the line in the form, from 0. */
  index: number
  /** The active axes (with an active tag). */
  axes: AnalyticAxisView[]
  value: AnalyticTargetValue[]
  onChange: (value: AnalyticTargetValue[]) => void
  /** Axes on which the line is split between several tags: the split as text ("Nord 60 %, Sud 40 %"). */
  splits: Map<string, string>
  /** The entry page, where splits are edited (absent before the entry exists). */
  cardHref?: string
}) {
  const n = index + 1
  const byAxis = new Map(value.map((a) => [a.axisId, a]))
  const set = (axisId: string, next: AnalyticTargetValue | undefined) => {
    const others = value.filter((a) => a.axisId !== axisId)
    onChange(next ? [...others, next] : others)
  }
  return (
    <div role="group" aria-label={`Analytique, ligne ${n}`} className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {axes.map((axis) => {
        const split = splits.get(axis.id)
        return (
          <div key={axis.id} className="flex min-w-0 items-center gap-2">
            <span aria-hidden className="text-muted-foreground text-xs">
              {axis.name}
            </span>
            {split ? (
              <p className="text-xs">
                Répartie&nbsp;: {split}
                {cardHref ? (
                  <>
                    {' '}
                    <Link className="text-link underline-offset-4 hover:underline" href={cardHref}>
                      modifier sur la page de l&apos;écriture
                    </Link>
                  </>
                ) : null}
              </p>
            ) : (
              <div className="w-48">
                <AnalyticTargetSelect
                  id={`line-${index}-axis-${axis.id}`}
                  size="sm"
                  aria-label={`${axis.name}, ligne ${n}`}
                  axis={axis}
                  value={byAxis.get(axis.id)}
                  onChange={(next) => set(axis.id, next)}
                />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
