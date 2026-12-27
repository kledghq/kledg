'use client'

/**
 * "Affecter le résultat": allocation of the previous year's result voted by
 * the shareholders (legal reserve, dividends, other reserves, report à
 * nouveau), booked in the open year. The plan comes from the server
 * (lib/accounting/result-allocation), recomputed as the amounts change.
 */

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { AmountInput } from '@/components/ui/amount-input'
import { DateInput } from '@/components/ui/date-input'
import * as Pcg_1211_12 from '@kledg/law/Pcg_1211_12'
import * as Pcg_1211_10 from '@kledg/law/Pcg_1211_10'
import * as Pcg_1214_45 from '@kledg/law/Pcg_1214_45'
import { money, UNIT } from '@kledg/law/valeurs'
import { lawToday } from '@/lib/utils/law-format'
import { legalReserveRule } from './legal-reserve-copy'

interface Plan {
  result: number
  legalReserveRequired: boolean
  legalReserve: number
  distributable: number
  dividends: number
  otherReserves: number
  statutoryReserves?: number
  fromReserves?: number
  maxDistribution?: number | null
  priorLossesCleared: number
  retainedEarnings: number
  lines: Array<{ code: string; debit: number; credit: number }>
  errors: string[]
  warnings?: string[]
}

interface Props {
  companyId: string
  fiscalYear: { id: string; year: number; startDate: string; endDate: string } | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone: () => void
}

/** Accounts of the allocation of the result (PCG art. 1211-10 to 1211-12, 1214-45), through @kledg/law. */
const resultAccount = (beneficeIn: boolean) => String(Pcg_1211_12.soldeDuResultat({ formeIn: Pcg_1211_12.FormeDeLEntite.Societe(UNIT), beneficeIn, comptes120Et129In: true, comptes110Et119In: true }).compteDuResultat)
const PROFIT_ACCOUNT = resultAccount(true)
const LOSS_ACCOUNT = resultAccount(false)
const LEGAL_RESERVE = String(Pcg_1211_10.reserve({ reserveIn: Pcg_1211_10.NatureDeReserve.ReserveLegale(UNIT) }).subdivision)
const STATUTORY_RESERVES = String(Pcg_1211_10.reserve({ reserveIn: Pcg_1211_10.NatureDeReserve.ReservesStatutairesOuContractuelles(UNIT) }).subdivision)
const OTHER_RESERVES = String(Pcg_1211_10.reserve({ reserveIn: Pcg_1211_10.NatureDeReserve.AutresReserves(UNIT) }).subdivision)
const DIVIDENDS_PAYABLE = String(Pcg_1214_45.dividendesAPayer({ origineIn: Pcg_1214_45.Origine.ResultatDeLExercice(UNIT), distributionInterditeIn: false }).compteCredite)
/** Where the remainder of a company goes (PCG art. 1211-12, Pcg_1211_12.affectation): 110 or 119. */
const remainderAccount = (remainderCents: number) =>
  String(Pcg_1211_12.affectation({ entiteIn: Pcg_1211_12.FormeDeLEntite.Societe(UNIT), reliquatIn: money(remainderCents, 'remainderCents'), comptes110Et119OuvertsIn: true }).compte)
const LOSS_CARRIED_FORWARD = remainderAccount(-1)

const euros = (amount: number) =>
  new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(amount)

export function ResultAllocationDialog({ companyId, fiscalYear, open, onOpenChange, onDone }: Props) {
  const [date, setDate] = useState('')
  const [dividends, setDividends] = useState<number | null>(0)
  const [otherReserves, setOtherReserves] = useState<number | null>(0)
  const [statutoryReserves, setStatutoryReserves] = useState<number | null>(0)
  const [fromReserves, setFromReserves] = useState<number | null>(0)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open && fiscalYear) setDate(`${fiscalYear.startDate.slice(0, 4)}-06-30`)
  }, [open, fiscalYear])

  useEffect(() => {
    if (!open || !fiscalYear) return
    const controller = new AbortController()
    const params = new URLSearchParams({
      dividends: String((dividends ?? 0) / 100),
      otherReserves: String((otherReserves ?? 0) / 100),
    })
    // Asked only when used: the two usual amounts keep their short address
    if (statutoryReserves) params.set('statutoryReserves', String(statutoryReserves / 100))
    if (fromReserves) params.set('fromReserves', String(fromReserves / 100))
    setLoading(true)
    fetch(`/api/companies/${companyId}/fiscal-years/${fiscalYear.id}/result-allocation?${params}`, {
      signal: controller.signal,
    })
      .then((r) => r.json())
      .then((data) => setPlan(data.plan ?? null))
      .catch(() => {})
      .finally(() => setLoading(false))
    return () => controller.abort()
  }, [open, fiscalYear, companyId, dividends, otherReserves, statutoryReserves, fromReserves])

  const submit = async () => {
    if (!fiscalYear) return
    setSaving(true)
    try {
      const response = await fetch(`/api/companies/${companyId}/fiscal-years/${fiscalYear.id}/result-allocation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date,
          dividends: (dividends ?? 0) / 100,
          otherReserves: (otherReserves ?? 0) / 100,
          ...(statutoryReserves ? { statutoryReserves: statutoryReserves / 100 } : {}),
          ...(fromReserves ? { fromReserves: fromReserves / 100 } : {}),
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        toast.error(data.error || "Impossible d'affecter le résultat")
        return
      }
      toast.success(`Résultat affecté\u00a0: écriture n° ${data.entryNumber}`)
      onOpenChange(false)
      onDone()
    } finally {
      setSaving(false)
    }
  }

  const reserveRule = legalReserveRule(lawToday())
  const previousYear = fiscalYear ? Number(fiscalYear.startDate.slice(0, 4)) - 1 : null
  const nothing = plan !== null && plan.result === 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Affecter le résultat {previousYear ?? ''}</DialogTitle>
          <DialogDescription>
            Enregistre la décision des associés sur le résultat de l&apos;exercice précédent&nbsp;: réserve légale
            {reserveRule
              ? ` (${reserveRule.levy} du bénéfice jusqu'à ${reserveRule.cap} du capital pour les ${reserveRule.forms}, ${reserveRule.source})`
              : " (Kledg ne connaît pas la règle de la réserve légale à cette date)"},
            dividendes (dans la limite du bénéfice distribuable, art. L. 232-11), autres réserves et report à nouveau.
            L&apos;écriture est validée au journal OD et ne peut plus être modifiée.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label htmlFor="allocation-date">Date de l&apos;assemblée</Label>
              <DateInput id="allocation-date" value={date} onValueChange={setDate} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="allocation-dividends">Dividendes</Label>
              <AmountInput id="allocation-dividends" value={dividends} onValueChange={setDividends} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="allocation-reserves">Autres réserves</Label>
              <AmountInput id="allocation-reserves" value={otherReserves} onValueChange={setOtherReserves} />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="allocation-statutory-reserves">Réserves statutaires</Label>
              <AmountInput id="allocation-statutory-reserves" value={statutoryReserves} onValueChange={setStatutoryReserves} />
              <p className="text-xs text-muted-foreground">Dotation que les statuts imposent, déduite du bénéfice distribuable (art. L. 232-11).</p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="allocation-from-reserves">Distribution prélevée sur les autres réserves</Label>
              <AmountInput id="allocation-from-reserves" value={fromReserves} onValueChange={setFromReserves} />
              <p className="text-xs text-muted-foreground">En plus des dividendes pris sur le bénéfice distribuable, qui se distribue en priorité (art. L. 232-11).</p>
            </div>
          </div>

          {plan && !nothing && (
            <div className="rounded-md bg-muted p-3 text-sm space-y-1">
              <div className="flex justify-between">
                <span>{plan.result >= 0 ? `Bénéfice à affecter (${PROFIT_ACCOUNT})` : `Perte à reporter (${LOSS_ACCOUNT})`}</span>
                <span className="font-mono">{euros(plan.result)}</span>
              </div>
              {plan.result > 0 && (
                <>
                  <div className="flex justify-between">
                    <span>Réserve légale ({LEGAL_RESERVE}){plan.legalReserveRequired ? '' : '\u00a0: non obligatoire pour cette forme'}</span>
                    <span className="font-mono">{euros(plan.legalReserve)}</span>
                  </div>
                  {(plan.statutoryReserves ?? 0) > 0 && (
                    <div className="flex justify-between">
                      <span>Réserves statutaires ({STATUTORY_RESERVES})</span>
                      <span className="font-mono">{euros(plan.statutoryReserves ?? 0)}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>Dividendes ({DIVIDENDS_PAYABLE})</span>
                    <span className="font-mono">{euros(plan.dividends)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Autres réserves ({OTHER_RESERVES})</span>
                    <span className="font-mono">{euros(plan.otherReserves)}</span>
                  </div>
                  {plan.priorLossesCleared > 0 && (
                    <div className="flex justify-between">
                      <span>Apurement du report à nouveau débiteur ({LOSS_CARRIED_FORWARD})</span>
                      <span className="font-mono">{euros(plan.priorLossesCleared)}</span>
                    </div>
                  )}
                </>
              )}
              {(plan.fromReserves ?? 0) > 0 && (
                <div className="flex justify-between">
                  <span>Distribution prélevée sur les autres réserves ({OTHER_RESERVES} vers {DIVIDENDS_PAYABLE})</span>
                  <span className="font-mono">{euros(plan.fromReserves ?? 0)}</span>
                </div>
              )}
              <div className="flex justify-between font-medium border-t pt-1">
                <span>Report à nouveau ({remainderAccount(Math.round(plan.retainedEarnings * 100))})</span>
                <span className="font-mono">{euros(plan.retainedEarnings)}</span>
              </div>
              {plan.result > 0 && (
                <p className="text-xs text-muted-foreground">Bénéfice distribuable&nbsp;: {euros(plan.distributable)}</p>
              )}
              {plan.maxDistribution != null && (
                <p className="text-xs text-muted-foreground">
                  Distribution maximale sans faire passer les capitaux propres sous le capital augmenté des réserves non distribuables (art. L. 232-11, al. 3)&nbsp;:{' '}
                  {euros(plan.maxDistribution)}
                </p>
              )}
            </div>
          )}

          {plan?.warnings && plan.warnings.length > 0 && (
            <Alert>
              <AlertDescription>{plan.warnings.join(' ')}</AlertDescription>
            </Alert>
          )}

          {plan && plan.errors.length > 0 && (
            <Alert variant={nothing ? 'default' : 'destructive'}>
              <AlertDescription>{plan.errors.join(' ')}</AlertDescription>
            </Alert>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Annuler
          </Button>
          <Button
            onClick={submit}
            disabled={
              saving || loading || !plan || plan.errors.length > 0 || !date || dividends === null || otherReserves === null || statutoryReserves === null || fromReserves === null
            }
          >
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Affecter le résultat
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
