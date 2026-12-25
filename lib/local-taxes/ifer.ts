/**
 * Imposition forfaitaire sur les entreprises de réseaux (IFER) of a calendar
 * year (docs/impots-locaux.md): the installations the company held on
 * 1 January, recorded by the user (local_taxes.iferInstallations), computed
 * by the module of @kledg/law of each kind (CGI art. 1519 D to 1519 H,
 * tariffs revalued by art. 1635-0 quinquies): per installation whether it is subject, the tariff
 * and the amount, the total rounded to the euro (CGI art. 1724), the day of
 * the 1447-M (declarationDueOn), all from
 * `Cgi_1635_0_quinquies.impositionDeLEntreprise`, and the
 * share of the CFE avis it takes: the IFER is paid with the CFE, on the same
 * avis. Nothing when the company holds none.
 *
 * Pure: the page, the API, the MCP tools and the deadline calendar share it.
 */

import { z } from 'zod'
import { type LawSource } from '@kledg/law'
import * as Cgi1519d from '@kledg/law/Cgi_1519_d'
import * as Cgi1519e from '@kledg/law/Cgi_1519_e'
import * as Cgi1519f from '@kledg/law/Cgi_1519_f'
import * as Cgi1519g from '@kledg/law/Cgi_1519_g'
import * as Cgi1519h from '@kledg/law/Cgi_1519_h'
import * as Cgi16350quinquies from '@kledg/law/Cgi_1635_0_quinquies'
import { UNIT, cents, date, decimal, decimalOf, int, integer, isoDate, type Decimal } from '@kledg/law/valeurs'
import { textSource, type TextSource } from '@/lib/law/text-source'
import { calendarDay } from '@/lib/api/zod-fields'
import { formatCentsFr } from '@/lib/utils/money'
import { IFER_KINDS, IFER_KIND_LABELS, type IferInstallation, type IferKind } from './ifer-kinds'

export { IFER_KINDS, IFER_KIND_LABELS, type IferKind }

const MAX_POWER = 100_000_000
const base = {
  id: z.string().trim().min(1).max(40),
  label: z.string().trim().max(200).optional(),
}
const power = (unit: string) => z.number({ error: `Puissance invalide (${unit})` }).positive(`La puissance doit être positive (${unit})`).max(MAX_POWER, `Puissance invalide (${unit})`)
const plant = {
  ...base,
  powerKw: power('kW'),
  commissionedOn: calendarDay('Date de mise en service invalide'),
  selfConsumption: z.boolean().optional(),
  concessionTerminatedLastYear: z.boolean().optional(),
}

/** An installation held on 1 January, as `IferInstallation`, with an id and a label of the user. */
export const IferInstallationSchema = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('wind'), powerKw: power('kW') }),
  z.object({ ...base, kind: z.literal('thermal'), powerMw: power('MW'), selfConsumption: z.boolean().optional() }),
  z.object({ ...plant, kind: z.literal('photovoltaic') }),
  z.object({ ...plant, kind: z.literal('hydraulic') }),
  z.object({ ...base, kind: z.literal('transformer'), publicNetwork: z.boolean(), upstreamVoltageKv: z.number({ error: 'Tension invalide' }).positive('Tension invalide').max(10_000, 'Tension invalide') }),
  z.object({
    ...base,
    kind: z.literal('radio-station'),
    category: z.enum(['station', 'emitter-without-agreement', 'audiovisual'], { error: 'Catégorie de station invalide' }),
    newStation: z.boolean().optional(),
    taxYearRank: z.number().int().min(1).max(100).optional(),
    whiteZone: z.boolean().optional(),
    noHighSpeedZone: z.boolean().optional(),
    mountain2017To2020: z.boolean().optional(),
    digitalPlanning: z.boolean().optional(),
    localRadio: z.boolean().optional(),
    users: z.number().int().min(1).max(100).optional(),
  }),
])
export type IferInstallationRecord = z.infer<typeof IferInstallationSchema>

const year = z.number({ error: 'Année invalide' }).int('Année invalide').min(2010, 'Année invalide').max(2100, 'Année invalide')

export const IferQuerySchema = z.object({ year: z.coerce.number({ error: 'Année invalide' }).int('Année invalide').min(2010, 'Année invalide').max(2100, 'Année invalide').optional() })

/** PUT /api/companies/[id]/local-taxes/ifer: the installations held on 1 January of the year replace those stored (an empty list: none). */
export const IferBodySchema = z.object({
  year,
  installations: z.array(IferInstallationSchema).max(200, '200 installations au maximum'),
})
export type IferBody = z.infer<typeof IferBodySchema>

/** The installations stored for a year, none when the JSON is not valid. */
export function iferInstallationsOf(json: unknown): IferInstallationRecord[] {
  const parsed = z.array(IferInstallationSchema).safeParse(json)
  return parsed.success ? parsed.data : []
}

export interface IferLineView {
  id: string
  label: string
  kind: IferKind
  subject: boolean
  /** The year whose tariff the version applied holds (the previous one while the year's is not published). */
  tariffYear: number
  /** Cents per kW (wind, photovoltaic, hydraulic) or per MW (thermal); the amount of one unit for a transformer or a station. */
  tariffCents: number
  tariffUnit: 'kW' | 'MW' | 'unit'
  reducedTariff: boolean
  amountCents: number
}

export interface IferYear {
  year: number
  installations: IferInstallationRecord[]
  /** Null when the company holds no installation, or when @kledg/law has no rule for the year (notice). */
  computed: {
    lines: IferLineView[]
    /** Sum of the lines, to the cent. */
    totalCents: number
    /** The sum due, rounded to the euro (CGI art. 1724); null when the law holds no rounding rule that day. */
    dueCents: number | null
    /** 1447-M: the second working day after 1 May of the year. */
    declarationDueOn: string
    /** At least one installation is subject: the 1447-M is filed and the IFER comes on the CFE avis. */
    subject: boolean
  } | null
  /** The IFER part of the CFE avis the user entered (the IFER is on the same avis). */
  cfeAvis: { totalCents: number; iferCents: number; otherCents: number } | null
  notices: string[]
  sources: LawSource[]
}

const unitOf = (kind: IferKind): IferLineView['tariffUnit'] => (kind === 'thermal' ? 'MW' : kind === 'transformer' || kind === 'radio-station' ? 'unit' : 'kW')

/** Euros per unit with cents (a tariff), as cents. */
const tariffCentsOf = (d: Decimal): number => Math.round(decimalOf(d) * 100)

interface IferLaw {
  subject: boolean
  tariffYear: number
  tariffCents: number
  reducedTariff: boolean
  amountCents: number
  source: TextSource | null
}

const STATION_CATEGORIES = { station: Cgi1519h.Categorie.Station, 'emitter-without-agreement': Cgi1519h.Categorie.EmetteurSansAccord, audiovisual: Cgi1519h.Categorie.StationAudiovisuelle } as const

/**
 * The installations of the company, each by the article of its kind, read on `asOf` (31 December of the year: each
 * version published during the year holds that year's tariff), from `Cgi_1635_0_quinquies.impositionDeLEntreprise`: one
 * line per installation in input order, the total rounded to the euro and the 1447-M day; null when no version of an
 * article holds that day.
 */
function iferLaws(installations: IferInstallation[], asOf: string) {
  const r = Cgi16350quinquies.impositionDeLEntreprise({
    dateAppreciationIn: date(asOf),
    eoliennesIn: installations.flatMap((i) => (i.kind === 'wind' ? [decimal(i.powerKw)] : [])),
    centralesThermiquesIn: installations.flatMap((i) => (i.kind === 'thermal' ? [{ puissanceMw: decimal(i.powerMw), autoconsommation: i.selfConsumption ?? false }] : [])),
    centralesIn: installations.flatMap((i) =>
      i.kind === 'photovoltaic' || i.kind === 'hydraulic'
        ? [{ origine: (i.kind === 'photovoltaic' ? Cgi1519f.Origine.Photovoltaique : Cgi1519f.Origine.Hydraulique)(UNIT), puissanceKw: decimal(i.powerKw), dateMiseEnService: date(i.commissionedOn), autoconsommation: i.selfConsumption ?? false, concessionResilieeAnneePrecedente: i.concessionTerminatedLastYear ?? false }]
        : [],
    ),
    transformateursIn: installations.flatMap((i) => (i.kind === 'transformer' ? [{ reseauPublic: i.publicNetwork, tensionAmontKv: decimal(i.upstreamVoltageKv) }] : [])),
    stationsIn: installations.flatMap((i) =>
      i.kind === 'radio-station'
        ? [{
            categorie: STATION_CATEGORIES[i.category](UNIT),
            nouvelle: i.newStation ?? false,
            rangAnneeImposition: integer(i.taxYearRank ?? 1, 'taxYearRank'),
            zoneBlanche: i.whiteZone ?? false,
            zoneSansHautDebit: i.noHighSpeedZone ?? false,
            montagne2017_2020: i.mountain2017To2020 ?? false,
            amenagementNumerique: i.digitalPlanning ?? false,
            radioLocale: i.localRadio ?? false,
            nombreUtilisateurs: integer(i.users ?? 1, 'users'),
          }]
        : [],
    ),
  })
  if (!r.applicable || r.dateLimiteDeclaration.tag !== 'Present') return null
  const rank = { wind: 0, thermal: 0, central: 0, transformer: 0, station: 0 }
  const lines = installations.map((i): IferLaw => {
    switch (i.kind) {
      case 'wind': {
        const l = r.lignesEoliennes[rank.wind++]
        return { subject: l.assujetti, tariffYear: int(l.anneeDuTarif), tariffCents: tariffCentsOf(l.tarif), reducedTariff: false, amountCents: cents(l.montant), source: textSource('CGI, art. 1519 D', Cgi1519d, asOf) }
      }
      case 'thermal': {
        const l = r.lignesThermiques[rank.thermal++]
        return { subject: l.assujetti, tariffYear: int(l.anneeDuTarif), tariffCents: cents(l.tarif), reducedTariff: false, amountCents: cents(l.montant), source: textSource('CGI, art. 1519 E', Cgi1519e, asOf) }
      }
      case 'photovoltaic':
      case 'hydraulic': {
        const l = r.lignesCentrales[rank.central++]
        return { subject: l.assujetti, tariffYear: int(l.anneeDuTarif), tariffCents: tariffCentsOf(l.tarif), reducedTariff: l.tarifReduit, amountCents: cents(l.montant), source: textSource('CGI, art. 1519 F', Cgi1519f, asOf) }
      }
      case 'transformer': {
        const l = r.lignesTransformateurs[rank.transformer++]
        return { subject: l.assujetti, tariffYear: int(l.anneeDuTarif), tariffCents: cents(l.montant), reducedTariff: false, amountCents: cents(l.montant), source: textSource('CGI, art. 1519 G', Cgi1519g, asOf) }
      }
      case 'radio-station': {
        const l = r.lignesStations[rank.station++]
        return { subject: l.assujetti, tariffYear: int(l.anneeDuTarif), tariffCents: cents(l.tarifStation), reducedTariff: false, amountCents: cents(l.montant), source: textSource('CGI, art. 1519 H', Cgi1519h, asOf) }
      }
    }
  })
  return { lines, totalCents: cents(r.total), dueCents: cents(r.montantDu), declarationDueOn: isoDate(r.dateLimiteDeclaration.value) }
}

/** The IFER of `year` for the installations held on 1 January, with the IFER part of the CFE avis when entered. */
export function iferYear(input: { year: number; installations: IferInstallationRecord[]; cfeAvisCents: number | null }): IferYear {
  const { year, installations } = input
  const empty: IferYear = { year, installations, computed: null, cfeAvis: null, notices: [], sources: [] }
  if (installations.length === 0) return empty
  const yearEnd = `${year}-12-31`
  const law = iferLaws(installations, yearEnd)
  if (!law) return { ...empty, notices: [`L’IFER de ${year} n’est pas calculée : la loi ne fournit les tarifs qu’à partir de 2017 (CGI, art. 1519 D à 1519 H). Reportez-vous à votre avis de CFE.`] }
  const lines = law.lines.map((l, index): IferLineView => {
    const i = installations[index]
    return { id: i.id, label: i.label || IFER_KIND_LABELS[i.kind], kind: i.kind, subject: l.subject, tariffYear: l.tariffYear, tariffCents: l.tariffCents, tariffUnit: unitOf(i.kind), reducedTariff: l.reducedTariff, amountCents: l.amountCents }
  })
  const { totalCents, declarationDueOn } = law
  const sources = [textSource('CGI, art. 1635-0 quinquies', Cgi16350quinquies, yearEnd), ...law.lines.map((l) => l.source)].filter((s, k, a): s is TextSource => s !== null && a.findIndex((x) => x?.url === s.url) === k)
  const rounded: number | null = law.dueCents
  const notices: string[] = []
  const older = [...new Set(lines.filter((l) => l.tariffYear !== year).map((l) => l.tariffYear))]
  if (older.length > 0) notices.push(`Le tarif ${year} n’est pas encore publié pour une partie des installations : Kledg applique celui de ${older.join(', ')} (CGI, art. 1635-0 quinquies, revalorisation annuelle).`)
  const subject = lines.some((l) => l.subject)
  const iferCents = rounded ?? totalCents
  const cfeAvis = subject && input.cfeAvisCents !== null ? { totalCents: input.cfeAvisCents, iferCents, otherCents: input.cfeAvisCents - iferCents } : null
  if (cfeAvis && cfeAvis.otherCents < 0) notices.push('L’IFER calculée dépasse le total de l’avis de CFE saisi : vérifiez les installations et l’avis.')
  return {
    year,
    installations,
    computed: { lines, totalCents, dueCents: rounded, declarationDueOn, subject },
    cfeAvis,
    notices,
    sources,
  }
}

/** The deadline of the 1447-M of the IFER of a year, as the calendar engine takes it (lib/deadlines, rule ifer-1447m). */
export interface IferDeadline {
  key: string
  ruleId: 'ifer-1447m'
  legalDate: string
  label: string
  form: string
  note: string
}

/** The 1447-M of the years whose installations hold one subject installation. */
export function iferDeadlines(years: Array<{ year: number; installations: IferInstallationRecord[] }>): IferDeadline[] {
  return years.flatMap(({ year, installations }) => {
    const view = iferYear({ year, installations, cfeAvisCents: null })
    if (!view.computed?.subject) return []
    const amount = view.computed.dueCents ?? view.computed.totalCents
    return [
      {
        key: `ifer-${year}`,
        ruleId: 'ifer-1447m' as const,
        legalDate: view.computed.declarationDueOn,
        label: `Déclaration 1447-M de l’IFER ${year}`,
        form: '1447-M-SD',
        note: `IFER calculée : ${formatCentsFr(amount)}, payée avec la CFE sur le même avis, à ses échéances (acompte et solde).`,
      },
    ]
  })
}
