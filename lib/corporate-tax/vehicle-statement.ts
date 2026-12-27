/**
 * The yearly statement of the vehicles (état récapitulatif, CIBS art.
 * L. 421-164) of a calendar year, built from the register and its taxes
 * (vehicle-register.service.ts): one row per vehicle used that year with
 * the figures of its tariff, its first registration, how the company uses
 * it (owned, leased, reimbursed by mileage allowances), its days of use, its
 * exemption and the two taxes. Pure; the columns cover the elements the
 * text gives (`Cibs_l421_164.elementsDeLEtat`: the list of the article until
 * 2025-02-28, then that of CIBS art. D. 421-49-1). The company keeps it and
 * shows it on request: Kledg never sends it.
 */

import * as Cibs_d421_49_1 from '@kledg/law/Cibs_d421_49_1'
import * as Cibs_l421_164 from '@kledg/law/Cibs_l421_164'
import { date, textInForce } from '@kledg/law/valeurs'
import { heldScope } from '@/lib/law/held'
import { textSources, type TextSource } from '@/lib/law/text-source'
import { buildCsv } from '@/lib/reports/csv-safe'
import { centsToFecAmount } from '@/lib/utils/money'
import type { ReimbursedMinoration } from './reimbursed-vehicles'
import type { VehicleRow, VehicleTaxYear, VehicleYearLine } from './vehicle-register.service'

export const HOLDING_LABELS: Record<VehicleRow['holding'], string> = {
  owned: 'Possédé par la société',
  leased: 'Pris en location par la société',
  reimbursed: 'Frais remboursés (indemnités kilométriques)',
}

export const SCALE_STATEMENT_LABELS: Record<VehicleRow['co2Scale'], string> = { wltp: 'WLTP', nedc: 'NEDC', power: 'Puissance administrative' }

export const POLLUTANT_STATEMENT_LABELS: Record<VehicleRow['pollutantCategory'], string> = { E: 'E', '1': '1', 'most-polluting': 'Véhicules les plus polluants' }

export const EXEMPTION_STATEMENT_LABELS: Record<NonNullable<VehicleYearLine['co2Exemption']>, string> = {
  wheelchair: 'Véhicule accessible en fauteuil roulant',
  'vat-exempt-activity': 'Activité exonérée de TVA d’un organisme sans but lucratif',
  rental: 'Location ou prêt aux clients',
  'short-rental': 'Location d’un mois civil ou trente jours consécutifs au plus',
  'public-transport': 'Transport public de personnes',
  agricultural: 'Activité agricole ou forestière',
  'driving-school-or-competition': 'Enseignement de la conduite ou compétitions',
  'sole-proprietor': 'Entrepreneur individuel',
  'electric-or-hydrogen': 'Électrique ou hydrogène',
}

export interface VehicleStatementRow {
  vehicleId: string
  registration: string
  label: string | null
  firstRegistrationDate: string
  holding: VehicleRow['holding']
  /** reimbursed: the person whose allowances give the kilometres. */
  claimantName: string | null
  usedFrom: string
  usedTo: string | null
  daysUsed: number
  daysInYear: number
  co2Scale: VehicleRow['co2Scale']
  co2GramsPerKm: number | null
  fiscalHorsepower: number | null
  e85Applied: boolean
  pollutantCategory: VehicleRow['pollutantCategory']
  co2Exemption: VehicleYearLine['co2Exemption']
  pollutantsExemption: VehicleYearLine['pollutantsExemption']
  reimbursed: VehicleYearLine['reimbursed']
  co2Cents: number
  pollutantsCents: number
}

export interface VehicleStatement {
  year: number
  /** Taxed vehicles first, then the exempt ones grouped by ground (CIBS art. L. 421-164). */
  rows: VehicleStatementRow[]
  notComputed: string[]
  /** What is due after the minoration of the reimbursed vehicles, then in whole euros. */
  co2Cents: number
  pollutantsCents: number
  co2Euros: number
  pollutantsEuros: number
  reimbursed: ReimbursedMinoration | null
  declaration: VehicleTaxYear['declaration']
  sources: TextSource[]
}

/**
 * What the statement of `year` shows for each vehicle (CIBS art. L. 421-164, `Cibs_l421_164.elementsDeLEtat`, read on
 * 31 December of the year: the technical figures of the tariff, the first registration and the first in France, the
 * condition and the periods of use, the exempt vehicles apart by ground, and from the decree of 2025 the period of
 * exemption, here the period of use of the exempt year line), and the texts that list them. Null before 2022 (no version).
 */
export function vehicleStatementElements(year: number): { elements: string[]; sources: TextSource[] } | null {
  const day = `${year}-12-31`
  if (!textInForce(Cibs_l421_164, day)) return null
  const r = heldScope(Cibs_l421_164, 'le contenu de l’état récapitulatif des véhicules (CIBS, art. L. 421-164)', day, () => Cibs_l421_164.elementsDeLEtat({ dateAppreciationIn: date(day), taxeIncitativeIn: false }))
  return { elements: r.elements.map((e) => e.tag), sources: textSources(day, [['CIBS, art. L. 421-164', Cibs_l421_164], ['CIBS, art. D. 421-49-1', Cibs_d421_49_1]]) }
}

const exemptionOf = (row: VehicleStatementRow) => row.co2Exemption ?? row.pollutantsExemption

export function vehicleStatement(vehicles: readonly VehicleRow[], taxes: VehicleTaxYear): VehicleStatement {
  const byId = new Map(vehicles.map((v) => [v.id, v]))
  const rows: VehicleStatementRow[] = taxes.lines.flatMap((line) => {
    const v = byId.get(line.vehicleId)
    if (!v) return []
    return [
      {
        vehicleId: v.id,
        registration: v.registration,
        label: v.label,
        firstRegistrationDate: v.firstRegistrationDate,
        holding: v.holding,
        claimantName: v.claimantName,
        usedFrom: v.usedFrom,
        usedTo: v.usedTo,
        daysUsed: line.daysUsed,
        daysInYear: taxes.daysInYear,
        co2Scale: v.co2Scale,
        co2GramsPerKm: v.co2GramsPerKm,
        fiscalHorsepower: v.fiscalHorsepower,
        e85Applied: line.e85Applied,
        pollutantCategory: v.pollutantCategory,
        co2Exemption: line.co2Exemption,
        pollutantsExemption: line.pollutantsExemption,
        reimbursed: line.reimbursed,
        co2Cents: line.co2Cents,
        pollutantsCents: line.pollutantsCents,
      },
    ]
  })
  // Exempt vehicles apart, by ground (L. 421-164): only the vehicles exempt from both taxes move
  const fullyExempt = (r: VehicleStatementRow) => r.co2Exemption !== null && r.pollutantsExemption !== null
  const ordered = [...rows.filter((r) => !fullyExempt(r)), ...rows.filter(fullyExempt).sort((a, b) => String(exemptionOf(a)).localeCompare(String(exemptionOf(b))))]
  return {
    year: taxes.year,
    rows: ordered,
    notComputed: taxes.notComputed,
    co2Cents: taxes.co2Cents,
    pollutantsCents: taxes.pollutantsCents,
    co2Euros: taxes.co2Euros,
    pollutantsEuros: taxes.pollutantsEuros,
    reimbursed: taxes.reimbursed,
    declaration: taxes.declaration,
    sources: [...(vehicleStatementElements(taxes.year)?.sources ?? []), ...(taxes.reimbursed?.sources ?? [])],
  }
}

/** The figure of the CO2 tariff: grams per km for WLTP and NEDC, fiscal horsepower otherwise. */
export function tariffFigure(row: Pick<VehicleStatementRow, 'co2Scale' | 'co2GramsPerKm' | 'fiscalHorsepower'>): string {
  return row.co2Scale === 'power' ? `${row.fiscalHorsepower ?? '?'} CV` : `${row.co2GramsPerKm ?? '?'} g/km`
}

/** One row per vehicle; amounts with a decimal comma. */
export function vehicleStatementCsv(statement: VehicleStatement): string {
  const header = [
    'Immatriculation',
    'Désignation',
    'Première immatriculation',
    'Affectation',
    'Personne remboursée',
    'Début d’utilisation',
    'Fin d’utilisation',
    'Jours d’utilisation dans l’année',
    'Jours de l’année',
    'Barème CO2',
    'CO2 (g/km)',
    'Puissance administrative (CV)',
    'Abattement E85',
    'Catégorie polluants',
    'Exonération taxe CO2',
    'Exonération taxe polluants',
    'Kilomètres remboursés',
    'Part des taxes (%)',
    'Taxe CO2',
    'Taxe polluants',
  ]
  const rows = statement.rows.map((r) => [
    r.registration,
    r.label ?? '',
    r.firstRegistrationDate,
    HOLDING_LABELS[r.holding],
    r.claimantName ?? '',
    r.usedFrom,
    r.usedTo ?? '',
    String(r.daysUsed),
    String(r.daysInYear),
    SCALE_STATEMENT_LABELS[r.co2Scale],
    r.co2GramsPerKm === null ? '' : String(r.co2GramsPerKm),
    r.fiscalHorsepower === null ? '' : String(r.fiscalHorsepower),
    r.e85Applied ? 'oui' : 'non',
    POLLUTANT_STATEMENT_LABELS[r.pollutantCategory],
    r.co2Exemption ? EXEMPTION_STATEMENT_LABELS[r.co2Exemption] : '',
    r.pollutantsExemption ? EXEMPTION_STATEMENT_LABELS[r.pollutantsExemption] : '',
    r.reimbursed ? String(r.reimbursed.km) : '',
    r.reimbursed ? String(r.reimbursed.percent) : '',
    centsToFecAmount(r.co2Cents),
    centsToFecAmount(r.pollutantsCents),
  ])
  const blank = header.map(() => '')
  const total = (label: string, co2: number, pollutants: number) => [...blank.slice(0, -3), label, centsToFecAmount(co2), centsToFecAmount(pollutants)]
  const extra = statement.reimbursed
    ? [
        total('Véhicules remboursés avant minoration', statement.rows.filter((r) => r.reimbursed).reduce((s, r) => s + r.co2Cents, 0), statement.rows.filter((r) => r.reimbursed).reduce((s, r) => s + r.pollutantsCents, 0)),
        total('Véhicules remboursés après minoration', statement.reimbursed.co2Cents, statement.reimbursed.pollutantsCents),
      ]
    : []
  return buildCsv([header, ...rows, ...extra, total('Total dû', statement.co2Cents, statement.pollutantsCents), total('À déclarer (euros entiers)', statement.co2Euros * 100, statement.pollutantsEuros * 100)])
}

