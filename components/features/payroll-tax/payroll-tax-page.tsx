'use client'

import * as React from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowUpRight, FilePlus2, Info, Plus, Trash2 } from 'lucide-react'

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
import { Amount, DateDisplay, EmptyState, Field, PageHeader, StatCard } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import type { PayrollTaxView } from '@/lib/payroll-tax/load-payroll-tax.service'
import type { PayrollTaxEntryResult } from '@/lib/payroll-tax/prepare-payroll-tax-entry.service'
import { PAYROLL_TAX_EXEMPT_KINDS, PAYROLL_TAX_EXEMPT_LABELS, type PayrollTaxExemptKind } from '@/lib/payroll-tax/schemas'
import { formatBp, formatEuros, formatLawDay, formatPercent, lawToday } from '@/lib/utils/law-format'
import { annualReturnFigures, csgReductionBp, franchiseUpToCents, liabilityShareBp, payAccounts, paymentFrequencyFigures, payrollTaxRates, vatGroupShareBp } from './payroll-law-figures'

const LOAD_ERROR = 'La taxe sur les salaires ne s’est pas chargée. Réessayez dans un instant.'
const SAVE_ERROR = 'Les informations n’ont pas été enregistrées. Réessayez dans un instant.'

const LIABILITY: Record<PayrollTaxView['liability'], string> = {
  liable: 'Redevable',
  'not-liable': 'Non redevable',
  franchise: "Non redevable (chiffre d'affaires sous les seuils de la franchise)",
  'group-exempt': 'Exonérée (membre d’un assujetti unique, CGI art. 231 A)',
  unknown: 'À déterminer',
}
const LAW_NOT_HELD = 'règle non disponible pour cette année dans @kledg/law'

/** Territories of CGI art. 231, 5, with the single overseas rate of `year` read from @kledg/law. */
function territoryLabels(year: number): Record<PayrollTaxView['data']['territory'], string> {
  const rates = payrollTaxRates(year)
  const rate = (percent: number | null | undefined) => (percent == null ? '' : ` (${formatPercent(percent)})`)
  return {
    mainland: 'Métropole',
    guadeloupe_martinique_reunion: `Guadeloupe, Martinique, La Réunion${rate(rates?.guadeloupeMartiniqueReunion)}`,
    guyane_mayotte: `Guyane, Mayotte${rate(rates?.guyaneMayotte)}`,
  }
}
const TERRITORIES: Array<PayrollTaxView['data']['territory']> = ['mainland', 'guadeloupe_martinique_reunion', 'guyane_mayotte']
const EVENT: Record<'none' | NonNullable<PayrollTaxView['data']['event']>['kind'], string> = {
  none: 'Aucun',
  transfer_or_end: 'Cession ou cessation d’activité',
  death: 'Décès de l’employeur',
}
/** How the tax of `year` is paid, with the thresholds of CGI ann. III art. 369, 1 read from @kledg/law. */
function frequencyLabel(frequency: PayrollTaxView['frequency'], year: number): string {
  const f = paymentFrequencyFigures(year)
  if (!f) return `Rythme de paiement (CGI, annexe III, art. 369, 1) : ${LAW_NOT_HELD}`
  const quarterly = formatEuros(f.quarterlyFromCents)
  const monthly = formatEuros(f.monthlyAboveCents)
  if (frequency === 'monthly') return `Relevés 2501 mensuels (taxe de l’année précédente au-delà de ${monthly})`
  if (frequency === 'quarterly') return `Relevés 2501 trimestriels (taxe de l’année précédente de ${quarterly} à ${monthly})`
  return `Paiement annuel avec la 2502 (taxe de l’année précédente sous ${quarterly})`
}

/** Days and months of the 2502 after an event of `year` (CGI ann. III art. 369, 4), read from @kledg/law. */
function eventHint(year: number): string {
  const r = annualReturnFigures(year)
  if (!r) return `Déclaration 2502 après un événement (CGI, annexe III, art. 369, 4) : ${LAW_NOT_HELD}.`
  return `La déclaration 2502 est alors due dans les ${r.transferDays} jours (cession, cessation) ou dans les ${r.deathMonths} mois (décès), au plus tard le ${formatLawDay(r.latestDay).replace(/ \d{4}$/, '')} (CGI, annexe III, art. 369, 4).`
}

type Employee = PayrollTaxView['data']['employees'][number]
type Exemption = Employee['exemptions'][number]
type Sector = PayrollTaxView['data']['sectors'][number]
const MONTH_NAMES = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const WHOLE_YEAR = 'year'
const COMMON = 'common'
let nextId = 0
/** Cents as euros with two decimals, for a hint. */
const eurosText = (cents: number) => `${(cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`
const newId = () => `s${Date.now().toString(36)}${(nextId++).toString(36)}`

function Line({ label, value, hint, strong }: { label: string; value: React.ReactNode; hint?: string; strong?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div className="min-w-0">
        <p className={strong ? 'text-sm font-medium' : 'text-sm'}>{label}</p>
        {hint ? <p className="text-muted-foreground text-xs">{hint}</p> : null}
      </div>
      <span className={strong ? 'num shrink-0 text-sm font-medium' : 'num shrink-0 text-sm'}>{value}</span>
    </div>
  )
}

/** The exempt sums of an employee (CGI art. 231 bis), by kind, with the month they were paid in when the relevés 2501 must leave them out. */
function ExemptionsEditor({ prefix, year, exemptions, onChange, canWrite }: { prefix: string; year: number; exemptions: Exemption[]; onChange: (next: Exemption[]) => void; canWrite: boolean }) {
  const set = (i: number, patch: Partial<Exemption>) => onChange(exemptions.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  return (
    <div className="space-y-2 border-l pl-3">
      {exemptions.map((x, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[1fr_10rem_10rem_auto] sm:items-end">
          <Field label="Exonération" htmlFor={`${prefix}-kind-${i}`}>
            <Select value={x.kind} onValueChange={(v) => set(i, { kind: v as PayrollTaxExemptKind })} disabled={!canWrite}>
              <SelectTrigger id={`${prefix}-kind-${i}`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAYROLL_TAX_EXEMPT_KINDS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {PAYROLL_TAX_EXEMPT_LABELS[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Somme exonérée" htmlFor={`${prefix}-pay-${i}`}>
            <AmountInput id={`${prefix}-pay-${i}`} value={x.payCents} onValueChange={(v) => set(i, { payCents: v ?? 0 })} disabled={!canWrite} />
          </Field>
          <Field label="Mois de versement" htmlFor={`${prefix}-month-${i}`}>
            <Select value={x.month ?? WHOLE_YEAR} onValueChange={(v) => set(i, { month: v === WHOLE_YEAR ? null : v })} disabled={!canWrite}>
              <SelectTrigger id={`${prefix}-month-${i}`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={WHOLE_YEAR}>Non précisé (2502 seulement)</SelectItem>
                {MONTH_NAMES.map((m, k) => (
                  <SelectItem key={m} value={`${year}-${String(k + 1).padStart(2, '0')}`}>
                    {m} {year}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Button variant="ghost" size="icon" aria-label="Retirer l’exonération" onClick={() => onChange(exemptions.filter((_, j) => j !== i))} disabled={!canWrite}>
            <Trash2 aria-hidden />
          </Button>
        </div>
      ))}
      {canWrite && exemptions.length < 10 ? (
        <Button variant="ghost" size="sm" onClick={() => onChange([...exemptions, { kind: PAYROLL_TAX_EXEMPT_KINDS[0], payCents: 0, month: null }])}>
          <Plus aria-hidden />
          Ajouter une exonération
        </Button>
      ) : null}
    </div>
  )
}

function InputsCard({ companyId, view, canWrite, onSaved }: { companyId: string; view: PayrollTaxView; canWrite: boolean; onSaved: () => void }) {
  // The employees of the payroll of Kledg come with their payslips; their row holds the months outside Kledg only
  const [employees, setEmployees] = React.useState<Employee[]>(() => view.employeeBases.map((b) => ({ id: b.id.startsWith('payroll:') ? newId() : b.id, label: b.label, baseCents: b.enteredCents, employeeId: b.employeeId, exemptions: view.data.employees.find((d) => d.id === b.id)?.exemptions ?? [], sectorId: b.sectorId })))
  const [sectors, setSectors] = React.useState<Sector[]>(view.data.sectors)
  const exemptOf = (id: string) => view.employeeBases.find((b) => b.id === id)?.exemptCents ?? 0
  const payslipsOf = (employeeId: string | null) => (employeeId ? (view.employeeBases.find((b) => b.employeeId === employeeId)?.payslipsCents ?? 0) : null)
  const [association, setAssociation] = React.useState(view.data.association)
  const [ratio, setRatio] = React.useState(view.data.ratioPercent === null ? '' : String(view.data.ratioPercent).replace('.', ','))
  const [previous, setPrevious] = React.useState<number | null>(view.data.previousYearTaxCents)
  const [territory, setTerritory] = React.useState(view.data.territory)
  const [groupMember, setGroupMember] = React.useState(view.data.vatGroup !== null)
  const [groupDeductible, setGroupDeductible] = React.useState<number | null>(view.data.vatGroup?.deductibleTurnoverCents ?? null)
  const [groupTaxable, setGroupTaxable] = React.useState<number | null>(view.data.vatGroup?.taxableTurnoverCents ?? null)
  const groupShare = vatGroupShareBp(`${view.year}-12-31`)
  const csgReduction = csgReductionBp(view.year)
  const groupShareHint =
    groupShare === null ? `Exonération des membres d’un assujetti unique (CGI, art. 231 A) : ${LAW_NOT_HELD}.` : `L’exonération demande au moins ${formatBp(groupShare)}, et que la société ne soit pas redevable seule.`
  const [eventKind, setEventKind] = React.useState<keyof typeof EVENT>(view.data.event?.kind ?? 'none')
  const [eventDate, setEventDate] = React.useState(view.data.event?.date ?? '')
  const [refund, setRefund] = React.useState<number | null>(view.data.surplus?.refundCents || null)
  const [imputation, setImputation] = React.useState<number | null>(view.data.surplus?.imputationCents || null)
  const [carryForward, setCarryForward] = React.useState<number | null>(view.data.surplus?.carryForwardCents || null)
  const [saving, setSaving] = React.useState(false)

  const save = async () => {
    const typed = ratio.trim().replace(',', '.')
    const ratioPercent = typed === '' ? null : Number(typed)
    if (ratioPercent !== null && !(/^\d{1,3}(\.\d{1,2})?$/.test(typed) && ratioPercent >= 0 && ratioPercent <= 100)) {
      toast.error('Le rapport est un pourcentage de 0 à 100, avec deux décimales au plus.')
      return
    }
    if (eventKind !== 'none' && !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
      toast.error('Indiquez la date de la cession, de la cessation ou du décès.')
      return
    }
    const vatGroup = groupMember ? { deductibleTurnoverCents: groupDeductible ?? 0, taxableTurnoverCents: groupTaxable ?? 0 } : null
    const event = eventKind === 'none' ? null : { kind: eventKind, date: eventDate }
    // Lines 22, 22 bis and 23 of the 2502: nothing typed, no use of the surplus said
    const surplus = refund === null && imputation === null && carryForward === null ? null : { refundCents: refund ?? 0, imputationCents: imputation ?? 0, carryForwardCents: carryForward ?? 0 }
    setSaving(true)
    try {
      await sendJson(
        `/api/companies/${encodeURIComponent(companyId)}/payroll-tax`,
        'PUT',
        { year: view.year, data: { employees: employees.map((e) => ({ ...e, sectorId: e.sectorId && sectors.some((x) => x.id === e.sectorId) ? e.sectorId : null, exemptions: e.exemptions.filter((x) => x.payCents > 0) })), sectors, association, ratioPercent, previousYearTaxCents: previous, territory, vatGroup, event, surplus, note: view.data.note } },
        SAVE_ERROR,
      )
      toast.success(`Taxe sur les salaires ${view.year} enregistrée`)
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
          <h2>Rémunérations {view.year}</h2>
        </CardTitle>
        <CardDescription>
          Les bulletins calculés par Kledg donnent la base de chaque salarié de la paie (rémunérations retenues pour la CSG, avantages en nature compris, sans l’abattement {csgReduction === null ? 'de la CSG' : `de ${formatBp(csgReduction)}`})&nbsp;: saisissez seulement les mois payés hors de Kledg, et la base annuelle des autres salariés. Les tranches s’appliquent salarié par salarié.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {employees.map((e, i) => (
          <div key={e.id} className="space-y-2">
          <div className={sectors.length > 0 ? 'grid gap-2 sm:grid-cols-[1fr_12rem_12rem_auto] sm:items-end' : 'grid gap-2 sm:grid-cols-[1fr_12rem_auto] sm:items-end'}>
            <Field label="Salarié" htmlFor={`ts-label-${e.id}`}>
              <Input id={`ts-label-${e.id}`} value={e.label} onChange={(ev) => setEmployees(employees.map((x, j) => (j === i ? { ...x, label: ev.target.value } : x)))} disabled={!canWrite || e.employeeId !== null} />
            </Field>
            <Field
              label={e.employeeId ? 'Mois hors de Kledg' : 'Base annuelle'}
              htmlFor={`ts-base-${e.id}`}
              hint={
                [
                  e.employeeId ? `Bulletins de Kledg : ${eurosText(payslipsOf(e.employeeId) ?? 0)}, total ${eurosText((payslipsOf(e.employeeId) ?? 0) + e.baseCents)}.` : null,
                  exemptOf(e.id) > 0 ? `Dont ${eurosText(exemptOf(e.id))} exonérés hors base (${e.exemptions.map((x) => PAYROLL_TAX_EXEMPT_LABELS[x.kind]).join('\u00a0; ')}).` : null,
                ]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
            >
              <AmountInput id={`ts-base-${e.id}`} value={e.baseCents} onValueChange={(v) => setEmployees(employees.map((x, j) => (j === i ? { ...x, baseCents: v ?? 0 } : x)))} disabled={!canWrite} />
            </Field>
            {sectors.length > 0 ? (
              <Field label="Secteur" htmlFor={`ts-sector-${e.id}`}>
                <Select value={e.sectorId && sectors.some((x) => x.id === e.sectorId) ? e.sectorId : COMMON} onValueChange={(v) => setEmployees(employees.map((x, j) => (j === i ? { ...x, sectorId: v === COMMON ? null : v } : x)))} disabled={!canWrite}>
                  <SelectTrigger id={`ts-sector-${e.id}`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={COMMON}>Personnel commun</SelectItem>
                    {sectors.map((x) => (
                      <SelectItem key={x.id} value={x.id}>
                        {x.label || 'Secteur sans nom'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            <Button variant="ghost" size="icon" aria-label={`Retirer ${e.label || 'le salarié'}`} onClick={() => setEmployees(employees.filter((_, j) => j !== i))} disabled={!canWrite}>
              <Trash2 aria-hidden />
            </Button>
          </div>
          <ExemptionsEditor prefix={`ts-exempt-${e.id}`} year={view.year} exemptions={e.exemptions} onChange={(next) => setEmployees(employees.map((x, j) => (j === i ? { ...x, exemptions: next } : x)))} canWrite={canWrite} />
          </div>
        ))}
        {canWrite ? (
          <Button variant="outline" size="sm" onClick={() => setEmployees([...employees, { id: newId(), label: `Salarié ${employees.length + 1}`, baseCents: 0, employeeId: null, exemptions: [], sectorId: null }])}>
            <Plus aria-hidden />
            Ajouter un salarié
          </Button>
        ) : null}
        <div className="space-y-2">
          <p className="text-sm font-medium">Secteurs distincts au regard de la TVA</p>
          <p className="text-muted-foreground text-xs">
            Si la société a des secteurs distincts pour ses droits à déduction de TVA (ou une activité hors du champ de la TVA), chaque secteur a son propre rapport, calculé sur ses recettes {view.year - 1}, appliqué aux salariés qui lui sont affectés de manière permanente et exclusive. Le personnel commun garde le rapport général (BOI-TPS-TS-20-30, § 190 et § 200). Trois secteurs au plus, comme les colonnes de la 2502.
          </p>
          {sectors.map((x, i) => (
            <div key={x.id} className="grid gap-2 sm:grid-cols-[1fr_12rem_12rem_auto] sm:items-end">
              <Field label="Secteur" htmlFor={`ts-sector-label-${x.id}`}>
                <Input id={`ts-sector-label-${x.id}`} value={x.label} onChange={(ev) => setSectors(sectors.map((y, j) => (j === i ? { ...y, label: ev.target.value } : y)))} disabled={!canWrite} />
              </Field>
              <Field label={`Recettes ${view.year - 1}`} htmlFor={`ts-sector-total-${x.id}`}>
                <AmountInput id={`ts-sector-total-${x.id}`} value={x.totalReceiptsCents} onValueChange={(v) => setSectors(sectors.map((y, j) => (j === i ? { ...y, totalReceiptsCents: v ?? 0 } : y)))} disabled={!canWrite} />
              </Field>
              <Field label="Dont sans droit à déduction" htmlFor={`ts-sector-nd-${x.id}`}>
                <AmountInput id={`ts-sector-nd-${x.id}`} value={x.nonDeductibleReceiptsCents} onValueChange={(v) => setSectors(sectors.map((y, j) => (j === i ? { ...y, nonDeductibleReceiptsCents: v ?? 0 } : y)))} disabled={!canWrite} />
              </Field>
              <Button variant="ghost" size="icon" aria-label={`Retirer ${x.label || 'le secteur'}`} onClick={() => setSectors(sectors.filter((_, j) => j !== i))} disabled={!canWrite}>
                <Trash2 aria-hidden />
              </Button>
            </div>
          ))}
          {canWrite && sectors.length < 3 ? (
            <Button variant="outline" size="sm" onClick={() => setSectors([...sectors, { id: newId(), label: `Secteur ${sectors.length + 1}`, totalReceiptsCents: 0, nonDeductibleReceiptsCents: 0 }])}>
              <Plus aria-hidden />
              Ajouter un secteur
            </Button>
          ) : null}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Rapport d’assujettissement saisi" htmlFor="ts-ratio" optional hint="Part des recettes sans droit à déduction, en pourcentage (10,4 par exemple), pour une première année ou des recettes hors du champ de la TVA. Vide : d’après les comptes de l’année précédente.">
            <Input id="ts-ratio" inputMode="decimal" value={ratio} onChange={(e) => setRatio(e.target.value)} disabled={!canWrite} />
          </Field>
          <Field label="Taxe de l’année précédente" htmlFor="ts-previous" optional hint="Si Kledg ne la calcule pas : elle fixe la fréquence des relevés.">
            <AmountInput id="ts-previous" value={previous} onValueChange={setPrevious} disabled={!canWrite} />
          </Field>
        </div>
        {view.computation?.balance && (view.computation.balance.surplusCents > 0 || view.data.surplus) ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Excédent remboursé (ligne 22)" htmlFor="ts-surplus-refund" optional>
              <AmountInput id="ts-surplus-refund" value={refund} onValueChange={setRefund} disabled={!canWrite} />
            </Field>
            <Field label="Excédent imputé sur une échéance (ligne 22 bis)" htmlFor="ts-surplus-imputation" optional>
              <AmountInput id="ts-surplus-imputation" value={imputation} onValueChange={setImputation} disabled={!canWrite} />
            </Field>
            <Field label="Excédent reporté sur le relevé de janvier (ligne 23)" htmlFor="ts-surplus-carry" optional hint="Il compte dans les acomptes versés (ligne 18) de la déclaration de l’année suivante.">
              <AmountInput id="ts-surplus-carry" value={carryForward} onValueChange={setCarryForward} disabled={!canWrite} />
            </Field>
          </div>
        ) : null}
        <div className="flex items-center gap-2">
          <Checkbox id="ts-association" checked={association} onCheckedChange={(c) => setAssociation(c === true)} disabled={!canWrite} />
          <Label htmlFor="ts-association" className="font-normal">
            Association, fondation, syndicat ou mutuelle&nbsp;: abattement de l’article 1679 A du CGI
          </Label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Lieu d’établissement de l’employeur" htmlFor="ts-territory" hint="Outre-mer, un taux unique remplace le barème, sans taux majorés (CGI, art. 231, 2 bis et 5).">
            <Select value={territory} onValueChange={(v) => setTerritory(v as typeof territory)} disabled={!canWrite}>
              <SelectTrigger id="ts-territory" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TERRITORIES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {territoryLabels(view.year)[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label={`Événement de l’année ${view.year}`} htmlFor="ts-event" hint={eventHint(view.year)}>
            <Select value={eventKind} onValueChange={(v) => setEventKind(v as keyof typeof EVENT)} disabled={!canWrite}>
              <SelectTrigger id="ts-event" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(EVENT) as Array<keyof typeof EVENT>).map((k) => (
                  <SelectItem key={k} value={k}>
                    {EVENT[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          {eventKind !== 'none' ? (
            <Field label="Date de l’événement" htmlFor="ts-event-date">
              <DateInput id="ts-event-date" value={eventDate} onValueChange={setEventDate} disabled={!canWrite} />
            </Field>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <Checkbox id="ts-vat-group" checked={groupMember} onCheckedChange={(c) => setGroupMember(c === true)} disabled={!canWrite} />
          <Label htmlFor="ts-vat-group" className="font-normal">
            Membre d’un assujetti unique à la TVA (groupe TVA)&nbsp;: exonération de l’article 231 A du CGI
          </Label>
        </div>
        {groupMember ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={`Chiffre d’affaires du groupe ouvrant droit à déduction en ${view.year - 1}`} htmlFor="ts-group-deductible">
              <AmountInput id="ts-group-deductible" value={groupDeductible} onValueChange={setGroupDeductible} disabled={!canWrite} />
            </Field>
            <Field label={`Chiffre d’affaires imposable à la TVA du groupe en ${view.year - 1}`} htmlFor="ts-group-taxable" hint={groupShareHint}>
              <AmountInput id="ts-group-taxable" value={groupTaxable} onValueChange={setGroupTaxable} disabled={!canWrite} />
            </Field>
          </div>
        ) : null}
        {canWrite ? (
          <div className="flex justify-end">
            <Button onClick={() => void save()} loading={saving}>
              Enregistrer
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

/**
 * Taxe sur les salaires (docs/organisme-de-formation.md): liability and
 * rapport from the revenue of the year before, the computation of the 2502
 * from the annual base of each employee, the schedule of the relevés, the
 * draft entry. Kledg prepares; the employer files and pays on impots.gouv.fr.
 */
export function PayrollTaxPage({ companyId }: { companyId: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { can } = useCompanyAccess()
  const canWrite = can({ entries: ['create'] })
  const yearParam = searchParams?.get('annee') ?? ''
  const base = `/api/companies/${encodeURIComponent(companyId)}/payroll-tax`
  const { data, error, loading, reload } = useJson<PayrollTaxView>(`${base}${/^\d{4}$/.test(yearParam) ? `?year=${yearParam}` : ''}`, LOAD_ERROR)
  const view = data && (!yearParam || String(data.year) === yearParam) ? data : null
  const [busy, setBusy] = React.useState(false)

  const chooseYear = (year: string) => {
    const params = new URLSearchParams(searchParams?.toString() ?? '')
    params.set('annee', year)
    router.replace(`${pathname}?${params.toString()}`)
  }
  const prepare = async () => {
    if (!view) return
    setBusy(true)
    try {
      const result = await sendJson<PayrollTaxEntryResult>(`${base}/entries`, 'POST', { year: view.year }, 'L’écriture n’a pas été préparée. Réessayez dans un instant.')
      if (result) toast.success(result.message)
      reload()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const c = view?.computation ?? null
  const releveOf = (key: string) => view?.releves.find((r) => r.key === key)
  const liabilityShare = liabilityShareBp(view ? `${view.year}-12-31` : lawToday())
  const rates = view ? payrollTaxRates(view.year) : null
  const franchise = view ? franchiseUpToCents(view.year) : null
  const key = view ? `${view.year}:${JSON.stringify(view.data)}` : ''

  return (
    <div className="space-y-6">
      <PageHeader
        title="Taxe sur les salaires"
        description={`Due par les employeurs qui ne sont pas soumis à la TVA sur au moins ${liabilityShare === null ? 'la part légale' : formatBp(liabilityShare)} de leur chiffre d’affaires de l’année précédente, comme un organisme de formation exonéré. Vous déclarez et payez sur impots.gouv.fr.`}
      />
      <Alert role="note">
        <Info aria-hidden />
        <AlertTitle>Kledg prépare, vous payez</AlertTitle>
        <AlertDescription>
          <p>Les relevés 2501 et la déclaration 2502 se déposent et se paient en ligne dans votre espace professionnel. Kledg ne dépose et ne paie rien.</p>
        </AlertDescription>
      </Alert>

      {error ? (
        <EmptyState bordered title="La taxe ne s’est pas chargée" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
      ) : !view || loading ? (
        <div aria-busy className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : (
        <>
          <div className="w-full space-y-2 sm:w-48">
            <Label htmlFor="payroll-tax-year">Année</Label>
            <Select value={String(view.year)} onValueChange={chooseYear}>
              <SelectTrigger id="payroll-tax-year" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {view.years.map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <section className="grid gap-3 sm:grid-cols-3" aria-label="En bref">
            <StatCard
              label={`Situation ${view.year}`}
              value={LIABILITY[view.liability]}
              hint={view.ratio.exactBasisPoints !== null ? `Recettes ${view.reference.year} sans droit à déduction : ${(view.ratio.exactBasisPoints / 100).toLocaleString('fr-FR')} %` : undefined}
            />
            <StatCard label="Rapport appliqué" value={`${view.ratio.appliedPercent} %`} hint={view.ratio.source === 'entered' ? 'Saisi' : view.ratio.source === 'books' ? `Arrondi à l’unité inférieure : ${view.ratio.truncatedPercent} %` : undefined} />
            <StatCard label={`Taxe due ${view.year}`} value={c ? <Amount value={euros(c.dueCents)} decimals={0} /> : 'Non calculée'} hint={view.liability === 'liable' ? frequencyLabel(view.frequency, view.year) : undefined} />
          </section>

          {view.hints.map((hint) => (
            <Alert key={hint} role="note">
              <Info aria-hidden />
              <AlertDescription>
                <p>{hint}</p>
              </AlertDescription>
            </Alert>
          ))}

          <InputsCard key={`inputs-${key}`} companyId={companyId} view={view} canWrite={canWrite} onSaved={reload} />

          {c ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Calcul de la déclaration 2502</h2>
                </CardTitle>
                <CardDescription>Bases additionnées par tranche puis arrondies à l’euro, chaque taxe arrondie à l’euro, rapport appliqué au total (notice 2502).</CardDescription>
              </CardHeader>
              <CardContent className="divide-y">
                <Line label="A. Rémunérations imposables" value={<Amount value={euros(c.baseCents)} decimals={0} />} />
                {view.data.territory === 'mainland' ? (
                  <>
                    <Line label="A1. Fraction entre le premier et le second seuil" value={<Amount value={euros(c.firstBracketCents)} decimals={0} />} />
                    <Line label="A2. Fraction au-delà du second seuil" value={<Amount value={euros(c.secondBracketCents)} decimals={0} />} />
                    <Line label={rates ? `Taxe à ${formatPercent(rates.normal)} sur A` : 'Taxe sur A'} value={<Amount value={euros(c.taxBaseCents)} decimals={0} />} />
                    <Line label={rates ? `Majoration de ${formatPercent(rates.first - rates.normal)} sur A1 (taux de ${formatPercent(rates.first)})` : 'Majoration sur A1'} value={<Amount value={euros(c.taxFirstCents)} decimals={0} />} />
                    <Line label={rates ? `Majoration de ${formatPercent(rates.second - rates.normal)} sur A2 (taux de ${formatPercent(rates.second)})` : 'Majoration sur A2'} value={<Amount value={euros(c.taxSecondCents)} decimals={0} />} />
                  </>
                ) : (
                  <Line
                    label={`Taxe à ${(c.baseRateHundredths / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} % sur A`}
                    value={<Amount value={euros(c.taxBaseCents)} decimals={0} />}
                    hint="Taux unique outre-mer, sans taux majorés (CGI, art. 231, 2 bis et 5)"
                  />
                )}
                <Line label="Total" value={<Amount value={euros(c.grossCents)} decimals={0} />} />
                {c.regularisation ? (
                  <Line
                    label="Majoration de l’année (régularisation annuelle)"
                    value={<Amount value={euros(c.regularisation.increaseCents)} />}
                    hint={`Taux majorés sur la rémunération de l’année de chaque salarié, sur ${c.regularisation.months} mois d’application (CGI, annexe II, art. 143), avant le rapport. Les lignes A1 et A2 la donnent à l’euro près.`}
                  />
                ) : null}
                {c.columns ? (
                  <>
                    {c.columns.map((col) => (
                      <Line
                        key={col.sectorId ?? COMMON}
                        label={`${col.label}\u00a0: taxe de ${eurosText(col.grossCents)} au rapport de ${col.ratioPercent}\u00a0%`}
                        value={<Amount value={euros(col.afterRatioCents)} decimals={0} />}
                        hint={`Rémunérations ${eurosText(col.baseCents)}${col.sectorId ? `, rapport propre du secteur${view.sectors?.rows.find((r) => r.id === col.sectorId)?.exactRatioPercent != null ? ` (${formatPercent(view.sectors!.rows.find((r) => r.id === col.sectorId)!.exactRatioPercent!)} exact, arrondi à l’unité inférieure)` : ''}` : ', rapport général'}`}
                      />
                    ))}
                    <Line label="Total des colonnes après le rapport (ligne 13)" value={<Amount value={euros(c.afterRatioCents)} decimals={0} />} />
                  </>
                ) : (
                  <Line label={`Après le rapport de ${c.ratioPercent} %`} value={<Amount value={euros(c.afterRatioCents)} decimals={0} />} />
                )}
                <Line label={c.franchise ? (franchise === null ? 'Franchise' : `Franchise (${formatEuros(franchise)} ou moins)`) : 'Décote'} value={<Amount value={euros(c.decoteCents)} decimals={0} />} hint="CGI, art. 1679" />
                {view.data.association ? <Line label="Abattement des associations" value={<Amount value={euros(c.abatementCents)} decimals={0} />} hint="CGI, art. 1679 A, après franchise et décote" /> : null}
                <Line label="Taxe due" value={<Amount value={euros(c.dueCents)} decimals={0} />} strong />
                {c.balance ? (
                  <>
                    <Line
                      label="Acomptes versés (ligne 18)"
                      value={<Amount value={euros(c.balance.instalmentsPaidCents)} decimals={0} />}
                      hint={
                        view.instalmentsPaid.from === null && view.instalmentsPaid.carriedCents === 0
                          ? 'Aucun paiement de relevé 2501 trouvé dans les comptes ni noté sur les échéances'
                          : `${view.instalmentsPaid.from === 'books' ? 'Relevés 2501 payés, d’après les comptes 6311 et 447' : view.instalmentsPaid.from === 'deadlines' ? 'Relevés 2501 notés payés sur les échéances' : 'Aucun relevé payé'}${view.instalmentsPaid.carriedCents > 0 ? `, plus l’excédent reporté de ${view.year - 1}` : ''}`
                      }
                    />
                    <Line label="Reste à payer (ligne 20)" value={<Amount value={euros(c.balance.toPayCents)} decimals={0} />} strong />
                    {c.balance.surplusCents > 0 ? <Line label="Excédent (ligne 21)" value={<Amount value={euros(c.balance.surplusCents)} decimals={0} />} /> : null}
                  </>
                ) : null}
                <Line label={`Salaires bruts des comptes ${payAccounts().staff} et ${payAccounts().exploitant}`} value={<Amount value={euros(view.booksSalariesCents)} />} hint={`Bases saisies : ${(view.enteredBasesCents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} €`} />
              </CardContent>
            </Card>
          ) : null}

          {view.schedule.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Échéances</h2>
                </CardTitle>
                <CardDescription>{frequencyLabel(view.frequency, view.year)}. Elles figurent aussi dans le calendrier des échéances une fois les rémunérations enregistrées.</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="divide-y text-sm">
                  {view.schedule.map((d) => (
                    <li key={d.key} className="flex justify-between gap-4 py-2">
                      <span>
                        {d.label}
                        {releveOf(d.key) ? (
                          <span className="text-muted-foreground">
                            {' '}
                            : <Amount value={euros(releveOf(d.key)!.taxCents)} decimals={0} /> d’après les bulletins de la période
                          </span>
                        ) : null}
                      </span>
                      <span>
                        <DateDisplay value={d.date} />
                        {d.extendedDate ? <span className="text-muted-foreground"> (admis jusqu’au <DateDisplay value={d.extendedDate} />)</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          {c ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" asChild>
                <a href={`/api/companies/${companyId}/payroll-tax/export?year=${view.year}&format=pdf`}>Données de la 2502 (PDF)</a>
              </Button>
              <Button variant="outline" size="sm" asChild>
                <a href={`/api/companies/${companyId}/payroll-tax/export?year=${view.year}&format=csv`}>Données de la 2502 (CSV)</a>
              </Button>
              <span className="text-muted-foreground text-xs">À reporter sur impots.gouv.fr&nbsp;: Kledg ne dépose rien.</span>
            </div>
          ) : null}

          {canWrite && c && c.dueCents > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => void prepare()} loading={busy}>
                <FilePlus2 aria-hidden />
                Préparer l’écriture
              </Button>
              <span className="text-muted-foreground text-xs">
                Brouillon au 31/12/{view.year}, journal OD, 6311 au débit et 447 au crédit, jamais validé par Kledg.
                {view.draft.entryId ? (
                  <>
                    {' '}
                    <Link href={`/${companyId}/entries/${view.draft.entryId}`} className="text-link underline-offset-4 hover:underline">
                      {view.draft.reference} ({view.draft.status === 'validated' ? 'validée' : 'brouillon'} {view.draft.entryNumber})
                    </Link>
                  </>
                ) : null}
              </span>
            </div>
          ) : null}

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
              <p className="text-muted-foreground mt-3 text-xs">
                Non couverts&nbsp;: les exonérations des apprentis, des salariés recrutés pour une manifestation de bienfaisance, des employés de maison et des impatriés (CGI, art. 231 bis I, L, P et Q), la répartition des relevés 2501 par secteur, et une période des taux majorés plus courte que l’année.
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
