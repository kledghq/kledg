'use client'

import * as React from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Field } from '@/components/shared'
import { responseError } from '@/hooks/use-cursor-list'
import {
  generalCapDays,
  legalDefaultTerms,
  PAYMENT_SECTOR_CHOICES,
  PAYMENT_SECTOR_NAMES,
  paymentSectorOf,
  paymentTermsErrors,
  paymentTermsWarnings,
  sectorTermsWarning,
  shorterSectorCapsNotice,
  type CompanyPaymentTerms,
  type PaymentTerms,
} from '@/lib/reports/third-parties/payment-terms'

interface PaymentTermsDialogProps {
  companyId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The terms, and the sector of the company's sales when known (absent: none). */
  terms: PaymentTerms & { sector?: CompanyPaymentTerms['sector'] }
  onSaved: (terms: CompanyPaymentTerms) => void
}

/** Value of the sector select for no sector (the general rule). */
const NO_SECTOR = 'none'

/**
 * Payment terms of the company, used by the aged balance for due dates.
 * Code de commerce art. L441-10: 30 days by default, at most 60 days, or
 * 45 days end of month when agreed, as a general rule: a longer term is
 * saved with a warning (sector caps of L441-11, exports of L441-12).
 * The sector of the company's sales whose shorter term applies (L441-11,
 * II) is chosen here: the terms, and the due dates of its sales, are then
 * checked against its cap.
 */
export function PaymentTermsDialog({ companyId, open, onOpenChange, terms, onSaved }: PaymentTermsDialogProps) {
  const [days, setDays] = React.useState(String(terms.days))
  const [endOfMonth, setEndOfMonth] = React.useState(terms.endOfMonth)
  const [sector, setSector] = React.useState<string>(terms.sector ?? NO_SECTOR)
  const [submitted, setSubmitted] = React.useState(false)
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    if (open) {
      setDays(String(terms.days))
      setEndOfMonth(terms.endOfMonth)
      setSector(terms.sector ?? NO_SECTOR)
      setSubmitted(false)
    }
  }, [open, terms])

  const parsed = /^\d{1,3}$/.test(days.trim()) ? Number(days.trim()) : Number.NaN
  const errors = paymentTermsErrors({ days: parsed, endOfMonth })
  const error = submitted ? errors[0] : undefined
  const chosen = paymentSectorOf(sector)
  // The general cap first, then the cap of the sector chosen, or without one the sectors with a shorter cap (L441-11, II)
  const typed = { days: parsed, endOfMonth }
  const warning =
    errors.length === 0
      ? [paymentTermsWarnings(typed)[0], chosen ? sectorTermsWarning(chosen, typed) : shorterSectorCapsNotice(typed)].filter(Boolean).join(' ') || undefined
      : undefined

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitted(true)
    if (errors.length > 0) return
    setSaving(true)
    try {
      const response = await fetch(`/api/companies/${companyId}/payment-terms`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ days: parsed, endOfMonth, sector: chosen }),
      })
      if (!response.ok) throw new Error(await responseError(response, "Le délai n'a pas été enregistré. Réessayez."))
      onSaved((await response.json()) as CompanyPaymentTerms)
      toast.success('Délai de paiement enregistré')
      onOpenChange(false)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={save} className="space-y-5">
          <DialogHeader>
            <DialogTitle>Délai de paiement</DialogTitle>
            <DialogDescription>
              L&apos;échéance d&apos;une facture est sa date plus ce délai. Sans accord, la loi prévoit {legalDefaultTerms().days} jours&nbsp;; en règle générale, un
              délai convenu ne peut dépasser {generalCapDays().days} jours, ou {generalCapDays().endOfMonthDays} jours fin de mois (Code de commerce, art. L441-10).
            </DialogDescription>
          </DialogHeader>
          <Field label="Nombre de jours" htmlFor="payment-terms-days" error={error} hint={warning} required>
            <Input
              id="payment-terms-days"
              inputMode="numeric"
              autoComplete="off"
              value={days}
              onChange={(e) => setDays(e.target.value)}
              className="w-32"
            />
          </Field>
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-0.5">
              <Label htmlFor="payment-terms-eom">Fin de mois</Label>
              <p className="text-muted-foreground text-xs">
                L&apos;échéance tombe le dernier jour du mois atteint après ces jours (10 janvier + 45 jours&nbsp;: 28 février).
              </p>
            </div>
            <Switch id="payment-terms-eom" checked={endOfMonth} onCheckedChange={setEndOfMonth} />
          </div>
          <Field
            label="Secteur à délai réduit"
            htmlFor="payment-terms-sector"
            hint="Si vos ventes relèvent d’un de ces secteurs, la loi y fixe un délai maximal plus court (Code de commerce, art. L441-11, II) : le délai et l’échéance de vos factures de vente y sont confrontés."
          >
            <Select value={sector} onValueChange={setSector}>
              <SelectTrigger id="payment-terms-sector" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_SECTOR}>Aucun (règle générale)</SelectItem>
                {PAYMENT_SECTOR_CHOICES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {PAYMENT_SECTOR_NAMES[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Annuler
            </Button>
            <Button type="submit" loading={saving}>
              Enregistrer le délai
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
