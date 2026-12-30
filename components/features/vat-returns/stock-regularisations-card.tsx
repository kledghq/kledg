'use client'

import * as React from 'react'
import { FileText, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AmountInput } from '@/components/ui/amount-input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, Field, formatDisplayDate } from '@/components/shared'
import { euros, useJson } from '@/components/features/year-end/shared'
import { responseError } from '@/hooks/use-cursor-list'
import { DISAPPEARANCE_CAUSE_LABELS, DISAPPEARANCE_CAUSES, STOCK_REGULARISATION_KINDS, STOCK_REGULARISATION_LABELS, type StockDisappearanceCause, type StockRegularisationKind, type StockRegularisationResult } from '@/lib/vat-returns/stock-regularisations'
import type { StockRegularisationsView } from '@/lib/vat-returns/stock-regularisations.service'

interface Draft {
  eventOn: string
  kind: StockRegularisationKind
  cause: StockDisappearanceCause
  proven: boolean
  proof: string
  usedOrSoldBefore: boolean
  lossInTheBusiness: boolean
  deductiblePercent: string
  vatCents: number | null
  description: string
}

const EMPTY: Draft = { eventOn: '', kind: 'disappearance', cause: 'unknown', proven: false, proof: '', usedOrSoldBefore: false, lossInTheBusiness: true, deductiblePercent: '', vatCents: null, description: '' }

function amountOf(e: StockRegularisationResult): React.ReactNode {
  if (e.repaymentCents > 0) return <Amount value={-e.repaymentCents / 100} />
  if (e.additionalDeductionCents > 0) return <Amount value={euros(e.additionalDeductionCents)} />
  return null
}

/**
 * The events on goods other than fixed assets and on services whose VAT was
 * deducted (stock that vanished, used for an untaxed operation, coming to
 * serve taxed operations, left at cessation): the user records each one,
 * @kledg/law (Cibs_l211_45.consommationFinale, Cibs_l221_17.disparition, Cibs_l224_8.complementOuMinoration, through
 * lib/vat-returns/compute.ts) gives the VAT to pay back or to deduct, its
 * deadline and its line, and Kledg prepares the draft entry that books it.
 */
export function StockRegularisationsCard({ companyId, canWrite, onChanged }: { companyId: string; canWrite: boolean; onChanged?: () => void }) {
  const base = `/api/companies/${encodeURIComponent(companyId)}/vat-returns/stock-regularisations`
  const { data, error, reload } = useJson<StockRegularisationsView>(base, 'Les régularisations sur stocks ne se sont pas chargées.')
  const [draft, setDraft] = React.useState<Draft | null>(null)
  const [saving, setSaving] = React.useState(false)
  if (error || !Array.isArray(data?.events)) return null
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d))
  const refresh = () => {
    reload()
    onChanged?.()
  }

  const save = async () => {
    if (!draft) return
    setSaving(true)
    try {
      const response = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventOn: draft.eventOn,
          kind: draft.kind,
          cause: draft.kind === 'disappearance' ? draft.cause : null,
          proven: draft.kind === 'disappearance' && draft.proven,
          proof: draft.proof.trim() || null,
          usedOrSoldBefore: draft.usedOrSoldBefore,
          lossInTheBusiness: draft.lossInTheBusiness,
          deductiblePercent: draft.deductiblePercent === '' ? null : Number(draft.deductiblePercent),
          vatCents: draft.vatCents,
          description: draft.description,
        }),
      })
      if (!response.ok) throw new Error(await responseError(response, 'La régularisation n’a pas été enregistrée. Réessayez.'))
      toast.success('Régularisation enregistrée.')
      setDraft(null)
      refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'La régularisation n’a pas été enregistrée. Réessayez.')
    } finally {
      setSaving(false)
    }
  }

  const remove = async (id: string) => {
    const response = await fetch(`${base}/${encodeURIComponent(id)}`, { method: 'DELETE' })
    if (!response.ok) {
      toast.error(await responseError(response, 'La régularisation n’a pas été supprimée. Réessayez.'))
      return
    }
    toast.success('Régularisation supprimée.')
    refresh()
  }

  const prepare = async (id: string) => {
    const response = await fetch(`${base}/${encodeURIComponent(id)}/entry`, { method: 'POST' })
    if (!response.ok) {
      toast.error(await responseError(response, 'L’écriture n’a pas été préparée. Réessayez.'))
      return
    }
    const result = (await response.json()) as { message: string }
    toast.success(result.message)
    refresh()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Régularisations sur stocks et services</h2>
        </CardTitle>
        <CardDescription>
          La TVA déduite sur des marchandises, des fournitures ou des services se reverse quand ils disparaissent ou servent une opération non taxée, sauf destruction ou vol justifié&nbsp;; des biens en stock non déduits qui servent des opérations taxées ouvrent une déduction. Enregistrez chaque événement&nbsp;: Kledg calcule la régularisation, sa date limite et sa ligne, et prépare son écriture.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {data.events.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucune régularisation enregistrée.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Événement</TableHead>
                <TableHead className="text-right">TVA déduite</TableHead>
                <TableHead className="text-right">Régularisation</TableHead>
                <TableHead>Détail</TableHead>
                <TableHead>Écriture</TableHead>
                {canWrite ? <TableHead className="sr-only">Actions</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.events.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>{formatDisplayDate(e.eventOn)}</TableCell>
                  <TableCell>
                    {e.description}
                    <span className="text-muted-foreground block text-xs">
                      {e.kind === 'disappearance' && e.cause ? DISAPPEARANCE_CAUSE_LABELS[e.cause] : STOCK_REGULARISATION_LABELS[e.kind]}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    <Amount value={euros(e.vatCents)} />
                  </TableCell>
                  <TableCell className="text-right">{amountOf(e)}</TableCell>
                  <TableCell className="max-w-md text-sm whitespace-normal">{e.explanation}</TableCell>
                  <TableCell>{e.entry ? `${e.entry.number} (${e.entry.status === 'validated' ? 'validée' : 'brouillon'})` : e.repaymentCents > 0 || e.additionalDeductionCents > 0 ? 'À préparer' : ''}</TableCell>
                  {canWrite ? (
                    <TableCell className="flex gap-1">
                      {(e.repaymentCents > 0 || e.additionalDeductionCents > 0) && e.entry?.status !== 'validated' ? (
                        <Button size="icon-sm" variant="ghost" aria-label={`Préparer l’écriture de la régularisation du ${formatDisplayDate(e.eventOn)}`} onClick={() => void prepare(e.id)}>
                          <FileText aria-hidden />
                        </Button>
                      ) : null}
                      {e.entry?.status !== 'validated' ? (
                        <Button size="icon-sm" variant="ghost" aria-label={`Supprimer la régularisation du ${formatDisplayDate(e.eventOn)}`} onClick={() => void remove(e.id)}>
                          <Trash2 aria-hidden />
                        </Button>
                      ) : null}
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {canWrite && draft === null ? (
          <Button size="sm" variant="outline" onClick={() => setDraft(EMPTY)}>
            <Plus aria-hidden />
            Ajouter une régularisation
          </Button>
        ) : null}
        {canWrite && draft ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Événement" htmlFor="stock-regul-kind">
              <Select value={draft.kind} onValueChange={(value) => set('kind', value as StockRegularisationKind)}>
                <SelectTrigger id="stock-regul-kind" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STOCK_REGULARISATION_KINDS.map((k) => (
                    <SelectItem key={k} value={k}>
                      {STOCK_REGULARISATION_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Date de l’événement" htmlFor="stock-regul-date">
              <DateInput id="stock-regul-date" value={draft.eventOn} onValueChange={(day) => set('eventOn', day)} />
            </Field>
            <Field label="Biens ou services" htmlFor="stock-regul-description">
              <Input id="stock-regul-description" value={draft.description} onChange={(e) => set('description', e.target.value)} maxLength={500} />
            </Field>
            <Field label={draft.kind === 'taxableUse' ? 'TVA supportée et non déduite' : 'TVA déduite'} htmlFor="stock-regul-vat">
              <AmountInput id="stock-regul-vat" value={draft.vatCents} onValueChange={(value) => set('vatCents', value)} placeholder="0,00" />
            </Field>
            {draft.kind === 'disappearance' ? (
              <>
                <Field label="Cause" htmlFor="stock-regul-cause">
                  <Select value={draft.cause} onValueChange={(value) => set('cause', value as StockDisappearanceCause)}>
                    <SelectTrigger id="stock-regul-cause" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DISAPPEARANCE_CAUSES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {DISAPPEARANCE_CAUSE_LABELS[c]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Preuve conservée" htmlFor="stock-regul-proof" optional hint="Procès-verbal de destruction, dépôt de plainte, constat.">
                  <Input id="stock-regul-proof" value={draft.proof} onChange={(e) => set('proof', e.target.value)} maxLength={500} />
                </Field>
                <div className="flex items-center gap-2">
                  <Checkbox id="stock-regul-proven" checked={draft.proven} onCheckedChange={(c) => set('proven', c === true)} />
                  <Label htmlFor="stock-regul-proven" className="font-normal">
                    La destruction ou le vol est justifié
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox id="stock-regul-used" checked={draft.usedOrSoldBefore} onCheckedChange={(c) => set('usedOrSoldBefore', c === true)} />
                  <Label htmlFor="stock-regul-used" className="font-normal">
                    Les biens avaient été utilisés ou vendus avant leur destruction
                  </Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox id="stock-regul-business" checked={draft.lossInTheBusiness} onCheckedChange={(c) => set('lossInTheBusiness', c === true)} />
                  <Label htmlFor="stock-regul-business" className="font-normal">
                    Destruction ou perte liée à l’activité (à partir de 2027)
                  </Label>
                </div>
              </>
            ) : null}
            {draft.kind === 'taxableUse' || draft.kind === 'untaxedUse' ? (
              <Field
                label={draft.kind === 'taxableUse' ? 'Coefficient de déduction après le changement (%)' : 'Part encore déductible après le changement (%)'}
                htmlFor="stock-regul-percent"
                optional
                hint={draft.kind === 'taxableUse' ? '100 % par défaut.' : 'À partir de 2027, 0 % par défaut.'}
              >
                <Input id="stock-regul-percent" inputMode="numeric" value={draft.deductiblePercent} onChange={(e) => set('deductiblePercent', e.target.value.replace(/\D/g, '').slice(0, 3))} />
              </Field>
            ) : null}
            <div className="flex gap-2 sm:col-span-2">
              <Button size="sm" onClick={() => void save()} loading={saving} disabled={!draft.eventOn || !draft.description.trim() || !draft.vatCents}>
                Enregistrer la régularisation
              </Button>
              <Button size="sm" variant="outline" onClick={() => setDraft(null)} disabled={saving}>
                Annuler
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
