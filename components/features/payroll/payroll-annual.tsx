'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Plus, Trash2 } from 'lucide-react'

import { AmountInput } from '@/components/ui/amount-input'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Amount, DateDisplay, Field } from '@/components/shared'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import type { AnnualPayrollView } from '@/lib/payroll/annual/annual.service'
import type { PayrollAnnualFacts } from '@/lib/payroll/annual/facts'
import type { AnnualObligation } from '@/lib/payroll/annual/obligations'
import type { EmployerHeadcount } from '@/lib/payroll/headcount'
import { LOAD_ERROR } from './payroll-format'

const api = (companyId: string) => `/api/companies/${encodeURIComponent(companyId)}/payroll/annual`
const SAVE_ERROR = 'Les données de l’année n’ont pas été enregistrées. Réessayez dans un instant.'
const SOURCE_LABEL = { payroll: 'paie', settings: 'réglages', none: 'avant la création' } as const
const headcountText = (n: number) => String(n).replace('.', ',')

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

function NumberField({ id, label, value, onChange, hint }: { id: string; label: string; value: number; onChange: (v: number) => void; hint?: string }) {
  return (
    <Field label={label} htmlFor={id} hint={hint}>
      <Input id={id} inputMode="decimal" value={String(value).replace('.', ',')} onChange={(e) => onChange(Number(e.target.value.replace(',', '.')) || 0)} />
    </Field>
  )
}

/** One obligation that applies or that Kledg cannot decide: why, what is due, by when. */
function ObligationBlock({ o }: { o: AnnualObligation }) {
  return (
    <div className="space-y-1 rounded-md border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">{o.title}</h3>
        <Badge variant={o.applies ? 'info' : 'muted'}>{o.applies ? 'Due' : 'À vérifier'}</Badge>
        {o.amountCents ? <Amount value={euros(o.amountCents)} /> : null}
      </div>
      <p className="text-muted-foreground">{o.reason}</p>
      {o.lines.length ? (
        <ul className="list-disc space-y-1 pl-5">
          {o.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      {o.deadlines.length ? (
        <ul className="space-y-1">
          {o.deadlines.map((d) => (
            <li key={`${d.date}${d.label}`}>
              <DateDisplay value={d.date} /> : {d.label}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

type ListKey = 'apprenticeContracts' | 'foreignWorkers' | 'riskExposures'

/** The facts of the year the payroll does not hold, entered by the company. */
function FactsForm({ initial, saving, onSave, onCancel }: { initial: PayrollAnnualFacts; saving: boolean; onSave: (f: PayrollAnnualFacts) => void; onCancel: () => void }) {
  const [f, setF] = React.useState(initial)
  const set = (patch: Partial<PayrollAnnualFacts>) => setF((v) => ({ ...v, ...patch }))
  const setItem = <K extends ListKey>(key: K, i: number, patch: Partial<PayrollAnnualFacts[K][number]>) => setF((v) => ({ ...v, [key]: v[key].map((item, j) => (j === i ? { ...item, ...patch } : item)) }))
  const remove = (key: ListKey, i: number) => setF((v) => ({ ...v, [key]: v[key].filter((_, j) => j !== i) }))

  return (
    <div className="space-y-4 rounded-md border p-3">
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">Travailleurs handicapés (OETH)</legend>
        <NumberField id="an-boeth" label="Bénéficiaires de moins de 50 ans" value={f.disabledBeneficiaries} onChange={(disabledBeneficiaries) => set({ disabledBeneficiaries })} hint="Effectif moyen annuel des bénéficiaires de l’obligation d’emploi." />
        <NumberField id="an-boeth-50" label="Bénéficiaires de 50 ans et plus" value={f.disabledBeneficiaries50AndOver} onChange={(disabledBeneficiaries50AndOver) => set({ disabledBeneficiaries50AndOver })} />
        <Field label="Contrats avec le secteur protégé, nets des coûts" htmlFor="an-sheltered">
          <AmountInput id="an-sheltered" value={f.shelteredContractsNetCents} onValueChange={(v) => set({ shelteredContractsNetCents: v ?? 0 })} />
        </Field>
        <Field label="Dépenses déductibles" htmlFor="an-expenses">
          <AmountInput id="an-expenses" value={f.disabledExpensesCents} onValueChange={(v) => set({ disabledExpensesCents: v ?? 0 })} />
        </Field>
        <NumberField id="an-aptitude" label="Effectif des emplois exigeant des conditions d’aptitude particulières" value={f.aptitudeJobsHeadcount} onChange={(aptitudeJobsHeadcount) => set({ aptitudeJobsHeadcount })} />
        <div className="sm:col-span-2">
          <Flag id="an-no-action" checked={f.noDisabledActionThreeYears} onChange={(noDisabledActionThreeYears) => set({ noDisabledActionThreeYears })} label="Depuis plus de trois ans, aucun bénéficiaire employé ni accord" />
        </div>
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">Alternance, logement et partage de la valeur</legend>
        <NumberField id="an-alternants" label="Alternants de l’année" value={f.workStudyHeadcount} onChange={(workStudyHeadcount) => set({ workStudyHeadcount })} />
        <NumberField id="an-alternants-prev" label="Alternants de l’année précédente" value={f.previousWorkStudyHeadcount} onChange={(previousWorkStudyHeadcount) => set({ previousWorkStudyHeadcount })} />
        <Field label="PEEC investie sur les rémunérations de l’année" htmlFor="an-peec">
          <AmountInput id="an-peec" value={f.constructionInvestedCents} onValueChange={(v) => set({ constructionInvestedCents: v ?? 0 })} />
        </Field>
        <Field label="Excédent de PEEC des années antérieures" htmlFor="an-peec-surplus">
          <AmountInput id="an-peec-surplus" value={f.constructionCarriedSurplusCents} onValueChange={(v) => set({ constructionCarriedSurplusCents: v ?? 0 })} />
        </Field>
        <div className="space-y-2 sm:col-span-2">
          <Flag id="an-scheme" checked={f.valueSharingSchemeInPlace} onChange={(valueSharingSchemeInPlace) => set({ valueSharingSchemeInPlace })} label="Un dispositif de partage de la valeur s’applique déjà (participation, intéressement, abondement, prime)" />
          <Flag id="an-btp" checked={f.constructionActivity} onChange={(constructionActivity) => set({ constructionActivity })} label="Activité du bâtiment et des travaux publics" />
          {f.constructionActivity ? (
            <>
              <Flag id="an-other-agreement" checked={f.mainActivityOtherAgreement} onChange={(mainActivityOtherAgreement) => set({ mainActivityOtherAgreement })} label="Activité principale relevant d’une autre convention collective nationale" />
              <Flag id="an-d3141" checked={f.d3141_15Agreement} onChange={(d3141_15Agreement) => set({ d3141_15Agreement })} label="Accord de l’article D3141-15 du code du travail" />
            </>
          ) : null}
        </div>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Contrats d’apprentissage</legend>
        {f.apprenticeContracts.map((c, i) => (
          <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <Field label="Apprenti" htmlFor={`an-app-${i}`}>
              <Input id={`an-app-${i}`} value={c.employeeName} onChange={(e) => setItem('apprenticeContracts', i, { employeeName: e.target.value })} />
            </Field>
            <Field label="Début du contrat" htmlFor={`an-app-start-${i}`}>
              <DateInput id={`an-app-start-${i}`} value={c.startDate} onValueChange={(startDate) => setItem('apprenticeContracts', i, { startDate })} />
            </Field>
            <Button variant="ghost" size="sm" onClick={() => remove('apprenticeContracts', i)} aria-label={`Retirer le contrat de ${c.employeeName || 'l’apprenti'}`}>
              <Trash2 aria-hidden />
            </Button>
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={() => set({ apprenticeContracts: [...f.apprenticeContracts, { employeeName: '', startDate: '' }] })}>
          <Plus aria-hidden /> Ajouter un contrat d’apprentissage
        </Button>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Travailleurs étrangers embauchés</legend>
        {f.foreignWorkers.map((w, i) => (
          <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto_1fr_auto]">
            <Field label="Salarié" htmlFor={`an-fw-${i}`}>
              <Input id={`an-fw-${i}`} value={w.employeeName} onChange={(e) => setItem('foreignWorkers', i, { employeeName: e.target.value })} />
            </Field>
            <Field label="Premier jour de travail en France" htmlFor={`an-fw-day-${i}`}>
              <DateInput id={`an-fw-day-${i}`} value={w.firstWorkDay} onValueChange={(firstWorkDay) => setItem('foreignWorkers', i, { firstWorkDay })} />
            </Field>
            <NumberField id={`an-fw-months-${i}`} label="Durée du contrat (mois)" value={w.contractMonths} onChange={(contractMonths) => setItem('foreignWorkers', i, { contractMonths: Math.round(contractMonths) })} />
            <Field label="Salaire brut mensuel" htmlFor={`an-fw-gross-${i}`}>
              <AmountInput id={`an-fw-gross-${i}`} value={w.monthlyGrossCents} onValueChange={(v) => setItem('foreignWorkers', i, { monthlyGrossCents: v ?? 0 })} />
            </Field>
            <Button variant="ghost" size="sm" onClick={() => remove('foreignWorkers', i)} aria-label={`Retirer ${w.employeeName || 'le salarié'}`}>
              <Trash2 aria-hidden />
            </Button>
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={() => set({ foreignWorkers: [...f.foreignWorkers, { employeeName: '', firstWorkDay: '', taxableEventOn: null, contractMonths: 12, monthlyGrossCents: 0, seasonal: false, youngProfessional: false, languageAssistant: false, exempt: false }] })}>
          <Plus aria-hidden /> Ajouter un travailleur étranger
        </Button>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Expositions aux facteurs de risques (C2P)</legend>
        {f.riskExposures.map((e, i) => (
          <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_1fr_1fr_1fr_auto_auto]">
            <Field label="Salarié" htmlFor={`an-c2p-${i}`}>
              <Input id={`an-c2p-${i}`} value={e.employeeName} onChange={(ev) => setItem('riskExposures', i, { employeeName: ev.target.value })} />
            </Field>
            <NumberField id={`an-c2p-night-${i}`} label="Nuits de travail de nuit" value={e.nightWorkNights ?? 0} onChange={(v) => setItem('riskExposures', i, { nightWorkNights: Math.round(v) })} />
            <NumberField id={`an-c2p-shift-${i}`} label="Nuits en équipes alternantes" value={e.alternatingShiftNights ?? 0} onChange={(v) => setItem('riskExposures', i, { alternatingShiftNights: Math.round(v) })} />
            <NumberField id={`an-c2p-rep-${i}`} label="Heures de travail répétitif" value={e.repetitiveWorkHours ?? 0} onChange={(v) => setItem('riskExposures', i, { repetitiveWorkHours: Math.round(v) })} />
            <Field label="Fin du contrat dans l’année" htmlFor={`an-c2p-end-${i}`}>
              <DateInput id={`an-c2p-end-${i}`} value={e.contractEnd ?? ''} onValueChange={(contractEnd) => setItem('riskExposures', i, { contractEnd: contractEnd || null })} />
            </Field>
            <div className="flex items-center gap-2 pb-2">
              <Checkbox id={`an-c2p-short-${i}`} checked={e.shortContract ?? false} onCheckedChange={(c) => setItem('riskExposures', i, { shortContract: c === true })} />
              <Label htmlFor={`an-c2p-short-${i}`} className="font-normal">
                Moins d’un mois
              </Label>
            </div>
            <Button variant="ghost" size="sm" onClick={() => remove('riskExposures', i)} aria-label={`Retirer l’exposition de ${e.employeeName || 'ce salarié'}`}>
              <Trash2 aria-hidden />
            </Button>
          </div>
        ))}
        <Button variant="outline" size="sm" onClick={() => set({ riskExposures: [...f.riskExposures, { employeeName: '' }] })}>
          <Plus aria-hidden /> Ajouter une exposition
        </Button>
      </fieldset>
      <div className="flex gap-2">
        <Button onClick={() => onSave(f)} disabled={saving}>
          Enregistrer
        </Button>
        <Button variant="outline" onClick={onCancel} disabled={saving}>
          Annuler
        </Button>
      </div>
    </div>
  )
}

const crossing = (t: EmployerHeadcount['thresholds'][number]) =>
  t.applies === true ? 'Seuil franchi, s’applique' : t.reachedThisYear === false ? 'Sous le seuil' : t.reachedThisYear === null ? 'Effectif inconnu' : t.applies === null ? 'Atteint, années précédentes inconnues' : 'Atteint, pas depuis cinq ans'

/**
 * The headcount of the pay of the year under CSS art. L130-1 (the average of the months of the year before, R130-1,
 * computed from the contracts) and each threshold of @kledg/law in force (headcountThresholds, employerThresholds of lib/payroll/headcount.ts),
 * with the five consecutive years of L130-1, II.
 */
export function HeadcountThresholds({ employer }: { employer: EmployerHeadcount }) {
  const from = employer.from === 'settings' ? ' (réglages de la paie)' : employer.from === 'payroll' ? ' (contrats de la paie)' : ''
  return (
    <div className="space-y-2 text-sm">
      <h3 className="font-medium">Effectif salarié annuel {employer.year} et seuils</h3>
      <p>
        {employer.headcount === null
          ? `Effectif ${employer.year} inconnu : des salaires ${employer.year - 1} sont comptabilisés sans contrat dans la paie de Kledg, ou l’année n’est pas saisie dans les réglages.`
          : `Effectif ${employer.year} : ${headcountText(employer.headcount)}, moyenne des mois de ${employer.year - 1}${from} (CSS, art. L130-1, I et R130-1).`}{' '}
        {employer.previousFiveYears === null
          ? 'Les effectifs des cinq années précédentes ne sont pas tous connus : un seuil atteint ne compte qu’après cinq années civiles consécutives (CSS, art. L130-1, II).'
          : employer.previousFiveYears.length
            ? `Cinq années précédentes : ${employer.previousFiveYears.map(headcountText).join(' ; ')}.`
            : 'Aucune année précédente : l’employeur n’existait pas.'}
      </p>
      {employer.covered ? (
        <ul className="list-disc space-y-1 pl-5">
          {employer.thresholds.map((t) => (
            <li key={t.measure}>
              {t.label}, seuil de {t.threshold}&nbsp;salariés{t.fiveYearRule ? ' (règle des cinq ans)' : ''}&nbsp;: <Badge variant={t.applies ? 'info' : 'muted'}>{crossing(t)}</Badge>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">Kledg ne connaît pas les seuils d’effectif en vigueur fin {employer.year}.</p>
      )}
    </div>
  )
}

/**
 * Obligations liées à l'effectif (lib/payroll/annual, from @kledg/law): for the year chosen, the average headcounts,
 * each yearly or headcount-threshold obligation that applies with why, its amount and its deadlines, those Kledg
 * cannot decide, and one line for those whose condition is not met. Shown on the Paie du mois page.
 */
export function AnnualObligationsCard({ companyId, canWrite }: { companyId: string; canWrite: boolean }) {
  const [year, setYear] = React.useState<number | null>(null)
  const { data, error, reload } = useJson<AnnualPayrollView>(`${api(companyId)}${year ? `?year=${year}` : ''}`, LOAD_ERROR)
  const [editing, setEditing] = React.useState(false)
  const [saving, setSaving] = React.useState(false)

  const save = async (facts: PayrollAnnualFacts) => {
    if (!data) return
    setSaving(true)
    try {
      await sendJson(api(companyId), 'PUT', { year: data.year, facts }, SAVE_ERROR)
      toast.success('Données de l’année enregistrées.')
      setEditing(false)
      reload()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : SAVE_ERROR)
    } finally {
      setSaving(false)
    }
  }

  const due = data?.obligations.filter((o) => o.applies !== false) ?? []
  const notDue = data?.obligations.filter((o) => o.applies === false) ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Obligations liées à l’effectif</h2>
        </CardTitle>
        <CardDescription>
          Les obligations de l’année qui dépendent de l’effectif moyen (CSS, art. L130-1) ou de faits que la paie ne tient pas&nbsp;: emploi des travailleurs handicapés, participation, partage de la valeur, effort de construction, contribution supplémentaire à l’apprentissage, taxe sur les travailleurs étrangers, compte professionnel de prévention, caisse de congés du BTP, contrats d’apprentissage. Kledg les calcule avec @kledg/law et inscrit les dates dans les échéances&nbsp;; il ne dépose ni ne paie rien.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? <p className="text-destructive text-sm">{error}</p> : null}
        {!data && !error ? <Skeleton className="h-24 w-full" /> : null}
        {data ? (
          <>
            <div className="flex flex-wrap items-end gap-4">
              <Field label="Année" htmlFor="annual-year">
                <Select value={String(data.year)} onValueChange={(v) => setYear(Number(v))}>
                  <SelectTrigger id="annual-year" className="w-32">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {data.years.map((y) => (
                      <SelectItem key={y} value={String(y)}>
                        {y}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <p className="text-muted-foreground text-sm">
                Effectif moyen&nbsp;:{' '}
                {data.headcounts
                  .slice(0, 3)
                  .map((h) => `${h.year} : ${h.value === null ? 'inconnu' : `${headcountText(h.value)} (${SOURCE_LABEL[h.from ?? 'payroll']})`}`)
                  .join(' ; ')}
                {data.inProgress ? ', année en cours d’après les contrats' : ''}.
              </p>
            </div>
            <HeadcountThresholds employer={data.employer} />
            {due.length ? due.map((o) => <ObligationBlock key={o.id} o={o} />) : <p className="text-sm">Aucune de ces obligations ne s’applique en {data.year}.</p>}
            {notDue.length ? (
              <div className="text-sm">
                <h3 className="font-medium">Ne s’appliquent pas en {data.year}</h3>
                <ul className="text-muted-foreground list-disc space-y-1 pl-5">
                  {notDue.map((o) => (
                    <li key={o.id}>
                      {o.title}&nbsp;: {o.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {editing ? (
              <FactsForm key={data.year} initial={data.facts} saving={saving} onSave={save} onCancel={() => setEditing(false)} />
            ) : canWrite ? (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                Saisir les données de {data.year}
              </Button>
            ) : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  )
}
