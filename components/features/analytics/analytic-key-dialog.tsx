'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Plus, Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Field } from '@/components/shared'
import { responseError } from '@/hooks/use-cursor-list'
import { basisPointsOf } from '@/lib/analytics/allocations'
import type { AnalyticAxisView, AnalyticKeyView } from '@/lib/analytics/manage-analytics.service'

interface ShareRow {
  tagId: string
  /** Percent as typed ("33,33"). */
  percent: string
}

const formatPercent = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })
const parsePercent = (value: string) => {
  const normalized = value.replace(/\s/g, '').replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null
  return Number(normalized)
}

/** What is wrong with the split, or null; the total in hundredths of a percent. */
function check(rows: ShareRow[]): { error: string | null; total: number } {
  let total = 0
  for (const row of rows) {
    const percent = parsePercent(row.percent)
    const bp = percent === null ? null : basisPointsOf(percent)
    if (bp !== null && bp > 0) total += bp
  }
  if (rows.length === 0) return { error: 'Ajoutez au moins une étiquette.', total }
  if (rows.some((r) => !r.tagId)) return { error: 'Choisissez une étiquette pour chaque part.', total }
  if (new Set(rows.map((r) => r.tagId)).size !== rows.length) return { error: 'Une étiquette apparaît deux fois.', total }
  for (const row of rows) {
    const percent = parsePercent(row.percent)
    const bp = percent === null ? null : basisPointsOf(percent)
    if (bp === null || bp <= 0) return { error: 'Chaque part est un pourcentage positif, avec deux décimales au plus.', total }
  }
  return { error: total === 10_000 ? null : `Les parts font ${formatPercent(total / 100)} %, et non 100 %.`, total }
}

/**
 * Creates or changes an allocation key of an axis (#197 phase 2): a name
 * and a split between the active tags of the axis, 100 % in all. Rendered
 * with a key per opening, so its fields start from the key changed.
 */
export function AnalyticKeyDialog({ axis, current, onClose, onDone }: { axis: AnalyticAxisView; current?: AnalyticKeyView; onClose: () => void; onDone: () => void }) {
  const [name, setName] = React.useState(current?.name ?? '')
  const [rows, setRows] = React.useState<ShareRow[]>(() =>
    current ? current.shares.map((s) => ({ tagId: s.tagId, percent: formatPercent(s.percent) })) : [{ tagId: '', percent: '' }, { tagId: '', percent: '' }],
  )
  const [saving, setSaving] = React.useState(false)
  const tags = axis.tags.filter((t) => !t.archived)
  const { error, total } = check(rows)
  const set = (index: number, patch: Partial<ShareRow>) => setRows((r) => r.map((row, i) => (i === index ? { ...row, ...patch } : row)))

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!name.trim() || error) return
    setSaving(true)
    const body = { name: name.trim(), shares: rows.map((r) => ({ tagId: r.tagId, percent: parsePercent(r.percent)! })) }
    try {
      const response = await fetch(current ? `/api/analytics/keys/${current.id}` : `/api/analytics/axes/${axis.id}/keys`, {
        method: current ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) {
        toast.error(await responseError(response, "La clé n'a pas été enregistrée. Réessayez dans un instant."))
        return
      }
      toast.success(current ? 'Clé modifiée' : 'Clé créée')
      onDone()
      onClose()
    } catch {
      toast.error("Le serveur n'a pas répondu. Vérifiez votre connexion puis réessayez.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{current ? `Modifier la clé « ${current.name} »` : `Nouvelle clé de répartition, axe ${axis.name}`}</DialogTitle>
            <DialogDescription>
              Une clé partage une ligne entre plusieurs étiquettes, par exemple un loyer entre deux établissements. Elle s&apos;applique depuis une écriture ou par une
              règle d&apos;affectation ; la modifier ne change pas les lignes déjà réparties.
            </DialogDescription>
          </DialogHeader>
          <Field label="Nom" htmlFor="analytic-key-name" required>
            <Input id="analytic-key-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="ex. Loyer" autoFocus />
          </Field>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Répartition</legend>
            {rows.map((row, index) => (
              <div key={index} className="flex items-center gap-2">
                <Select value={row.tagId} onValueChange={(tagId) => set(index, { tagId })}>
                  <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label={`Étiquette, part ${index + 1}`}>
                    <SelectValue placeholder="Choisir une étiquette" />
                  </SelectTrigger>
                  <SelectContent>
                    {tags.map((tag) => (
                      <SelectItem key={tag.id} value={tag.id}>
                        {tag.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="flex w-24 shrink-0 items-center gap-1">
                  <Input inputMode="decimal" className="h-8 text-right" value={row.percent} onChange={(e) => set(index, { percent: e.target.value })} aria-label={`Pourcentage, part ${index + 1}`} />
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
                  disabled={rows.length === 1}
                  onClick={() => setRows((r) => r.filter((_, i) => i !== index))}
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
            ))}
            <div className="flex items-center justify-between gap-3">
              <Button type="button" variant="link" size="xs" disabled={rows.length >= Math.min(tags.length, 20)} onClick={() => setRows((r) => [...r, { tagId: '', percent: '' }])}>
                <Plus aria-hidden />
                Ajouter une étiquette
              </Button>
              <span className="text-muted-foreground text-xs tabular-nums">Total {formatPercent(total / 100)}&nbsp;%</span>
            </div>
            {error && rows.some((r) => r.tagId || r.percent) ? (
              <p className="text-destructive text-xs" role="alert">
                {error}
              </p>
            ) : null}
          </fieldset>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" loading={saving} disabled={!name.trim() || error !== null}>
              {current ? 'Enregistrer la clé' : 'Créer la clé'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
