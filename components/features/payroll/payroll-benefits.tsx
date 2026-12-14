'use client'

import * as React from 'react'

import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { AmountInput } from '@/components/ui/amount-input'
import { Field } from '@/components/shared'
import type { ContractBenefits } from '@/lib/payroll/benefits-in-kind'

/** The form of the benefits in kind of a contract: housing, vehicle and NTIC tools, valued each month by Kledg. */
export interface BenefitsForm {
  housing: boolean
  rooms: string
  vehicle: boolean
  providedOn: string
  vehicleMethod: 'flat' | 'actual'
  leased: boolean
  olderThanFiveYears: boolean
  fuelPaidByEmployer: boolean
  fuelInFlatRate: boolean
  electricEligible: boolean
  purchaseCost: number | null
  yearlyLeaseCost: number | null
  yearlyFuel: number | null
  yearlyInsurance: number | null
  ntic: boolean
  nticMethod: 'flat' | 'actual'
  nticCost: number | null
  nticActual: number | null
}

export function benefitsForm(b: ContractBenefits | null): BenefitsForm {
  const v = b?.vehicle
  return {
    housing: Boolean(b?.housing),
    rooms: b?.housing ? String(b.housing.rooms) : '1',
    vehicle: Boolean(v),
    providedOn: v?.providedOn ?? '',
    vehicleMethod: v?.method ?? 'flat',
    leased: v?.leased ?? false,
    olderThanFiveYears: v?.olderThanFiveYears ?? false,
    fuelPaidByEmployer: v?.fuelPaidByEmployer ?? false,
    fuelInFlatRate: v?.fuelInFlatRate ?? false,
    electricEligible: v?.electricEligible ?? false,
    purchaseCost: v?.purchaseCostCents ?? null,
    yearlyLeaseCost: v?.yearlyLeaseCostCents ?? null,
    yearlyFuel: v?.yearlyFuelCents ?? null,
    yearlyInsurance: v?.yearlyInsuranceAndMaintenanceCents ?? null,
    ntic: Boolean(b?.ntic),
    nticMethod: b?.ntic?.method ?? 'flat',
    nticCost: b?.ntic?.costCents ?? null,
    nticActual: b?.ntic?.actualYearlyCents ?? null,
  }
}

const cents = (v: number | null) => (v === null ? undefined : v)

/** The benefits to send, null when the contract gives none. */
export function benefitsBody(f: BenefitsForm): ContractBenefits | null {
  const out: ContractBenefits = {}
  if (f.housing) out.housing = { rooms: Math.max(1, Math.round(Number(f.rooms) || 1)) }
  if (f.vehicle)
    out.vehicle = {
      providedOn: f.providedOn,
      method: f.vehicleMethod,
      leased: f.leased,
      olderThanFiveYears: f.olderThanFiveYears,
      fuelPaidByEmployer: f.fuelPaidByEmployer,
      fuelInFlatRate: f.fuelPaidByEmployer && f.vehicleMethod === 'flat' ? f.fuelInFlatRate : undefined,
      electricEligible: f.electricEligible,
      purchaseCostCents: f.leased ? undefined : cents(f.purchaseCost),
      yearlyLeaseCostCents: f.leased ? cents(f.yearlyLeaseCost) : undefined,
      yearlyFuelCents: f.fuelPaidByEmployer ? cents(f.yearlyFuel) : undefined,
      yearlyInsuranceAndMaintenanceCents: f.vehicleMethod === 'actual' && !f.leased ? cents(f.yearlyInsurance) : undefined,
    }
  if (f.ntic) out.ntic = { method: f.nticMethod, costCents: f.nticCost ?? 0, actualYearlyCents: f.nticMethod === 'actual' ? cents(f.nticActual) : undefined }
  return Object.keys(out).length ? out : null
}

function Check({ id, checked, onChange, children }: { id: string; checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 self-end pb-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(c) => onChange(c === true)} />
      <Label htmlFor={id} className="font-normal">
        {children}
      </Label>
    </div>
  )
}

function Method({ id, value, onChange }: { id: string; value: 'flat' | 'actual'; onChange: (v: 'flat' | 'actual') => void }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as 'flat' | 'actual')}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="flat">Forfait</SelectItem>
        <SelectItem value="actual">Dépenses réelles</SelectItem>
      </SelectContent>
    </Select>
  )
}

/**
 * Housing, vehicle and NTIC tools provided under the contract, valued each month under the arrêté du 25 février
 * 2025 (art. 2, 3 and 5) with @kledg/law. Meals are entered with the elements of each month.
 */
export function BenefitsFields({ form, set }: { form: BenefitsForm; set: (patch: Partial<BenefitsForm>) => void }) {
  return (
    <fieldset className="grid gap-3 sm:col-span-3 sm:grid-cols-3">
      <legend className="mb-1 text-sm font-medium">Avantages en nature</legend>
      <p className="text-muted-foreground text-xs sm:col-span-3">Évalués chaque mois selon l’arrêté du 25 février 2025 et ajoutés au brut du bulletin. Les repas se saisissent avec les éléments du mois.</p>
      <Check id="ben-housing" checked={form.housing} onChange={(housing) => set({ housing })}>
        Logement fourni
      </Check>
      {form.housing ? (
        <Field label="Nombre de pièces principales" htmlFor="ben-rooms" hint="Forfait selon le salaire et les pièces (art. 2).">
          <Input id="ben-rooms" inputMode="numeric" value={form.rooms} onChange={(e) => set({ rooms: e.target.value })} />
        </Field>
      ) : null}
      <div className="sm:col-span-3" />
      <Check id="ben-vehicle" checked={form.vehicle} onChange={(vehicle) => set({ vehicle })}>
        Véhicule de fonction (usage privé)
      </Check>
      {form.vehicle ? (
        <>
          <Field label="Mis à disposition le" htmlFor="ben-provided">
            <DateInput id="ben-provided" value={form.providedOn} onValueChange={(providedOn) => set({ providedOn })} />
          </Field>
          <Field label="Évaluation" htmlFor="ben-vehicle-method">
            <Method id="ben-vehicle-method" value={form.vehicleMethod} onChange={(vehicleMethod) => set({ vehicleMethod })} />
          </Field>
          <Check id="ben-leased" checked={form.leased} onChange={(leased) => set({ leased })}>
            Loué (location ou crédit-bail)
          </Check>
          {form.leased ? (
            <Field label="Coût annuel de la location TTC" htmlFor="ben-lease" hint="Location, entretien et assurance.">
              <AmountInput id="ben-lease" value={form.yearlyLeaseCost} onValueChange={(yearlyLeaseCost) => set({ yearlyLeaseCost })} />
            </Field>
          ) : (
            <>
              <Field label="Coût d’achat TTC" htmlFor="ben-purchase">
                <AmountInput id="ben-purchase" value={form.purchaseCost} onValueChange={(purchaseCost) => set({ purchaseCost })} />
              </Field>
              <Check id="ben-old" checked={form.olderThanFiveYears} onChange={(olderThanFiveYears) => set({ olderThanFiveYears })}>
                Véhicule de plus de cinq ans
              </Check>
            </>
          )}
          {form.vehicleMethod === 'actual' && !form.leased ? (
            <Field label="Assurance et entretien annuels TTC" htmlFor="ben-insurance">
              <AmountInput id="ben-insurance" value={form.yearlyInsurance} onValueChange={(yearlyInsurance) => set({ yearlyInsurance })} />
            </Field>
          ) : null}
          <Check id="ben-fuel" checked={form.fuelPaidByEmployer} onChange={(fuelPaidByEmployer) => set({ fuelPaidByEmployer })}>
            Carburant payé par la société
          </Check>
          {form.fuelPaidByEmployer && form.vehicleMethod === 'flat' ? (
            <Check id="ben-fuel-flat" checked={form.fuelInFlatRate} onChange={(fuelInFlatRate) => set({ fuelInFlatRate })}>
              Carburant compris dans le forfait global
            </Check>
          ) : null}
          {form.fuelPaidByEmployer && !(form.vehicleMethod === 'flat' && form.fuelInFlatRate) ? (
            <Field label="Carburant de l’année TTC" htmlFor="ben-fuel-cost">
              <AmountInput id="ben-fuel-cost" value={form.yearlyFuel} onValueChange={(yearlyFuel) => set({ yearlyFuel })} />
            </Field>
          ) : null}
          <Check id="ben-electric" checked={form.electricEligible} onChange={(electricEligible) => set({ electricEligible })}>
            Électrique éligible à l’abattement (C. énergie, art. D251-1)
          </Check>
        </>
      ) : null}
      <div className="sm:col-span-3" />
      <Check id="ben-ntic" checked={form.ntic} onChange={(ntic) => set({ ntic })}>
        Outils numériques (usage privé)
      </Check>
      {form.ntic ? (
        <>
          <Field label="Évaluation" htmlFor="ben-ntic-method">
            <Method id="ben-ntic-method" value={form.nticMethod} onChange={(nticMethod) => set({ nticMethod })} />
          </Field>
          <Field label="Coût d’achat ou abonnement annuel TTC" htmlFor="ben-ntic-cost" hint="Forfait de 10 % par an (art. 5).">
            <AmountInput id="ben-ntic-cost" value={form.nticCost} onValueChange={(nticCost) => set({ nticCost })} />
          </Field>
          {form.nticMethod === 'actual' ? (
            <Field label="Dépenses réelles de l’usage privé par an" htmlFor="ben-ntic-actual">
              <AmountInput id="ben-ntic-actual" value={form.nticActual} onValueChange={(nticActual) => set({ nticActual })} />
            </Field>
          ) : null}
        </>
      ) : null}
    </fieldset>
  )
}
