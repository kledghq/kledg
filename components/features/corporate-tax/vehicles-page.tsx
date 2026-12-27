'use client'

import * as React from 'react'
import Link from 'next/link'
import { ArrowLeft, Download, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, ConfirmDialog, EmptyState, Field, PageHeader, formatDisplayDate } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import * as Cibs_l421_125 from '@kledg/law/Cibs_l421_125'
import * as Cibs_l421_127 from '@kledg/law/Cibs_l421_127'
import * as Cibs_l421_139 from '@kledg/law/Cibs_l421_139'
import { date, decimal, decimalOf, int, percentOf, textInForce } from '@kledg/law/valeurs'
import { formatPercent, lawToday } from '@/lib/utils/law-format'
import type { VehicleBody, VehicleRegisterView, VehicleRow, VehicleTaxYear, VehicleYearLine } from '@/lib/corporate-tax/vehicle-register.service'
import type { AllocationStatementView } from '@/lib/corporate-tax/export-vehicle-allocation-statement.service'

const LOAD_ERROR = 'Le registre des véhicules ne s’est pas chargé.'
const SAVE_ERROR = 'Le véhicule n’a pas pu être enregistré.'
const DELETE_ERROR = 'Le véhicule n’a pas pu être supprimé.'

const SCALE_LABELS: Record<VehicleRow['co2Scale'], string> = {
  wltp: 'Émissions de CO2 WLTP (immatriculation dans le nouveau dispositif, depuis mars 2020)',
  nedc: 'Émissions de CO2 NEDC (réception européenne, première immatriculation depuis juin 2004)',
  power: 'Puissance administrative (autres véhicules)',
}
const SCALE_SHORT: Record<VehicleRow['co2Scale'], string> = { wltp: 'WLTP', nedc: 'NEDC', power: 'Puissance' }

const POLLUTANT_LABELS: Record<VehicleRow['pollutantCategory'], string> = {
  E: 'E : électrique, hydrogène ou les deux',
  '1': '1 : essence, hybride ou gaz, norme Euro 5 ou 6 (Crit’Air 1)',
  'most-polluting': 'Véhicules les plus polluants : tous les autres (diesel, Crit’Air 2 à 5, non classés)',
}
const POLLUTANT_SHORT: Record<VehicleRow['pollutantCategory'], string> = { E: 'E', '1': '1', 'most-polluting': 'Les plus polluants' }

const NO_EXEMPTION = 'none'
const EXEMPTION_LABELS: Record<NonNullable<VehicleRow['exemption']>, string> = {
  wheelchair: 'Véhicule accessible en fauteuil roulant',
  'vat-exempt-activity': 'Affecté à une activité exonérée de TVA d’un organisme sans but lucratif',
  rental: 'Affecté exclusivement à la location, ou prêté aux clients pour remplacer leur véhicule immobilisé',
  // The exemption is the `exoneration` of @kledg/law Cibs_l421_129 and Cibs_l421_141 (CIBS art. L421-129 and L421-141), applied by lib/corporate-tax/vehicle-taxes.ts
  'short-rental': 'Pris en location pour un mois civil ou trente jours consécutifs au plus',
  'public-transport': 'Transport public de personnes (taxi, VTC)',
  agricultural: 'Activité agricole ou forestière',
  'driving-school-or-competition': 'Enseignement de la conduite ou compétitions sportives',
}

const EXEMPTION_NOTES: Record<NonNullable<VehicleYearLine['co2Exemption']>, string> = {
  ...EXEMPTION_LABELS,
  'sole-proprietor': 'Entrepreneur individuel',
  'electric-or-hydrogen': 'Électrique ou hydrogène',
}

/**
 * What the page says of the vehicles of a sole trader on `asOf`: exempt from
 * the tax on CO2 emissions and from the tax on pollutant emissions (CIBS art.
 * L421-127 and L421-139, @kledg/law `exoneration` of Cibs_l421_127 and Cibs_l421_139), with the articles
 * the law gives.
 */
function soleProprietorNote(asOf: string): string {
  const articles: string[] = []
  const rules = [
    ['CIBS, art. L421-127', Cibs_l421_127, () => Cibs_l421_127.exoneration({ dateAppreciationIn: date(asOf), personnePhysiqueEnNomPropreIn: true }).exonere],
    ['CIBS, art. L421-139', Cibs_l421_139, () => Cibs_l421_139.exoneration({ dateAppreciationIn: date(asOf), personnePhysiqueEnNomPropreIn: true }).exonere],
  ] as const
  for (const [label, module, exempt] of rules) {
    if (!textInForce(module, asOf) || !exempt()) return 'Les taxes annuelles des véhicules d’un entrepreneur individuel suivent les exonérations en vigueur chaque année, calculées ci-dessous.'
    articles.push(label)
  }
  return `Les véhicules d’un entrepreneur individuel sont exonérés des deux taxes annuelles (${articles.join(' et ')}).`
}

interface FormState {
  registration: string
  label: string
  firstRegistrationDate: string
  co2Scale: VehicleRow['co2Scale']
  co2: string
  power: string
  e85: boolean
  pollutantCategory: VehicleRow['pollutantCategory']
  exemption: string
  usedFrom: string
  usedTo: string
  purchasePriceCents: number | null
  holding: VehicleRow['holding']
  fixedAssetId: string
  claimantId: string
  /** Kilometres typed by year, as typed. */
  km: Record<string, string>
  /** The year whose kilometres the form shows. */
  kmYear: string
  /** Affectation of the vehicle (CGI art. 54 bis). */
  allocation: string
  /** Rents of a leased vehicle in cents, by fiscal year (`year` of the exercice). */
  rents: Record<string, number | null>
  /** The exercice whose rent the form shows. */
  rentYear: string
}

const NO_ASSET = 'none'
const NO_CLAIMANT = 'none'

const emptyForm = (): FormState => ({
  registration: '',
  label: '',
  firstRegistrationDate: '',
  co2Scale: 'wltp',
  co2: '',
  power: '',
  e85: false,
  pollutantCategory: '1',
  exemption: NO_EXEMPTION,
  usedFrom: '',
  usedTo: '',
  purchasePriceCents: null,
  holding: 'owned',
  fixedAssetId: NO_ASSET,
  claimantId: NO_CLAIMANT,
  km: {},
  kmYear: lawToday().slice(0, 4),
  allocation: '',
  rents: {},
  rentYear: lawToday().slice(0, 4),
})

const formOf = (v: VehicleRow): FormState => ({
  registration: v.registration,
  label: v.label ?? '',
  firstRegistrationDate: v.firstRegistrationDate,
  co2Scale: v.co2Scale,
  co2: v.co2GramsPerKm === null ? '' : String(v.co2GramsPerKm),
  power: v.fiscalHorsepower === null ? '' : String(v.fiscalHorsepower),
  e85: v.e85,
  pollutantCategory: v.pollutantCategory,
  exemption: v.exemption ?? NO_EXEMPTION,
  usedFrom: v.usedFrom,
  usedTo: v.usedTo ?? '',
  purchasePriceCents: v.purchasePriceCents,
  holding: v.holding,
  fixedAssetId: v.fixedAssetId ?? NO_ASSET,
  claimantId: v.claimantId ?? NO_CLAIMANT,
  km: Object.fromEntries(Object.entries(v.reimbursedKm).map(([year, km]) => [year, String(km)])),
  kmYear: lawToday().slice(0, 4),
  allocation: v.allocation ?? '',
  rents: Object.fromEntries(v.rents.map((r) => [String(r.year), r.amountCents])),
  rentYear: lawToday().slice(0, 4),
})

/** A whole number typed in a text field; null when empty, NaN when it is not one. */
function wholeNumber(text: string): number | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  return /^\d{1,4}$/.test(trimmed) ? Number(trimmed) : Number.NaN
}

function VehicleForm({
  companyId,
  editing,
  assets,
  claimants,
  onDone,
  onCancel,
}: {
  companyId: string
  editing: VehicleRow | null
  assets: VehicleRegisterView['assets']
  claimants: VehicleRegisterView['claimants']
  onDone: () => void
  onCancel: () => void
}) {
  const [form, setForm] = React.useState<FormState>(() => (editing ? formOf(editing) : emptyForm()))
  const [saving, setSaving] = React.useState(false)
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }))
  const power = form.co2Scale === 'power'

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    const co2 = wholeNumber(form.co2)
    const horsepower = wholeNumber(form.power)
    if (!form.registration.trim()) return void toast.error('Indiquez l’immatriculation du véhicule.')
    if (!form.firstRegistrationDate || !form.usedFrom) return void toast.error('Indiquez la date de première immatriculation et le début d’utilisation.')
    if (power ? horsepower === null || Number.isNaN(horsepower) : co2 === null || Number.isNaN(co2)) {
      return void toast.error(power ? 'Indiquez la puissance fiscale en chevaux entiers.' : 'Indiquez les émissions de CO2 en grammes entiers par kilomètre.')
    }
    if ((co2 !== null && Number.isNaN(co2)) || (horsepower !== null && Number.isNaN(horsepower))) return void toast.error('Les émissions et la puissance sont des nombres entiers.')
    const reimbursed = form.holding === 'reimbursed'
    const km: Record<string, number> = {}
    for (const [year, text] of Object.entries(form.km)) {
      if (!text.trim()) continue
      if (!/^\d{1,7}$/.test(text.trim())) return void toast.error(`Les kilomètres de ${year} sont un nombre entier.`)
      km[year] = Number(text.trim())
    }
    const body: VehicleBody = {
      registration: form.registration,
      label: form.label,
      firstRegistrationDate: form.firstRegistrationDate,
      co2Scale: form.co2Scale,
      co2GramsPerKm: co2,
      fiscalHorsepower: horsepower,
      e85: form.e85,
      pollutantCategory: form.pollutantCategory,
      exemption: form.exemption === NO_EXEMPTION ? null : (form.exemption as NonNullable<VehicleRow['exemption']>),
      usedFrom: form.usedFrom,
      usedTo: form.usedTo || null,
      purchasePriceCents: form.purchasePriceCents,
      holding: form.holding,
      fixedAssetId: form.holding === 'owned' && form.fixedAssetId !== NO_ASSET ? form.fixedAssetId : null,
      claimantId: reimbursed && form.claimantId !== NO_CLAIMANT ? form.claimantId : null,
      reimbursedKm: reimbursed ? km : {},
      allocation: form.allocation,
      rents:
        form.holding === 'leased'
          ? Object.entries(form.rents)
              .filter((entry): entry is [string, number] => entry[1] !== null)
              .map(([year, amountCents]) => ({ year: Number(year), amountCents }))
          : [],
    }
    setSaving(true)
    try {
      const base = `/api/companies/${encodeURIComponent(companyId)}/corporate-tax/vehicles`
      await sendJson(editing ? `${base}/${encodeURIComponent(editing.id)}` : base, editing ? 'PUT' : 'POST', body, SAVE_ERROR)
      toast.success(editing ? 'Véhicule modifié' : 'Véhicule ajouté')
      onDone()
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
          <h2>{editing ? `Modifier ${editing.registration}` : 'Ajouter un véhicule'}</h2>
        </CardTitle>
        <CardDescription>Les données techniques figurent sur le certificat d’immatriculation&nbsp;: émissions de CO2 en V.7, puissance administrative en P.6, première immatriculation en B.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <Field label="Immatriculation" htmlFor="vehicle-registration" required>
            <Input id="vehicle-registration" value={form.registration} onChange={(e) => set('registration', e.target.value)} maxLength={20} placeholder="AB-123-CD" />
          </Field>
          <Field label="Désignation" htmlFor="vehicle-label" hint="Marque et modèle, pour le reconnaître.">
            <Input id="vehicle-label" value={form.label} onChange={(e) => set('label', e.target.value)} maxLength={100} />
          </Field>
          <Field label="Première immatriculation" htmlFor="vehicle-first-registration" required>
            <DateInput id="vehicle-first-registration" value={form.firstRegistrationDate} onValueChange={(v) => set('firstRegistrationDate', v)} />
          </Field>
          <Field label="Détention" htmlFor="vehicle-holding" hint="Loué : crédit-bail ou location de plus d’un mois civil ou de trente jours consécutifs. Remboursé : le véhicule personnel du dirigeant ou d’un salarié, dont la société rembourse les frais par des indemnités kilométriques.">
            <Select value={form.holding} onValueChange={(v) => set('holding', v as VehicleRow['holding'])}>
              <SelectTrigger id="vehicle-holding" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="owned">Possédé par la société</SelectItem>
                <SelectItem value="leased">Loué ou en crédit-bail</SelectItem>
                <SelectItem value="reimbursed">Frais remboursés (indemnités kilométriques)</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {form.holding === 'reimbursed' ? (
            <>
              <Field label="Personne remboursée" htmlFor="vehicle-claimant" hint="Ses indemnités kilométriques en voiture des notes de frais validées donnent les kilomètres de l’année.">
                <Select value={form.claimantId} onValueChange={(v) => set('claimantId', v)}>
                  <SelectTrigger id="vehicle-claimant" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_CLAIMANT}>Aucune</SelectItem>
                    {claimants.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Année des kilomètres" htmlFor="vehicle-km-year" hint="Les kilomètres se saisissent année par année.">
                <Input id="vehicle-km-year" inputMode="numeric" value={form.kmYear} onChange={(e) => set('kmYear', e.target.value.replace(/\D/g, '').slice(0, 4))} />
              </Field>
              <Field label={`Kilomètres remboursés en ${form.kmYear}`} htmlFor="vehicle-km" hint="Facultatif : remplace les notes de frais pour cette année. Les kilomètres saisis sur les véhicules d’une même personne s’additionnent.">
                <Input id="vehicle-km" inputMode="numeric" value={form.km[form.kmYear] ?? ''} onChange={(e) => set('km', { ...form.km, [form.kmYear]: e.target.value })} />
              </Field>
            </>
          ) : null}
          {form.holding === 'leased' ? (
            <>
              <Field label="Exercice du loyer" htmlFor="vehicle-rent-year" hint="L’année de l’exercice, comme dans la liste des exercices. Les loyers se saisissent exercice par exercice.">
                <Input id="vehicle-rent-year" inputMode="numeric" value={form.rentYear} onChange={(e) => set('rentYear', e.target.value.replace(/\D/g, '').slice(0, 4))} />
              </Field>
              <Field label={`Loyers de l’exercice ${form.rentYear}`} htmlFor="vehicle-rent" hint="Loyers TTC supportés sur l’exercice, pour l’état des véhicules de tourisme (CGI, art. 54 bis).">
                <AmountInput id="vehicle-rent" value={form.rents[form.rentYear] ?? null} onValueChange={(v) => set('rents', { ...form.rents, [form.rentYear]: v })} />
              </Field>
            </>
          ) : null}
          <Field label="Affectation" htmlFor="vehicle-allocation" className="sm:col-span-2" hint="À quoi sert le véhicule et qui l’utilise, par exemple «&nbsp;déplacements commerciaux du président&nbsp;». Figure sur l’état des véhicules de tourisme joint à la déclaration de résultat (CGI, art. 54 bis).">
            <Input id="vehicle-allocation" value={form.allocation} onChange={(e) => set('allocation', e.target.value)} maxLength={200} />
          </Field>
          <Field label="Début d’utilisation" htmlFor="vehicle-used-from" required hint="Premier jour où la société dispose du véhicule pour son activité.">
            <DateInput id="vehicle-used-from" value={form.usedFrom} onValueChange={(v) => set('usedFrom', v)} />
          </Field>
          <Field label="Fin d’utilisation" htmlFor="vehicle-used-to" hint="Cession ou fin de la location. Vide si le véhicule est toujours utilisé.">
            <DateInput id="vehicle-used-to" value={form.usedTo} onValueChange={(v) => set('usedTo', v)} />
          </Field>
          <Field label="Barème de la taxe sur les émissions de CO2" htmlFor="vehicle-scale" className="sm:col-span-2">
            <Select value={form.co2Scale} onValueChange={(v) => set('co2Scale', v as VehicleRow['co2Scale'])}>
              <SelectTrigger id="vehicle-scale" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(SCALE_LABELS) as Array<VehicleRow['co2Scale']>).map((scale) => (
                  <SelectItem key={scale} value={scale}>
                    {SCALE_LABELS[scale]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Émissions de CO2 (g/km)" htmlFor="vehicle-co2" required={!power} hint={power ? 'Facultatif avec le barème en puissance ; sert au plafond d’amortissement.' : undefined}>
            <Input id="vehicle-co2" inputMode="numeric" value={form.co2} onChange={(e) => set('co2', e.target.value)} />
          </Field>
          <Field label="Puissance administrative (CV)" htmlFor="vehicle-power" required={power} hint={power ? undefined : 'Sert à l’abattement E85 quand le barème est en puissance.'}>
            <Input id="vehicle-power" inputMode="numeric" value={form.power} onChange={(e) => set('power', e.target.value)} />
          </Field>
          <Field label="Catégorie d’émissions de polluants" htmlFor="vehicle-pollutants" className="sm:col-span-2">
            <Select value={form.pollutantCategory} onValueChange={(v) => set('pollutantCategory', v as VehicleRow['pollutantCategory'])}>
              <SelectTrigger id="vehicle-pollutants" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(POLLUTANT_LABELS) as Array<VehicleRow['pollutantCategory']>).map((category) => (
                  <SelectItem key={category} value={category}>
                    {POLLUTANT_LABELS[category]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="flex items-start gap-2 sm:col-span-2">
            <Checkbox id="vehicle-e85" checked={form.e85} onCheckedChange={(checked) => set('e85', checked === true)} />
            <div className="space-y-1">
              <Label htmlFor="vehicle-e85">Le véhicule roule au superéthanol E85</Label>
              <p className="text-muted-foreground text-xs">{e85AllowanceHint(lawToday())}</p>
            </div>
          </div>
          <Field label="Exonération" htmlFor="vehicle-exemption" className="sm:col-span-2" hint="Valable pour toute la période d’utilisation. Les véhicules électriques ou à hydrogène sont exonérés d’office de la taxe CO2.">
            <Select value={form.exemption} onValueChange={(v) => set('exemption', v)}>
              <SelectTrigger id="vehicle-exemption" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_EXEMPTION}>Aucune</SelectItem>
                {(Object.keys(EXEMPTION_LABELS) as Array<NonNullable<VehicleRow['exemption']>>).map((exemption) => (
                  <SelectItem key={exemption} value={exemption}>
                    {EXEMPTION_LABELS[exemption]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Prix d’acquisition TTC" htmlFor="vehicle-price" hint="Sert au plafond d’amortissement. Vide : la valeur de l’immobilisation rattachée.">
            <AmountInput id="vehicle-price" value={form.purchasePriceCents} onValueChange={(v) => set('purchasePriceCents', v)} />
          </Field>
          {form.holding === 'owned' ? (
            <Field label="Immobilisation rattachée" htmlFor="vehicle-asset" hint="Matériel de transport (compte 2182) du registre des immobilisations.">
              <Select value={form.fixedAssetId} onValueChange={(v) => set('fixedAssetId', v)}>
                <SelectTrigger id="vehicle-asset" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_ASSET}>Aucune</SelectItem>
                  {assets.map((asset) => (
                    <SelectItem key={asset.id} value={asset.id}>
                      {asset.label} ({formatDisplayDate(asset.acquisitionDate)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ) : null}
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" loading={saving}>
              {editing ? 'Enregistrer' : 'Ajouter le véhicule'}
            </Button>
            <Button type="button" variant="outline" onClick={onCancel}>
              Annuler
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

function exemptionNote(line: VehicleYearLine): string | null {
  if (line.reimbursed) return `${line.reimbursed.km} km remboursés (${line.reimbursed.source === 'entered' ? 'saisis' : 'notes de frais'})\u00a0: ${line.reimbursed.percent} % des taxes`
  if (line.co2Exemption && line.pollutantsExemption) return `Exonéré : ${EXEMPTION_NOTES[line.co2Exemption].toLowerCase()}`
  if (line.co2Exemption) return `Taxe CO2 non due : ${EXEMPTION_NOTES[line.co2Exemption].toLowerCase()}`
  return line.e85Applied ? 'Abattement E85 appliqué' : null
}

/**
 * Allowance of a vehicle running on E85 (CIBS art. L421-125) on `asOf`, from
 * Cibs_l421_125.abattementE85: share taken off the emissions, CV taken off the
 * power, and the largest emissions and power it still applies to.
 */
function e85AllowanceHint(asOf: string): string {
  const rules = textInForce(Cibs_l421_125, asOf) ? Cibs_l421_125.abattementE85({ dateAppreciationIn: date(asOf), superethanolE85In: true, emissionsIn: decimal(0), puissanceIn: BigInt(0) }) : null
  if (!rules || !rules.abattementPrevu) return 'Abattement pour le superéthanol E85 (CIBS, art. L. 421-125)\u00a0: règle non disponible pour cette date dans @kledg/law.'
  return `Abattement de ${formatPercent(percentOf(rules.tauxAbattementEmissions))} sur les émissions de CO2 ou de ${int(rules.abattementPuissance)} CV sur la puissance, sauf au-delà de ${decimalOf(rules.emissionsMaximales)} g/km ou de ${int(rules.puissanceMaximale)} CV (CIBS, art. L. 421-125).`
}

function YearCard({ year, statementUrl }: { year: VehicleTaxYear; statementUrl: string | null }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Taxes de l’année {year.year}</h2>
        </CardTitle>
        <CardDescription>{year.declaration.label}</CardDescription>
        {statementUrl && year.lines.length > 0 ? (
          <div className="flex flex-wrap gap-2 pt-2">
            <Button variant="outline" size="sm" asChild>
              <a href={`${statementUrl}?year=${year.year}&format=pdf`}>
                <Download aria-hidden />
                État récapitulatif PDF
              </a>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <a href={`${statementUrl}?year=${year.year}&format=csv`}>
                <Download aria-hidden />
                CSV
              </a>
            </Button>
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3">
        {year.lines.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucun véhicule utilisé cette année-là.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Véhicule</TableHead>
                <TableHead numeric>Jours</TableHead>
                <TableHead numeric>CO2</TableHead>
                <TableHead numeric>Polluants</TableHead>
                <TableHead numeric>Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {year.lines.map((line) => {
                const note = exemptionNote(line)
                return (
                  <TableRow key={line.vehicleId}>
                    <TableCell>
                      {line.label ? `${line.label} (${line.registration})` : line.registration}
                      {note ? <span className="text-muted-foreground block text-xs">{note}</span> : null}
                    </TableCell>
                    <TableCell numeric>
                      {line.daysUsed}/{year.daysInYear}
                    </TableCell>
                    {[line.co2Cents, line.pollutantsCents, line.totalCents].map((v, i) => (
                      <TableCell key={i} numeric>
                        <Amount value={euros(v)} />
                      </TableCell>
                    ))}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
        {year.reimbursed ? (
          <p className="text-sm">
            Véhicules dont la société rembourse les frais&nbsp;: <Amount value={euros(year.reimbursed.cumulatedCents)} /> de taxes avant la minoration de <Amount value={euros(year.reimbursed.minorationCents)} /> (CIBS, art.&nbsp;L.&nbsp;421-111), <Amount value={euros(year.reimbursed.co2Cents + year.reimbursed.pollutantsCents)} /> après.
          </p>
        ) : null}
        <p className="text-sm">
          À déclarer, arrondi à l’euro&nbsp;: taxe sur les émissions de CO2 <Amount value={year.co2Euros} />, taxe sur les émissions de polluants <Amount value={year.pollutantsEuros} />.
        </p>
        {year.notComputed.length > 0 ? <p className="text-destructive text-sm">Taxes non calculées, données du barème manquantes&nbsp;: {year.notComputed.join(', ')}.</p> : null}
      </CardContent>
    </Card>
  )
}

const HOLDING_SHORT: Record<VehicleRow['holding'], string> = { owned: 'Possédé', leased: 'Loué', reimbursed: 'Remboursé' }

/**
 * The statement of the passenger cars of an exercice, attached to the return
 * of results (CGI art. 54 bis): affectation, period of use, cost,
 * depreciation and its non-deductible part (art. 39, 4), rents; the
 * omissions and their fine (art. 1729 B); the PDF and CSV.
 */
function AllocationStatementCard({ base, canExport, version }: { base: string; canExport: boolean; version: number }) {
  const [fiscalYearId, setFiscalYearId] = React.useState<string | null>(null)
  const url = `${base}/allocation-statement${fiscalYearId ? `?fiscalYearId=${encodeURIComponent(fiscalYearId)}` : ''}`
  const { data, error, reload } = useJson<AllocationStatementView>(url, 'L’état des véhicules ne s’est pas chargé.')
  const seen = React.useRef(version)
  React.useEffect(() => {
    if (seen.current === version) return
    seen.current = version
    reload()
  }, [version, reload])
  const statement = data?.statement ?? null
  if (error) return <p className="text-destructive text-sm">{error}</p>
  if (!data) return <Skeleton className="h-32 w-full" />
  if (!statement) return null
  const exportUrl = `${base}/allocation-statement/export?fiscalYearId=${encodeURIComponent(statement.fiscalYear.id)}`
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>État des véhicules de tourisme (CGI, art.&nbsp;54&nbsp;bis)</h2>
        </CardTitle>
        <CardDescription>
          À joindre à la déclaration de résultat de l’exercice quand un véhicule de tourisme a figuré à l’actif ou que la société en a supporté les frais. Kledg le prépare, il ne l’envoie pas.
        </CardDescription>
        <div className="flex flex-wrap items-end gap-2 pt-2">
          <Field label="Exercice" htmlFor="allocation-fiscal-year">
            <Select value={statement.fiscalYear.id} onValueChange={setFiscalYearId}>
              <SelectTrigger id="allocation-fiscal-year" className="w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {data.fiscalYears.map((fy) => (
                  <SelectItem key={fy.id} value={fy.id}>
                    {fy.year} (du {formatDisplayDate(fy.startDate)} au {formatDisplayDate(fy.endDate)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {canExport && statement.rows.length > 0 ? (
            <>
              <Button variant="outline" size="sm" asChild>
                <a href={`${exportUrl}&format=pdf`}>
                  <Download aria-hidden />
                  État PDF
                </a>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <a href={`${exportUrl}&format=csv`}>
                  <Download aria-hidden />
                  CSV
                </a>
              </Button>
            </>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {statement.omissions.length > 0 ? (
          <Alert variant="destructive">
            <AlertTitle>État incomplet</AlertTitle>
            <AlertDescription>
              À compléter dans le registre&nbsp;: {statement.omissions.map((o) => `${o.vehicle} (${o.missing === 'allocation' ? 'affectation' : 'loyers de l’exercice'})`).join(', ')}. Chaque omission coûte <Amount value={euros(statement.fine.perOmissionCents)} />, <Amount value={euros(statement.fine.missingCents)} /> si l’état n’est pas déposé (CGI, art.&nbsp;1729&nbsp;B).
            </AlertDescription>
          </Alert>
        ) : null}
        {statement.rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucun véhicule de tourisme au registre pour cet exercice&nbsp;: l’état n’est pas dû.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Véhicule</TableHead>
                <TableHead>Affectation</TableHead>
                <TableHead>Utilisation</TableHead>
                <TableHead numeric>Coût</TableHead>
                <TableHead numeric>Amortissement</TableHead>
                <TableHead numeric>Non déductible</TableHead>
                <TableHead numeric>Loyers</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {statement.rows.map((r) => (
                <TableRow key={r.vehicleId}>
                  <TableCell>
                    {r.label ? `${r.label} (${r.registration})` : r.registration}
                    <span className="text-muted-foreground block text-xs">
                      {HOLDING_SHORT[r.holding]}
                      {r.claimantName ? `, ${r.claimantName}` : ''}
                    </span>
                  </TableCell>
                  <TableCell>{r.allocation ?? <span className="text-destructive">À compléter</span>}</TableCell>
                  <TableCell>
                    Du {formatDisplayDate(r.usedFrom)} au {formatDisplayDate(r.usedTo)}
                  </TableCell>
                  {[r.costCents, r.depreciationCents, r.nonDeductibleCents].map((v, i) => (
                    <TableCell key={i} numeric>
                      {v === null ? '' : <Amount value={euros(v)} />}
                    </TableCell>
                  ))}
                  <TableCell numeric>{r.holding !== 'leased' ? '' : r.rentCents === null ? <span className="text-destructive">À compléter</span> : <Amount value={euros(r.rentCents)} />}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}

export function VehiclesPage({ companyId }: { companyId: string }) {
  const { can } = useCompanyAccess()
  const canWrite = can({ entries: ['create'] })
  const canExport = can({ reports: ['export'] })
  const base = `/api/companies/${encodeURIComponent(companyId)}/corporate-tax/vehicles`
  const { data, error, loading, reload } = useJson<VehicleRegisterView>(base, LOAD_ERROR)
  const [editing, setEditing] = React.useState<VehicleRow | 'new' | null>(null)
  const [removing, setRemoving] = React.useState<VehicleRow | null>(null)
  const [deleting, setDeleting] = React.useState(false)
  const [saved, setSaved] = React.useState(0)

  const remove = async () => {
    if (!removing) return
    setDeleting(true)
    try {
      await sendJson(`${base}/${encodeURIComponent(removing.id)}`, 'DELETE', undefined, DELETE_ERROR)
      toast.success('Véhicule supprimé')
      setRemoving(null)
      setSaved((n) => n + 1)
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Véhicules de tourisme"
        description="Le registre des véhicules de tourisme utilisés pour l’activité sert d’état récapitulatif annuel. Kledg en tire les taxes annuelles sur les émissions de CO2 et de polluants, et l’amortissement non déductible de l’impôt sur les sociétés."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href={`/${companyId}/impot-societes`}>
                <ArrowLeft aria-hidden />
                Impôt sur les sociétés
              </Link>
            </Button>
            {canWrite && editing === null ? (
              <Button onClick={() => setEditing('new')}>
                <Plus aria-hidden />
                Ajouter un véhicule
              </Button>
            ) : null}
          </>
        }
      />

      {error ? (
        <EmptyState bordered title="Le registre ne s’est pas chargé" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
      ) : !data || loading ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          {data.soleProprietor ? (
            <Alert role="note">
              <AlertTitle>Entrepreneur individuel</AlertTitle>
              <AlertDescription>{soleProprietorNote(lawToday())}</AlertDescription>
            </Alert>
          ) : null}

          {editing !== null ? (
            <VehicleForm
              key={editing === 'new' ? 'new' : editing.id}
              companyId={companyId}
              editing={editing === 'new' ? null : editing}
              assets={data.assets}
              claimants={data.claimants}
              onCancel={() => setEditing(null)}
              onDone={() => {
                setEditing(null)
                setSaved((n) => n + 1)
                reload()
              }}
            />
          ) : null}

          {data.vehicles.length === 0 ? (
            editing === null ? (
              <EmptyState bordered title="Aucun véhicule au registre" description="Ajoutez les véhicules de tourisme que la société possède, loue ou prend en crédit-bail pour son activité, et ceux du dirigeant ou des salariés dont elle rembourse les frais." />
            ) : null
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Registre</h2>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Véhicule</TableHead>
                      <TableHead>Première immatriculation</TableHead>
                      <TableHead>Barème CO2</TableHead>
                      <TableHead>Polluants</TableHead>
                      <TableHead>Utilisation</TableHead>
                      <TableHead>Détention</TableHead>
                      {canWrite ? <TableHead className="text-right">Actions</TableHead> : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.vehicles.map((v) => (
                      <TableRow key={v.id}>
                        <TableCell>
                          <span className="font-mono">{v.registration}</span>
                          {v.label ? <span className="text-muted-foreground block text-xs">{v.label}</span> : null}
                        </TableCell>
                        <TableCell>{formatDisplayDate(v.firstRegistrationDate)}</TableCell>
                        <TableCell>
                          {SCALE_SHORT[v.co2Scale]}, {v.co2Scale === 'power' ? `${v.fiscalHorsepower} CV` : `${v.co2GramsPerKm} g/km`}
                          {v.e85 ? ', E85' : ''}
                        </TableCell>
                        <TableCell>{POLLUTANT_SHORT[v.pollutantCategory]}</TableCell>
                        <TableCell>
                          {v.usedTo ? `Du ${formatDisplayDate(v.usedFrom)} au ${formatDisplayDate(v.usedTo)}` : `Depuis le ${formatDisplayDate(v.usedFrom)}`}
                          {v.exemption ? <span className="text-muted-foreground block text-xs">{EXEMPTION_LABELS[v.exemption]}</span> : null}
                        </TableCell>
                        <TableCell>
                          {v.holding === 'owned' ? 'Possédé' : v.holding === 'leased' ? 'Loué' : 'Remboursé'}
                          {v.fixedAssetLabel ? <span className="text-muted-foreground block text-xs">{v.fixedAssetLabel}</span> : null}
                          {v.claimantName ? <span className="text-muted-foreground block text-xs">{v.claimantName}</span> : null}
                        </TableCell>
                        {canWrite ? (
                          <TableCell className="text-right">
                            <Button variant="ghost" size="icon" aria-label={`Modifier ${v.registration}`} onClick={() => setEditing(v)}>
                              <Pencil aria-hidden />
                            </Button>
                            <Button variant="ghost" size="icon" aria-label={`Supprimer ${v.registration}`} onClick={() => setRemoving(v)}>
                              <Trash2 aria-hidden />
                            </Button>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          <AllocationStatementCard base={base} canExport={canExport} version={saved} />

          {data.years.map((year) => (
            <YearCard key={year.year} year={year} statementUrl={canExport ? `${base}/statement` : null} />
          ))}

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Ce que Kledg ne calcule pas</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-sm">
                {data.notCovered.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </>
      )}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Supprimer ${removing?.registration ?? 'ce véhicule'} du registre ?`}
        description="Ses taxes ne seront plus calculées et son amortissement ne sera plus plafonné sur la feuille de l’impôt sur les sociétés."
        confirmLabel="Supprimer"
        loading={deleting}
        onConfirm={remove}
      />
    </div>
  )
}
