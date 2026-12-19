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
import { Skeleton } from '@/components/ui/skeleton'
import { Amount, DateDisplay, EmptyState, Field } from '@/components/shared'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import { EQUITY_PLAN_LABELS, EQUITY_PLANS, type EquityPlan } from '@/lib/payroll/equity-gains'
import type { EquityGainView } from '@/lib/payroll/equity-gains.service'
import { LOAD_ERROR } from './payroll-format'

const api = (companyId: string) => `/api/companies/${encodeURIComponent(companyId)}/payroll/equity-gains`
const SAVE_ERROR = 'La levée n’a pas été enregistrée. Réessayez dans un instant.'

interface GainForm {
  beneficiaryName: string
  plan: EquityPlan
  grantedOn: string
  acquiredOn: string
  soldOn: string
  gainCents: number | null
  nonResident: boolean
  threeYearsInCompany: boolean
  inDsn: boolean
  accountKeptElsewhere: boolean
  optionsBase: '' | 'fair_value' | 'quarter_of_shares'
  contributionValueCents: number | null
  noDividendSinceCreation: boolean
  companySize: '' | 'sme' | 'mid_cap'
  deMinimisRespected: boolean
  gainTaxedAsSalary: boolean
}

const EMPTY: GainForm = { beneficiaryName: '', plan: 'free_shares', grantedOn: '', acquiredOn: '', soldOn: '', gainCents: null, nonResident: false, threeYearsInCompany: true, inDsn: true, accountKeptElsewhere: false, optionsBase: '', contributionValueCents: null, noDividendSinceCreation: false, companySize: '', deMinimisRespected: false, gainTaxedAsSalary: false }

function Flag({ id, checked, onChange, label }: { id: string; checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(c) => onChange(c === true)} />
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
    </div>
  )
}

/**
 * Stock options, free shares and BSPCE (lib/payroll/equity-gains.ts): each exercise or final acquisition, with the
 * individual statement due by 1 March and, for a beneficiary domiciled abroad who sold the shares, the withholding
 * of CGI art. 182 A ter. Shown on the Salariés page.
 */
export function EquityGainsCard({ companyId, canWrite }: { companyId: string; canWrite: boolean }) {
  const { data, error, reload } = useJson<{ gains: EquityGainView[] }>(api(companyId), LOAD_ERROR)
  const [form, setForm] = React.useState<GainForm | null>(null)
  const [saving, setSaving] = React.useState(false)
  const set = (patch: Partial<GainForm>) => setForm((f) => (f ? { ...f, ...patch } : f))

  const save = async () => {
    if (!form) return
    setSaving(true)
    try {
      await sendJson(
        api(companyId),
        'POST',
        {
          ...form,
          grantedOn: form.plan === 'bspce' ? null : form.grantedOn || null,
          soldOn: form.soldOn || null,
          gainCents: form.gainCents,
          optionsBase: form.plan === 'stock_options' ? form.optionsBase || null : null,
          contributionValueCents: form.plan === 'bspce' ? null : form.contributionValueCents,
          companySize: form.companySize || null,
        },
        SAVE_ERROR,
      )
      toast.success('Levée enregistrée.')
      setForm(null)
      reload()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : SAVE_ERROR)
    } finally {
      setSaving(false)
    }
  }

  const remove = async (id: string) => {
    try {
      await sendJson(`${api(companyId)}?equityGainId=${encodeURIComponent(id)}`, 'DELETE', undefined, 'La levée n’a pas été supprimée.')
      reload()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'La levée n’a pas été supprimée.')
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Stock-options, actions gratuites et BSPCE</h2>
        </CardTitle>
        <CardDescription>
          Chaque levée d’options ou de BSPCE et chaque acquisition définitive d’actions gratuites appelle un état individuel à remettre au bénéficiaire avant le 1er mars de l’année suivante (CGI, ann. III, art. 38 septdecies et 41 V bis). Si le bénéficiaire n’est pas domicilié fiscalement en France, la cession des titres appelle une retenue à la source sur le gain (CGI, art. 182 A ter). Kledg calcule les dates et les montants et les inscrit dans les échéances&nbsp;; il n’envoie rien.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? <p className="text-destructive text-sm">{error}</p> : null}
        {!data && !error ? <Skeleton className="h-16 w-full" /> : null}
        {data && data.gains.length === 0 && !form ? <EmptyState title="Aucune levée ni acquisition enregistrée" description="Rien n’est dû tant que la société n’a pas attribué d’options, d’actions gratuites ou de BSPCE." /> : null}
        {data?.gains.map((g) => (
          <div key={g.id} className="space-y-1 rounded-md border p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">
                {g.beneficiaryName}, {EQUITY_PLAN_LABELS[g.plan]}, levée ou acquisition le <DateDisplay value={g.acquiredOn} />
                {g.soldOn ? (
                  <>
                    , cédées le <DateDisplay value={g.soldOn} />
                  </>
                ) : null}
                {g.gainCents !== null ? (
                  <>
                    , gain de <Amount value={euros(g.gainCents)} />
                  </>
                ) : null}
              </p>
              {canWrite ? (
                <Button variant="ghost" size="sm" onClick={() => remove(g.id)} aria-label={`Supprimer la levée de ${g.beneficiaryName}`}>
                  <Trash2 aria-hidden />
                </Button>
              ) : null}
            </div>
            <ul className="text-muted-foreground list-disc space-y-1 pl-5">
              {g.summary.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        ))}
        {form ? (
          <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
            <Field label="Bénéficiaire" htmlFor="eq-name">
              <Input id="eq-name" value={form.beneficiaryName} onChange={(e) => set({ beneficiaryName: e.target.value })} />
            </Field>
            <Field label="Dispositif" htmlFor="eq-plan">
              <Select value={form.plan} onValueChange={(v) => set({ plan: v as EquityPlan })}>
                <SelectTrigger id="eq-plan" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EQUITY_PLANS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {EQUITY_PLAN_LABELS[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {form.plan !== 'bspce' ? (
              <Field label="Date d’attribution" htmlFor="eq-granted">
                <DateInput id="eq-granted" value={form.grantedOn} onValueChange={(v) => set({ grantedOn: v })} />
              </Field>
            ) : null}
            <Field label={form.plan === 'free_shares' ? 'Date d’acquisition définitive' : 'Date de levée'} htmlFor="eq-acquired">
              <DateInput id="eq-acquired" value={form.acquiredOn} onValueChange={(v) => set({ acquiredOn: v })} />
            </Field>
            <Field label="Date de cession des titres" htmlFor="eq-sold" optional>
              <DateInput id="eq-sold" value={form.soldOn} onValueChange={(v) => set({ soldOn: v })} />
            </Field>
            <Field label="Gain" htmlFor="eq-gain" optional hint="Gain de levée ou d’acquisition imposable, ou gain de cession des BSPCE.">
              <AmountInput id="eq-gain" value={form.gainCents} onValueChange={(v) => set({ gainCents: v ?? null })} />
            </Field>
            {form.plan === 'stock_options' ? (
              <Field label="Base de la contribution patronale" htmlFor="eq-options-base" hint="Choix de l’employeur, irrévocable pour le plan (CSS, art. L137-13).">
                <Select value={form.optionsBase || 'none'} onValueChange={(v) => set({ optionsBase: v === 'none' ? '' : (v as GainForm['optionsBase']) })}>
                  <SelectTrigger id="eq-options-base" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Non indiquée</SelectItem>
                    <SelectItem value="fair_value">Juste valeur des options (normes IFRS)</SelectItem>
                    <SelectItem value="quarter_of_shares">Quart de la valeur des actions sous option</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            {form.plan !== 'bspce' ? (
              <Field label={form.plan === 'free_shares' ? 'Valeur des actions à l’acquisition définitive' : 'Valeur retenue à l’attribution'} htmlFor="eq-contribution-value" optional hint="Base de la contribution patronale (CSS, art. L137-13).">
                <AmountInput id="eq-contribution-value" value={form.contributionValueCents} onValueChange={(v) => set({ contributionValueCents: v ?? null })} />
              </Field>
            ) : null}
            {form.plan === 'free_shares' ? (
              <Field label="Taille de la société" htmlFor="eq-company-size" optional hint="Pour l’exonération des PME qui n’ont jamais distribué de dividendes (CSS, art. L137-13, II bis).">
                <Select value={form.companySize || 'none'} onValueChange={(v) => set({ companySize: v === 'none' ? '' : (v as GainForm['companySize']) })}>
                  <SelectTrigger id="eq-company-size" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Autre</SelectItem>
                    <SelectItem value="sme">PME</SelectItem>
                    <SelectItem value="mid_cap">Entreprise de taille intermédiaire</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            <div className="space-y-2 sm:col-span-2">
              {form.plan === 'free_shares' ? (
                <>
                  <Flag id="eq-no-dividend" checked={form.noDividendSinceCreation} onChange={(noDividendSinceCreation) => set({ noDividendSinceCreation })} label="Aucun dividende distribué depuis la création de la société" />
                  <Flag id="eq-de-minimis" checked={form.deMinimisRespected} onChange={(deMinimisRespected) => set({ deMinimisRespected })} label="Plafond des aides de minimis respecté" />
                </>
              ) : null}
              {form.plan !== 'bspce' ? <Flag id="eq-taxed-salary" checked={form.gainTaxedAsSalary} onChange={(gainTaxedAsSalary) => set({ gainTaxedAsSalary })} label="Gain imposé comme un salaire (contribution salariale de 10 %, CSS, art. L137-14)" /> : null}
              <Flag id="eq-non-resident" checked={form.nonResident} onChange={(nonResident) => set({ nonResident })} label="Bénéficiaire domicilié fiscalement hors de France à la cession" />
              {form.plan === 'bspce' ? <Flag id="eq-three-years" checked={form.threeYearsInCompany} onChange={(threeYearsInCompany) => set({ threeYearsInCompany })} label="Trois ans au moins d’activité dans la société à la cession" /> : null}
              <Flag id="eq-dsn" checked={form.inDsn} onChange={(inDsn) => set({ inDsn })} label="Gain déclaré dans la DSN (pas de duplicata au service des impôts)" />
              <Flag id="eq-account" checked={form.accountKeptElsewhere} onChange={(accountKeptElsewhere) => set({ accountKeptElsewhere })} label="Titres inscrits sur un compte tenu par un autre établissement" />
            </div>
            <div className="flex gap-2 sm:col-span-2">
              <Button onClick={save} disabled={saving}>
                Enregistrer
              </Button>
              <Button variant="outline" onClick={() => setForm(null)} disabled={saving}>
                Annuler
              </Button>
            </div>
          </div>
        ) : canWrite ? (
          <Button variant="outline" size="sm" onClick={() => setForm(EMPTY)}>
            <Plus aria-hidden /> Ajouter une levée ou une acquisition
          </Button>
        ) : null}
      </CardContent>
    </Card>
  )
}
