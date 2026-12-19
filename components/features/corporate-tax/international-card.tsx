'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Plus, Trash2 } from 'lucide-react'
import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Amount, Field } from '@/components/shared'
import { euros, sendJson } from '@/components/features/year-end/shared'
import { OVERSEAS_SCHEMES, type ForeignEntity, type InternationalFacts, type OverseasInvestment } from '@/lib/corporate-tax/international'

const SAVE_ERROR = 'Les informations internationales n’ont pas été enregistrées. Réessayez dans un instant.'

type Flag = 'holdsLargeEntity' | 'heldByLargeEntity' | 'taxGroupMember' | 'groupHasLargeEntity' | 'foreignRelatedTransactions' | 'nonCooperativeStateTransactions'

const FLAGS: { key: Flag; label: string }[] = [
  { key: 'foreignRelatedTransactions', label: 'Transactions avec des entreprises liées établies hors de France' },
  { key: 'nonCooperativeStateTransactions', label: 'Transactions avec une entreprise liée d’un État ou territoire non coopératif' },
  { key: 'holdsLargeEntity', label: 'Détient plus de la moitié d’une entité de 50 M€ de chiffre d’affaires ou d’actif brut' },
  { key: 'heldByLargeEntity', label: 'Détenue à plus de la moitié par une telle entité' },
  { key: 'taxGroupMember', label: 'Membre d’un groupe fiscal intégré' },
  { key: 'groupHasLargeEntity', label: 'Le groupe intégré comprend une telle entité' },
]

const NEW_ENTITY: ForeignEntity = { name: '', form: 'entity', closingOn: '', holdingPercent: 100, localTaxCents: 0, frenchTaxCents: 0, profitCents: 0 }

function Check({ id, checked, onChange, label, disabled }: { id: string; checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(c) => onChange(c === true)} disabled={disabled} />
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
    </div>
  )
}

/**
 * The international facts of the exercice (lib/corporate-tax/international.ts): links and transactions for the
 * transfer pricing return and documentation, the foreign entities of CGI art. 209 B and the overseas investments of
 * art. 242 sexies. What they call for shows in the checks of the page and in the deadlines.
 */
export function InternationalCard({ companyId, fiscalYearId, facts, turnoverCents, grossAssetsCents, canWrite, onSaved }: {
  companyId: string
  fiscalYearId: string
  facts: InternationalFacts
  turnoverCents: number
  grossAssetsCents: number
  canWrite: boolean
  onSaved: () => void
}) {
  const [draft, setDraft] = React.useState<InternationalFacts>(facts)
  const [entity, setEntity] = React.useState<ForeignEntity | null>(null)
  const [investment, setInvestment] = React.useState<OverseasInvestment | null>(null)
  const [saving, setSaving] = React.useState(false)
  const set = (patch: Partial<InternationalFacts>) => setDraft((d) => ({ ...d, ...patch }))

  const save = async (next: InternationalFacts) => {
    setSaving(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/corporate-tax/inputs`, 'PUT', { fiscalYearId, international: next }, SAVE_ERROR)
      toast.success('Informations enregistrées')
      setDraft(next)
      setEntity(null)
      setInvestment(null)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Opérations internationales</h2>
        </CardTitle>
        <CardDescription>
          Déclaration et documentation des prix de transfert (CGI, art. 223 quinquies B&nbsp;; LPF, art. L13 AA et L13 AB), bénéfices d’une entité étrangère sous régime fiscal privilégié (CGI, art. 209 B) et investissements outre-mer (CGI, art. 242 sexies). Rien n’est dû tant qu’aucune case ne s’applique.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <p className="text-muted-foreground text-sm">
          Chiffre d’affaires de l’exercice&nbsp;: <Amount value={euros(turnoverCents)} />&nbsp;; actif brut lu dans les comptes&nbsp;: <Amount value={euros(grossAssetsCents)} />.
        </p>
        <div className="space-y-2">
          {FLAGS.map((f) => (
            <Check key={f.key} id={`intl-${f.key}`} checked={draft[f.key] ?? false} onChange={(v) => set({ [f.key]: v })} label={f.label} disabled={!canWrite} />
          ))}
        </div>
        {draft.foreignRelatedTransactions ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Montant des transactions avec les entreprises liées" htmlFor="intl-transactions" optional hint="Pour le plafond de l’amende de l’article 1735 ter du CGI.">
              <AmountInput id="intl-transactions" value={draft.relatedTransactionsCents ?? null} onValueChange={(v) => set({ relatedTransactionsCents: v ?? undefined })} disabled={!canWrite} />
            </Field>
            <Field label="Mise en demeure de produire la documentation reçue le" htmlFor="intl-notice" optional>
              <DateInput id="intl-notice" value={draft.formalNoticeOn ?? ''} onValueChange={(v) => set({ formalNoticeOn: v || null })} disabled={!canWrite} />
            </Field>
          </div>
        ) : null}

        <div className="space-y-2">
          <h3 className="text-sm font-medium">Établissements et entités à l’étranger</h3>
          {(draft.foreignEntities ?? []).map((e, i) => (
            <div key={`${e.name}-${i}`} className="flex items-center justify-between gap-2 text-sm">
              <span>
                {e.name} ({e.form === 'branch' ? 'établissement' : `entité détenue à ${e.holdingPercent ?? 0}\u00a0%`}), exercice clos le {e.closingOn}
              </span>
              {canWrite ? (
                <Button variant="ghost" size="sm" aria-label={`Retirer ${e.name}`} onClick={() => set({ foreignEntities: (draft.foreignEntities ?? []).filter((_, j) => j !== i) })}>
                  <Trash2 aria-hidden />
                </Button>
              ) : null}
            </div>
          ))}
          {entity ? (
            <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
              <Field label="Nom" htmlFor="intl-entity-name">
                <Input id="intl-entity-name" value={entity.name} onChange={(ev) => setEntity({ ...entity, name: ev.target.value })} />
              </Field>
              <Field label="Forme" htmlFor="intl-entity-form">
                <Select value={entity.form} onValueChange={(v) => setEntity({ ...entity, form: v as ForeignEntity['form'] })}>
                  <SelectTrigger id="intl-entity-form" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="entity">Société ou entité détenue</SelectItem>
                    <SelectItem value="branch">Établissement exploité à l’étranger</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Clôture de son exercice" htmlFor="intl-entity-closing">
                <DateInput id="intl-entity-closing" value={entity.closingOn} onValueChange={(v) => setEntity({ ...entity, closingOn: v })} />
              </Field>
              {entity.form === 'entity' ? (
                <Field label="Détention (%)" htmlFor="intl-entity-holding">
                  <Input id="intl-entity-holding" inputMode="decimal" value={String(entity.holdingPercent ?? '')} onChange={(ev) => setEntity({ ...entity, holdingPercent: Number(ev.target.value.replace(',', '.')) || 0 })} />
                </Field>
              ) : null}
              <Field label="Bénéfice de l’exercice (règles françaises)" htmlFor="intl-entity-profit">
                <AmountInput id="intl-entity-profit" value={entity.profitCents} onValueChange={(v) => setEntity({ ...entity, profitCents: v ?? 0 })} allowNegative />
              </Field>
              <Field label="Impôt payé localement" htmlFor="intl-entity-local">
                <AmountInput id="intl-entity-local" value={entity.localTaxCents} onValueChange={(v) => setEntity({ ...entity, localTaxCents: v ?? 0 })} />
              </Field>
              <Field label="Impôt qui aurait été dû en France" htmlFor="intl-entity-french">
                <AmountInput id="intl-entity-french" value={entity.frenchTaxCents} onValueChange={(v) => setEntity({ ...entity, frenchTaxCents: v ?? 0 })} />
              </Field>
              <div className="space-y-2 sm:col-span-2">
                <Check id="intl-entity-eu" checked={entity.inEu ?? false} onChange={(inEu) => setEntity({ ...entity, inEu })} label="Établie dans un État de l’Union européenne" />
                <Check id="intl-entity-artificial" checked={entity.artificial ?? false} onChange={(artificial) => setEntity({ ...entity, artificial })} label="Montage artificiel destiné à contourner l’impôt français" />
                <Check id="intl-entity-activity" checked={entity.effectiveActivity ?? false} onChange={(effectiveActivity) => setEntity({ ...entity, effectiveActivity })} label="Activité industrielle ou commerciale effective, principalement dans l’État d’établissement" />
                <Check id="intl-entity-not-taxed" checked={entity.notTaxed ?? false} onChange={(notTaxed) => setEntity({ ...entity, notTaxed })} label="Non imposable localement" />
                <Check id="intl-entity-linked" checked={entity.heldByLinkedFrenchCompanies ?? false} onChange={(heldByLinkedFrenchCompanies) => setEntity({ ...entity, heldByLinkedFrenchCompanies })} label="Détenue à plus de 50 % par des entreprises françaises liées" />
              </div>
              <div className="flex gap-2 sm:col-span-2">
                <Button size="sm" disabled={!entity.name.trim() || !entity.closingOn} onClick={() => {
                    set({ foreignEntities: [...(draft.foreignEntities ?? []), entity] })
                    setEntity(null)
                  }}>
                  Ajouter
                </Button>
                <Button size="sm" variant="outline" onClick={() => setEntity(null)}>
                  Annuler
                </Button>
              </div>
            </div>
          ) : canWrite ? (
            <Button variant="outline" size="sm" onClick={() => setEntity(NEW_ENTITY)}>
              <Plus aria-hidden /> Ajouter un établissement ou une entité
            </Button>
          ) : null}
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-medium">Investissements productifs outre-mer</h3>
          {(draft.overseasInvestments ?? []).map((inv, i) => (
            <div key={`${inv.label}-${i}`} className="flex items-center justify-between gap-2 text-sm">
              <span>
                {inv.label} (art. {inv.scheme === 'other' ? 'autre' : inv.scheme}
                {inv.leased ? ', donné en location' : ''}
                {inv.creditBaseCents ? <>, base du crédit <Amount value={euros(inv.creditBaseCents)} /></> : null})
              </span>
              {canWrite ? (
                <Button variant="ghost" size="sm" aria-label={`Retirer ${inv.label}`} onClick={() => set({ overseasInvestments: (draft.overseasInvestments ?? []).filter((_, j) => j !== i) })}>
                  <Trash2 aria-hidden />
                </Button>
              ) : null}
            </div>
          ))}
          {investment ? (
            <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
              <Field label="Investissement" htmlFor="intl-inv-label">
                <Input id="intl-inv-label" value={investment.label} onChange={(ev) => setInvestment({ ...investment, label: ev.target.value })} />
              </Field>
              <Field label="Dispositif (article du CGI)" htmlFor="intl-inv-scheme">
                <Select value={investment.scheme} onValueChange={(v) => setInvestment({ ...investment, scheme: v as OverseasInvestment['scheme'] })}>
                  <SelectTrigger id="intl-inv-scheme" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {OVERSEAS_SCHEMES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s === 'other' ? 'Autre dispositif' : `Article ${s}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {investment.scheme === '244 quater W' ? (
                <>
                  <Field label="Base du crédit d’impôt (art. 244 quater W, II)" htmlFor="intl-inv-base">
                    <AmountInput id="intl-inv-base" value={investment.creditBaseCents ?? null} onValueChange={(v) => setInvestment({ ...investment, creditBaseCents: v ?? undefined })} />
                  </Field>
                  <Field label="Date de mise en service" htmlFor="intl-inv-service">
                    <DateInput id="intl-inv-service" value={investment.inServiceOn ?? ''} onValueChange={(v) => setInvestment({ ...investment, inServiceOn: v || null })} />
                  </Field>
                  <div className="sm:col-span-2">
                    <Check id="intl-inv-guyane" checked={investment.inGuyaneOrMayotte ?? false} onChange={(inGuyaneOrMayotte) => setInvestment({ ...investment, inGuyaneOrMayotte })} label="Investissement en Guyane ou à Mayotte" />
                  </div>
                </>
              ) : null}
              <div className="sm:col-span-2">
                <Check id="intl-inv-leased" checked={investment.leased ?? false} onChange={(leased) => setInvestment({ ...investment, leased })} label="Investissement réalisé pour être donné en location" />
              </div>
              <div className="flex gap-2 sm:col-span-2">
                <Button size="sm" disabled={!investment.label.trim()} onClick={() => {
                    set({ overseasInvestments: [...(draft.overseasInvestments ?? []), investment] })
                    setInvestment(null)
                  }}>
                  Ajouter
                </Button>
                <Button size="sm" variant="outline" onClick={() => setInvestment(null)}>
                  Annuler
                </Button>
              </div>
            </div>
          ) : canWrite ? (
            <Button variant="outline" size="sm" onClick={() => setInvestment({ label: '', scheme: '217 undecies' })}>
              <Plus aria-hidden /> Ajouter un investissement
            </Button>
          ) : null}
        </div>

        {canWrite ? (
          <Button onClick={() => void save(draft)} loading={saving}>
            Enregistrer les opérations internationales
          </Button>
        ) : null}
      </CardContent>
    </Card>
  )
}
