/**
 * Settings of the deadline calendar: what a deadline depends on and Kledg
 * does not hold (Company.deadlineSettings, JSON). Pure (zod and the VAT
 * filing grid of @kledg/law, named imports): the API,
 * the settings card and the engine read the same schema.
 *
 * Invariant: a stored value that cannot be read (an older or newer shape, a
 * hand edit) never breaks the calendar: each field falls back to its
 * default, which is the cautious choice (show the deadline, take the
 * earliest day, the shorter delay).
 */

import { z } from 'zod'
import { earliestVatFilingDay, vatFilingDayRange } from './vat-filing-day'

/**
 * Days of the month the CA3 and the CA12 acomptes of a company are due:
 * from the 15th to the 24th of the following month, by legal form, place
 * of filing and SIREN (CIBS art. A161-29 since 2025-01-01; CGI, annexe IV,
 * art. 39 before), the grid of @kledg/law (`vatFilingDay`) read in
 * vat-filing-day.ts. The first column of the grid covers Paris,
 * Hauts-de-Seine, Seine-Saint-Denis and Val-de-Marne only, not the whole
 * of Ile-de-France.
 *
 * Sources:
 * - https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051359495
 * - https://bofip.impots.gouv.fr/bofip/1001-PGP.html/identifiant=BOI-TVA-DECLA-20-20-10-10-20230118
 */
const today = () => new Date().toISOString().slice(0, 10)
const range = vatFilingDayRange(today())
if (range === null) throw new Error('No version of CIBS art. A161-29 held by @kledg/law today')
export const VAT_FILING_DAY_MIN = range.min
export const VAT_FILING_DAY_MAX = range.max

/**
 * The earliest day the grid gives a company of this legal form on `asOf`
 * (default today), used when the grid cannot be read for the company
 * (vat-filing-day.ts), so the default is never later than the company's
 * real day: sole traders (EI) 15, SA 23, other companies 19; legal form
 * unknown: 15. Before the first version @kledg/law holds, the earliest day
 * of the grid in force today.
 */
export function defaultVatFilingDay(legalType: string | null | undefined, asOf: string = today()): number {
  return earliestVatFilingDay(legalType, asOf) ?? earliestVatFilingDay(legalType, today()) ?? VAT_FILING_DAY_MIN
}

/**
 * CA3 frequency. Until 2026 (CGI art. 287, 2, 2026 text): "auto" is monthly
 * at the réel normal, "quarterly" the admission under 4 000 € of annual
 * VAT. From 2027 (art. 287, 3 and 3 bis, LEGIARTI000051190827): "auto" and
 * "quarterly" follow the law (quarterly under the 1 000 000 € threshold,
 * monthly above it), "monthly" is the option of 3 bis.
 */
const VAT_CA3_FREQUENCIES = ['auto', 'monthly', 'quarterly'] as const
export type VatCa3Frequency = (typeof VAT_CA3_FREQUENCIES)[number]

/**
 * Automatic period closing (PCG art. 1031-4: the closing of a period "est
 * mise en œuvre au plus tard avant l'expiration de la période suivante"),
 * off by default:
 * - after_vat_filing: recording the filing of a VAT return closes the
 *   periods up to the end of its period;
 * - monthly: each month is closed `periodAutoLockDelayDays` days after its
 *   end (1 to 27, so always before the end of the following month).
 * A period still holding drafts is not closed; the reason is reported.
 */
/**
 * Activity for the ceilings of the franchise en base (lib/vat-returns/franchise.ts):
 * avocats, auteurs and artistes-interprètes have their own (CGI art. 293 B,
 * I bis; CIBS art. L233-10 from 2027).
 */
export const VAT_FRANCHISE_ACTIVITIES = ['general', 'lawyer_author_performer'] as const
export type VatFranchiseActivity = (typeof VAT_FRANCHISE_ACTIVITIES)[number]

const PERIOD_AUTO_LOCK_MODES = ['off', 'after_vat_filing', 'monthly'] as const
export type PeriodAutoLockMode = (typeof PERIOD_AUTO_LOCK_MODES)[number]
export const PERIOD_AUTO_LOCK_MAX_DELAY = 27

const DeadlineSettingsSchema = z.object({
  /** Day of the month of the CA3 and of the CA12 acomptes; null: not set, the grid day of CIBS art. A161-29 is computed, else the earliest day of the legal form is shown. */
  vatFilingDay: z
    .number({ error: `Le jour de déclaration est un nombre entre ${VAT_FILING_DAY_MIN} et ${VAT_FILING_DAY_MAX}` })
    .int()
    .min(VAT_FILING_DAY_MIN, { error: `Le jour de déclaration de TVA est compris entre le ${VAT_FILING_DAY_MIN} et le ${VAT_FILING_DAY_MAX}` })
    .max(VAT_FILING_DAY_MAX, { error: `Le jour de déclaration de TVA est compris entre le ${VAT_FILING_DAY_MIN} et le ${VAT_FILING_DAY_MAX}` })
    .nullable(),
  /** CA3 frequency (VAT_CA3_FREQUENCIES above): until 2026 the quarterly admission under 4 000 €, from 2027 the monthly option. */
  vatCa3Frequency: z.enum(VAT_CA3_FREQUENCIES, { error: 'Fréquence de déclaration de TVA inconnue' }),
  /** Réel simplifié: the July and December acomptes are due (not when last year's VAT was under 1 000 €). */
  vatSimplifiedAcomptes: z.boolean(),
  /** IS acomptes are due (not when the IS of the reference year is 3 000 € or less). */
  isAcomptes: z.boolean(),
  /**
   * The company owes the CFE: false for one that carries on no professional
   * activity in the sense of CGI art. 1447, I (renting bare residential
   * premises, or bare premises with receipts under 100 000 € a year): no
   * CFE deadline then. Optional in the body (default true, the cautious
   * choice) so clients written before it keep working.
   */
  cfe: z.boolean().default(true),
  /** CFE acompte of 15 June (when the previous year's CFE reached 3 000 €). */
  cfeAcompte: z.boolean(),
  /** The company paid fees of more than 2 400 € to one beneficiary in the year (DAS2, CGI art. 240; BOI-BIC-DECLA-30-70-20 § 140: raised from 1 200 € for the payments of 2024 onwards, BOFiP ACTU-2024-00154). */
  das2: z.boolean(),
  /** Turnover above 152 500 € excluding tax: the 1330-CVAE is due. */
  cvae: z.boolean(),
  /**
   * Turnover above 500 000 €: the CVAE itself is paid with the 1329-DEF
   * (CGI art. 1586 quater, 1679 septies). Optional in the body (default
   * false) so clients written before it keep working.
   */
  cvaeDue: z.boolean().default(false),
  /** CVAE of the previous year above 1 500 €: acomptes of 15 June and 15 September (1329-AC, CGI art. 1679 septies). */
  cvaeAcomptes: z.boolean().default(false),
  /** An element of the CFE changed last year: the 1447-M-SD is due in May (CGI art. 1477, I). */
  cfeChanges: z.boolean().default(false),
  /** Annual accounts filed online with the greffe: two months instead of one after approval. */
  accountsFiledOnline: z.boolean(),
  /**
   * SNC or SCS whose partners with unlimited liability are all SARL or
   * sociétés par actions (or SNC and SCS of that kind): its accounts are
   * filed with the greffe (C. com. L232-21). Optional in the body, false by
   * default (no filing shown).
   */
  partnersAllLimitedCompanies: z.boolean().default(false),
  /** Ceilings of the franchise en base: general, or avocat, auteur, artiste-interprète; optional in the body. */
  vatFranchiseActivity: z.enum(VAT_FRANCHISE_ACTIVITIES, { error: 'Activité inconnue pour les plafonds de la franchise' }).default('general'),
  /**
   * Day of the request of the option (2015, 2016) or of the decision of
   * authorisation (2017 to 2021) to self-assess import VAT on the return
   * (CGI art. 1695, II, lib/vat-returns/imports.ts); null: none. Since 2022
   * no option is needed. Optional in the body.
   */
  importVatAuthorisationOn: z
    .string({ error: 'Date invalide' })
    .regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'Date invalide' })
    .nullable()
    .default(null),
  /**
   * The conditions of that option or authorisation as the company met them
   * on that day (CGI art. 1695, II: established in the Union, clearance
   * approval with single domiciliation in 2015 and 2016, imports of the last
   * twelve months, a records system, no serious infringement, solvency,
   * authorised economic operator from 2017), read by
   * `importVatOptionEligibility` (lib/vat-returns/imports.ts); null: not
   * recorded. Optional in the body.
   */
  importVatAuthorisationConditions: z
    .object({
      establishedInEu: z.boolean({ error: 'Indicateur invalide' }),
      singleDomiciliationApproval: z.boolean({ error: 'Indicateur invalide' }).optional(),
      importsLastTwelveMonths: z.number({ error: 'Nombre d’importations invalide' }).int().min(0).max(1_000_000).optional(),
      recordsSystem: z.boolean({ error: 'Indicateur invalide' }).optional(),
      noSeriousInfringement: z.boolean({ error: 'Indicateur invalide' }).optional(),
      solvent: z.boolean({ error: 'Indicateur invalide' }).optional(),
      authorisedEconomicOperator: z.boolean({ error: 'Indicateur invalide' }).optional(),
    })
    .nullable()
    .default(null),
  /** Automatic period closing (PCG art. 1031-4); optional in the body, off by default. */
  periodAutoLock: z.enum(PERIOD_AUTO_LOCK_MODES, { error: 'Mode de clôture automatique des périodes inconnu' }).default('off'),
  /** Monthly mode: days after the end of a month before it is closed. */
  periodAutoLockDelayDays: z
    .number({ error: 'Le délai de clôture est un nombre de jours' })
    .int()
    .min(1, { error: `Le délai de clôture est compris entre 1 et ${PERIOD_AUTO_LOCK_MAX_DELAY} jours` })
    .max(PERIOD_AUTO_LOCK_MAX_DELAY, { error: `Le délai de clôture est compris entre 1 et ${PERIOD_AUTO_LOCK_MAX_DELAY} jours : la période doit être clôturée avant la fin de la suivante (PCG art. 1031-4)` })
    .default(20),
})

export type DeadlineSettings = z.infer<typeof DeadlineSettingsSchema>

export const DEFAULT_DEADLINE_SETTINGS: DeadlineSettings = {
  vatFilingDay: null,
  vatCa3Frequency: 'auto',
  vatSimplifiedAcomptes: true,
  isAcomptes: true,
  cfe: true,
  cfeAcompte: false,
  das2: false,
  cvae: false,
  cvaeDue: false,
  cvaeAcomptes: false,
  cfeChanges: false,
  accountsFiledOnline: false,
  partnersAllLimitedCompanies: false,
  vatFranchiseActivity: 'general',
  importVatAuthorisationOn: null,
  importVatAuthorisationConditions: null,
  periodAutoLock: 'off',
  periodAutoLockDelayDays: 20,
}

/** Body of PUT /api/companies/[id]/deadline-settings: the whole settings object. */
export const DeadlineSettingsBody = DeadlineSettingsSchema

/** The stored JSON read leniently: each valid field kept, every other field at its default. */
export function parseDeadlineSettings(json: unknown): DeadlineSettings {
  const result: DeadlineSettings = { ...DEFAULT_DEADLINE_SETTINGS }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return result
  const record = json as Record<string, unknown>
  for (const key of Object.keys(DeadlineSettingsSchema.shape) as Array<keyof DeadlineSettings>) {
    const parsed = DeadlineSettingsSchema.shape[key].safeParse(record[key])
    if (parsed.success) (result as Record<string, unknown>)[key] = parsed.data
  }
  return result
}
