/**
 * The statement of the passenger cars attached to the return of results of
 * an exercice (CGI art. 54 bis, al. 1, applied to the impôt sur les
 * sociétés by art. 223, 3): one row per vehicle of the register
 * (vehicle-register.service.ts) on the assets or whose costs the company
 * bore during the exercice, owned, leased or reimbursed by mileage
 * allowances, with its affectation. The other columns are the figures the
 * administration reads it with: the cost, the depreciation of the exercice
 * and its part above the cap of CGI art. 39, 4 (vehicle-depreciation.ts,
 * the same figures as the corporate tax worksheet), the rents of a leased
 * car. A missing affectation or rent is an omission (CGI art. 1729 B: 15 €
 * each, 150 € for a statement not filed). Whether the statement is due and
 * the fines are Cgi_54_bis.obligationsDeclaratives and Cgi_1729_b.amende of
 * @kledg/law, read on the closing day of the exercice. Pure; Kledg never
 * files it.
 */

import type { TextSource } from '@/lib/law/text-source'
import * as Cgi_1729_b from '@kledg/law/Cgi_1729_b'
import * as Cgi_54_bis from '@kledg/law/Cgi_54_bis'
import { cents, date, integer, textInForce, UNIT, type Versioned } from '@kledg/law/valeurs'
import { buildCsv } from '@/lib/reports/csv-safe'
import { centsToFecAmount } from '@/lib/utils/money'
import { inForce } from './rules'
import { vehicleDepreciationAdjustments, type DepreciatedVehicle } from './vehicle-depreciation'
import type { VehicleHolding, VehicleRow } from './vehicle-register.service'

export const ALLOCATION_HOLDING_LABELS: Record<VehicleHolding, string> = {
  owned: 'Possédé (à l’actif)',
  leased: 'Pris en location',
  reimbursed: 'Frais remboursés (indemnités kilométriques)',
}

export interface AllocationStatementRow {
  vehicleId: string
  registration: string
  label: string | null
  holding: VehicleHolding
  /** reimbursed: the person whose allowances the company pays. */
  claimantName: string | null
  allocation: string | null
  /** Days of use within the exercice. */
  usedFrom: string
  usedTo: string
  /** Price typed on the vehicle (taxes included), else the acquisition value of the linked asset; null when unknown. */
  costCents: number | null
  /** owned and linked to an asset: the depreciation of the exercice. */
  depreciationCents: number | null
  /** The part above the cap of CGI art. 39, 4; null when not computed (no asset, no CO2 figure, not owned). */
  nonDeductibleCents: number | null
  capCents: number | null
  /** leased: the rents borne in the exercice; null when not typed. */
  rentCents: number | null
}

export interface AllocationOmission {
  vehicleId: string
  vehicle: string
  missing: 'allocation' | 'rent'
}

export interface AllocationStatement {
  fiscalYear: { id: string; year: number; startDate: string; endDate: string }
  /** Due: a passenger car was on the assets or its costs borne during the exercice (vehicleStatementRequired). */
  required: boolean
  rows: AllocationStatementRow[]
  omissions: AllocationOmission[]
  totals: { costCents: number; depreciationCents: number; nonDeductibleCents: number; rentCents: number }
  /** CGI art. 1729 B: the fine of a statement not filed, and of its omissions as they stand. */
  fine: { missingCents: number; perOmissionCents: number; omissionsCents: number }
  sources: TextSource[]
}

const CGI_39_4: TextSource = { label: 'CGI, art. 39, 4', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542680' }

export const vehicleName = (v: { registration: string; label: string | null }) => (v.label ? `${v.label} (${v.registration})` : v.registration)

/**
 * The statement of the exercice from the register and the vehicles as the
 * depreciation cap reads them (depreciatedVehiclesOf of
 * load-corporate-tax.service.ts, matched by vehicleId).
 */
export function vehicleAllocationStatement(input: {
  fiscalYear: AllocationStatement['fiscalYear']
  vehicles: readonly VehicleRow[]
  depreciated: readonly DepreciatedVehicle[]
}): AllocationStatement {
  const { fiscalYear } = input
  const used = input.vehicles.filter((v) => v.usedFrom <= fiscalYear.endDate && (v.usedTo === null || v.usedTo >= fiscalYear.startDate))
  const byId = new Map(input.depreciated.flatMap((d) => (d.vehicleId ? [[d.vehicleId, d] as const] : [])))
  const rows: AllocationStatementRow[] = used.map((v) => {
    const d = byId.get(v.id)
    let depreciationCents: number | null = null
    let nonDeductibleCents: number | null = null
    let capCents: number | null = null
    if (d?.asset) {
      depreciationCents = d.asset.yearDepreciationCents
      const cap = vehicleDepreciationAdjustments([d], fiscalYear.endDate)
      const row = cap.rows[0]
      if (row) {
        nonDeductibleCents = row.nonDeductibleCents
        capCents = row.capCents
      } else if (cap.notComputed.length === 0) {
        // No depreciation in the exercice: nothing above the cap
        nonDeductibleCents = 0
      }
    }
    const rent = v.holding === 'leased' ? v.rents.find((r) => r.year === fiscalYear.year) : undefined
    return {
      vehicleId: v.id,
      registration: v.registration,
      label: v.label,
      holding: v.holding,
      claimantName: v.claimantName,
      allocation: v.allocation,
      usedFrom: v.usedFrom > fiscalYear.startDate ? v.usedFrom : fiscalYear.startDate,
      usedTo: v.usedTo !== null && v.usedTo < fiscalYear.endDate ? v.usedTo : fiscalYear.endDate,
      costCents: v.purchasePriceCents ?? d?.asset?.acquisitionValueCents ?? null,
      depreciationCents,
      nonDeductibleCents,
      capCents,
      rentCents: rent ? rent.amountCents : null,
    }
  })
  const omissions: AllocationOmission[] = rows.flatMap((r) => [
    ...(r.allocation ? [] : [{ vehicleId: r.vehicleId, vehicle: vehicleName(r), missing: 'allocation' as const }]),
    ...(r.holding === 'leased' && r.rentCents === null ? [{ vehicleId: r.vehicleId, vehicle: vehicleName(r), missing: 'rent' as const }] : []),
  ])
  const sum = (key: 'costCents' | 'depreciationCents' | 'nonDeductibleCents' | 'rentCents') => rows.reduce((s, r) => s + (r[key] ?? 0), 0)
  const asOf = fiscalYear.endDate
  // Every company at the corporate tax is taxed on its real profit (CGI art. 53 A by art. 223, 3); benefits in kind belong to payroll
  inForce(Cgi_54_bis, 'l’état des véhicules de tourisme (CGI, art. 54 bis)', asOf)
  const law = Cgi_54_bis.obligationsDeclaratives({ dateAppreciationIn: date(asOf), contribuable53AIn: true, vehiculesDeTourismeIn: rows.length > 0, avantagesEnNatureIn: false })
  // The statement of CGI art. 54 bis is an ordinary document of CGI art. 1729 B, 1; no first offence repaired assumed
  inForce(Cgi_1729_b, 'l’amende de l’article 1729 B du CGI', asOf)
  const fine = Cgi_1729_b.amende({ dateAppreciationIn: date(asOf), documentIn: Cgi_1729_b.Document.DocumentOrdinaire(UNIT), defautDeProductionIn: true, omissionsIn: integer(omissions.length), premiereInfractionRepareeIn: false })
  return {
    fiscalYear,
    required: law.etatDesVehicules,
    rows,
    omissions,
    totals: { costCents: sum('costCents'), depreciationCents: sum('depreciationCents'), nonDeductibleCents: sum('nonDeductibleCents'), rentCents: sum('rentCents') },
    fine: { missingCents: cents(fine.amendeDefautDeProduction), perOmissionCents: cents(fine.amendeParOmission), omissionsCents: cents(fine.amendeOmissions) },
    sources: [...sourceOf('CGI, art. 54 bis', Cgi_54_bis, asOf), CGI_39_4, ...sourceOf('CGI, art. 1729 B', Cgi_1729_b, asOf)],
  }
}

/** The article in force on `day`, with its Légifrance page from the module's versions. */
function sourceOf<Tag extends string>(label: string, module: Versioned<Tag>, day: string): TextSource[] {
  const url = textInForce(module, day)?.text?.url
  return url ? [{ label, url }] : []
}

const amount = (amountCents: number | null) => (amountCents === null ? '' : centsToFecAmount(amountCents))

/** The statement as a CSV, one row per vehicle, then the totals (semicolons, decimal commas). */
export function vehicleAllocationStatementCsv(statement: AllocationStatement): string {
  const header = ['Immatriculation', 'Libellé', 'Détention', 'Personne remboursée', 'Affectation', 'Utilisé du', 'au', 'Coût d’acquisition', 'Amortissement de l’exercice', 'Dont non déductible (CGI art. 39, 4)', 'Loyers de l’exercice']
  const rows = statement.rows.map((r) => [
    r.registration,
    r.label ?? '',
    ALLOCATION_HOLDING_LABELS[r.holding],
    r.claimantName ?? '',
    r.allocation ?? 'À compléter',
    r.usedFrom,
    r.usedTo,
    amount(r.costCents),
    amount(r.depreciationCents),
    amount(r.nonDeductibleCents),
    r.holding === 'leased' ? (r.rentCents === null ? 'À compléter' : amount(r.rentCents)) : '',
  ])
  const t = statement.totals
  return buildCsv([header, ...rows, ['Total', '', '', '', '', '', '', amount(t.costCents), amount(t.depreciationCents), amount(t.nonDeductibleCents), amount(t.rentCents)]])
}

/**
 * The warnings of the liasse about the statement (pure): due and
 * incomplete (each omission costs the fine of CGI art. 1729 B), or perhaps
 * due when the register holds no car of the exercice while the books show
 * transport equipment (2182) or car mileage allowances.
 */
export function vehicleStatementWarnings(statement: Pick<AllocationStatement, 'required' | 'rows' | 'omissions' | 'fine'>, books: { transportAssets: number; carAllowances: number }): string[] {
  const euros = (cents: number) => `${(cents / 100).toLocaleString('fr-FR')} €`
  if (statement.required) {
    if (statement.omissions.length === 0) return []
    const names = statement.omissions.map((o) => `${o.vehicle} (${o.missing === 'allocation' ? 'affectation' : 'loyers'})`).join(', ')
    const perOmission = statement.fine.perOmissionCents
    return [
      `L'état des véhicules de tourisme à joindre à la déclaration (CGI, art. 54 bis) est incomplet : ${names}. Complétez le registre des véhicules : chaque omission coûte ${euros(perOmission)}, ${euros(statement.fine.missingCents)} si l'état n'est pas déposé (CGI, art. 1729 B).`,
    ]
  }
  if (books.transportAssets > 0 || books.carAllowances > 0) {
    const what = [books.transportAssets > 0 ? 'du matériel de transport (2182) à l’actif' : null, books.carAllowances > 0 ? 'des indemnités kilométriques de voiture' : null].filter(Boolean).join(' et ')
    return [`Aucun véhicule de tourisme au registre pour l'exercice, mais les comptes montrent ${what} : si ce sont des véhicules de tourisme, l'état de leur affectation est à joindre à la déclaration (CGI, art. 54 bis). Inscrivez-les au registre des véhicules.`]
  }
  return []
}
