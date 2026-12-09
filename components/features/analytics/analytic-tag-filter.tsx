'use client'

import * as React from 'react'

import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAnalyticAxes } from './analytic-target-fields'

const ALL = 'all'
/** tagId of what no tag of an axis received (UNTAGGED of lib/reports/ledger/aggregate.ts, a server module). */
export const UNTAGGED_TAG_ID = 'none'

/** "axisId:tagId" of a chosen tag ("axisId:none" for the lines without tag on the axis), or '' for every line. */
export type AnalyticTagFilterValue = string

/** The query parameters of a chosen tag (axisId, tagId), none for every line. */
export function analyticTagParams(value: AnalyticTagFilterValue): Record<string, string> {
  if (!value) return {}
  const [axisId, tagId] = value.split(':')
  return { axisId, tagId }
}

/**
 * Filter of the general ledger and the trial balance by analytic tag (#197):
 * only the share of the lines the tag received. Hidden while the company
 * has no axis.
 */
export function AnalyticTagFilter({ companyId, value, onChange }: { companyId: string; value: AnalyticTagFilterValue; onChange: (value: AnalyticTagFilterValue) => void }) {
  const axes = useAnalyticAxes(companyId)
  if (!axes || axes.every((a) => a.tags.length === 0)) return null
  return (
    <div className="space-y-2">
      <Label htmlFor="analytic-tag-filter">Étiquette analytique</Label>
      <Select value={value || ALL} onValueChange={(v) => onChange(v === ALL ? '' : v)}>
        <SelectTrigger id="analytic-tag-filter" className="w-full sm:w-80">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Toutes les lignes</SelectItem>
          {axes
            .filter((axis) => axis.tags.length > 0)
            .map((axis) => (
              <SelectGroup key={axis.id}>
                <SelectLabel>{axis.name}</SelectLabel>
                {axis.tags.map((tag) => (
                  <SelectItem key={tag.id} value={`${axis.id}:${tag.id}`}>
                    {tag.name}
                    {tag.archived ? ' (archivée)' : ''}
                  </SelectItem>
                ))}
                <SelectItem value={`${axis.id}:${UNTAGGED_TAG_ID}`}>Sans étiquette ({axis.name})</SelectItem>
              </SelectGroup>
            ))}
        </SelectContent>
      </Select>
      {value ? (
        <p className="text-muted-foreground text-xs">
          {value.endsWith(`:${UNTAGGED_TAG_ID}`)
            ? "Seules les lignes de charges et de produits qu'aucune étiquette de l'axe n'a reçues sont comptées, hors écriture de clôture."
            : 'Seule la part des lignes de charges et de produits donnée à cette étiquette est comptée.'}
        </p>
      ) : null}
    </div>
  )
}
