'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { DateInput } from '@/components/ui/date-input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount } from '@/components/shared'
import { responseError } from '@/hooks/use-cursor-list'
import { fromCents } from '@/lib/utils/money'

/** What POST /api/fixed-assets/[id]/vat-change answers (prepare-fixed-asset-regularisation.service.ts). */
export interface VatChangeResult {
  previousPercent: number
  newPercent: number
  remainingYears: number
  regularisationCents: number
  lines: Array<{ code: string; label: string; debitCents: number; creditCents: number }>
  draft: { entryNumber: string | null; status: string } | null
  referenceUpdated: boolean
  message: string
}

type ChangeKind = 'taxation_change' | 'admission_change' | 'sector_transfer' | 'deemed_supply'
const KIND_LABELS: Record<ChangeKind, string> = {
  taxation_change: 'Coefficient de taxation',
  admission_change: 'Coefficient d’admission',
  sector_transfer: 'Transfert entre secteurs (à compter de 2027)',
  deemed_supply: 'Opération assimilée (à compter de 2027)',
}
/** Reallocations that keep the asset (CIBS art. L223-35, 2° and 3°): no new coefficient, the residual tax goes to a new deduction period. */
const withoutPercent = (kind: ChangeKind) => kind === 'sector_transfer' || kind === 'deemed_supply'
const KINDS = Object.keys(KIND_LABELS) as ChangeKind[]

/**
 * "Changement d'utilisation": the day, the coefficient that changes and its
 * new value; Kledg computes the global regularisation of the VAT deducted
 * on the asset (CGI ann. II art. 207, III, 1, 3° and 4°), then prepares its
 * draft entry and replaces the reference coefficient of the asset
 * (POST /api/fixed-assets/[id]/vat-change).
 */
export function VatChangeDialog({
  open,
  onOpenChange,
  asset,
  onChanged,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  asset: { id: string; label: string } | null
  onChanged: () => void
}) {
  const [date, setDate] = React.useState('')
  const [kind, setKind] = React.useState<ChangeKind>('taxation_change')
  const [percent, setPercent] = React.useState('')
  const [preview, setPreview] = React.useState<VatChangeResult | null>(null)
  const [busy, setBusy] = React.useState<'preview' | 'record' | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!open) return
    setDate('')
    setKind('taxation_change')
    setPercent('')
    setPreview(null)
    setError(null)
  }, [open, asset?.id])

  // A changed field makes the computed result stale
  const change = <T,>(set: (v: T) => void) => (value: T) => {
    set(value)
    setPreview(null)
  }

  const newPercent = /^\d{1,3}$/.test(percent.trim()) ? Number(percent.trim()) : null
  const valid = date !== '' && (withoutPercent(kind) || (newPercent !== null && newPercent <= 100))

  const send = async (dryRun: boolean): Promise<VatChangeResult> => {
    const response = await fetch(`/api/fixed-assets/${asset?.id}/vat-change`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date, kind, newPercent: withoutPercent(kind) ? null : newPercent, dryRun }),
    })
    if (!response.ok) throw new Error(await responseError(response, 'La régularisation n’a pas pu être calculée. Réessayez.'))
    return (await response.json()) as VatChangeResult
  }

  const run = async (step: 'preview' | 'record') => {
    if (!asset) return
    setBusy(step)
    setError(null)
    try {
      const result = await send(step === 'preview')
      if (step === 'preview') {
        setPreview(result)
        return
      }
      toast.success(result.draft?.entryNumber ? `Écriture de régularisation n° ${result.draft.entryNumber} préparée en brouillon` : 'Changement d’utilisation enregistré', { description: result.message })
      onOpenChange(false)
      onChanged()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Changement d&apos;utilisation{asset ? ` de « ${asset.label} »` : ''}</DialogTitle>
          <DialogDescription>
            Quand l&apos;immobilisation sert autrement aux opérations taxées, la TVA déduite à l&apos;acquisition est régularisée en une fois pour les années restantes (CGI, annexe II, art. 207, III, jusqu&apos;en 2026&nbsp;; à compter de 2027, taxe résiduelle déductible selon la nouvelle utilisation, CIBS, art. L223-32 à L223-34). Kledg calcule le montant, prépare l&apos;écriture en brouillon et
            met à jour le coefficient de référence de la fiche.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="vat-change-date">Date du changement</Label>
            <DateInput id="vat-change-date" value={date} onValueChange={change(setDate)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="vat-change-kind">Coefficient modifié</Label>
            <Select value={kind} onValueChange={(v) => change(setKind)(v as ChangeKind)}>
              <SelectTrigger id="vat-change-kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {KINDS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {KIND_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {withoutPercent(kind) ? null : (
          <div className="space-y-2">
            <Label htmlFor="vat-change-percent">Nouveau coefficient (%)</Label>
            <Input
              id="vat-change-percent"
              type="number"
              inputMode="numeric"
              min="0"
              max="100"
              step="1"
              placeholder="0"
              value={percent}
              onChange={(e) => change(setPercent)(e.target.value)}
              aria-describedby="vat-change-percent-hint"
            />
          </div>
          )}
          <p id="vat-change-percent-hint" className="text-muted-foreground text-xs sm:col-span-3">
            {kind === 'taxation_change'
              ? 'Part des opérations ouvrant droit à déduction auxquelles le bien sert désormais (art. 207, III, 1, 4° ; CIBS, art. L223-32 à compter de 2027) : 0 s’il ne sert plus qu’à des opérations exonérées, 100 s’il ne sert plus qu’à des opérations taxées.'
              : kind === 'admission_change'
                ? 'Nouvelle valeur fixée par la réglementation pour ce bien (art. 207, III, 1, 3° ; CIBS, art. L223-33 à compter de 2027).'
                : 'Réaffectation du bien (CIBS, art. L223-35, 2° et 3°) : Kledg calcule la taxe résiduelle, déductible dans une nouvelle période (art. L223-39, 1°), sans préparer d’écriture.'}
          </p>
        </div>

        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        {preview ? (
          <div className="space-y-3 text-sm" data-slot="vat-change-preview">
            <p>{preview.message}</p>
            {preview.lines.length > 0 ? (
              <div className="overflow-x-auto rounded-md border">
                <Table aria-label="Écriture de régularisation de TVA">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Compte</TableHead>
                      <TableHead numeric>Débit</TableHead>
                      <TableHead numeric>Crédit</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.lines.map((line) => (
                      <TableRow key={`${line.code}-${line.debitCents}-${line.creditCents}`}>
                        <TableCell>
                          <span className="font-mono">{line.code}</span> {line.label}
                        </TableCell>
                        <TableCell numeric>{line.debitCents ? <Amount value={fromCents(line.debitCents)} /> : null}</TableCell>
                        <TableCell numeric>{line.creditCents ? <Amount value={fromCents(line.creditCents)} /> : null}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : null}
          </div>
        ) : null}

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => void run('preview')} loading={busy === 'preview'} disabled={busy !== null || !valid}>
            Calculer
          </Button>
          <Button onClick={() => void run('record')} loading={busy === 'record'} disabled={busy !== null || !preview}>
            Préparer l&apos;écriture de régularisation
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
