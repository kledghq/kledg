/**
 * The bilan pédagogique et financier of a closed fiscal year (Code du
 * travail L6352-11, R6352-22; cerfa 10443*17, notice 50199#17), computed
 * from plain values. Pure.
 *
 * Frame C, origin of the products excluding tax: every revenue line (70 and
 * 74 accounts) of the fiscal year goes to a line of the form, in this order:
 * 1. the origin of its customer (Tiers.trainingOrigin), when the entry names
 *    one customer on a 41 account;
 * 2. the origin of its account or of its longest root
 *    (revenue_account_settings.trainingOrigin);
 * 3. else "to assign": shown apart, never guessed.
 * The lines rounded to the euro, line 2 (a to h), the total (lines 1 to 11)
 * and the share of the global turnover realised in vocational training
 * (whole percent, 1 % when below 1 % with some activity) come from
 * `cadreC` of the module Bpf_cadre_c (notice 50199#17); Kledg takes the
 * 70 accounts as the global turnover.
 *
 * Frame D: total charges of the training activity, of which trainers'
 * salaries (account 6411 per the notice) and purchases of training and
 * training fees (604 and 6226 per the notice), rounded by
 * `cadreD` of Bpf_cadre_d. Read from the books (class 6
 * without 69 for the total) unless the user entered the figure: the books
 * cannot tell which charges belong to the training activity.
 *
 * Frames E, F-1 to F-4 and G: entered by the organisation, filled by
 * `cadreE`, `cadreF` and `cadreG` of the modules Bpf_cadre_e, _f and _g (hours rounded to the whole hour, totals (1), (3) and (4),
 * the five main specialities and the rest, line (5)).
 */

import * as Bpf_cadre_c from '@kledg/law/Bpf_cadre_c'
import * as Bpf_cadre_d from '@kledg/law/Bpf_cadre_d'
import * as Bpf_cadre_e from '@kledg/law/Bpf_cadre_e'
import * as Bpf_cadre_f from '@kledg/law/Bpf_cadre_f'
import type * as Bpf_cadre_f_types from '@kledg/law/Bpf_cadre_f_types'
import * as Bpf_cadre_g from '@kledg/law/Bpf_cadre_g'
import { cents as centsOf, decimal, decimalOf, integer, int, money } from '@kledg/law/valeurs'
import { nearestHeldMillesime, type MillesimeChoice } from '@/lib/forms/millesime'
import { formulaireOf, holdsMillesime } from '@/lib/law/millesime'
import { settingFor } from '@/lib/vat-deduction/revenue'
import { TRAINING_ORIGINS, type TrainingOrigin, type TrainingReportCLine } from './origins'
import type { CountHours, TrainingReportData } from './schemas'

export interface RevenueByTiersRow {
  code: string
  label: string
  /** Auxiliary account of the one customer of the entry, null when none or several. */
  auxiliary: string | null
  cents: number
}

export interface OriginInputs {
  tiers: ReadonlyArray<{ id: string; name: string; auxiliaryAccountNumber: string; trainingOrigin: TrainingOrigin | null }>
  accounts: ReadonlyArray<{ accountCode: string; trainingOrigin: TrainingOrigin | null }>
}

export type AssignmentSource = 'tiers' | 'account' | 'unassigned'

export interface AssignedRevenue {
  code: string
  label: string
  tiers: { id: string; name: string } | null
  cents: number
  origin: TrainingOrigin | null
  source: AssignmentSource
}

export interface FrameCLine {
  code: TrainingOrigin
  line: TrainingReportCLine
  label: string
  cents: number
  euros: number
}

export interface FrameC {
  lines: FrameCLine[]
  /** Line 2: total of a to h. */
  opcoTotalEuros: number
  /** Total of lines 1 to 11. */
  totalEuros: number
  /** Revenue outside vocational training ("none"). */
  outsideEuros: number
  unassignedCents: number
  /** Share of the global turnover realised in vocational training, whole percent; null without turnover. */
  sharePercent: number | null
}

/** The modules of the frames of the bilan pédagogique et financier, each dispatched on the millésime. */
const BPF_FRAMES = [Bpf_cadre_c, Bpf_cadre_d, Bpf_cadre_e, Bpf_cadre_f, Bpf_cadre_g]

/** Whether @kledg/law holds every frame of the bilan of the millésime (`millesimesDisponibles` of Bpf_cadre_c to Bpf_cadre_g). */
const holdsBpf = (millesime: number): boolean => BPF_FRAMES.every((frame) => holdsMillesime(frame, millesime))

/**
 * The millésime of the bilan pédagogique et financier filed in `filingYear`
 * (the year after the closing of the fiscal year, Code du travail R6352-23):
 * the form of that year when @kledg/law holds its frames (`holdsBpf`), else
 * the nearest one it holds, with the millésime asked for, so the page says
 * which form it filled. One is always held, so none is a bug.
 */
export function bpfMillesime(filingYear: number): MillesimeChoice {
  const choice = nearestHeldMillesime(filingYear, holdsBpf)
  if (!choice) throw new Error('Kledg ne connaît aucun formulaire du bilan pédagogique et financier.')
  return choice
}

/** The year the bilan of a fiscal year closed on `endDate` is filed: the year after (R6352-23). */
export const bpfFilingYear = (endDate: string) => Number(endDate.slice(0, 4)) + 1

/** The frames of the millésime, each module called with it, and the cerfa number (`formulaires` of Bpf_cadre_c); every millésime Kledg fills is held (`bpfMillesime`), so a missing one is a bug. */
export function bpfForm(millesime: number) {
  const form = holdsBpf(millesime) ? formulaireOf(Bpf_cadre_c.formulaires, millesime) : null
  if (!form) throw new Error(`Kledg ne connaît pas les règles du bilan pédagogique et financier (millésime ${millesime}).`)
  const millesimeIn = integer(millesime)
  return {
    cerfa: `cerfa n° ${form.cerfa}`,
    cadreC: (input: Omit<Bpf_cadre_c.CadreCIn, 'millesimeIn'>) => Bpf_cadre_c.cadreC({ millesimeIn, ...input }),
    cadreD: (input: Omit<Bpf_cadre_d.CadreDIn, 'millesimeIn'>) => Bpf_cadre_d.cadreD({ millesimeIn, ...input }),
    comptesDuCadreD: (input: Omit<Bpf_cadre_d.ComptesDuCadreDIn, 'millesimeIn'>) => Bpf_cadre_d.comptesDuCadreD({ millesimeIn, ...input }),
    cadreE: (input: Omit<Bpf_cadre_e.CadreEIn, 'millesimeIn'>) => Bpf_cadre_e.cadreE({ millesimeIn, ...input }),
    cadreF: (input: Omit<Bpf_cadre_f.CadreFIn, 'millesimeIn'>) => Bpf_cadre_f.cadreF({ millesimeIn, ...input }),
    cadreG: (input: Omit<Bpf_cadre_g.CadreGIn, 'millesimeIn'>) => Bpf_cadre_g.cadreG({ millesimeIn, ...input }),
  }
}

/** A Catala amount in whole euros (the frames round to the euro). */
const euros = (m: bigint) => centsOf(m) / 100

/**
 * The accounts of the two « dont » lines of frame D the notice names
 * (`comptesDuCadreD` of Bpf_cadre_d: 6411, 604 and 6226 for the
 * millésime 2026), read as prefixes of the chart. A company in Kledg keeps
 * the plan comptable général, never the accounts of a body governed by
 * public law, so the accounts are matched by number, not by label.
 */
export function frameDAccounts(millesime: number): { trainerSalaries: string[]; trainingPurchases: string[]; trainingFees: string[] } {
  const law = bpfForm(millesime).comptesDuCadreD({ organismeDeDroitPublicIn: false })
  const numbers = (l: readonly bigint[]) => l.map(String)
  return { trainerSalaries: numbers(law.salairesDesFormateurs), trainingPurchases: numbers(law.achatsDeFormation), trainingFees: numbers(law.honorairesDeFormation) }
}

/** Cents to the nearest euro, half away from zero (revenue outside vocational training, not a line of the form). */
export const toEuros = (cents: number) => Math.sign(cents) * Math.floor((Math.abs(cents) + 50) / 100)

export function assignRevenue(rows: readonly RevenueByTiersRow[], inputs: OriginInputs): AssignedRevenue[] {
  const byAux = new Map(inputs.tiers.map((t) => [t.auxiliaryAccountNumber, t]))
  const settings = inputs.accounts.filter((a) => a.trainingOrigin !== null)
  return rows.map((row) => {
    const tiers = row.auxiliary ? (byAux.get(row.auxiliary) ?? null) : null
    const base = { code: row.code, label: row.label, tiers: tiers ? { id: tiers.id, name: tiers.name } : null, cents: row.cents }
    if (tiers?.trainingOrigin) return { ...base, origin: tiers.trainingOrigin, source: 'tiers' as const }
    const setting = settingFor(row.code, settings)
    if (setting?.trainingOrigin) return { ...base, origin: setting.trainingOrigin, source: 'account' as const }
    return { ...base, origin: null, source: 'unassigned' as const }
  })
}

export function frameC(assigned: readonly AssignedRevenue[], turnoverCents: number, millesime: number): FrameC {
  const cents = new Map<TrainingOrigin, number>()
  let unassignedCents = 0
  for (const a of assigned) {
    if (a.origin === null) unassignedCents += a.cents
    else cents.set(a.origin, (cents.get(a.origin) ?? 0) + a.cents)
  }
  const formLines = TRAINING_ORIGINS.flatMap((o) => (o.line === '' ? [] : [{ ...o, line: o.line }]))
  const linesCents: Partial<Record<TrainingReportCLine, number>> = {}
  for (const o of formLines) linesCents[o.line] = cents.get(o.code) ?? 0
  const l = (k: TrainingReportCLine) => money(linesCents[k] ?? 0, `linesCents.${k}`)
  const r = bpfForm(millesime).cadreC({
    ligne1In: l('1'), ligneAIn: l('a'), ligneBIn: l('b'), ligneCIn: l('c'), ligneDIn: l('d'), ligneEIn: l('e'), ligneFIn: l('f'), ligneGIn: l('g'), ligneHIn: l('h'),
    ligne3In: l('3'), ligne4In: l('4'), ligne5In: l('5'), ligne6In: l('6'), ligne7In: l('7'), ligne8In: l('8'), ligne9In: l('9'), ligne10In: l('10'), ligne11In: l('11'),
    chiffreDAffairesGlobalIn: money(turnoverCents, 'turnoverCents'),
  })
  const byLine: Record<TrainingReportCLine, bigint> = {
    '1': r.case1, a: r.caseA, b: r.caseB, c: r.caseC, d: r.caseD, e: r.caseE, f: r.caseF, g: r.caseG, h: r.caseH,
    '3': r.case3, '4': r.case4, '5': r.case5, '6': r.case6, '7': r.case7, '8': r.case8, '9': r.case9, '10': r.case10, '11': r.case11,
  }
  const lines = formLines.map((o) => ({ code: o.code, line: o.line, label: o.label, cents: cents.get(o.code) ?? 0, euros: euros(byLine[o.line]) }))
  return {
    lines,
    opcoTotalEuros: euros(r.case2),
    totalEuros: euros(r.total),
    outsideEuros: toEuros(cents.get('none') ?? 0),
    unassignedCents,
    sharePercent: turnoverCents > 0 ? int(r.partDuChiffreDAffaires) : null,
  }
}

export interface ChargesFromBooks {
  totalCents: number
  /** 6411. */
  trainerSalariesCents: number
  /** 604. */
  trainingPurchasesCents: number
  /** 6226. */
  trainingFeesCents: number
}

export interface FrameD {
  total: { euros: number; source: 'books' | 'entered' }
  trainerSalaries: { euros: number; source: 'books' | 'entered' }
  trainingPurchases: { euros: number; source: 'books' | 'entered' }
}

export function frameD(books: ChargesFromBooks, entered: TrainingReportData['charges'], millesime: number): FrameD {
  const source = (value: number | null) => (value === null ? ('books' as const) : ('entered' as const))
  // A figure entered for purchases and fees is the whole line: it stands for 604 and 6226 together
  const law = bpfForm(millesime).cadreD({
    chargesDeFormationIn: money(entered.totalCents ?? books.totalCents, 'totalCents'),
    salairesDesFormateurs6411In: money(entered.trainerSalariesCents ?? books.trainerSalariesCents, 'trainerSalariesCents'),
    achatsDeFormation604In: money(entered.trainingPurchasesCents ?? books.trainingPurchasesCents, 'trainingPurchasesCents'),
    honorairesDeFormation6226In: money(entered.trainingPurchasesCents === null ? books.trainingFeesCents : 0, 'trainingFeesCents'),
  })
  return {
    total: { euros: euros(law.totalDesCharges), source: source(entered.totalCents) },
    trainerSalaries: { euros: euros(law.dontSalairesDesFormateurs), source: source(entered.trainerSalariesCents) },
    trainingPurchases: { euros: euros(law.dontAchatsEtHonoraires), source: source(entered.trainingPurchasesCents) },
  }
}

/** A line of frames E to G as Kledg stores it (count, hours) to the modules (stagiaires, heures), and back. */
const lawLine = (p: CountHours) => ({ stagiaires: integer(p.count, 'count'), heures: decimal(p.hours) })
const pairOf = (l: Bpf_cadre_f_types.Ligne): CountHours => ({ count: int(l.stagiaires), hours: decimalOf(l.heures) })

/** A speciality code as typed (three digits once saved); anything else counts as code 0 so a form being edited still totals. */
const specialityCode = (code: string) => (/^\d{1,3}$/.test(code.trim()) ? Number(code.trim()) : 0)

export interface SpecialityLine extends CountHours {
  code: string
  label: string
}

/** Frames E, F and G of the form, as @kledg/law fills them (`cadreE`, `cadreF`, `cadreG` of the Bpf modules). */
export interface PedagogicalFrames {
  millesime: number
  /** E: people of the organisation, people outside it. */
  trainers: { internal: CountHours; external: CountHours }
  /** F-1 lines a to e, then total (1). */
  trainees: CountHours[]
  traineesTotal: CountHours
  /** F-2, line (2). */
  subcontracted: CountHours
  /** F-3 line a, its six « dont » lines, then b to f; total (3). */
  objectives: CountHours[]
  objectivesTotal: CountHours
  /** F-4: the five main specialities as the form ranks them, « Autres spécialités », total (4). */
  mainSpecialities: SpecialityLine[]
  otherSpecialities: CountHours
  specialitiesTotal: CountHours
  /** Totals (1), (3) and (4) are equal, as the notice requires. */
  totalsEqual: boolean
  /** The « dont » lines by level do not exceed line a of F-3. */
  levelsWithinRncp: boolean
  /** F-2 is a « dont » of F-1: line (2) does not exceed total (1), trainees and hours (`subcontractedWithinTotal1`). */
  subcontractedWithinTotal1: boolean
  /** G, line (5). */
  entrusted: CountHours
  /** Some specialities were entered as one total without codes (saved before one row per code). */
  undetailedSpecialities: boolean
}

export interface PedagogicalTotals {
  /** F-1 total (1). */
  trainees: CountHours
  /** F-3 total (3). */
  objectives: CountHours
  /** F-4 total (4). */
  specialities: CountHours
}

/**
 * Frames E, F-1 to F-4 and G of the millésime from what the organisation
 * entered. Rows of F-4 with the same code are one speciality of the form
 * (one line per code, notice 50199#17); the law ranks them and keeps the
 * five main ones. Client-safe: the page calls it as the user types.
 */
export function pedagogicalFrames(data: TrainingReportData, millesime: number): PedagogicalFrames {
  const t = data.trainees
  const o = data.objectives
  const byCode = new Map<number, SpecialityLine>()
  for (const s of data.specialities) {
    const code = specialityCode(s.code)
    const seen = byCode.get(code)
    byCode.set(code, seen ? { ...seen, count: seen.count + s.count, hours: seen.hours + s.hours } : { code: s.code.trim(), label: s.label, count: s.count, hours: s.hours })
  }
  const form = bpfForm(millesime)
  const persons = (p: CountHours) => ({ personnes: integer(p.count, 'count'), heures: decimal(p.hours) })
  const e = form.cadreE({ deLOrganismeIn: persons(data.trainers.internal), exterieuresIn: persons(data.trainers.external) })
  const f = form.cadreF({
    salariesDEmployeursPrivesIn: lawLine(t.employees),
    apprentisIn: lawLine(t.apprentices),
    personnesEnRechercheDEmploiIn: lawLine(t.jobSeekers),
    particuliersALeursFraisIn: lawLine(t.individuals),
    autresStagiairesIn: lawLine(t.others),
    activiteSousTraiteeIn: lawLine(data.subcontracted),
    rncpIn: lawLine(o.rncp),
    dontNiveau6A8In: lawLine(o.rncpLevel6to8),
    dontNiveau5In: lawLine(o.rncpLevel5),
    dontNiveau4In: lawLine(o.rncpLevel4),
    dontNiveau3In: lawLine(o.rncpLevel3),
    dontNiveau2In: lawLine(o.rncpLevel2),
    dontCqpSansNiveauIn: lawLine(o.rncpCqpWithoutLevel),
    repertoireSpecifiqueIn: lawLine(o.rs),
    cqpNonEnregistreIn: lawLine(o.cqpNotRegistered),
    autresFormationsIn: lawLine(o.other),
    bilansDeCompetencesIn: lawLine(o.skillsAssessment),
    validationDesAcquisIn: lawLine(o.vae),
    specialitesIn: [...byCode.entries()].map(([code, s]) => ({ code: integer(code, 'code'), ...lawLine(s) })),
  })
  const g = form.cadreG({ formationsConfieesIn: lawLine(data.entrusted), produitsLigne10In: money(0) })
  // LAW-MISSING: « Autres spécialités » of F-4 entered as one total without codes (saved before Kledg took one row per code; cerfa 10443*17, notice 50199#17), cadreF of Bpf_cadre_f takes one line per speciality code
  const undetailed = data.otherSpecialities
  const other = pairOf(f.autresSpecialites)
  const total4 = pairOf(f.total4)
  const otherSpecialities = { count: other.count + undetailed.count, hours: other.hours + undetailed.hours }
  const specialitiesTotal = { count: total4.count + undetailed.count, hours: total4.hours + undetailed.hours }
  const traineesTotal = pairOf(f.total1)
  const objectivesTotal = pairOf(f.total3)
  const same = (a: CountHours, b: CountHours) => a.count === b.count && a.hours === b.hours
  return {
    millesime,
    trainers: {
      internal: { count: int(e.ligneOrganisme.personnes), hours: decimalOf(e.ligneOrganisme.heures) },
      external: { count: int(e.ligneExterieures.personnes), hours: decimalOf(e.ligneExterieures.heures) },
    },
    trainees: f.f1.map(pairOf),
    traineesTotal,
    subcontracted: pairOf(f.ligne2),
    objectives: f.f3.map(pairOf),
    objectivesTotal,
    mainSpecialities: f.principalesSpecialites.map((s) => {
      const entered = byCode.get(int(s.code))
      return { code: entered?.code ?? String(s.code), label: entered?.label ?? '', ...pairOf(s) }
    }),
    otherSpecialities,
    specialitiesTotal,
    totalsEqual: undetailed.count === 0 && undetailed.hours === 0 ? f.totauxEgaux : same(traineesTotal, objectivesTotal) && same(traineesTotal, specialitiesTotal),
    levelsWithinRncp: f.dontInclusDansA,
    subcontractedWithinTotal1: f.ligne2IncluseDansTotal1,
    entrusted: pairOf(g.ligne5),
    undetailedSpecialities: undetailed.count > 0 || undetailed.hours > 0,
  }
}

export function pedagogicalTotals(frames: PedagogicalFrames): PedagogicalTotals {
  return { trainees: frames.traineesTotal, objectives: frames.objectivesTotal, specialities: frames.specialitiesTotal }
}

/** Consistency checks of the notice, in French, empty when everything holds. */
export function trainingReportChecks(frames: PedagogicalFrames, c: FrameC, unassignedTiers: number): string[] {
  const checks: string[] = []
  const same = (a: CountHours, b: CountHours) => a.count === b.count && a.hours === b.hours
  if (!frames.totalsEqual) {
    if (!same(frames.traineesTotal, frames.objectivesTotal)) {
      checks.push('Le total du cadre F-3 (objectif des prestations) doit être égal au total du cadre F-1 (type de stagiaires), en nombre et en heures.')
    }
    if (!same(frames.traineesTotal, frames.specialitiesTotal)) {
      checks.push('Le total du cadre F-4 (spécialités) doit être égal au total du cadre F-1, en nombre et en heures.')
    }
  }
  if (!frames.levelsWithinRncp) {
    checks.push('Les formations RNCP par niveau (« dont ») ne peuvent pas dépasser la ligne a du cadre F-3.')
  }
  if (!frames.subcontractedWithinTotal1) checks.push('Les stagiaires confiés à un autre organisme (F-2) font partie du total F-1 : ils ne peuvent pas le dépasser, en nombre et en heures.')
  if (c.unassignedCents !== 0) {
    checks.push(`${unassignedTiers > 0 ? `${unassignedTiers} client(s) et des comptes` : 'Des recettes'} n’ont pas d’origine : affectez chaque compte de produits ou chaque client à une ligne du cadre C.`)
  }
  if (frames.undetailedSpecialities) {
    checks.push('Des spécialités sont saisies sans code (« Autres spécialités ») : détaillez-les une par code NSF, Kledg retient les cinq principales et regroupe les autres.')
  }
  // Cadre G and line 10 of cadre C go together (notice 50199#17, cadre G; `cadreG` of Bpf_cadre_g)
  const g = bpfForm(frames.millesime).cadreG({ formationsConfieesIn: lawLine(frames.entrusted), produitsLigne10In: money(c.lines.find((l) => l.code === 'c10')!.cents, 'line10Cents') })
  if (g.stagiairesRequis && !g.coherentAvecLigne10) {
    checks.push('Des produits viennent d’autres organismes de formation (ligne 10) : indiquez les stagiaires correspondants au cadre G.')
  } else if (!g.coherentAvecLigne10) {
    checks.push('Des stagiaires sont indiqués au cadre G sans produits à la ligne 10 du cadre C : la formation confiée par un autre organisme de formation se déclare aux deux.')
  }
  return checks
}
