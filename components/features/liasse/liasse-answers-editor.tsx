'use client'

import * as React from 'react'
import { ChevronDown } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { AmountInput } from '@/components/ui/amount-input'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { StatusBadge } from '@/components/shared'
import { sendJson, useJson } from '@/components/features/year-end/shared'
import { LIASSE_GRIDS, dropEmpty, type GridCell, type GridRow, type GridValues, type LiasseAnswers, type LiasseGridDef, type LiasseGridId } from '@/lib/liasse/answers'
import type { LiasseAnswersView } from '@/lib/liasse/liasse-answers.service'

interface EditorProps {
  companyId: string
  fiscalYearId: string
  /** The grids offered here, in the order shown. */
  grids: readonly LiasseGridId[]
  /** Rows of the grids keyed by a record of the company (the assets that left in the year). */
  dynamicRows?: Partial<Record<LiasseGridId, readonly GridRow[]>>
  title?: string
  description?: string
  /** Called once the answers are saved, so the tables above are read again. */
  onSaved: () => void
}

/** One grid: a table of amount fields, a row per line of the form and a column per column typed. */
function GridFields({ def, rows, values, onChange }: { def: LiasseGridDef; rows: readonly GridRow[]; values: GridValues; onChange: (rowId: string, columnId: string, value: GridCell | null) => void }) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table aria-label={`${def.form}, ${def.title}`}>
        <TableHeader>
          <TableRow>
            <TableHead className="min-w-56">Ligne</TableHead>
            {def.columns.map((c) => (
              <TableHead key={c.id} numeric={c.kind !== 'text'} className="min-w-36">
                {c.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell>{r.label}</TableCell>
              {def.columns.map((c) => {
                const label = `${r.label}, ${c.label}`
                const value = values[r.id]?.[c.id]
                if (def.disabled?.[r.id]?.includes(c.id)) return <TableCell key={c.id} />
                return (
                  <TableCell key={c.id} numeric={c.kind !== 'text'}>
                    {c.kind === 'text' ? (
                      <Input aria-label={label} maxLength={200} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(r.id, c.id, e.target.value || null)} />
                    ) : (
                      <AmountInput aria-label={label} allowNegative={c.kind === 'signed'} value={typeof value === 'number' ? value : null} onValueChange={(cents) => onChange(r.id, c.id, cents)} />
                    )}
                  </TableCell>
                )
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

/**
 * What the user types for the liasse of a fiscal year (lib/liasse/answers.ts):
 * the figures neither the books nor the fixed asset register hold. Each grid
 * opens on demand, already open when it holds something; one button saves
 * the grids shown here and leaves the others as they are.
 */
export function LiasseAnswersEditor({ companyId, fiscalYearId, grids, dynamicRows, title = 'Saisies de la liasse', description, onSaved }: EditorProps) {
  const url = `/api/reports/liasse/answers?${new URLSearchParams({ companyId, fiscalYearId })}`
  const { data, error, reload } = useJson<LiasseAnswersView>(url, "Les saisies de la liasse ne se sont pas chargées. Réessayez dans un instant.")
  const [edited, setEdited] = React.useState<{ source: LiasseAnswersView; answers: LiasseAnswers } | null>(null)
  const [open, setOpen] = React.useState<Partial<Record<LiasseGridId, boolean>>>({})
  const [saving, setSaving] = React.useState(false)
  const [saveError, setSaveError] = React.useState<string | null>(null)
  // The answers shown: what was loaded, until the user types
  const answers = edited && edited.source === data ? edited.answers : (data?.answers ?? {})

  const change = (grid: LiasseGridId) => (rowId: string, columnId: string, value: GridCell | null) => {
    if (!data) return
    const cells = { ...(answers[grid]?.[rowId] ?? {}) }
    if (value === null) delete cells[columnId]
    else cells[columnId] = value
    setEdited({ source: data, answers: { ...answers, [grid]: { ...(answers[grid] ?? {}), [rowId]: cells } } })
  }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setSaveError(null)
    try {
      const cleaned = dropEmpty(answers)
      // Every grid shown here is sent, an emptied one as {} so the save clears it
      const body = Object.fromEntries(grids.map((id) => [id, cleaned[id] ?? {}]))
      await sendJson<LiasseAnswersView>('/api/reports/liasse/answers', 'PUT', { companyId, fiscalYearId, answers: body }, "Les saisies n'ont pas été enregistrées. Réessayez dans un instant.")
      toast.success('Saisies enregistrées')
      setEdited(null)
      reload()
      onSaved()
    } catch (e) {
      setSaveError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description ?? "Ce que ni les écritures ni le registre des immobilisations ne disent. Les montants se saisissent avec leurs centimes, Kledg les arrondit à l'euro case par case et calcule les totaux."}</CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <div className="space-y-2 text-sm">
            <p role="alert">{error}</p>
            <Button size="sm" variant="outline" onClick={reload}>
              Réessayer
            </Button>
          </div>
        ) : !data ? (
          <Skeleton className="h-24 w-full rounded-lg" aria-busy />
        ) : (
          <form onSubmit={save} className="space-y-4" noValidate>
            {grids.map((id) => {
              const def = LIASSE_GRIDS[id]
              const rows = def.rows ?? dynamicRows?.[id] ?? []
              const filled = Object.keys(dropEmpty({ [id]: answers[id] })[id] ?? {}).length > 0
              const isOpen = open[id] ?? filled
              return (
                <Collapsible key={id} open={isOpen} onOpenChange={(next) => setOpen((o) => ({ ...o, [id]: next }))} className="space-y-2">
                  <CollapsibleTrigger asChild>
                    <Button type="button" variant="ghost" size="sm" className="w-full justify-between gap-2 text-left whitespace-normal">
                      <span>
                        <span className="font-mono text-xs">{def.form}</span> {def.title}
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        {filled ? <StatusBadge tone="info">Saisi</StatusBadge> : null}
                        <ChevronDown aria-hidden className={isOpen ? 'size-4 rotate-180' : 'size-4'} />
                      </span>
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="space-y-2">
                    <p className="text-muted-foreground text-sm">{def.help}</p>
                    {rows.length === 0 ? (
                      <p className="text-muted-foreground text-sm">Aucune ligne à saisir pour cet exercice.</p>
                    ) : (
                      <GridFields def={def} rows={rows} values={answers[id] ?? {}} onChange={change(id)} />
                    )}
                  </CollapsibleContent>
                </Collapsible>
              )
            })}
            {saveError ? (
              <p role="alert" className="text-destructive text-sm">
                {saveError}
              </p>
            ) : null}
            <Button type="submit" loading={saving}>
              Enregistrer les saisies
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
