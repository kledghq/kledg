'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { ArrowUpRight, Info } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { DateDisplay, EmptyState, Field, PageHeader, StatusBadge } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { sendJson, useJson } from '@/components/features/year-end/shared'
import type { OtherTaxesView } from '@/lib/other-taxes/load-other-taxes.service'
import type { OtherTaxItem } from '@/lib/other-taxes/rules'
import { FLEET_QUALIFICATIONS, INSURANCE_CATEGORIES, RISK_LOCATIONS, type FleetQualification } from '@/lib/other-taxes/kinds'
import type { CryptoAccounts, FleetVan, FleetVehicleFact, ForeignInsurer } from '@/lib/other-taxes/schemas'
import { formatEuros } from '@/lib/utils/law-format'
import { TgapSection } from './tgap-section'

const LOAD_ERROR = 'Les taxes diverses ne se sont pas chargées. Réessayez dans un instant.'
const SAVE_ERROR = 'L’enregistrement a échoué. Réessayez dans un instant.'

const CATEGORY_LABELS: Record<(typeof INSURANCE_CATEGORIES)[number], string> = {
  other: 'Autre contrat (taux général)',
  fireIndustrialCommercialCraftProperty: 'Incendie, biens industriels, commerciaux ou artisanaux',
  fireOtherProfessionalProperty: 'Incendie, autres biens professionnels',
  fireOther: 'Incendie, autres biens',
  businessInterruptionIndustrialCommercialCraft: 'Pertes d’exploitation, activité industrielle, commerciale ou artisanale',
  businessInterruptionOtherProfessional: 'Pertes d’exploitation, autre activité professionnelle',
  legalProtection: 'Protection juridique',
  motorVehiclesOptionalCover: 'Véhicules terrestres à moteur, garanties facultatives',
  motorLiabilityHeavyUtility: 'Responsabilité civile, véhicules utilitaires lourds',
  motorLiabilityOther: 'Responsabilité civile, autres véhicules',
  pleasureBoats: 'Navires de plaisance',
  fireAgricultural: 'Incendie, risques agricoles',
  businessInterruptionAgricultural: 'Pertes d’exploitation agricoles',
  fireDepartmentalFund: 'Incendie, fonds départementaux',
  firePublicAdministrativeBuildings: 'Incendie, bâtiments administratifs publics',
}

const RISK_LABELS: Record<(typeof RISK_LOCATIONS)[number], string> = {
  france: 'En France',
  abroad: 'À l’étranger',
  uncertain: 'Sans situation certaine (domicile du souscripteur)',
}

const QUALIFICATION_LABELS: Record<FleetQualification, string> = {
  'low-emission': 'Faibles émissions',
  'low-carbon': 'Faible empreinte carbone',
  other: 'Ni l’un ni l’autre',
}

function ItemCard({ item }: { item: OtherTaxItem }) {
  return (
    <li className="space-y-1 rounded-md border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{item.title}</span>
        {item.amountCents !== null ? <StatusBadge tone={item.kind === 'crypto' ? 'danger' : 'info'}>{formatEuros(item.amountCents)}</StatusBadge> : null}
      </div>
      <p>
        {item.dueDate ? (
          <>
            Échéance <DateDisplay value={item.dueDate} />.{' '}
          </>
        ) : null}
        {item.dueLabel}
      </p>
      <p className="text-muted-foreground">
        {item.amountLabel}. {item.detail}
      </p>
      {item.toConfirm ? <p className="text-muted-foreground">À confirmer&nbsp;: {item.toConfirm}</p> : null}
      <p className="flex flex-wrap gap-x-3">
        {item.sources.map((s) => (
          <a key={s.url + s.label} href={s.url} target="_blank" rel="noreferrer" className="text-link inline-flex items-center gap-1 underline-offset-4 hover:underline">
            {s.label}
            <ArrowUpRight aria-hidden className="size-3.5" />
          </a>
        ))}
      </p>
    </li>
  )
}

const digits = (v: string) => v.replace(/\D/g, '')

/** The crypto-asset accounts abroad of an exercice (3916-bis, CGI art. 1649 bis C), stored with the company. */
function CryptoForm({ exerciceEnd, stored, canWrite, onSave }: { exerciceEnd: string; stored: CryptoAccounts | null; canWrite: boolean; onSave: (c: CryptoAccounts) => Promise<void> }) {
  const [accounts, setAccounts] = React.useState(stored ? String(stored.foreignAccounts) : '')
  const [declared, setDeclared] = React.useState(stored?.declared ?? false)
  const [highest, setHighest] = React.useState<number | null>(stored?.highestValueCents ?? null)
  const [saving, setSaving] = React.useState(false)
  const save = async (foreignAccounts: number) => {
    setSaving(true)
    try {
      await onSave({ exerciceEnd, foreignAccounts, declared: foreignAccounts > 0 ? declared : false, highestValueCents: foreignAccounts > 0 ? highest : null, omissions: stored?.omissions ?? 0 })
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="grid items-end gap-2 rounded-md border p-3 sm:grid-cols-[1fr_1fr_auto]">
      <p className="text-sm sm:col-span-3">
        Exercice clos le <DateDisplay value={exerciceEnd} />
        {stored ? (stored.foreignAccounts === 0 ? ' (réponse enregistrée : aucun compte)' : ` (réponse enregistrée : ${stored.foreignAccounts})`) : ''}&nbsp;: la société a-t-elle ouvert, détenu, utilisé ou clos des comptes d’actifs numériques (cryptomonnaies) auprès de plateformes établies à l’étranger&nbsp;?
      </p>
      <Field label="Nombre de comptes ou portefeuilles" htmlFor={`crypto-${exerciceEnd}`}>
        <Input id={`crypto-${exerciceEnd}`} value={accounts} onChange={(e) => setAccounts(digits(e.target.value))} inputMode="numeric" maxLength={4} disabled={!canWrite} />
      </Field>
      <Field label="Valeur la plus haute atteinte" htmlFor={`crypto-value-${exerciceEnd}`} optional>
        <AmountInput id={`crypto-value-${exerciceEnd}`} value={highest} onValueChange={setHighest} disabled={!canWrite} />
      </Field>
      <div className="flex items-center gap-2">
        <Checkbox id={`crypto-declared-${exerciceEnd}`} checked={declared} onCheckedChange={(c) => setDeclared(c === true)} disabled={!canWrite} />
        <Label htmlFor={`crypto-declared-${exerciceEnd}`} className="text-sm font-normal">
          Déclarés (3916-bis)
        </Label>
      </div>
      {canWrite ? (
        <div className="flex gap-2 sm:col-span-3">
          <Button size="sm" variant="outline" disabled={saving} onClick={() => save(0)}>
            Aucun compte à l’étranger
          </Button>
          <Button size="sm" disabled={saving || accounts === '' || Number(accounts) === 0} onClick={() => save(Number(accounts))}>
            Enregistrer les comptes
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/**
 * The other taxes of a calendar year (lib/other-taxes, GET and PUT
 * /api/companies/[id]/other-taxes): a checklist item for each tax due, with
 * its deadline, amount and articles, then the questions the books cannot
 * answer (crypto-asset accounts abroad, insurers established abroad).
 */
export function OtherTaxesPage({ companyId, initialYear = null }: { companyId: string; initialYear?: number | null }) {
  const { can } = useCompanyAccess()
  const canWrite = can({ entries: ['create'] })
  const [year, setYear] = React.useState<number | null>(initialYear)
  const base = `/api/companies/${encodeURIComponent(companyId)}/other-taxes`
  const url = year ? `${base}?year=${year}` : base
  const { data: view, error, loading, reload } = useJson<OtherTaxesView>(url, LOAD_ERROR)

  const save = async (body: { crypto?: CryptoAccounts[]; insurers?: ForeignInsurer[]; fleetVehicles?: FleetVehicleFact[]; fleetVans?: FleetVan[] }) => {
    try {
      await sendJson(url, 'PUT', body, SAVE_ERROR)
      toast.success('Enregistré')
      reload()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : SAVE_ERROR)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Taxes diverses" description="Les taxes que la société doit selon sa comptabilité et ses registres : C3S, taxe sur les imprimés publicitaires, taxe sur les conventions d’assurances, taxe incitative des flottes, comptes d’actifs numériques à l’étranger." />
      {view ? (
        <Select value={String(view.year)} onValueChange={(v) => setYear(Number(v))}>
          <SelectTrigger aria-label="Année" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {view.years.map((y) => (
              <SelectItem key={y} value={String(y)}>
                Année {y}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      <Alert role="note">
        <Info aria-hidden />
        <AlertTitle>Kledg prépare, vous déclarez</AlertTitle>
        <AlertDescription>
          <p>Chaque taxe n’apparaît que si sa condition est remplie. Kledg calcule avec les règles de la loi et ne dépose rien&nbsp;; marquez les déclarations faites sur la page Échéances.</p>
        </AlertDescription>
      </Alert>

      {error ? (
        <EmptyState bordered title="Les taxes diverses ne se sont pas chargées" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
      ) : !view || loading ? (
        <div aria-busy className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <>
          {view.notices.length > 0 ? (
            <Alert>
              <Info aria-hidden />
              <AlertTitle>Ce que Kledg ne calcule pas</AlertTitle>
              <AlertDescription>
                <ul className="list-disc space-y-1 pl-5">
                  {view.notices.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>À déclarer ou payer en {view.year}</h2>
              </CardTitle>
              <CardDescription>D’après les comptes 70, 616 et 6236, le registre des véhicules et vos réponses ci-dessous.</CardDescription>
            </CardHeader>
            <CardContent className="text-sm">
              {view.items.length === 0 ? <p className="text-muted-foreground">Aucune taxe diverse n’est due d’après ce que Kledg connaît de la société pour {view.year}.</p> : (
                <ul className="space-y-3">
                  {view.items.map((item) => (
                    <ItemCard key={item.id} item={item} />
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <TgapSection key={`tgap-${view.year}`} companyId={companyId} year={view.year} canWrite={canWrite} />

          {view.cryptoQuestions.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Comptes d’actifs numériques à l’étranger</h2>
                </CardTitle>
                <CardDescription>Ils se déclarent avec la déclaration de résultat (formulaire 3916-bis). Répondez pour chaque exercice.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {view.cryptoQuestions.map((q) => (
                  <CryptoForm key={q.exerciceEnd} exerciceEnd={q.exerciceEnd} stored={q.answer} canWrite={canWrite} onSave={(c) => save({ crypto: [...view.facts.crypto.filter((o) => o.exerciceEnd !== c.exerciceEnd), c] })} />
                ))}
              </CardContent>
            </Card>
          ) : null}

          {view.foreignInsurers.some((f) => f.country !== null) ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Assureurs établis à l’étranger</h2>
                </CardTitle>
                <CardDescription>Primes comptabilisées au compte 616 auprès de fournisseurs dont l’adresse ou le numéro de TVA est hors de France.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {view.foreignInsurers
                  .filter((f) => f.country !== null)
                  .map((f) => (
                    <InsurerForm key={f.tiersId} insurer={f} canWrite={canWrite} onSave={(r) => save({ insurers: [...view.facts.insurers.filter((i) => i.tiersId !== r.tiersId), r] })} />
                  ))}
              </CardContent>
            </Card>
          ) : null}

          {view.foreignInsurers.some((f) => f.country === null) ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Assureurs sans adresse ni numéro de TVA</h2>
                </CardTitle>
                <CardDescription>
                  Primes du compte 616 de fournisseurs dont Kledg ne connaît pas le pays&nbsp;: Kledg les tient pour établis en France. Si l’un d’eux est établi à l’étranger sans représentant fiscal, indiquez-le pour calculer la taxe sur les conventions d’assurances.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {view.foreignInsurers
                  .filter((f) => f.country === null)
                  .map((f) => (
                    <InsurerForm key={f.tiersId} insurer={f} canWrite={canWrite} onSave={(r) => save({ insurers: [...view.facts.insurers.filter((i) => i.tiersId !== r.tiersId), r] })} />
                  ))}
              </CardContent>
            </Card>
          ) : null}

          {view.fleet.vehicles.length > 0 ? (
            <FleetCard
              fleet={view.fleet}
              facts={view.facts}
              canWrite={canWrite}
              onSaveVehicles={(rows) => save({ fleetVehicles: [...view.facts.fleetVehicles.filter((f) => !rows.some((r) => r.vehicleId === f.vehicleId)), ...rows] })}
              onSaveVans={(vans) => save({ fleetVans: vans })}
            />
          ) : (
            <FleetVansOnly canWrite={canWrite} year={view.fleet.year} vans={view.facts.fleetVans} onSaveVans={(vans) => save({ fleetVans: vans })} />
          )}

          {view.sources.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Sources</h2>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-1 text-sm">
                  {view.sources.map((s) => (
                    <li key={s.url + s.label}>
                      <a href={s.url} target="_blank" rel="noreferrer" className="text-link inline-flex items-center gap-1 underline-offset-4 hover:underline">
                        {s.label}
                        <ArrowUpRight aria-hidden className="size-3.5" />
                      </a>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
        </>
      )}
    </div>
  )
}

function InsurerForm({ insurer, canWrite, onSave }: { insurer: OtherTaxesView['foreignInsurers'][number]; canWrite: boolean; onSave: (r: ForeignInsurer) => Promise<void> }) {
  const [category, setCategory] = React.useState<ForeignInsurer['category']>(insurer.recorded?.category ?? 'other')
  const [insurerPays, setInsurerPays] = React.useState(insurer.recorded?.insurerPays ?? false)
  const [intermediaryPays, setIntermediaryPays] = React.useState(insurer.recorded?.intermediaryPays ?? false)
  const [riskLocation, setRiskLocation] = React.useState<NonNullable<ForeignInsurer['riskLocation']>>(insurer.recorded?.riskLocation ?? 'france')
  const [establishedAbroad, setEstablishedAbroad] = React.useState(insurer.recorded?.establishedAbroad ?? false)
  const unknownCountry = insurer.country === null
  return (
    <div className="grid items-end gap-2 rounded-md border p-3 sm:grid-cols-2">
      <p className="sm:col-span-2">
        <span className="font-medium">{insurer.name}</span> ({insurer.country ?? 'pays inconnu'}), primes de {formatEuros(insurer.premiumsCents)}
        {insurer.recorded || unknownCountry ? null : <StatusBadge tone="warning">À préciser</StatusBadge>}
      </p>
      {unknownCountry ? (
        <div className="flex items-center gap-2 sm:col-span-2">
          <Checkbox id={`insurer-abroad-${insurer.tiersId}`} checked={establishedAbroad} onCheckedChange={(c) => setEstablishedAbroad(c === true)} disabled={!canWrite} />
          <Label htmlFor={`insurer-abroad-${insurer.tiersId}`} className="text-sm font-normal">
            Cet assureur est établi hors de France (ni adresse ni numéro de TVA dans Kledg)
          </Label>
        </div>
      ) : null}
      <Field label="Nature du contrat" htmlFor={`insurer-category-${insurer.tiersId}`}>
        <Select value={category} onValueChange={(v) => setCategory(v as ForeignInsurer['category'])} disabled={!canWrite}>
          <SelectTrigger id={`insurer-category-${insurer.tiersId}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {INSURANCE_CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Situation du risque" htmlFor={`insurer-risk-${insurer.tiersId}`}>
        <Select value={riskLocation} onValueChange={(v) => setRiskLocation(v as NonNullable<ForeignInsurer['riskLocation']>)} disabled={!canWrite}>
          <SelectTrigger id={`insurer-risk-${insurer.tiersId}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RISK_LOCATIONS.map((r) => (
              <SelectItem key={r} value={r}>
                {RISK_LABELS[r]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <div className="space-y-2 sm:col-span-2">
        <div className="flex items-center gap-2">
          <Checkbox id={`insurer-pays-${insurer.tiersId}`} checked={insurerPays} onCheckedChange={(c) => setInsurerPays(c === true)} disabled={!canWrite} />
          <Label htmlFor={`insurer-pays-${insurer.tiersId}`} className="text-sm font-normal">
            L’assureur ou son représentant fiscal en France verse la taxe
          </Label>
        </div>
        <div className="flex items-center gap-2">
          <Checkbox id={`insurer-intermediary-${insurer.tiersId}`} checked={intermediaryPays} onCheckedChange={(c) => setIntermediaryPays(c === true)} disabled={!canWrite} />
          <Label htmlFor={`insurer-intermediary-${insurer.tiersId}`} className="text-sm font-normal">
            Un intermédiaire (courtier) verse la taxe
          </Label>
        </div>
      </div>
      {canWrite ? (
        <div className="sm:col-span-2">
          <Button size="sm" onClick={() => onSave({ tiersId: insurer.tiersId, category, insurerPays, intermediaryPays, riskLocation, ...(unknownCountry ? { establishedAbroad } : {}) })}>
            Enregistrer
          </Button>
        </div>
      ) : null}
    </div>
  )
}

type FleetView = OtherTaxesView['fleet']

/**
 * The light vehicles of the fleet tax of the year before (CIBS art. L421-132-2 to L421-132-6): for each car of the
 * vehicle register, what the register does not hold (a low carbon footprint, a lease of less than a year), and the
 * vans of the fleet, which the register does not hold.
 */
function FleetCard({ fleet, facts, canWrite, onSaveVehicles, onSaveVans }: { fleet: FleetView; facts: OtherTaxesView['facts']; canWrite: boolean; onSaveVehicles: (rows: FleetVehicleFact[]) => Promise<void>; onSaveVans: (vans: FleetVan[]) => Promise<void> }) {
  const cars = fleet.vehicles.filter((v) => v.category === 'tourist')
  const stored = new Map(facts.fleetVehicles.map((f) => [f.vehicleId, f]))
  const [rows, setRows] = React.useState<FleetVehicleFact[]>(() => cars.map((c) => stored.get(c.id) ?? { vehicleId: c.id, lowCarbon: c.qualification === 'low-carbon', shortLease: c.shortLease }))
  const set = (vehicleId: string, patch: Partial<FleetVehicleFact>) => setRows((all) => all.map((r) => (r.vehicleId === vehicleId ? { ...r, ...patch } : r)))
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Flotte de véhicules légers en {fleet.year}</h2>
        </CardTitle>
        <CardDescription>
          La taxe incitative à l’acquisition de véhicules à faibles émissions vise les flottes d’au moins 100 véhicules légers. Kledg lit les véhicules de tourisme du registre&nbsp;; précisez ce qu’il ne tient pas, et ajoutez les camionnettes.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {cars.length > 0 ? (
          <div className="space-y-2">
            <h3 className="font-medium">Véhicules de tourisme du registre</h3>
            <ul className="divide-y rounded-md border">
              {cars.map((c) => {
                const row = rows.find((r) => r.vehicleId === c.id) ?? { vehicleId: c.id, lowCarbon: false, shortLease: false }
                return (
                  <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-2">
                    <span className="min-w-28 font-mono text-xs">{c.registration}</span>
                    <span className="text-muted-foreground">{QUALIFICATION_LABELS[c.qualification]}{c.readFromRegister ? ' (lu au registre)' : ''}</span>
                    <span className="flex items-center gap-2">
                      <Checkbox id={`fleet-carbon-${c.id}`} checked={row.lowCarbon} onCheckedChange={(v) => set(c.id, { lowCarbon: v === true })} disabled={!canWrite} />
                      <Label htmlFor={`fleet-carbon-${c.id}`} className="text-sm font-normal">
                        Faible empreinte carbone
                      </Label>
                    </span>
                    <span className="flex items-center gap-2">
                      <Checkbox id={`fleet-pollutants-${c.id}`} checked={row.pollutantsWithin80Percent === true} onCheckedChange={(v) => set(c.id, { pollutantsWithin80Percent: v === true })} disabled={!canWrite} />
                      <Label htmlFor={`fleet-pollutants-${c.id}`} className="text-sm font-normal">
                        Polluants dans la limite de l’article L224-6-2 du code de l’environnement (certificat de conformité)
                      </Label>
                    </span>
                    <span className="flex items-center gap-2">
                      <Checkbox id={`fleet-short-${c.id}`} checked={row.shortLease} onCheckedChange={(v) => set(c.id, { shortLease: v === true })} disabled={!canWrite} />
                      <Label htmlFor={`fleet-short-${c.id}`} className="text-sm font-normal">
                        Loué moins d’un an
                      </Label>
                    </span>
                  </li>
                )
              })}
            </ul>
            {canWrite ? (
              <Button size="sm" onClick={() => onSaveVehicles(rows)}>
                Enregistrer les véhicules
              </Button>
            ) : null}
          </div>
        ) : null}
        <VansEditor canWrite={canWrite} vans={facts.fleetVans} onSaveVans={onSaveVans} />
      </CardContent>
    </Card>
  )
}

/** Without any vehicle in the register for the year, the vans alone (collapsed until asked). */
function FleetVansOnly({ canWrite, year, vans, onSaveVans }: { canWrite: boolean; year: number; vans: FleetVan[]; onSaveVans: (vans: FleetVan[]) => Promise<void> }) {
  const [open, setOpen] = React.useState(vans.length > 0)
  if (!canWrite && vans.length === 0) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Flotte de véhicules légers en {year}</h2>
        </CardTitle>
        <CardDescription>Aucun véhicule du registre n’est utilisé en {year}. Une flotte d’au moins 100 véhicules légers, camionnettes comprises, doit la taxe incitative à l’acquisition de véhicules à faibles émissions.</CardDescription>
      </CardHeader>
      <CardContent className="text-sm">
        {open ? (
          <VansEditor canWrite={canWrite} vans={vans} onSaveVans={onSaveVans} />
        ) : (
          <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
            Ajouter des camionnettes
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

const EMPTY_VAN: FleetVan = { registration: '', usedFrom: '', usedTo: null, qualification: 'other', shortLease: false }

/** The vans of the fleet (light vehicles that are not passenger cars), stored with the company. */
function VansEditor({ canWrite, vans, onSaveVans }: { canWrite: boolean; vans: FleetVan[]; onSaveVans: (vans: FleetVan[]) => Promise<void> }) {
  const [draft, setDraft] = React.useState<FleetVan>(EMPTY_VAN)
  return (
    <div className="space-y-2">
      <h3 className="font-medium">Camionnettes</h3>
      {vans.length === 0 ? (
        <p className="text-muted-foreground">Aucune camionnette enregistrée.</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {vans.map((v) => (
            <li key={v.registration} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-2">
              <span className="min-w-28 font-mono text-xs">{v.registration}</span>
              <span>
                du <DateDisplay value={v.usedFrom} />
                {v.usedTo ? (
                  <>
                    {' '}
                    au <DateDisplay value={v.usedTo} />
                  </>
                ) : null}
              </span>
              <span className="text-muted-foreground">
                {QUALIFICATION_LABELS[v.qualification]}
                {v.shortLease ? ', louée moins d’un an' : ''}
              </span>
              {canWrite ? (
                <Button size="sm" variant="ghost" onClick={() => onSaveVans(vans.filter((o) => o.registration !== v.registration))}>
                  Retirer
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canWrite ? (
        <div className="grid items-end gap-2 rounded-md border p-3 sm:grid-cols-3">
          <Field label="Immatriculation" htmlFor="van-registration">
            <Input id="van-registration" value={draft.registration} onChange={(e) => setDraft({ ...draft, registration: e.target.value })} />
          </Field>
          <Field label="Utilisée du" htmlFor="van-from">
            <Input id="van-from" type="date" value={draft.usedFrom} onChange={(e) => setDraft({ ...draft, usedFrom: e.target.value })} />
          </Field>
          <Field label="Au (vide : toujours utilisée)" htmlFor="van-to">
            <Input id="van-to" type="date" value={draft.usedTo ?? ''} onChange={(e) => setDraft({ ...draft, usedTo: e.target.value || null })} />
          </Field>
          <Field label="Qualification environnementale" htmlFor="van-qualification">
            <Select value={draft.qualification} onValueChange={(v) => setDraft({ ...draft, qualification: v as FleetQualification })}>
              <SelectTrigger id="van-qualification">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FLEET_QUALIFICATIONS.map((q) => (
                  <SelectItem key={q} value={q}>
                    {QUALIFICATION_LABELS[q]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="flex items-center gap-2">
            <Checkbox id="van-short" checked={draft.shortLease} onCheckedChange={(c) => setDraft({ ...draft, shortLease: c === true })} />
            <Label htmlFor="van-short" className="text-sm font-normal">
              Louée moins d’un an
            </Label>
          </div>
          <div>
            <Button
              size="sm"
              disabled={draft.registration.trim() === '' || draft.usedFrom === ''}
              onClick={async () => {
                await onSaveVans([...vans, { ...draft, registration: draft.registration.trim() }])
                setDraft(EMPTY_VAN)
              }}
            >
              Ajouter la camionnette
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
