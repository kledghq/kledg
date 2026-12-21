'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Amount, Field, formatAmount } from '@/components/shared'
import type { CurrencyClosingView } from '@/lib/year-end/load-foreign-currency.service'
import { AdjustmentBadge, euros, sendJson } from './shared'

const POSITION_LABELS = { receivable: 'Créance', debt: 'Dette', cash: 'Liquidités' } as const

/** A rate as typed, with a comma or a dot: up to nine digits and ten decimals (lib/year-end/schemas.ts). */
const RATE_PATTERN = /^\d{1,9}(?:[.,]\d{1,10})?$/

const frenchRate = (rate: string | null) => (rate ?? '').replace('.', ',')

export function EntryLink({ companyId, entry }: { companyId: string; entry: { id: string; entryNumber: string } }) {
  return (
    <Link className="text-link font-mono text-xs underline-offset-4 hover:underline" href={`/${companyId}/entries/${entry.id}`}>
      {entry.entryNumber}
    </Link>
  )
}

/**
 * One foreign currency of the closing: its receivables, debts and cash, the
 * closing rate recorded for the fiscal year (euros for one unit, PCG art.
 * 420-5 and 420-7) and what it gives, and the option of the overall
 * exchange position (PCG art. 420-6, 3°). Saving the rate books nothing:
 * the page prepares the entries from the rates recorded.
 */
export function CurrencyClosingItem({
  companyId,
  fiscalYearId,
  currency: c,
  editable,
  onSaved,
}: {
  companyId: string
  fiscalYearId: string
  currency: CurrencyClosingView
  /** The user may prepare entries and the fiscal year is open. */
  editable: boolean
  onSaved: () => void
}) {
  const [rate, setRate] = React.useState(frenchRate(c.rate))
  const [globalPosition, setGlobalPosition] = React.useState(c.globalPosition)
  const [error, setError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  // What the server holds changed (saved, or prepared with another rate): the fields follow it
  const [seen, setSeen] = React.useState({ rate: c.rate, globalPosition: c.globalPosition })
  if (seen.rate !== c.rate || seen.globalPosition !== c.globalPosition) {
    setSeen({ rate: c.rate, globalPosition: c.globalPosition })
    setRate(frenchRate(c.rate))
    setGlobalPosition(c.globalPosition)
  }

  const typed = rate.trim()
  const changed = typed !== frenchRate(c.rate) || globalPosition !== c.globalPosition
  const hasItems = c.positions.some((p) => p.kind !== 'cash')

  const save = async () => {
    if (!RATE_PATTERN.test(typed) || !/[1-9]/.test(typed)) {
      setError("Indiquez le nombre d'euros pour une unité de la devise, par exemple 0,925.")
      return
    }
    setError(null)
    setSaving(true)
    try {
      await sendJson('/api/year-end/closing-rates', 'PUT', { companyId, fiscalYearId, currency: c.currency, rate: typed, globalPosition }, "Le cours n'a pas été enregistré. Réessayez dans un instant.")
      toast.success(`Cours de clôture ${c.currency} enregistré`)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <li className="space-y-2 px-3 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{c.currency}</span>
        <AdjustmentBadge status={c.status} />
        {c.conversionEntry ? <EntryLink companyId={companyId} entry={c.conversionEntry} /> : null}
        {c.resultEntry ? <EntryLink companyId={companyId} entry={c.resultEntry} /> : null}
      </div>
      {c.positions.length > 0 ? (
        <ul className="text-muted-foreground text-sm">
          {c.positions.map((p) => (
            <li key={`${p.accountCode}-${p.auxiliaryAccountNumber ?? ''}`}>
              {POSITION_LABELS[p.kind]} {p.accountCode}
              {p.auxiliaryAccountNumber ? ` ${p.auxiliaryAccountNumber}` : ''}&nbsp;: {formatAmount(p.foreignCents / 100, { currency: false })} {c.currency}, comptabilisé pour{' '}
              <Amount value={euros(p.bookedCents)} />
            </li>
          ))}
        </ul>
      ) : c.status === 'to_post' ? (
        <p className="text-muted-foreground text-sm">
          Plus rien dans cette devise&nbsp;: la provision pour pertes de change de <Amount value={euros(c.bookedProvisionCents)} /> est à reprendre.
        </p>
      ) : null}
      {c.conversion && c.rate && c.positions.length > 0 ? (
        <p className="text-sm" data-testid={`conversion-${c.currency}`}>
          Au cours de {frenchRate(c.rate)}&nbsp;:{' '}
          {c.conversion.unrealisedLossCents === 0 && c.conversion.unrealisedGainCents === 0 && c.conversion.exchangeLossCents === 0 && c.conversion.exchangeGainCents === 0 ? (
            'aucun écart à comptabiliser.'
          ) : (
            <>
              {hasItems ? (
                <>
                  pertes latentes <Amount value={euros(c.conversion.unrealisedLossCents)} />, gains latents <Amount value={euros(c.conversion.unrealisedGainCents)} />, provision pour
                  pertes de change requise <Amount value={euros(c.conversion.requiredProvisionCents)} />
                  {c.globalPosition ? ' (position globale de change)' : ''}
                </>
              ) : null}
              {c.conversion.exchangeLossCents > 0 || c.conversion.exchangeGainCents > 0 ? (
                <>
                  {hasItems ? ', ' : ''}
                  écart sur les liquidités{' '}
                  {c.conversion.exchangeGainCents >= c.conversion.exchangeLossCents ? 'gain de ' : 'perte de '}
                  <Amount value={euros(Math.abs(c.conversion.exchangeGainCents - c.conversion.exchangeLossCents))} />
                </>
              ) : null}
              .
            </>
          )}
        </p>
      ) : null}
      {c.status === 'to_correct' ? (
        <p className="text-sm" role="status">
          Les écritures préparées ne correspondent plus au cours enregistré&nbsp;: préparez-les à nouveau. Une écriture déjà validée est à contre-passer d&apos;abord.
        </p>
      ) : null}
      {c.warnings.map((w) => (
        <p key={w} className="text-sm" role="alert">
          {w}
        </p>
      ))}
      {editable && c.positions.length > 0 ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <Field label={`Cours de clôture, euros pour 1 ${c.currency}`} htmlFor={`closing-rate-${c.currency}`} className="max-w-xs" error={error ?? undefined}>
              <Input
                id={`closing-rate-${c.currency}`}
                inputMode="decimal"
                placeholder="0,925"
                value={rate}
                onChange={(e) => {
                  setRate(e.target.value)
                  setError(null)
                }}
              />
            </Field>
            <Button type="button" variant="outline" onClick={save} loading={saving} disabled={typed === '' || !changed}>
              Enregistrer le cours {c.currency}
            </Button>
          </div>
          {hasItems ? (
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Checkbox id={`global-position-${c.currency}`} checked={globalPosition} onCheckedChange={(checked) => setGlobalPosition(checked === true)} aria-describedby={`global-position-${c.currency}-hint`} />
                <Label htmlFor={`global-position-${c.currency}`} className="text-sm font-normal">
                  Position globale de change en {c.currency}
                </Label>
              </div>
              <p id={`global-position-${c.currency}-hint`} className="text-muted-foreground text-xs">
                La provision est limitée à l&apos;excédent des pertes latentes sur les gains latents de la devise (PCG art. 420-6). À cocher seulement si ces créances et dettes ont
                des termes voisins, échoient dans le même exercice et ne sont ni couvertes ni des couvertures. Les écarts de conversion restent comptabilisés en entier.
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}
