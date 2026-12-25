'use client'

import * as React from 'react'
import { FileX2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Amount, Field } from '@/components/shared'
import { responseError } from '@/hooks/use-cursor-list'
import { localDateToIso } from '@/lib/utils/date'
import { WRITE_OFF_EVENTS, WRITE_OFF_EVENT_LABELS, type WriteOffEvent } from '@/lib/invoices/write-off'
import { VAT_PENDING_PREFIX } from '@/lib/liasse/vat'
import { Evenement } from '@kledg/law/Cgi_272'
import { recuperationTaxeImpaye } from '@kledg/law/Ordonnance_2025_1247_49'
import { date as lawDate, money, optional, UNIT } from '@kledg/law/valeurs'
import { perteSurCreance } from '@kledg/law/Pcg_1221_65'
import { chargeExceptionnelle } from '@kledg/law/Pcg_1221_67'

/** Answer of GET /api/invoices/[id]/write-off (lib/invoices/write-off-invoice.service.ts). */
interface Preview {
  receivableCents: number
  lossCents: number
  lossAccountCode: string
  collectedVatCents: number
  pendingVatCents: number
  mention: string
  correctionRequired: boolean
  refusal: string | null
  source: string
}

/**
 * Write-off of what is left unpaid of a sales invoice (créance
 * irrécouvrable): the day, the reason and whether the duplicate bearing the
 * mention was sent; shows what the entry will book before it is created.
 */
/** The loss accounts Kledg books (Pcg_1221_65.perteSurCreance of @kledg/law, PCG art. 1221-65): a receivable of the year, an earlier one. */
const LOSS_ACCOUNTS = [true, false]
  .map((creanceDeLExerciceIn) => optional(perteSurCreance({ caractereHabituelIn: true, creanceDeLExerciceIn }).subdivision))
  .filter((account) => account !== null)
  .join(' ou ')
/**
 * The account of a loss that is not habitual and exceptional by its nature (PCG art. 1221-67).
 * LAW-IN-KLEDG: a loss on a receivable that is not habitual leaves 654 (PCG art. 1221-65) for the account of an exceptional charge (art. 1221-67).
 */
const EXCEPTIONAL_LOSS_ACCOUNT = (() => {
  const loss = perteSurCreance({ caractereHabituelIn: false, creanceDeLExerciceIn: true })
  const account = loss.auCompte654 ? optional(loss.subdivision) : optional(chargeExceptionnelle({ exceptionnelleIn: true, distingueeALEcritureIn: true }).compte)
  return account === null ? null : String(account)
})()

/** The article that gives the collected VAT back on `day` (CGI art. 272, 1 until 2026, CIBS art. L214-14 from 2027). */
function vatRecoverySource(day: string): string {
  if (!day) return 'selon la loi du jour de la perte'
  const { code } = recuperationTaxeImpaye({ dateAppreciationIn: lawDate(day), evenementIn: Evenement.CreanceDefinitivementIrrecouvrable(UNIT), factureRectifieeIn: true, accordDesPartiesIn: false, constatDuJugeIn: false, taxeIn: money(0) })
  if (code.tag === 'AucunCode') return 'selon la loi du jour de la perte'
  return code.tag === 'CodeDesImpositionsSurLesBiensEtServices' ? 'CIBS, art. L214-14' : 'CGI, art. 272, 1'
}

export function WriteOffDialog({ invoiceId, disabled, onDone }: { invoiceId: string; disabled?: boolean; onDone: () => void }) {
  const [open, setOpen] = React.useState(false)
  const [date, setDate] = React.useState(() => localDateToIso(new Date()))
  const [event, setEvent] = React.useState<WriteOffEvent>('irrecoverable')
  const [corrected, setCorrected] = React.useState(false)
  const [exceptional, setExceptional] = React.useState(false)
  const [preview, setPreview] = React.useState<Preview | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    if (!open || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return
    let cancelled = false
    const query = new URLSearchParams({ date, event, invoiceCorrected: String(corrected), exceptional: String(exceptional) })
    fetch(`/api/invoices/${invoiceId}/write-off?${query}`)
      .then(async (response) => {
        if (!response.ok) throw new Error(await responseError(response, 'Le passage en perte ne s’est pas calculé. Réessayez.'))
        return response.json() as Promise<Preview>
      })
      .then((data) => {
        if (cancelled) return
        setPreview(data)
        setError(null)
      })
      .catch((e: Error) => {
        if (cancelled) return
        setPreview(null)
        setError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [open, invoiceId, date, event, corrected, exceptional])

  const submit = async (formEvent: React.FormEvent) => {
    formEvent.preventDefault()
    setSaving(true)
    try {
      const response = await fetch(`/api/invoices/${invoiceId}/write-off`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, event, invoiceCorrected: corrected, exceptional }),
      })
      if (!response.ok) throw new Error(await responseError(response, 'La créance n’a pas été passée en perte. Réessayez.'))
      setOpen(false)
      onDone()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" disabled={disabled}>
          <FileX2 aria-hidden />
          Passer en perte
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Passer la créance en perte</DialogTitle>
            <DialogDescription>
              Pour une créance définitivement irrécouvrable, pas pour un simple retard de paiement. Kledg crée une écriture en brouillon (journal OD)&nbsp;: la perte hors taxe au
              compte {LOSS_ACCOUNTS} et la TVA collectée récupérée ({vatRecoverySource(date)}).
            </DialogDescription>
          </DialogHeader>
          <Field label="Date du passage en perte" htmlFor="write-off-date" required hint="Le jour où la créance est devenue irrécouvrable, ou celui du jugement de liquidation.">
            <DateInput id="write-off-date" value={date} onValueChange={setDate} />
          </Field>
          <Field label="Motif" htmlFor="write-off-event" required>
            <Select value={event} onValueChange={(value) => setEvent(value as WriteOffEvent)}>
              <SelectTrigger id="write-off-event" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {WRITE_OFF_EVENTS.map((value) => (
                  <SelectItem key={value} value={value}>
                    {WRITE_OFF_EVENT_LABELS[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {EXCEPTIONAL_LOSS_ACCOUNT ? (
            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={exceptional} onCheckedChange={(checked) => setExceptional(checked === true)} />
              <span>Perte exceptionnelle, sans rapport avec l’activité courante (compte {EXCEPTIONAL_LOSS_ACCOUNT})</span>
            </label>
          ) : null}
          {preview ? (
            <div className="space-y-3" data-testid="write-off-preview">
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Créance soldée (TTC)</dt>
                <dd className="text-right">
                  <Amount value={preview.receivableCents / 100} />
                </dd>
                <dt className="text-muted-foreground">Perte hors taxe, compte {preview.lossAccountCode}</dt>
                <dd className="text-right">
                  <Amount value={preview.lossCents / 100} />
                </dd>
                {preview.collectedVatCents > 0 ? (
                  <>
                    <dt className="text-muted-foreground">TVA collectée récupérée ({preview.source})</dt>
                    <dd className="text-right">
                      <Amount value={preview.collectedVatCents / 100} />
                    </dd>
                  </>
                ) : null}
                {preview.pendingVatCents > 0 ? (
                  <>
                    <dt className="text-muted-foreground">TVA en attente d’encaissement annulée ({VAT_PENDING_PREFIX})</dt>
                    <dd className="text-right">
                      <Amount value={preview.pendingVatCents / 100} />
                    </dd>
                  </>
                ) : null}
              </dl>
              {preview.correctionRequired ? (
                <div className="space-y-2">
                  <p className="text-sm">
                    La TVA n’est récupérée qu’après rectification de la facture&nbsp;: envoyez au client un duplicata de la facture portant la mention «&nbsp;{preview.mention}&nbsp;».
                  </p>
                  <label className="flex items-start gap-2 text-sm">
                    <Checkbox checked={corrected} onCheckedChange={(checked) => setCorrected(checked === true)} />
                    <span>Le duplicata portant cette mention a été envoyé au client</span>
                  </label>
                </div>
              ) : null}
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" loading={saving} disabled={saving || !preview || preview.refusal !== null}>
              Passer en perte
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
