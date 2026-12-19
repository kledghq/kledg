'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { ArrowUpRight, Plus, Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DateDisplay, Field, StatusBadge } from '@/components/shared'
import { sendJson, useJson } from '@/components/features/year-end/shared'
import type { IferInstallationRecord } from '@/lib/local-taxes/ifer'
import type { IferView } from '@/lib/local-taxes/ifer.service'
import { IFER_KINDS, IFER_KIND_LABELS, type IferKind } from '@/lib/local-taxes/ifer-kinds'
import { formatEuros } from '@/lib/utils/law-format'

const LOAD_ERROR = 'L’IFER ne s’est pas chargée. Réessayez dans un instant.'
const SAVE_ERROR = 'Les installations n’ont pas été enregistrées. Réessayez dans un instant.'

/** An installation being edited: numbers as typed. */
interface Draft {
  id: string
  kind: IferKind
  label: string
  power: string
  commissionedOn: string
  selfConsumption: boolean
  publicNetwork: boolean
  voltage: string
  category: 'station' | 'emitter-without-agreement' | 'audiovisual'
  newStation: boolean
  taxYearRank: string
  whiteZone: boolean
  users: string
}

const newId = () => Math.random().toString(36).slice(2, 10)
const num = (v: string) => Number(v.replace(',', '.'))
const decimals = (v: string) => v.replace(/[^\d.,]/g, '')

function draftOf(i: IferInstallationRecord): Draft {
  const d: Draft = { id: i.id, kind: i.kind, label: i.label ?? '', power: '', commissionedOn: '', selfConsumption: false, publicNetwork: true, voltage: '', category: 'station', newStation: false, taxYearRank: '1', whiteZone: false, users: '1' }
  switch (i.kind) {
    case 'wind':
      return { ...d, power: String(i.powerKw) }
    case 'thermal':
      return { ...d, power: String(i.powerMw), selfConsumption: i.selfConsumption ?? false }
    case 'photovoltaic':
    case 'hydraulic':
      return { ...d, power: String(i.powerKw), commissionedOn: i.commissionedOn, selfConsumption: i.selfConsumption ?? false }
    case 'transformer':
      return { ...d, publicNetwork: i.publicNetwork, voltage: String(i.upstreamVoltageKv) }
    case 'radio-station':
      return { ...d, category: i.category, newStation: i.newStation ?? false, taxYearRank: String(i.taxYearRank ?? 1), whiteZone: i.whiteZone ?? false, users: String(i.users ?? 1) }
  }
}

/** The installation as the API takes it; a message when a field is missing. */
function recordOf(d: Draft): IferInstallationRecord | string {
  const label = d.label.trim() || undefined
  const base = { id: d.id, label }
  const power = num(d.power)
  const needPower = () => (d.power === '' || !(power > 0) ? `Indiquez la puissance de « ${d.label || IFER_KIND_LABELS[d.kind]} ».` : null)
  switch (d.kind) {
    case 'wind':
      return needPower() ?? { ...base, kind: 'wind', powerKw: power }
    case 'thermal':
      return needPower() ?? { ...base, kind: 'thermal', powerMw: power, selfConsumption: d.selfConsumption }
    case 'photovoltaic':
    case 'hydraulic':
      if (!d.commissionedOn) return `Indiquez la date de mise en service de « ${d.label || IFER_KIND_LABELS[d.kind]} ».`
      return needPower() ?? { ...base, kind: d.kind, powerKw: power, commissionedOn: d.commissionedOn, selfConsumption: d.selfConsumption }
    case 'transformer':
      if (d.voltage === '' || !(num(d.voltage) > 0)) return `Indiquez la tension amont de « ${d.label || IFER_KIND_LABELS[d.kind]} ».`
      return { ...base, kind: 'transformer', publicNetwork: d.publicNetwork, upstreamVoltageKv: num(d.voltage) }
    case 'radio-station':
      return { ...base, kind: 'radio-station', category: d.category, newStation: d.newStation, taxYearRank: Math.max(1, Math.round(num(d.taxYearRank) || 1)), whiteZone: d.whiteZone, users: Math.max(1, Math.round(num(d.users) || 1)) }
  }
}

const blank = (kind: IferKind): Draft => ({ ...draftOf({ id: newId(), kind: 'wind', powerKw: 1 }), kind, power: '' })

const TARIFF_UNIT = { kW: 'par kW', MW: 'par MW', unit: 'par unité' } as const

function InstallationFields({ d, onChange, onRemove }: { d: Draft; onChange: (d: Draft) => void; onRemove: () => void }) {
  const set = (patch: Partial<Draft>) => onChange({ ...d, ...patch })
  const id = (what: string) => `ifer-${what}-${d.id}`
  return (
    <div className="grid items-end gap-2 rounded-md border p-3 sm:grid-cols-3">
      <Field label="Installation" htmlFor={id('kind')}>
        <Select value={d.kind} onValueChange={(v) => set({ kind: v as IferKind })}>
          <SelectTrigger id={id('kind')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {IFER_KINDS.map((k) => (
              <SelectItem key={k} value={k}>
                {IFER_KIND_LABELS[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Libellé" htmlFor={id('label')} optional>
        <Input id={id('label')} value={d.label} onChange={(e) => set({ label: e.target.value })} maxLength={200} />
      </Field>
      {d.kind === 'wind' || d.kind === 'thermal' || d.kind === 'photovoltaic' || d.kind === 'hydraulic' ? (
        <Field label={d.kind === 'thermal' ? 'Puissance électrique au 1er janvier (MW)' : 'Puissance installée au 1er janvier (kW)'} htmlFor={id('power')}>
          <Input id={id('power')} value={d.power} onChange={(e) => set({ power: decimals(e.target.value) })} inputMode="decimal" />
        </Field>
      ) : null}
      {d.kind === 'photovoltaic' || d.kind === 'hydraulic' ? (
        <Field label="Date de mise en service" htmlFor={id('commissioned')}>
          <DateInput id={id('commissioned')} value={d.commissionedOn} onValueChange={(v) => set({ commissionedOn: v })} />
        </Field>
      ) : null}
      {d.kind === 'thermal' || d.kind === 'photovoltaic' || d.kind === 'hydraulic' ? (
        <div className="flex items-center gap-2">
          <Checkbox id={id('self')} checked={d.selfConsumption} onCheckedChange={(c) => set({ selfConsumption: c === true })} />
          <Label htmlFor={id('self')} className="text-sm font-normal">
            Électricité consommée par la société elle-même
          </Label>
        </div>
      ) : null}
      {d.kind === 'transformer' ? (
        <>
          <Field label="Tension amont au 1er janvier (kV)" htmlFor={id('voltage')}>
            <Input id={id('voltage')} value={d.voltage} onChange={(e) => set({ voltage: decimals(e.target.value) })} inputMode="decimal" />
          </Field>
          <div className="flex items-center gap-2">
            <Checkbox id={id('public')} checked={d.publicNetwork} onCheckedChange={(c) => set({ publicNetwork: c === true })} />
            <Label htmlFor={id('public')} className="text-sm font-normal">
              Relevant d’un réseau public
            </Label>
          </div>
        </>
      ) : null}
      {d.kind === 'radio-station' ? (
        <>
          <Field label="Catégorie" htmlFor={id('category')}>
            <Select value={d.category} onValueChange={(v) => set({ category: v as Draft['category'] })}>
              <SelectTrigger id={id('category')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="station">Station radioélectrique</SelectItem>
                <SelectItem value="emitter-without-agreement">Émetteur sans accord de l’ANFR</SelectItem>
                <SelectItem value="audiovisual">Station de diffusion audiovisuelle</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Opérateurs qui la partagent" htmlFor={id('users')}>
            <Input id={id('users')} value={d.users} onChange={(e) => set({ users: e.target.value.replace(/\D/g, '') })} inputMode="numeric" maxLength={3} />
          </Field>
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Checkbox id={id('new')} checked={d.newStation} onCheckedChange={(c) => set({ newStation: c === true })} />
              <Label htmlFor={id('new')} className="text-sm font-normal">
                Nouvelle station
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id={id('white')} checked={d.whiteZone} onCheckedChange={(c) => set({ whiteZone: c === true })} />
              <Label htmlFor={id('white')} className="text-sm font-normal">
                En zone blanche
              </Label>
            </div>
          </div>
          {d.newStation ? (
            <Field label="Rang de l’année d’imposition" htmlFor={id('rank')} hint="1 la première année où la station est imposée.">
              <Input id={id('rank')} value={d.taxYearRank} onChange={(e) => set({ taxYearRank: e.target.value.replace(/\D/g, '') })} inputMode="numeric" maxLength={2} />
            </Field>
          ) : null}
        </>
      ) : null}
      <div className="sm:col-span-3">
        <Button size="sm" variant="ghost" onClick={onRemove}>
          <Trash2 aria-hidden />
          Retirer
        </Button>
      </div>
    </div>
  )
}

/**
 * The IFER of the year on the local taxes page (GET and PUT
 * /api/companies/[id]/local-taxes/ifer): the installations held on
 * 1 January, the tariff and amount of each from @kledg/law, the 1447-M day
 * and the IFER part of the CFE avis. A single line when the company holds
 * none.
 */
export function IferCard({ companyId, year, canWrite, onSaved }: { companyId: string; year: number; canWrite: boolean; onSaved?: () => void }) {
  const url = `/api/companies/${encodeURIComponent(companyId)}/local-taxes/ifer?year=${year}`
  const { data: view, error, reload } = useJson<IferView>(url, LOAD_ERROR)
  const [drafts, setDrafts] = React.useState<Draft[] | null>(null)
  const [saving, setSaving] = React.useState(false)

  if (error) return <p className="text-destructive text-sm">{error}</p>
  // A view without its installations (an answer of another shape) shows nothing
  if (!view || !Array.isArray(view.installations)) return null

  const save = async (list: Draft[]) => {
    const records = list.map(recordOf)
    const missing = records.find((r): r is string => typeof r === 'string')
    if (missing) {
      toast.error(missing)
      return
    }
    setSaving(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/local-taxes/ifer`, 'PUT', { year, installations: records }, SAVE_ERROR)
      toast.success('Installations enregistrées')
      setDrafts(null)
      reload()
      onSaved?.()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : SAVE_ERROR)
    } finally {
      setSaving(false)
    }
  }

  const editor = drafts ? (
    <div className="space-y-3">
      {drafts.map((d, i) => (
        <InstallationFields key={d.id} d={d} onChange={(next) => setDrafts(drafts.map((o, j) => (j === i ? next : o)))} onRemove={() => setDrafts(drafts.filter((_, j) => j !== i))} />
      ))}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => setDrafts([...drafts, blank('wind')])}>
          <Plus aria-hidden />
          Ajouter une installation
        </Button>
        <Button size="sm" disabled={saving} onClick={() => save(drafts)}>
          Enregistrer les installations
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setDrafts(null)}>
          Annuler
        </Button>
      </div>
    </div>
  ) : null

  if (view.installations.length === 0 && !drafts) {
    return (
      <div className="text-muted-foreground flex flex-wrap items-center gap-2 rounded-md border px-4 py-3 text-sm" data-testid="ifer-none">
        <span>Installations soumises à l’IFER au 1er janvier {year} (éoliennes, centrales électriques, transformateurs, stations radioélectriques)&nbsp;: aucune.</span>
        {canWrite ? (
          <>
            <Button size="sm" variant="outline" onClick={() => setDrafts([blank('wind')])}>
              Déclarer des installations
            </Button>
            {view.previousYear ? (
              <Button size="sm" variant="ghost" disabled={saving} onClick={() => save(view.previousYear!.installations.map(draftOf))}>
                Reprendre celles de {view.previousYear.year}
              </Button>
            ) : null}
          </>
        ) : null}
      </div>
    )
  }

  const c = view.computed
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Imposition forfaitaire sur les entreprises de réseaux (IFER) {year}</h2>
        </CardTitle>
        <CardDescription>Due pour les installations exploitées au 1er janvier, déclarée sur la 1447-M-SD et payée avec la CFE, sur le même avis.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {editor ?? (
          <>
            {c ? (
              <>
                <ul className="space-y-2">
                  {c.lines.map((l) => (
                    <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
                      <span>
                        <span className="font-medium">{l.label}</span>
                        <span className="text-muted-foreground">
                          {' '}
                          · tarif {l.tariffYear} de {formatEuros(l.tariffCents)} {TARIFF_UNIT[l.tariffUnit]}
                          {l.reducedTariff ? ' (tarif réduit)' : ''}
                        </span>
                      </span>
                      {l.subject ? <StatusBadge tone="info">{formatEuros(l.amountCents)}</StatusBadge> : <StatusBadge tone="neutral">Non imposable</StatusBadge>}
                    </li>
                  ))}
                </ul>
                <p>
                  <span className="font-medium">IFER {year}&nbsp;: {formatEuros(c.dueCents ?? c.totalCents)}</span>
                  {c.subject ? (
                    <>
                      . Déclaration 1447-M-SD au plus tard le <DateDisplay value={c.declarationDueOn} />.
                    </>
                  ) : (
                    '. Aucune installation imposable : rien à déclarer.'
                  )}
                </p>
                {view.cfeAvis ? (
                  <p data-testid="ifer-cfe-avis">
                    Sur l’avis de CFE de {formatEuros(view.cfeAvis.totalCents)}, l’IFER représente {formatEuros(view.cfeAvis.iferCents)}&nbsp;; la CFE et ses taxes annexes, {formatEuros(view.cfeAvis.otherCents)}.
                  </p>
                ) : c.subject ? (
                  <p className="text-muted-foreground">Saisissez l’avis de CFE pour voir la part de l’IFER qu’il contient.</p>
                ) : null}
              </>
            ) : null}
            {view.notices.map((n) => (
              <p key={n} className="text-muted-foreground">
                {n}
              </p>
            ))}
            {canWrite ? (
              <Button size="sm" variant="outline" onClick={() => setDrafts(view.installations.map(draftOf))}>
                Modifier les installations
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
