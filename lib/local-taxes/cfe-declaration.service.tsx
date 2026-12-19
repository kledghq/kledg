/**
 * The declarations of CFE of a simple company as a worksheet
 * (docs/impots-locaux.md): the 1447-C-SD of the year of creation or of a
 * new establishment in another commune, the 1447-M-SD of the changes of a
 * year (a premises taken or left within a commune). From the premises
 * recorded (lib/premises), the company record and the turnover of
 * reference of the CFE the declaration prepares (the local taxes view of
 * the next year): the receipts brought to twelve months and the exemption
 * of the cotisation minimum are @kledg/law `cfeDeclaration1447`, the band
 * and its limits `cfeMinimumBase`, the due days `cfeDeclarationsDue`. The
 * cadres of the form go to `cfeDeclaration1447` too (cadres1447C or
 * cadres1447M): the origin (A3), the creation date, the employees under
 * contract on 31 December of the year (B1, the mandat social of the
 * président is not one; payroll), the receipts, and each premises of the
 * establishments (C: occupation, start and end, total area, its split by
 * use as recorded on the premises), and with a single establishment part
 * B2 (the principal establishment, with the employees of the company); the
 * law checks them. The motifs of a 1447-M Kledg can tell are ticked: area
 * increased or decreased (premises taken or left), headcount changed (31
 * December of the year against the year before), cessation (every premises
 * given up during the year, on the last day). Apprentices, disabled and craft employees, B2 with
 * several establishments, the area at home (A2), parking and SCM areas,
 * furnished letting, the reduction of CGI 1518 A bis, the motifs "élément
 * d'imposition" and "autre", bare rental receipts and the exemptions of
 * part D stay to the company: Kledg does not hold them. A
 * worksheet, never the official form: the company files it with its
 * service des impôts des entreprises; Kledg never files.
 */

import { renderToStream } from '@react-pdf/renderer'
import { z } from 'zod'
import { cfeDeclaration1447, cfeDeclarationsDue, type Cfe1447CCadres, type Cfe1447CCadresInput, type Cfe1447CProperty, type Cfe1447MCadres, type Cfe1447MCadresInput, type Cfe1447MProperty, type LawSource } from '@kledg/law'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { CfeDeclarationPDF } from '@/lib/pdf/templates/cfe-declaration-pdf'
import { OCCUPANCY_LABELS } from '@/lib/premises/law-missing'
import type { AreaByUse } from '@/lib/premises/schemas'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { calendarDayOf, formatIsoDateFr, todayUtc } from '@/lib/utils/date'
import { readNearestMillesime, type MillesimeChoice } from '@/lib/forms/millesime'
import { cfeDeclarationEvents, communeOf, establishmentsOn, type CfeDeclarationEvent, type CfePremises } from './establishments'
import { BOI_CFE_DECLA, BOI_CFE_MINIMUM, cfeBaseKind, cfeDeclarationFields } from './law-missing'
import { loadCfePremises } from './load-cfe-facts.service'
import { loadLocalTaxes } from './load-local-taxes.service'
import { LOCAL_TAX_SOURCES } from './sources'

export const CfeDeclarationQuerySchema = z.object({
  /** The year of the creation or of the change. */
  year: z.coerce.number({ error: 'Année invalide' }).int('Année invalide').min(2010, 'Année invalide').max(2100, 'Année invalide'),
  form: z.enum(['C', 'M'], { error: 'Déclaration inconnue : C (initiale) ou M (modificative)' }),
})
export type CfeDeclarationQuery = z.infer<typeof CfeDeclarationQuerySchema>

export interface CfeDeclarationWorksheet {
  form: 'C' | 'M'
  formName: string
  /** Year of the creation or of the change. */
  year: number
  /** Year of the CFE the declaration prepares. */
  taxYear: number
  dueOn: string | null
  events: CfeDeclarationEvent[]
  company: { name: string; siren: string | null; activityCode: string | null; address: string | null; foundationDate: string | null }
  establishments: Array<{
    label: string
    base: string
    premises: Array<{ id: string; label: string; address: string; occupancy: string; startOn: string; endOn: string | null; surface: string; areaByUse: string; localId: string }>
  }>
  turnover: {
    referenceYear: number
    turnoverCents: number | null
    /** Receipts brought to twelve months, whole euros (cfeDeclaration1447). */
    twelveMonthsEuros: number | null
    exemptFromMinimum: boolean | null
    band: number | null
    baseFloorCents: number | null
    baseCeilingCents: number | null
    /** The millésime of the 1447 read: the year of the filing, else the nearest one @kledg/law holds (lib/forms/millesime.ts); null when none is read. */
    millesime: MillesimeChoice | null
  }
  /**
   * The cadres Kledg fills, with the checks of `cfeDeclaration1447` (cadres1447C or cadres1447M): A3 the origin (form C),
   * B1 the creation date, the employees and the receipts, C the premises with their areas; null without the receipts of
   * reference or a millésime of the form.
   */
  cadres: {
    origin: Cfe1447CCadresInput['origin'] | null
    created: boolean | null
    creationDate: string | null
    employees: number
    /** 1447-M: the motifs of the filing Kledg can tell from its data (premises, payroll); the others stay to tick. */
    reasons: Array<{ kind: string; label: string }>
    /** B2: the establishment is the principal one, with the employees of the company; null with several establishments (Kledg cannot tell). */
    b2: { principal: boolean; employees: number | null } | null
    properties: Array<{ label: string; occupation: string; occupiedFrom: string; occupiedUntil: string | null; totalArea: number; areaByUseGiven: boolean }>
    checks: Cfe1447CCadres | Cfe1447MCadres | null
  } | null
  fields: string[]
  missing: string[]
  sources: LawSource[]
}

const REASON_LABELS: Record<NonNullable<Cfe1447MCadresInput['reasons']>[number]['kind'], string> = {
  areaIncrease: 'Augmentation de surface',
  areaDecrease: 'Diminution de surface',
  employeesChange: 'Variation des effectifs',
  taxElementChange: 'Modification d’un élément d’imposition',
  bareRentalThreshold: 'Location nue au seuil de recettes',
  cessation: 'Cessation d’activité',
  other: 'Autre motif',
}

const day = (value: Date) => calendarDayOf(value) as string

/** The 1447 of a filing in `year`, else of the nearest millésime @kledg/law holds, with the receipts and the exemption it prints, and the checks of the cadres given. */
function form1447(year: number, form: 'C' | 'M', receiptsCents: number, cadres: { c?: Cfe1447CCadresInput; m?: Cfe1447MCadresInput } = {}) {
  return readNearestMillesime(year, (millesime) =>
    cfeDeclaration1447({
      millesime,
      form,
      receiptsCents: Math.max(receiptsCents, 0),
      months: 12,
      ...(form === 'C' && cadres.c ? { cadres1447C: cadres.c } : {}),
      ...(form === 'M' && cadres.m ? { cadres1447M: cadres.m } : {}),
    }),
  )
}

/** Cadre C, lines 16 to 20 (1447-C) or 17 to 25 (1447-M): how the company occupies the premises. */
const OCCUPATION_1447C: Record<CfePremises['occupancy'], Cfe1447CProperty['occupation']> = {
  owned: 'owner',
  lease: 'tenant',
  sublease: 'subtenant',
  domiciliation: 'commercialDomiciliation',
  free: 'freeDomiciliation',
}
const OCCUPATION_1447M: Record<CfePremises['occupancy'], Cfe1447MProperty['occupation']> = {
  owned: 'owner',
  lease: 'tenant',
  sublease: 'subtenant',
  domiciliation: 'domiciliation',
  free: 'domiciliation',
}

/** Cadre C, lines 6 to 15, of a premises: its start, its total area and the split by use recorded on it. */
function propertyOf(p: CfePremises): Omit<Cfe1447CProperty, 'occupation'> {
  const use = p.areaByUse ?? {}
  return {
    occupiedFrom: p.startOn,
    totalArea: p.surfaceM2 ?? 0,
    professional: use.professional,
    industrial: use.industrial,
    commercial: use.commercial,
    dwelling: use.dwelling,
    shop: use.shop,
    warehouse: use.warehouse,
    offices: use.offices,
    other: use.other,
  }
}

const AREA_LABELS: Array<[keyof AreaByUse, string]> = [
  ['professional', 'professionnelle'],
  ['industrial', 'industrielle'],
  ['commercial', 'commerciale'],
  ['dwelling', 'habitation'],
  ['shop', 'dont magasin'],
  ['warehouse', 'dont entrepôt'],
  ['offices', 'dont bureaux'],
  ['other', 'dont autre'],
]

/** Lines 8 to 15 of cadre C, as text: « professionnelle 40 m², dont bureaux 40 m² ». */
function areaByUseText(use: AreaByUse): string {
  return AREA_LABELS.flatMap(([key, label]) => (use[key] ? [`${label} ${use[key]} m²`] : [])).join(', ') || 'aucune surface'
}

/** A3 of the 1447-C: the creation of the company, else the start of an establishment by an existing company. */
function originOf(events: CfeDeclarationEvent[]): Cfe1447CCadresInput['origin'] {
  return events.some((e) => e.kind === 'company-creation') ? 'creation' : 'start'
}

/**
 * B1: the employees under contract on a day (payroll), the mandat social of the président is not one.
 * LAW-MISSING: the count of the employees of B1 and B2 (renvois 2 and 6 of the 1447-C-SD: employed during the calendar year,
 * part-time and arrivals or departures in proportion of their working time); cfeDeclaration1447 takes the number, it does not count it.
 */
function headcountOn(companyId: string, iso: string): Promise<number> {
  const on = new Date(`${iso}T00:00:00Z`)
  return prisma.employmentContract.count({ where: { companyId, kind: { not: 'corporate_officer' }, startDate: { lte: on }, OR: [{ endDate: null }, { endDate: { gte: on } }] } })
}

export async function loadCfeDeclaration(companyId: string, query: CfeDeclarationQuery, options: { now?: Date } = {}): Promise<CfeDeclarationWorksheet> {
  const [company, premises] = await Promise.all([
    prisma.company.findUnique({
      where: { id: companyId },
      select: { name: true, siren: true, activityCode: true, foundationDate: true, address: { select: { street: true, postalCode: true, city: true } } },
    }),
    loadCfePremises(companyId),
  ])
  if (!company) throw new NotFoundError('Société non trouvée')
  const foundationYear = company.foundationDate ? company.foundationDate.getUTCFullYear() : null
  const { year, form } = query
  const events = cfeDeclarationEvents(premises, foundationYear, year).filter((e) => e.form === form)
  // The 1447-C gives the elements of the CFE of the next year; the 1447-M of the changes of `year` too
  const taxYear = year + 1
  const [view, employees] = await Promise.all([
    loadLocalTaxes(companyId, { year: taxYear }, options),
    // B1: the employees under contract on 31 December of the year
    headcountOn(companyId, `${year}-12-31`),
  ])
  // 1447-M, motif "variation des effectifs": the headcount at the end of the year against the end of the year before
  const employeesBefore = form === 'M' ? await headcountOn(companyId, `${year - 1}-12-31`) : employees
  const minimum = view.cfe.minimum
  const due = form === 'C' ? cfeDeclarationsDue({ year }) : cfeDeclarationsDue({ year: year + 1 })
  const dueOn = events[0]?.dueOn ?? (due.applicable ? (form === 'C' ? due.creationDueOn : due.changesDueOn) : null)

  // The establishments the declaration describes: at the end of the year (CGI art. 1478, II: the base of the two years after
  // a creation is the premises at 31 December of the first year), those of the events first
  const concerned = new Set(events.map((e) => e.premisesId).filter((id): id is string => id !== null))
  const atEnd = establishmentsOn(premises, `${year}-12-31`)
  const left = premises.filter((p) => concerned.has(p.id) && p.endOn !== null && p.endOn <= `${year}-12-31`)
  const establishments = atEnd
    .map((e) => ({ ...e, premises: [...e.premises, ...left.filter((p) => e.premises.every((x) => x.id !== p.id) && communeOf(p) === e.commune)] }))
    .sort((a, b) => Number(b.premises.some((p) => concerned.has(p.id))) - Number(a.premises.some((p) => concerned.has(p.id))))

  // The cadres of the form, from the company record, the payroll and the premises of the establishments described
  const described = establishments.flatMap((e) => e.premises)
  const creationDate = company.foundationDate ? day(company.foundationDate) : null
  const created = foundationYear === null ? null : foundationYear === year
  const receiptsCents = Math.max(minimum.turnoverTwelveMonthsCents ?? 0, 0)
  const b1 = creationDate ? { creationDate, employees, turnoverCents: receiptsCents } : null
  // B2 of the establishment: with a single establishment at the end of the year, it is the one where the activity is
  // exercised principally (renvoi 5) and its employees are those of the company (renvoi 6); with several, Kledg cannot tell
  const single = establishments.length === 1
  const cadresC: Cfe1447CCadresInput | undefined =
    form === 'C' && b1 && created !== null
      ? { origin: originOf(events), b1: { ...b1, created }, ...(single ? { b2: { principal: true, employees } } : {}), properties: described.map((p) => ({ ...propertyOf(p), occupation: OCCUPATION_1447C[p.occupancy] })) }
      : undefined
  const endedIn = premises.filter((p) => p.endOn !== null && p.endOn >= `${year}-01-01` && p.endOn <= `${year}-12-31`)
  const reasons: Cfe1447MCadresInput['reasons'] = [
    ...(events.some((e) => e.kind === 'premises-taken') ? [{ kind: 'areaIncrease' as const }] : []),
    ...(events.some((e) => e.kind === 'premises-left') && atEnd.length > 0 ? [{ kind: 'areaDecrease' as const }] : []),
    ...(employees !== employeesBefore ? [{ kind: 'employeesChange' as const }] : []),
    // Every premises given up during the year: the activity stops (motif "cessation", on the last day of occupation)
    ...(atEnd.length === 0 && endedIn.length > 0 ? [{ kind: 'cessation' as const, date: endedIn.map((p) => p.endOn as string).sort().at(-1) as string }] : []),
  ]
  const cadresM: Cfe1447MCadresInput | undefined =
    form === 'M' && b1
      ? { reasons, b1, ...(single ? { b2: { principal: true } } : {}), properties: described.map((p) => ({ ...propertyOf(p), occupation: OCCUPATION_1447M[p.occupancy], ...(p.endOn && p.endOn <= `${year}-12-31` ? { occupiedUntil: p.endOn } : {}) })) }
      : undefined
  const law = minimum.turnoverTwelveMonthsCents !== null ? form1447(form === 'C' ? year : year + 1, form, minimum.turnoverTwelveMonthsCents, { c: cadresC, m: cadresM }) : null
  const checks = law ? (law.cadres1447C ?? law.cadres1447M ?? null) : null

  const missing: string[] = []
  if (premises.length === 0) missing.push('Aucun local enregistré : ajoutez le bureau loué ou la domiciliation sur la page Locaux.')
  for (const e of establishments) {
    for (const p of e.premises) {
      if (cfeBaseKind(p.occupancy) === 'rental-value' && p.surfaceM2 === null) missing.push(`Surface de ${p.label}`)
      if (cfeBaseKind(p.occupancy) === 'rental-value' && !p.localId) missing.push(`Identifiant du local de ${p.label} (sur l’avis de taxe foncière du propriétaire ou le bail)`)
      if (cfeBaseKind(p.occupancy) === 'rental-value' && !p.areaByUse) missing.push(`Répartition de la surface de ${p.label} par usage (cadre C, lignes 8 à 15)`)
    }
  }
  if (!company.siren) missing.push('SIREN de la société')
  if (!company.activityCode) missing.push('Activité (code APE) de la société')
  if (!company.foundationDate) missing.push('Date de création de la société (cadre B1)')
  if (checks && !checks.propertiesConsistent) missing.push('Surfaces par usage à revoir : les lignes 8 à 11 doivent faire la surface totale, les lignes 12 à 15 la surface professionnelle (cadre C)')
  if (minimum.turnoverCents === null) missing.push(`Chiffre d’affaires de ${minimum.referenceYear} : aucun exercice clos dans Kledg pour cette année`)

  const S = LOCAL_TAX_SOURCES
  return {
    form,
    formName: form === 'C' ? '1447-C-SD, déclaration initiale' : '1447-M-SD, déclaration modificative',
    year,
    taxYear,
    dueOn,
    events,
    company: {
      name: company.name,
      siren: company.siren,
      activityCode: company.activityCode,
      address: company.address ? `${company.address.street}, ${company.address.postalCode} ${company.address.city}` : null,
      foundationDate: company.foundationDate ? day(company.foundationDate) : null,
    },
    establishments: establishments.map((e) => ({
      label: e.label,
      base: e.minimumBaseOnly ? 'Base minimum de la commune (pas de local à vous)' : 'Valeur locative des locaux, au moins la base minimum de la commune',
      premises: e.premises.map((p) => ({
        id: p.id,
        label: p.label,
        address: `${p.street}, ${p.postalCode} ${p.city}`,
        occupancy: OCCUPANCY_LABELS[p.occupancy],
        startOn: p.startOn,
        endOn: p.endOn,
        surface: p.surfaceM2 ? `${p.surfaceM2} m²` : cfeBaseKind(p.occupancy) === 'rental-value' ? 'à renseigner' : 'sans objet',
        areaByUse: p.areaByUse ? areaByUseText(p.areaByUse) : cfeBaseKind(p.occupancy) === 'rental-value' ? 'à renseigner' : 'sans objet',
        localId: p.localId ?? (cfeBaseKind(p.occupancy) === 'rental-value' ? 'à renseigner' : 'sans objet'),
      })),
    })),
    turnover: {
      referenceYear: minimum.referenceYear,
      turnoverCents: minimum.turnoverCents,
      twelveMonthsEuros: law ? law.receiptsOverTwelveMonths : null,
      exemptFromMinimum: law ? law.exemptFromMinimumContribution : minimum.exempt,
      band: minimum.band,
      baseFloorCents: minimum.baseFloorCents,
      baseCeilingCents: minimum.baseCeilingCents,
      millesime: law ? { millesime: law.millesime, requestedMillesime: law.requestedMillesime } : null,
    },
    cadres: b1
      ? {
          origin: cadresC?.origin ?? null,
          created,
          creationDate,
          employees,
          reasons: (cadresM?.reasons ?? []).map((r) => ({ kind: r.kind, label: r.kind === 'cessation' ? `${REASON_LABELS.cessation} le ${formatIsoDateFr(r.date)}` : REASON_LABELS[r.kind] })),
          b2: single ? { principal: true, employees: form === 'C' ? employees : null } : null,
          properties: described.map((p) => ({
            label: p.label,
            occupation: OCCUPANCY_LABELS[p.occupancy],
            occupiedFrom: p.startOn,
            occupiedUntil: p.endOn && p.endOn <= `${year}-12-31` ? p.endOn : null,
            totalArea: p.surfaceM2 ?? 0,
            areaByUseGiven: Boolean(p.areaByUse),
          })),
          checks,
        }
      : null,
    fields: cfeDeclarationFields(form),
    missing,
    sources: [S.cgi1477, S.cgi1478, S.cgi1647D, ...(law ? law.sources : [S.form1447C]), BOI_CFE_DECLA, BOI_CFE_MINIMUM],
  }
}

async function renderPdf(document: Parameters<typeof renderToStream>[0]): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  for await (const chunk of await renderToStream(document)) {
    chunks.push(chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk)))
  }
  return Buffer.concat(chunks)
}

export async function exportCfeDeclaration(companyId: string, query: CfeDeclarationQuery, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const worksheet = await loadCfeDeclaration(companyId, query, options)
  const generatedOn = calendarDayOf(todayUtc(options.now)) as string
  return {
    content: await renderPdf(<CfeDeclarationPDF worksheet={worksheet} generatedOn={generatedOn} />),
    fileName: `CFE_1447-${query.form}_${query.year}_${fileNamePart(worksheet.company.name)}.pdf`,
    contentType: PDF_CONTENT_TYPE,
  }
}
