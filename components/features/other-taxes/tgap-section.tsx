'use client'

import * as React from 'react'
import { toast } from 'sonner'
import * as Decret_2020_442_6 from '@kledg/law/Decret_2020_442_6'
import { date, decimal, optional } from '@kledg/law/valeurs'
import { ArrowUpRight, Plus, Trash2 } from 'lucide-react'

import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DateDisplay, Field, StatusBadge } from '@/components/shared'
import { sendJson, useJson } from '@/components/features/year-end/shared'
import type { TgapInstalmentView, TgapLineFact, TgapYearFacts, WasteLineFact } from '@/lib/other-taxes/tgap'
import type { TgapView } from '@/lib/other-taxes/tgap.service'
import { TGAP_COMPONENT_LABELS, TGAP_COMPONENTS, TGAP_OPERATION_LABELS, tgapOperationsOf } from '@/lib/other-taxes/tgap-kinds'
import { formatEuros } from '@/lib/utils/law-format'
import { percentCut } from '@/lib/law/numbers'

const LOAD_ERROR = 'La TGAP ne s’est pas chargée. Réessayez dans un instant.'
const SAVE_ERROR = 'L’activité n’a pas été enregistrée. Réessayez dans un instant.'
export const RATE_NOT_GIVEN = 'Taux indexé non fourni par la loi'

type Component = (typeof TGAP_COMPONENTS)[number]
const newId = () => Math.random().toString(36).slice(2, 10)
const decimals = (v: string) => v.replace(/[^\d.,]/g, '')
const num = (v: string) => Number(v.replace(',', '.'))
const quantityText = (n: number, unit: 'tonne' | 'kilogram') => `${n.toLocaleString('fr-FR')}\u00a0${unit === 'tonne' ? 't' : 'kg'}`

/** The facts of the year being edited: quantities as typed. */
interface Draft {
  components: TgapYearFacts['components']
  lines: Array<Omit<TgapLineFact, 'quantity'> & { quantity: string }>
  waste: Array<Omit<WasteLineFact, 'tonnes' | 'performancePercent'> & { tonnes: string; performancePercent: string }>
  /** The indexation rate of the instalment, in percent, as typed. */
  indexation: string
  /** The value each reduced component is brought down to, in cents (décret n° 2020-442, art. 6, III). */
  reductions: Partial<Record<Component, number | null>>
  /** The day the activity ceased in the year, '' when none. */
  cessationOn: string
}

const draftOf = (facts: TgapYearFacts): Draft => ({
  components: facts.components,
  lines: facts.lines.map((l) => ({ ...l, quantity: String(l.quantity) })),
  waste: facts.waste.map((w) => ({ ...w, tonnes: String(w.tonnes), performancePercent: w.performancePercent === undefined ? '' : String(w.performancePercent) })),
  indexation: facts.instalmentIndexationPercent === null || facts.instalmentIndexationPercent === undefined ? '' : String(facts.instalmentIndexationPercent).replace('.', ','),
  reductions: Object.fromEntries((facts.instalmentReductions ?? []).map((r) => [r.component, r.reducedToCents])),
  cessationOn: facts.cessationOn ?? '',
})

function factsOf(year: number, d: Draft): TgapYearFacts {
  const reductions = (Object.entries(d.reductions) as Array<[Component, number | null | undefined]>).filter((e): e is [Component, number] => typeof e[1] === 'number').map(([component, reducedToCents]) => ({ component, reducedToCents }))
  return {
    ...(reductions.length > 0 ? { instalmentReductions: reductions } : {}),
    ...(d.cessationOn ? { cessationOn: d.cessationOn } : {}),
    year,
    components: d.components,
    lines: d.lines.map((l) => ({ ...l, quantity: num(l.quantity) || 0, on: l.on || undefined })),
    waste: d.waste.map((w) => ({ ...w, tonnes: num(w.tonnes) || 0, on: w.on || undefined, performancePercent: w.performancePercent === '' ? undefined : num(w.performancePercent) })),
    instalmentIndexationPercent: d.indexation.trim() === '' ? null : num(d.indexation),
  }
}

/** The conditions of a reduction of a component in the instalment of `year`, with the margin of décret n° 2020-442, art. 6, III (`Decret_2020_442_6.acompte.margeDeMinoration`); null when the décret holds none. */
function reductionConditions(year: number): string | null {
  const margin = optional(Decret_2020_442_6.acompte({ dateAppreciationIn: date(`${year}-10-01`), tauxDu1BisIn: decimal(0), composantesIn: [] }).margeDeMinoration)
  if (!margin) return null
  return `Une composante peut être minorée si sa valeur conduirait à dépasser la taxe finalement due. La minoration est admise si le montant finalement dû pour la composante ne dépasse pas de plus de ${percentCut(margin)}\u00a0% la valeur minorée\u00a0; sinon l’intérêt de retard (CGI, art. 1727) et la majoration (CGI, art. 1731) s’appliquent à l’écart entre l’acompte sans minoration et l’acompte versé (décret n° 2020-442, art. 6, III).`
}

function Editor({ year, draft, setDraft, saving, onSave, onCancel, instalment }: { year: number; draft: Draft; setDraft: (d: Draft) => void; saving: boolean; onSave: () => void; onCancel: () => void; instalment: TgapInstalmentView | null }) {
  const has = (c: Component) => draft.components.some((o) => o.component === c)
  const toggle = (c: Component, on: boolean) => setDraft({ ...draft, components: on ? [...draft.components, { component: c }] : draft.components.filter((o) => o.component !== c) })
  const flag = (c: Component, patch: Partial<TgapYearFacts['components'][number]>) => setDraft({ ...draft, components: draft.components.map((o) => (o.component === c ? { ...o, ...patch } : o)) })
  const operations = [...new Set(draft.components.flatMap((c) => tgapOperationsOf(c.component, year)))]
  const setLine = (i: number, patch: Partial<Draft['lines'][number]>) => setDraft({ ...draft, lines: draft.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) })
  const setWaste = (i: number, patch: Partial<Draft['waste'][number]>) => setDraft({ ...draft, waste: draft.waste.map((w, j) => (j === i ? { ...w, ...patch } : w)) })
  return (
    <div className="space-y-4">
      <fieldset className="space-y-2">
        <legend className="font-medium">Activités exercées en {year}</legend>
        {TGAP_COMPONENTS.map((c) => (
          <div key={c} className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <div className="flex items-center gap-2">
              <Checkbox id={`tgap-${c}`} checked={has(c)} onCheckedChange={(v) => toggle(c, v === true)} />
              <Label htmlFor={`tgap-${c}`} className="text-sm font-normal">
                {TGAP_COMPONENT_LABELS[c]}
              </Label>
            </div>
            {has(c) && c === 'emissions' ? (
              <div className="flex items-center gap-2">
                <Checkbox id="tgap-thresholds" checked={draft.components.find((o) => o.component === c)?.aboveThresholds ?? false} onCheckedChange={(v) => flag(c, { aboveThresholds: v === true })} />
                <Label htmlFor="tgap-thresholds" className="text-sm font-normal">
                  Au-dessus des seuils du décret
                </Label>
              </div>
            ) : null}
            {has(c) && (c === 'waste-reception' || c === 'waste-transfer') ? (
              <div className="flex items-center gap-2">
                <Checkbox id={`tgap-own-${c}`} checked={draft.components.find((o) => o.component === c)?.ownWasteOnly ?? false} onCheckedChange={(v) => flag(c, { ownWasteOnly: v === true })} />
                <Label htmlFor={`tgap-own-${c}`} className="text-sm font-normal">
                  Installation réservée à ses propres déchets
                </Label>
              </div>
            ) : null}
          </div>
        ))}
      </fieldset>

      {operations.length > 0 ? (
        <div className="space-y-2">
          <p className="font-medium">Quantités soumises à la TGAP</p>
          {draft.lines.map((l, i) => (
            <div key={l.id} className="grid items-end gap-2 rounded-md border p-3 sm:grid-cols-4">
              <Field label="Opération" htmlFor={`tgap-op-${l.id}`}>
                <Select value={l.operation} onValueChange={(v) => setLine(i, { operation: v as TgapLineFact['operation'] })}>
                  <SelectTrigger id={`tgap-op-${l.id}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[...new Set([...operations, l.operation])].map((o) => (
                      <SelectItem key={o} value={o}>
                        {TGAP_OPERATION_LABELS[o]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Quantité (t, kg pour les métaux)" htmlFor={`tgap-qty-${l.id}`}>
                <Input id={`tgap-qty-${l.id}`} value={l.quantity} onChange={(e) => setLine(i, { quantity: decimals(e.target.value) })} inputMode="decimal" />
              </Field>
              <Field label="Date du fait générateur" htmlFor={`tgap-on-${l.id}`} optional hint={`Le 31/12/${year} si vide.`}>
                <DateInput id={`tgap-on-${l.id}`} value={l.on ?? ''} onValueChange={(v) => setLine(i, { on: v || undefined })} />
              </Field>
              <Button size="sm" variant="ghost" onClick={() => setDraft({ ...draft, lines: draft.lines.filter((_, j) => j !== i) })}>
                <Trash2 aria-hidden />
                Retirer
              </Button>
            </div>
          ))}
          <Button size="sm" variant="outline" onClick={() => setDraft({ ...draft, lines: [...draft.lines, { id: newId(), operation: operations[0], quantity: '' }] })}>
            <Plus aria-hidden />
            Ajouter une quantité
          </Button>
        </div>
      ) : null}

      {has('waste-reception') || has('waste-transfer') || draft.waste.length > 0 ? (
        <div className="space-y-2">
          <p className="font-medium">Taxes sur le stockage et le traitement thermique des déchets</p>
          {draft.waste.map((w, i) => (
            <div key={w.id} className="grid items-end gap-2 rounded-md border p-3 sm:grid-cols-4">
              <Field label="Opération" htmlFor={`waste-kind-${w.id}`}>
                <Select value={w.kind} onValueChange={(v) => setWaste(i, { kind: v as WasteLineFact['kind'] })}>
                  <SelectTrigger id={`waste-kind-${w.id}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="storage">Stockage</SelectItem>
                    <SelectItem value="thermal">Traitement thermique</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Tonnes" htmlFor={`waste-t-${w.id}`}>
                <Input id={`waste-t-${w.id}`} value={w.tonnes} onChange={(e) => setWaste(i, { tonnes: decimals(e.target.value) })} inputMode="decimal" />
              </Field>
              <Field label="Date du fait générateur" htmlFor={`waste-on-${w.id}`} optional hint={`Le 31/12/${year} si vide.`}>
                <DateInput id={`waste-on-${w.id}`} value={w.on ?? ''} onValueChange={(v) => setWaste(i, { on: v || undefined })} />
              </Field>
              {w.kind === 'thermal' ? (
                <Field label="Performance énergétique (%)" htmlFor={`waste-perf-${w.id}`} optional>
                  <Input id={`waste-perf-${w.id}`} value={w.performancePercent} onChange={(e) => setWaste(i, { performancePercent: decimals(e.target.value) })} inputMode="decimal" />
                </Field>
              ) : (
                <span />
              )}
              <div className="flex flex-wrap gap-x-4 gap-y-1 sm:col-span-4">
                {(
                  [
                    ['hazardous', 'Déchets dangereux'],
                    ['irregular', 'Opération irrégulière'],
                    ['exempt', 'Exonérée'],
                    ['transfer', 'Transfert hors de France'],
                    ...(w.kind === 'thermal' ? ([['sortingResidue', 'Résidus de tri performant']] as const) : []),
                  ] as const
                ).map(([key, label]) => (
                  <div key={key} className="flex items-center gap-2">
                    <Checkbox id={`waste-${key}-${w.id}`} checked={w[key] ?? false} onCheckedChange={(v) => setWaste(i, { [key]: v === true })} />
                    <Label htmlFor={`waste-${key}-${w.id}`} className="text-sm font-normal">
                      {label}
                    </Label>
                  </div>
                ))}
                <Button size="sm" variant="ghost" onClick={() => setDraft({ ...draft, waste: draft.waste.filter((_, j) => j !== i) })}>
                  <Trash2 aria-hidden />
                  Retirer
                </Button>
              </div>
            </div>
          ))}
          <Button size="sm" variant="outline" onClick={() => setDraft({ ...draft, waste: [...draft.waste, { id: newId(), kind: 'storage', tonnes: '', performancePercent: '' }] })}>
            <Plus aria-hidden />
            Ajouter une opération sur des déchets
          </Button>
        </div>
      ) : null}

      <Field
        label="Taux d’indexation de l’acompte (%)"
        htmlFor="tgap-indexation"
        optional
        hint={`L’acompte de ${year} reprend les montants de ${year - 1} augmentés de ce taux (CGI, art. 299 quater, 1 bis\u00a0: l’inflation de l’année), que la loi ne donne pas.`}
      >
        <Input id="tgap-indexation" value={draft.indexation} onChange={(e) => setDraft({ ...draft, indexation: e.target.value.replace(/[^\d.,-]/g, '') })} inputMode="decimal" className="max-w-32" />
      </Field>

      {instalment && instalment.lines.length > 0 ? (
        <fieldset className="space-y-2">
          <legend className="font-medium">Minoration de l’acompte de {year}</legend>
          <p className="text-muted-foreground">{reductionConditions(year)}</p>
          {instalment.lines.map((l) => (
            <Field key={l.component} label={`${TGAP_COMPONENT_LABELS[l.component]} (valeur ${formatEuros(l.valueCents)})`} htmlFor={`tgap-reduce-${l.component}`} optional hint="Valeur minorée, vide pour verser la valeur calculée.">
              <AmountInput id={`tgap-reduce-${l.component}`} value={draft.reductions[l.component] ?? null} onValueChange={(cents) => setDraft({ ...draft, reductions: { ...draft.reductions, [l.component]: cents } })} className="w-40" />
            </Field>
          ))}
        </fieldset>
      ) : null}

      <Field label={`Date de cessation d’activité en ${year}`} htmlFor="tgap-cessation" optional hint="Avant la date de l’acompte, l’acompte n’est pas dû et la taxe de l’année est déclarée tout de suite (décret n° 2020-442, art. 5).">
        <DateInput id="tgap-cessation" value={draft.cessationOn} onValueChange={(v) => setDraft({ ...draft, cessationOn: v || '' })} />
      </Field>

      <div className="flex gap-2">
        <Button size="sm" disabled={saving} onClick={onSave}>
          Enregistrer l’activité
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Annuler
        </Button>
      </div>
    </div>
  )
}

/** The indexed rate of a line the law does not give, typed by the user. */
function IndexedRate({ id, value, canWrite, onSave }: { id: string; value: number | null | undefined; canWrite: boolean; onSave: (cents: number | null) => Promise<void> }) {
  const [cents, setCents] = React.useState<number | null>(value ?? null)
  if (!canWrite) return null
  return (
    <span className="inline-flex items-end gap-2">
      <Field label="Taux indexé de l’année (€ par unité)" htmlFor={`indexed-${id}`}>
        <AmountInput id={`indexed-${id}`} value={cents} onValueChange={setCents} className="w-32" />
      </Field>
      <Button size="sm" variant="outline" onClick={() => onSave(cents)}>
        Appliquer
      </Button>
    </span>
  )
}

/** The reduced components of the instalment, whether each holds against the amounts of the year, and the penalties at stake (tgapInstalment, lateInterest, latePaymentSurcharge). */
function ReductionDetail({ instalment }: { instalment: TgapInstalmentView }) {
  const r = instalment.reduction!
  return (
    <div className="space-y-1 rounded-md border p-3" data-testid="tgap-reduction">
      <ul className="space-y-1">
        {instalment.lines
          .filter((l) => l.reducedToCents !== null)
          .map((l) => (
            <li key={l.component} className="flex flex-wrap items-center gap-2">
              <span>
                {TGAP_COMPONENT_LABELS[l.component]}&nbsp;: {formatEuros(l.reducedToCents ?? 0)} au lieu de {formatEuros(l.valueCents)}
                {l.finalCents !== null ? `, montant de l’année enregistré ${formatEuros(l.finalCents)}` : ''}.
              </span>
              {l.reductionAdmitted === null ? <StatusBadge tone="neutral">À vérifier avec le montant de l’année</StatusBadge> : l.reductionAdmitted ? <StatusBadge tone="success">Minoration admise</StatusBadge> : <StatusBadge tone="warning">Minoration non admise</StatusBadge>}
            </li>
          ))}
      </ul>
      <p className="text-muted-foreground">
        {r.admitted === true
          ? 'Les montants de l’année enregistrés restent dans la marge du décret\u00a0: pas d’intérêt de retard ni de majoration.'
          : `${r.admitted === false ? 'Intérêt de retard et majoration dus' : 'Risque si la minoration n’est pas admise'}\u00a0: ils portent sur ${formatEuros(r.penaltyBaseCents)}${
              r.balanceDueOn && r.interestCents !== null && r.surchargeCents !== null
                ? `, soit ${formatEuros(r.interestCents)} d’intérêt de retard (${((r.monthlyInterestRateBp ?? 0) / 100).toLocaleString('fr-FR')}\u00a0% par mois) et ${formatEuros(r.surchargeCents)} de majoration (${r.surchargeRatePercent ?? 0}\u00a0%) si le solde est payé le ${r.balanceDueOn.split('-').reverse().join('/')}`
                : ''
            } (CGI, art. 1727 et 1731).`}
      </p>
    </div>
  )
}

/**
 * The TGAP and the taxes on waste of the year on the other taxes page (GET
 * and PUT /api/companies/[id]/other-taxes/tgap): the activity recorded, the
 * rate and amount of each operation from @kledg/law, the return, its day
 * and the instalments. A single line when the company records no activity.
 */
export function TgapSection({ companyId, year, canWrite }: { companyId: string; year: number; canWrite: boolean }) {
  const base = `/api/companies/${encodeURIComponent(companyId)}/other-taxes/tgap`
  const { data: view, error, reload } = useJson<TgapView>(`${base}?year=${year}`, LOAD_ERROR)
  const [draft, setDraft] = React.useState<Draft | null>(null)
  const [saving, setSaving] = React.useState(false)

  if (error) return <p className="text-destructive text-sm">{error}</p>
  // A view without its facts (an answer of another shape) shows nothing
  if (!view || !Array.isArray(view.facts?.components)) return null

  const save = async (facts: TgapYearFacts) => {
    setSaving(true)
    try {
      await sendJson(base, 'PUT', facts, SAVE_ERROR)
      toast.success('Activité enregistrée')
      setDraft(null)
      reload()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : SAVE_ERROR)
    } finally {
      setSaving(false)
    }
  }
  const saveIndexed = (kind: 'lines' | 'waste', id: string) => async (cents: number | null) => {
    const f = view.facts
    await save({ ...f, year, [kind]: (f[kind] as Array<{ id: string }>).map((l) => (l.id === id ? { ...l, indexedRateCents: cents } : l)) } as TgapYearFacts)
  }

  const editor = draft ? <Editor year={year} draft={draft} setDraft={setDraft} saving={saving} onSave={() => save(factsOf(year, draft))} onCancel={() => setDraft(null)} instalment={view.instalment} /> : null

  if (!view.active && !view.instalment && !view.cessation && !draft) {
    return (
      <div className="text-muted-foreground flex flex-wrap items-center gap-2 rounded-md border px-4 py-3 text-sm" data-testid="tgap-none">
        <span>Activité soumise à la TGAP ou aux taxes sur les déchets en {year} (déchets, émissions polluantes, lessives, matériaux d’extraction)&nbsp;: aucune.</span>
        {canWrite ? (
          <Button size="sm" variant="outline" onClick={() => setDraft(draftOf(view.facts))}>
            Déclarer une activité
          </Button>
        ) : null}
      </div>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>TGAP et taxes sur les déchets {year}</h2>
        </CardTitle>
        <CardDescription>Taxe générale sur les activités polluantes, puis taxes sur le stockage et le traitement thermique des déchets, d’après l’activité et les quantités saisies.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {editor ?? (
          <>
            {view.components.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {view.components.map((c) => (
                  <li key={c.component}>
                    <StatusBadge tone={c.liable ? 'info' : 'neutral'}>
                      {TGAP_COMPONENT_LABELS[c.component]}
                      {c.liable ? '\u00a0: redevable' : '\u00a0: non redevable'}
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            ) : null}
            {view.lines.length + view.waste.length > 0 ? (
              <ul className="space-y-2">
                {view.lines.map((l) => (
                  <li key={l.id} className="space-y-1 rounded-md border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <span className="font-medium">{TGAP_OPERATION_LABELS[l.operation]}</span>
                        <span className="text-muted-foreground">
                          {' '}
                          · {quantityText(l.quantity, l.unit)} au <DateDisplay value={l.on} />
                        </span>
                      </span>
                      {l.amountCents !== null ? <StatusBadge tone="info">{formatEuros(l.amountCents)}</StatusBadge> : <StatusBadge tone="warning">À compléter</StatusBadge>}
                    </div>
                    {!l.provided ? (
                      <p className="text-muted-foreground">Pas de taux de TGAP pour cette opération ce jour-là.</p>
                    ) : l.rateGiven ? (
                      <p className="text-muted-foreground">Taux {formatEuros(l.rateCents)} par {l.unit === 'tonne' ? 'tonne' : 'kilogramme'}.</p>
                    ) : (
                      <div className="space-y-1">
                        <p>
                          <StatusBadge tone="warning">{RATE_NOT_GIVEN}</StatusBadge> <span className="text-muted-foreground">Base du texte&nbsp;: {formatEuros(l.rateCents)} par {l.unit === 'tonne' ? 'tonne' : 'kilogramme'}, soit {formatEuros(l.baseAmountCents)} avant indexation.{l.amountFrom === 'indexed' ? ` Montant au taux indexé saisi de ${formatEuros(l.indexedRateCents ?? 0)}.` : ''}</span>
                        </p>
                        <IndexedRate id={l.id} value={l.indexedRateCents} canWrite={canWrite} onSave={saveIndexed('lines', l.id)} />
                      </div>
                    )}
                  </li>
                ))}
                {view.waste.map((w) => (
                  <li key={w.id} className="space-y-1 rounded-md border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <span className="font-medium">
                          {w.kind === 'storage' ? 'Stockage' : 'Traitement thermique'} de déchets{w.hazardous ? ' dangereux' : ''}
                          {w.irregular ? ', opération irrégulière' : ''}
                        </span>
                        <span className="text-muted-foreground">
                          {' '}
                          · {quantityText(w.tonnes, 'tonne')} au <DateDisplay value={w.on} />
                        </span>
                      </span>
                      {w.amountCents !== null ? <StatusBadge tone="info">{formatEuros(w.amountCents)}</StatusBadge> : <StatusBadge tone="warning">À compléter</StatusBadge>}
                    </div>
                    {!w.provided ? (
                      <p className="text-muted-foreground">Pas de taxe sur les déchets ce jour-là.</p>
                    ) : !w.taxed ? (
                      <p className="text-muted-foreground">Opération non taxée.</p>
                    ) : w.rateGiven ? (
                      <p className="text-muted-foreground">
                        Tarif {formatEuros(w.rateCents)} par tonne{w.surchargeCents > 0 ? `, majoré de ${formatEuros(w.surchargeCents)}` : ''}.
                      </p>
                    ) : (
                      <div className="space-y-1">
                        <p>
                          <StatusBadge tone="warning">{RATE_NOT_GIVEN}</StatusBadge>
                        </p>
                        <IndexedRate id={w.id} value={w.indexedRateCents} canWrite={canWrite} onSave={saveIndexed('waste', w.id)} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
            {view.active ? (
              <p className="font-medium" data-testid="tgap-total">
                {view.complete ? `Total ${year}\u00a0: ${formatEuros(view.totalCents)}` : `Total partiel ${year}\u00a0: ${formatEuros(view.totalCents)}, des taux indexés restent à saisir`}
              </p>
            ) : null}
            {view.cessation?.beforeInstalment ? (
              <p data-testid="tgap-cessation">
                Cessation le <DateDisplay value={view.cessation.on} />
                &nbsp;: TGAP de {year} établie immédiatement, {view.cessation.how === 'vat-cessation-return' ? 'avec la déclaration de TVA de la cessation' : `dans les ${view.cessation.days} jours de la cessation`}
                {view.cessation.dueOn ? (
                  <>
                    , au plus tard le <DateDisplay value={view.cessation.dueOn} />
                  </>
                ) : null}
                , au lieu de la déclaration habituelle.
              </p>
            ) : view.calendar ? (
              <p>
                {view.calendar.returnLabel}
                {view.calendar.dueOn ? (
                  <>
                    , au plus tard le <DateDisplay value={view.calendar.dueOn} />
                    {view.calendar.estimated ? ' (date indicative)' : ''}
                  </>
                ) : null}
                .
                {view.calendar.instalmentsDueOn.length > 0 ? (
                  <>
                    {' '}
                    Acomptes&nbsp;:{' '}
                    {view.calendar.instalmentsDueOn.map((d, i) => (
                      <React.Fragment key={d}>
                        {i > 0 ? ', ' : ''}
                        <DateDisplay value={d} />
                      </React.Fragment>
                    ))}
                    .
                  </>
                ) : null}
                {view.calendar.dueNote ? ` ${view.calendar.dueNote}` : ''}
              </p>
            ) : null}
            {view.instalment && view.instalment.count === 0 ? (
              <p data-testid="tgap-instalment">Acompte {year}&nbsp;: aucun, l’activité a cessé avant sa date.</p>
            ) : view.instalment ? (
              <p data-testid="tgap-instalment">
                Acompte {year}&nbsp;: {formatEuros(view.instalment.amountCents)}
                {view.instalment.reduction ? ` minoré (${formatEuros(view.instalment.withoutReductionCents)} sans minoration)` : ''}
                {view.instalment.indexed ? '' : ' (avant indexation)'}, au plus tard le <DateDisplay value={view.instalment.dueOn} />
                {view.instalment.estimated ? ' (date indicative)' : ''}.{view.instalment.note ? ` ${view.instalment.note}` : ''}
              </p>
            ) : null}
            {view.instalment?.reduction ? <ReductionDetail instalment={view.instalment} /> : null}
            {view.wasteCalendar.length > 0 ? (
              <ul className="space-y-1" aria-label="Déclarations des taxes sur les déchets">
                {view.wasteCalendar.map((d) => (
                  <li key={`${d.kind}-${d.periodEnd}`}>
                    Taxe sur {d.kind === 'storage' ? 'le stockage' : 'le traitement thermique'} des déchets, période close le <DateDisplay value={d.periodEnd} />
                    &nbsp;: avec la déclaration des taxes sur les biens et services
                    {d.dueOn ? (
                      <>
                        , au plus tard le <DateDisplay value={d.dueOn} />
                        {d.estimated ? ' (date indicative)' : ''}
                      </>
                    ) : null}
                    .
                  </li>
                ))}
              </ul>
            ) : null}
            {view.notices.map((n) => (
              <p key={n} className="text-muted-foreground">
                {n}
              </p>
            ))}
            {canWrite ? (
              <Button size="sm" variant="outline" onClick={() => setDraft(draftOf(view.facts))}>
                Modifier l’activité
              </Button>
            ) : null}
            {view.sources.length > 0 ? (
              <p className="flex flex-wrap gap-x-3">
                {view.sources.map((s) => (
                  <a key={s.url + s.label} href={s.url} target="_blank" rel="noreferrer" className="text-link inline-flex items-center gap-1 underline-offset-4 hover:underline">
                    {s.label}
                    <ArrowUpRight aria-hidden className="size-3.5" />
                  </a>
                ))}
              </p>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}
