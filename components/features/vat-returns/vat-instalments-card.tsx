'use client'

/**
 * The VAT instalments of the réel simplifié of a year (lib/vat-returns/instalments.service.ts):
 * line 57 of the previous CA12 when Kledg does not hold it, the credit of line 52 set against
 * the instalments, a reduced instalment and the VAT estimated for the year (line 04, suspension), with the 3514 of each and the warnings of a
 * reduction. The deadline calendar takes them. Figures only: the user files the 3514.
 */

import * as React from 'react'
import { toast } from 'sonner'

import { Alert, AlertDescription } from '@/components/ui/alert'
import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Field } from '@/components/shared'
import { sendJson, useJson } from '@/components/features/year-end/shared'
import type { VatInstalmentsView } from '@/lib/vat-returns/instalments.service'
import { Instalment3514List } from './vat-return-annexes'

function InstalmentsForm({ companyId, view, canWrite, onSaved }: { companyId: string; view: VatInstalmentsView; canWrite: boolean; onSaved: () => void }) {
  const [previousVat, setPreviousVat] = React.useState<number | null>(view.entered.previousVatCents)
  const [credit, setCredit] = React.useState<number | null>(view.entered.creditCents)
  const [july, setJuly] = React.useState<number | null>(view.entered.julyCents)
  const [december, setDecember] = React.useState<number | null>(view.entered.decemberCents)
  const [estimate, setEstimate] = React.useState<number | null>(view.entered.estimatedYearVatCents)
  const [saving, setSaving] = React.useState(false)
  const previousYear = view.year - 1

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      await sendJson(
        `/api/companies/${encodeURIComponent(companyId)}/vat-returns/instalments`,
        'PUT',
        { year: view.year, previousVatCents: previousVat, creditCents: credit, julyCents: july, decemberCents: december, estimatedYearVatCents: estimate },
        'Les acomptes n’ont pas été enregistrés. Réessayez dans un instant.',
      )
      toast.success('Acomptes enregistrés')
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (!canWrite) return null
  return (
    <form onSubmit={save} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={`TVA de ${previousYear}, ligne 57 de la CA12`}
          htmlFor="vat-instalments-previous"
          hint={
            view.filedPreviousVatEuros !== null
              ? `La CA12 ${previousYear} enregistrée dans Kledg donne ${view.filedPreviousVatEuros} € : ne saisissez un montant que s’il diffère de la déclaration déposée.`
              : `Kledg n’a pas la CA12 ${previousYear} déposée : saisissez sa ligne 57 une fois, elle décide des acomptes de ${view.year}.`
          }
        >
          <AmountInput id="vat-instalments-previous" value={previousVat} onValueChange={setPreviousVat} />
        </Field>
        <Field label="Crédit imputé sur les acomptes, ligne 52" htmlFor="vat-instalments-credit" hint={`Crédit de la CA12 ${previousYear} imputé sur les acomptes (imprimé 3516) : la ligne 02 du premier avis 3514 le reprend.`}>
          <AmountInput id="vat-instalments-credit" value={credit} onValueChange={setCredit} />
        </Field>
        <Field label="Acompte de juillet réduit" htmlFor="vat-instalments-july" hint="Vide : l’acompte dû. Une réduction se justifie par une déclaration datée et signée (CGI, art. 287, 3).">
          <AmountInput id="vat-instalments-july" value={july} onValueChange={setJuly} />
        </Field>
        <Field label="Acompte de décembre réduit" htmlFor="vat-instalments-december" hint="Vide : l’acompte dû. Saisissez 0 pour une suspension.">
          <AmountInput id="vat-instalments-december" value={december} onValueChange={setDecember} />
        </Field>
        <Field
          label={`TVA estimée de ${view.year}`}
          htmlFor="vat-instalments-estimate"
          hint="Vide : pas de suspension. Votre estimation de la TVA de l’année : la ligne 04 de chaque avis la compare aux acomptes déjà versés (notice 3514, point D)."
        >
          <AmountInput id="vat-instalments-estimate" value={estimate} onValueChange={setEstimate} />
        </Field>
      </div>
      <Button type="submit" loading={saving}>
        Enregistrer les acomptes
      </Button>
    </form>
  )
}

export function VatInstalmentsCard({ companyId, year, canWrite, onSaved }: { companyId: string; year: number; canWrite: boolean; onSaved: () => void }) {
  const { data, error, loading, reload } = useJson<VatInstalmentsView>(`/api/companies/${encodeURIComponent(companyId)}/vat-returns/instalments?year=${year}`, 'Les acomptes n’ont pas pu être chargés.')
  if (loading && !data) return <Skeleton className="h-40 w-full" />
  if (error || !data || !data.provided) return null
  const status =
    data.previousVatEuros === null
      ? `Kledg ne connaît pas la TVA de ${year - 1} (ligne 57 de la CA12) : les échéances d’acompte restent sous condition.`
      : data.exempt
        ? `Aucun acompte en ${year} : la TVA de ${year - 1} (${data.previousVatEuros} €) est inférieure à ${data.thresholdEuros} €.`
        : `Acomptes de ${year} calculés sur ${data.previousVatEuros} €, ligne 57 de la CA12 ${year - 1} ${data.source === 'entered' ? 'saisie' : 'enregistrée dans Kledg'}.`
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Acomptes de TVA {year}</h2>
        </CardTitle>
        <CardDescription>{status}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {data.warnings.map((warning) => (
          <Alert key={warning} role="note">
            <AlertDescription>{warning}</AlertDescription>
          </Alert>
        ))}
        <Instalment3514List notices={data.notices} />
        <InstalmentsForm
          key={JSON.stringify(data.entered)}
          companyId={companyId}
          view={data}
          canWrite={canWrite}
          onSaved={() => {
            reload()
            onSaved()
          }}
        />
      </CardContent>
    </Card>
  )
}
