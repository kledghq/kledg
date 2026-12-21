'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Amount, DateDisplay, Field } from '@/components/shared'
import { euros, sendJson } from '@/components/features/year-end/shared'
import type { CorporateTaxView } from '@/lib/corporate-tax/load-corporate-tax.service'
import type { NonProfessionalAssetsFacts } from '@/lib/corporate-tax/non-professional-assets'

const SAVE_ERROR = 'Les informations de la taxe n’ont pas été enregistrées. Réessayez dans un instant.'

/** "62,5" as 62.5; null when empty, NaN when not a percent. */
function parsePercent(text: string): number | null {
  const trimmed = text.trim().replace('%', '').trim()
  if (!trimmed) return null
  if (!/^\d{1,3}([.,]\d{1,2})?$/.test(trimmed)) return Number.NaN
  const value = Number(trimmed.replace(',', '.'))
  return value > 100 ? Number.NaN : value
}

/**
 * The taxe sur les actifs non professionnels (CGI art. 235 ter C) of the
 * exercice: the facts the books cannot tell, typed here, and the tax
 * `nonProfessionalAssetsTax` of @kledg/law computes on them (loader:
 * nonProfessionalAssetsTaxOf). Shown when the exercice is one the tax
 * concerns and the books meet one of its conditions, or facts were typed.
 */
export function NonProfessionalAssetsCard({ companyId, view, canWrite, onSaved }: { companyId: string; view: CorporateTaxView; canWrite: boolean; onSaved: () => void }) {
  const { facts, tax } = view.nonProfessionalAssets
  const [draft, setDraft] = React.useState<NonProfessionalAssetsFacts>(facts)
  const [share, setShare] = React.useState(facts.naturalPersonSharePercent === undefined ? '' : String(facts.naturalPersonSharePercent).replace('.', ','))
  const [saving, setSaving] = React.useState(false)
  const fy = view.fiscalYear
  if (!tax || !fy) return null
  const typed = Object.keys(facts).length > 0
  if (!typed && !tax.assetsConditionMet && !tax.passiveIncomeConditionMet) return null

  const save = async () => {
    const percent = parsePercent(share)
    if (Number.isNaN(percent)) {
      toast.error('Indiquez une part entre 0 et 100 %.')
      return
    }
    const body: NonProfessionalAssetsFacts = { ...draft }
    if (percent === null) delete body.naturalPersonSharePercent
    else body.naturalPersonSharePercent = percent
    setSaving(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/corporate-tax/inputs`, 'PUT', { fiscalYearId: fy.id, nonProfessionalAssets: body }, SAVE_ERROR)
      toast.success('Informations de la taxe enregistrées')
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const condition = (met: boolean) => (met ? 'remplie' : 'non remplie')
  // The payment deadline from nonProfessionalAssetsTaxFiling (CGI art. 235 ter C, VII, 1°), the IS balance day as a fallback display
  const deadlineDay = tax.filing?.paymentDeadline ?? view.balance?.deadline?.date ?? null

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Taxe sur les actifs non professionnels</h2>
        </CardTitle>
        <CardDescription>
          Taxe de {String(tax.ratePercent).replace('.', ',')}&nbsp;% sur les actifs non affectés à l’activité d’une société patrimoniale (CGI, art. 235 ter C). Kledg lit l’actif et les revenus passifs dans les comptes&nbsp;; la valeur vénale, la détention et la base se saisissent ici.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="space-y-1 text-sm">
          <li>
            Actifs de <Amount value={euros(tax.assetsCents)} /> {tax.assetsFrom === 'books' ? '(valeur nette comptable)' : '(valeur vénale saisie)'}&nbsp;: condition {condition(tax.assetsConditionMet)}.
          </li>
          <li>
            Part d’une personne physique et de sa famille&nbsp;: {tax.sharePercent === null ? 'non connue' : `${String(tax.sharePercent).replace('.', ',')}\u00a0%`}
            {tax.shareFrom === 'shareholders' ? ' (plus grand associé personne physique enregistré)' : ''}&nbsp;: condition {condition(tax.holdingConditionMet)}.
          </li>
          <li>
            Revenus passifs de <Amount value={euros(tax.passiveCents)} /> sur <Amount value={euros(tax.productsCents)} /> de produits d’exploitation et financiers&nbsp;: condition {condition(tax.passiveIncomeConditionMet)}.
          </li>
          <li className="font-medium">
            {!tax.due ? (
              'Taxe non due.'
            ) : tax.taxCents === null ? (
              'Taxe due\u00a0: saisissez sa base pour la calculer.'
            ) : (
              <>
                Taxe due de <Amount value={euros(tax.taxCents)} />
                {deadlineDay ? (
                  <>
                    , à payer spontanément au plus tard le <DateDisplay value={deadlineDay} format="long" />, date du solde de l’impôt sur les sociétés
                  </>
                ) : null}
                {tax.filing?.annexToResultReturn ? ', déclarée sur une annexe à la déclaration de résultat qui en détaille le calcul (CGI, art. 235 ter C, V). Aucun formulaire ni ligne du relevé de solde ne lui est consacré\u00a0: l’annexe est à rédiger.' : '.'}
              </>
            )}
          </li>
        </ul>
        {canWrite ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Valeur vénale de l’ensemble des actifs à la clôture" htmlFor="tanp-assets">
              <AmountInput id="tanp-assets" value={draft.assetsMarketValueCents ?? null} onValueChange={(v) => setDraft({ ...draft, assetsMarketValueCents: v ?? undefined })} />
            </Field>
            <Field label="Part des droits d’une personne physique et de sa famille (%)" htmlFor="tanp-share">
              <Input id="tanp-share" inputMode="decimal" value={share} onChange={(e) => setShare(e.target.value)} placeholder="ex. 100" />
            </Field>
            <Field label="Base de la taxe (valeur vénale des actifs non professionnels, nette des dettes)" htmlFor="tanp-base">
              <AmountInput id="tanp-base" value={draft.baseCents ?? null} onValueChange={(v) => setDraft({ ...draft, baseCents: v ?? undefined })} />
            </Field>
            <div className="flex items-center gap-2 sm:pt-6">
              <Checkbox id="tanp-power" checked={draft.decisionPowerInFact ?? false} onCheckedChange={(c) => setDraft({ ...draft, decisionPowerInFact: c === true })} />
              <Label htmlFor="tanp-power" className="font-normal">
                Une personne physique exerce en fait le pouvoir de décision
              </Label>
            </div>
            <div className="sm:col-span-2">
              <Button onClick={() => void save()} loading={saving}>
                Enregistrer
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
