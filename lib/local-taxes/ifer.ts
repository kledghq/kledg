/**
 * Imposition forfaitaire sur les entreprises de réseaux (IFER) of a calendar
 * year (docs/impots-locaux.md): the installations the company held on
 * 1 January, recorded by the user (local_taxes.iferInstallations), computed
 * by `ifer` of @kledg/law (CGI art. 1519 D to 1519 H, tariffs revalued by
 * art. 1635-0 quinquies): per installation whether it is subject, the tariff
 * and the amount, the total rounded to the euro (CGI art. 1724,
 * `taxRoundedToEuro`), the day of the 1447-M (declarationDueOn), and the
 * share of the CFE avis it takes: the IFER is paid with the CFE, on the same
 * avis. Nothing when the company holds none.
 *
 * Pure: the page, the API, the MCP tools and the deadline calendar share it.
 */

import { z } from 'zod'
import { ifer, taxRoundedToEuro, type IferInstallation, type LawSource } from '@kledg/law'
import { calendarDay } from '@/lib/api/zod-fields'
import { formatCentsFr } from '@/lib/utils/money'
import { IFER_KINDS, IFER_KIND_LABELS, type IferKind } from './ifer-kinds'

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

/** An installation held on 1 January, as @kledg/law `IferInstallation` takes it, with an id and a label of the user. */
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

/** The installation as @kledg/law takes it: the record without its id and label. */
function lawInstallation(i: IferInstallationRecord): IferInstallation {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, label, ...rest } = i
  return rest as IferInstallation
}

/** The IFER of `year` for the installations held on 1 January, with the IFER part of the CFE avis when entered. */
export function iferYear(input: { year: number; installations: IferInstallationRecord[]; cfeAvisCents: number | null }): IferYear {
  const { year, installations } = input
  const empty: IferYear = { year, installations, computed: null, cfeAvis: null, notices: [], sources: [] }
  if (installations.length === 0) return empty
  const law = ifer({ year, installations: installations.map(lawInstallation) })
  if (!law.applicable) return { ...empty, notices: [`L’IFER de ${year} n’est pas calculée : la loi ne fournit les tarifs qu’à partir de 2017 (CGI, art. 1519 D à 1519 H). Reportez-vous à votre avis de CFE.`] }
  const lines = law.lines.map((l, index): IferLineView => {
    const i = installations[index]
    return { id: i.id, label: i.label || IFER_KIND_LABELS[i.kind], kind: i.kind, subject: l.subject, tariffYear: l.tariffYear, tariffCents: l.tariffCents, tariffUnit: unitOf(i.kind), reducedTariff: l.reducedTariff, amountCents: l.amountCents }
  })
  const rounded = taxRoundedToEuro({ asOf: `${year}-12-31`, amountCents: law.totalCents })
  const notices: string[] = []
  const older = [...new Set(lines.filter((l) => l.tariffYear !== year).map((l) => l.tariffYear))]
  if (older.length > 0) notices.push(`Le tarif ${year} n’est pas encore publié pour une partie des installations : Kledg applique celui de ${older.join(', ')} (CGI, art. 1635-0 quinquies, revalorisation annuelle).`)
  const subject = lines.some((l) => l.subject)
  const iferCents = rounded.applicable ? rounded.amountCents : law.totalCents
  const cfeAvis = subject && input.cfeAvisCents !== null ? { totalCents: input.cfeAvisCents, iferCents, otherCents: input.cfeAvisCents - iferCents } : null
  if (cfeAvis && cfeAvis.otherCents < 0) notices.push('L’IFER calculée dépasse le total de l’avis de CFE saisi : vérifiez les installations et l’avis.')
  return {
    year,
    installations,
    computed: { lines, totalCents: law.totalCents, dueCents: rounded.applicable ? rounded.amountCents : null, declarationDueOn: law.declarationDueOn, subject },
    cfeAvis,
    notices,
    sources: law.sources,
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
