'use client'

import * as React from 'react'
import { toast } from 'sonner'

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/shared'
import { AccessNotice, useCompanyAccess } from '@/components/features/companies/company-access'
import { responseError } from '@/hooks/use-cursor-list'
import * as Cgi269 from '@kledg/law/Cgi_269'
import * as CibsL2146 from '@kledg/law/Cibs_l214_6'
import { date, UNIT, optional } from '@kledg/law/valeurs'
import { compteDeTaxe, Taxe } from '@kledg/law/Pcg_1214_44'
import { lawToday } from '@/lib/utils/law-format'

/** Collected VAT (PCG art. 1214-44, 44571 of the list) and the sub-account of 4457 Kledg opens for the VAT of services waiting for the payment (art. 1131-1). */
const COLLECTED = compteDeTaxe({ taxeIn: Taxe.Collectee(UNIT) })
const COLLECTED_VAT = String(optional(COLLECTED.subdivision) ?? COLLECTED.compte)
const PENDING_VAT = `${COLLECTED.compte}4`

const DUE_MOMENTS: Record<Cgi269.Moment['tag'], string> = { Encaissement: 'à l’encaissement', Debit: 'à la facturation', FaitGenerateur: 'à l’exécution de la prestation', QuinzeDuMoisSuivant: 'à la facture ou au 15 du mois suivant' }

/** When the VAT of a service is due, without and with the option for debits (CGI art. 269, 2, c; CIBS L214-6 from 2027), through @kledg/law. */
function servicesVatRule(): string {
  const dateAppreciationIn = date(lawToday())
  // LAW-IN-KLEDG: when the VAT of a service is due, CGI art. 269, 2, c until 2026, CIBS art. L214-6 from 2027
  const cibs = CibsL2146.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte'
  if (!cibs && Cgi269.texteApplicable({ dateAppreciationIn }).texte.tag === 'AucunTexte') return 'Kledg ne connaît pas la règle d’exigibilité de la TVA des prestations à cette date.'
  const dueOn = (optionDebitsIn: boolean): Cgi269.Moment['tag'] =>
    cibs
      ? CibsL2146.exigibilitePrestation({ dateAppreciationIn, optionDebitsIn }).exigibleALEmissionDeLaFacture ? 'Debit' : 'Encaissement'
      : Cgi269.exigibilite({ dateAppreciationIn, operationIn: Cgi269.Operation.PrestationDeServices(UNIT), optionDebitsIn }).moment.tag
  const option = dueOn(true) !== dueOn(false) ? ', sauf option pour les débits' : ''
  return `La TVA d’une prestation est exigible ${DUE_MOMENTS[dueOn(false)]}${option} (${cibs ? 'CIBS, art. L214-6' : 'CGI, art. 269, 2, c'}).`
}

interface VatSettings {
  servicesVatOnDebits: boolean
  isVatExempt: boolean
  franchise: boolean
  vatExemptionMention: string | null
  defaultVatExemptionMention: string
}

/**
 * The option to pay VAT on services on debits (CGI art. 269, 2, c), which
 * decides where the VAT of a sales invoice of services posts: 44571 at once,
 * or 44574 until it is paid. Edited only here, with the VAT regimes of the
 * company (Informations); the sales invoices page shows a summary
 * (VatSettingsSummary) linking to it.
 */
export function VatOnDebitsCard({ companyId }: { companyId: string }) {
  const { can, denied } = useCompanyAccess()
  const mayUpdate = can({ settings: ['update'] })
  const [settings, setSettings] = React.useState<VatSettings | null>(null)
  const [saving, setSaving] = React.useState(false)

  React.useEffect(() => {
    let cancelled = false
    fetch(`/api/companies/${companyId}/vat-settings`)
      .then((response) => (response.ok ? (response.json() as Promise<VatSettings>) : null))
      .then((data) => !cancelled && setSettings(data))
    return () => {
      cancelled = true
    }
  }, [companyId])

  const change = async (servicesVatOnDebits: boolean) => {
    setSaving(true)
    try {
      const response = await fetch(`/api/companies/${companyId}/vat-settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ servicesVatOnDebits }),
      })
      if (!response.ok) throw new Error(await responseError(response, 'L’option n’a pas été enregistrée. Réessayez.'))
      setSettings((await response.json()) as VatSettings)
      toast.success(servicesVatOnDebits ? 'TVA sur les débits enregistrée' : 'TVA sur les encaissements enregistrée')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (!settings) return null
  return (
    <Card id="tva-debits" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>TVA sur les prestations de services</CardTitle>
        <CardDescription>
          {settings.franchise
            ? 'La société relève aujourd’hui de la franchise en base de TVA (CGI art. 293 B)\u00a0: ses factures de vente sont sans TVA et la TVA de ses achats n’est pas déductible. Le régime en vigueur à la date de chaque opération fait foi (historique des régimes).'
            : settings.isVatExempt
              ? `La société est exonérée de TVA\u00a0: ses opérations exonérées sont facturées sans TVA, ses opérations taxables portent la TVA. ${servicesVatRule()}`
              : `${servicesVatRule()} Sans option, la TVA d’une facture de prestations attend au compte ${PENDING_VAT} et passe au ${COLLECTED_VAT} quand son règlement est enregistré. Les livraisons de biens restent taxées à la livraison.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ExemptionMention companyId={companyId} settings={settings} mayUpdate={mayUpdate} onSaved={setSettings} />
      </CardContent>
      {!settings.franchise ? (
        <CardContent className="space-y-3">
          {!mayUpdate ? <AccessNotice>{denied('changer cette option')}</AccessNotice> : null}
          <div className="flex items-center gap-3">
            <Switch id="vat-on-debits" checked={settings.servicesVatOnDebits} onCheckedChange={change} disabled={!mayUpdate || saving} />
            <Label htmlFor="vat-on-debits">Option pour le paiement de la TVA d’après les débits</Label>
          </div>
        </CardContent>
      ) : null}
    </Card>
  )
}

/**
 * The mention of the invoices of exempt training sales (CGI ann. II art. 242
 * nonies A, I, 12°): the default text unless the company sets its own.
 * Shown on the invoice next to its exempt lines, never on a taxed line.
 */
function ExemptionMention({ companyId, settings, mayUpdate, onSaved }: { companyId: string; settings: VatSettings; mayUpdate: boolean; onSaved: (settings: VatSettings) => void }) {
  const [text, setText] = React.useState(settings.vatExemptionMention ?? '')
  const [saving, setSaving] = React.useState(false)
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      const response = await fetch(`/api/companies/${companyId}/vat-settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vatExemptionMention: text.trim() || null }),
      })
      if (!response.ok) throw new Error(await responseError(response, 'La mention n’a pas été enregistrée. Réessayez.'))
      const saved = (await response.json()) as VatSettings
      onSaved(saved)
      setText(saved.vatExemptionMention ?? '')
      toast.success('Mention d’exonération enregistrée')
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <form onSubmit={save} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
      <Field
        label="Mention des ventes exonérées de formation"
        htmlFor="vat-exemption-mention"
        optional
        hint={`Portée sur les factures dont une ligne est exonérée (CGI, ann. II, art. 242 nonies A, I, 12°). Par défaut\u00a0: « ${settings.defaultVatExemptionMention} ».`}
      >
        <Input id="vat-exemption-mention" value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder={settings.defaultVatExemptionMention} disabled={!mayUpdate} />
      </Field>
      {mayUpdate ? (
        <Button type="submit" variant="outline" loading={saving}>
          Enregistrer la mention
        </Button>
      ) : null}
    </form>
  )
}
