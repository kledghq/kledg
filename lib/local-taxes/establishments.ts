/**
 * The establishments of the CFE from the premises the company records
 * (lib/premises), on plain values: which communes the company is taxed in
 * on a day, on which base (rental value or minimum base only), and the
 * declarations of CFE a year of premises calls for:
 * - the 1447-C-SD of the year of creation of the company, and of a later
 *   establishment opened in a commune where the company had none (CGI art.
 *   1477, II, a), due before 1 January of the next year;
 * - the 1447-M-SD of a change of premises within a commune (a local taken
 *   or left beside another: the surface changes, CGI art. 1477, I), due by
 *   the second working day after 1 May of the next year.
 * The due days are the law's (@kledg/law `Cgi_1477.declarationsCfe`), and
 * whether an establishment is taxed on the minimum base alone
 * (`Cgi_1647_d.cotisationMinimumSansLocal`); the reading of a move is
 * provisional (law-missing.ts, cfeChangeForm). Pure, server and client.
 */

import * as Cgi_1477 from '@kledg/law/Cgi_1477'
import * as Cgi_1647_d from '@kledg/law/Cgi_1647_d'
import { UNIT, date, isoDate, textInForce } from '@kledg/law/valeurs'
import { addIsoDays } from '@/lib/utils/date'
import type { Occupancy } from '@/lib/premises/law-missing'
import type { AreaByUse } from '@/lib/premises/schemas'
import { cfeChangeForm } from './law-missing'

/** A domiciliation (a contract of domiciliation, free of charge at the home of the dirigeant or a host company) is not a local of the company; any other premises, lent for free included, is. */
const isPremises = (occupancy: Occupancy) => occupancy !== 'domiciliation' && occupancy !== 'free'

/**
 * Whether a company that has the premises `occupancies` in a commune on `day` is taxed there on the minimum base alone
 * (CGI art. 1647 D, II, 1, `Cgi_1647_d.cotisationMinimumSansLocal`: domiciliated and without any local or land), or on
 * the rental value of the premises it disposes of, even for free (art. 1467). Rental value before the first version held.
 */
export function cfeBaseKindOf(occupancies: readonly Occupancy[], day: string): 'rental-value' | 'minimum-only' {
  const r = Cgi_1647_d.cotisationMinimumSansLocal({ dateAppreciationIn: date(day), disposeDUnLocalOuTerrainIn: occupancies.some(isPremises), situationIn: Cgi_1647_d.SituationSansLocal.Domiciliation(UNIT) })
  return r.applicable && r.cotisationMinimumSeule ? 'minimum-only' : 'rental-value'
}

/** The base one premises calls for on `day` (cfeBaseKindOf of it alone): its surface and identifier are asked when it is a local. */
export const cfeBaseKind = (occupancy: Occupancy, day: string) => cfeBaseKindOf([occupancy], day)

export interface CfePremises {
  id: string
  label: string
  street: string
  postalCode: string
  city: string
  occupancy: Occupancy
  startOn: string
  endOn: string | null
  surfaceM2: number | null
  localId: string | null
  /** Area by use, m² (1447 cadre C, lines 8 to 15); absent or null: not given. */
  areaByUse?: AreaByUse | null
}

/** The commune of a premises, as a key: postal code and city without case nor accents. */
export function communeOf(p: Pick<CfePremises, 'postalCode' | 'city'>): string {
  const city = p.city
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  return `${p.postalCode.trim()} ${city}`
}

const occupied = (p: Pick<CfePremises, 'startOn' | 'endOn'>, day: string) => p.startOn <= day && (p.endOn === null || p.endOn >= day)

export interface CfeEstablishment {
  commune: string
  /** "75011 Paris": the postal code and the city of the first premises. */
  label: string
  premises: CfePremises[]
  /** Only a domiciliation, no local: taxed on the minimum base of the commune (cfeBaseKindOf). */
  minimumBaseOnly: boolean
}

/** The establishments of the company on `day`: its premises occupied that day, grouped by commune. */
export function establishmentsOn(premises: CfePremises[], day: string): CfeEstablishment[] {
  const byCommune = new Map<string, CfePremises[]>()
  for (const p of premises.filter((x) => occupied(x, day))) {
    const key = communeOf(p)
    byCommune.set(key, [...(byCommune.get(key) ?? []), p])
  }
  return [...byCommune.entries()].map(([commune, list]) => ({
    commune,
    label: `${list[0].postalCode} ${list[0].city}`,
    premises: list,
    minimumBaseOnly: cfeBaseKindOf(list.map((p) => p.occupancy), day) === 'minimum-only',
  }))
}

export interface CfeDeclarationEvent {
  form: 'C' | 'M'
  /** Calendar year of the event: the 1447-C is due before 1 January of the next year, the 1447-M in May of the next year. */
  year: number
  kind: 'company-creation' | 'new-establishment' | 'premises-taken' | 'premises-left'
  /** The deadline key: the year for the creation and the 1447-M, the year and the premises for a new establishment. */
  key: string
  dueOn: string
  premisesId: string | null
  establishment: string | null
  /** Why, in French. */
  reason: string
}

const frDay = (iso: string) => iso.split('-').reverse().join('/')

/** Day a 1447-C of a creation in `year` is due, and a 1447-M of a change in `year` (@kledg/law `Cgi_1477.declarationsCfe`, CGI art. 1477); null without a version for the year. */
function dueDays(year: number): { creation: string; changes: string } | null {
  const [thisYear, nextYear] = [`${year}-01-01`, `${year + 1}-01-01`]
  if (!textInForce(Cgi_1477, thisYear) || !textInForce(Cgi_1477, nextYear)) return null
  const creation = Cgi_1477.declarationsCfe({ dateAppreciationIn: date(thisYear) })
  const changes = Cgi_1477.declarationsCfe({ dateAppreciationIn: date(nextYear) })
  return { creation: isoDate(creation.dateLimiteDeclarationProvisoire), changes: isoDate(changes.dateLimiteDeclaration) }
}

/**
 * The declarations of CFE the events of `year` call for: the creation of
 * the company (`foundationYear`), then each premises taken or left that
 * year. A premises taken in a commune where none was occupied the day
 * before opens an establishment (1447-C); one taken or left beside another
 * premises of the same commune changes it (1447-M). Leaving the last
 * premises of a commune closes the establishment: no declaration of CFE.
 */
export function cfeDeclarationEvents(premises: CfePremises[], foundationYear: number | null, year: number): CfeDeclarationEvent[] {
  const due = dueDays(year)
  if (!due || (foundationYear !== null && year < foundationYear)) return []
  if (foundationYear === year) {
    const at = establishmentsOn(premises, `${year}-12-31`)
    return [
      {
        form: 'C',
        year,
        kind: 'company-creation',
        key: `${year}`,
        dueOn: due.creation,
        premisesId: at[0]?.premises[0]?.id ?? null,
        establishment: at[0]?.label ?? null,
        reason: `Création de la société en ${year} : la déclaration initiale donne les éléments de la CFE de ${year + 1}, la première due.`,
      },
    ]
  }
  const out: CfeDeclarationEvent[] = []
  const others = (p: CfePremises) => premises.filter((x) => x.id !== p.id && communeOf(x) === communeOf(p))
  for (const p of premises) {
    if (p.startOn.slice(0, 4) === String(year)) {
      const sameCommuneBefore = others(p).some((x) => occupied(x, addIsoDays(p.startOn, -1)))
      const form = cfeChangeForm({ kind: 'taken', sameCommuneBefore, sameCommuneAfter: true })
      if (form === 'C') {
        out.push({ form, year, kind: 'new-establishment', key: `${year}:${p.id}`, dueOn: due.creation, premisesId: p.id, establishment: `${p.postalCode} ${p.city}`, reason: `Nouvel établissement à ${p.city} depuis le ${frDay(p.startOn)} (${p.label}) : déclaration initiale avant le 1er janvier ${year + 1}.` })
      } else if (form === 'M') {
        out.push({ form, year, kind: 'premises-taken', key: `${year}`, dueOn: due.changes, premisesId: p.id, establishment: `${p.postalCode} ${p.city}`, reason: `Local ajouté à ${p.city} le ${frDay(p.startOn)} (${p.label}) : la surface de l’établissement change.` })
      }
    }
    if (p.endOn && p.endOn.slice(0, 4) === String(year)) {
      const sameCommuneAfter = others(p).some((x) => occupied(x, addIsoDays(p.endOn as string, 1)))
      const form = cfeChangeForm({ kind: 'left', sameCommuneBefore: true, sameCommuneAfter })
      if (form === 'M') {
        out.push({ form, year, kind: 'premises-left', key: `${year}`, dueOn: due.changes, premisesId: p.id, establishment: `${p.postalCode} ${p.city}`, reason: `Local quitté à ${p.city} le ${frDay(p.endOn)} (${p.label}) : la surface de l’établissement change.` })
      }
    }
  }
  return out
}

/** The events of the years `from` to `to`, both included. */
export function cfeDeclarationEventsBetween(premises: CfePremises[], foundationYear: number | null, from: number, to: number): CfeDeclarationEvent[] {
  const out: CfeDeclarationEvent[] = []
  for (let y = from; y <= to; y++) out.push(...cfeDeclarationEvents(premises, foundationYear, y))
  return out
}
