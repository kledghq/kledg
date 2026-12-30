/**
 * Company creation (wizard and POST /api/companies): one zod schema shared by
 * the client form and the API, and the rules of the first fiscal year.
 *
 * Pure module (zod and pure helpers only), so the wizard validates exactly
 * like the server.
 *
 * Fiscal year rules (cited in the wizard):
 * - an exercice runs from one closing date of the statuts to the next, a
 *   year in practice; no text sets its length: Code de commerce art. L123-12
 *   asks for an inventory "au moins une fois tous les douze mois" (GAPS 179,
 *   `Ccom_l123_12` of @kledg/law gives the article);
 * - the first exercice may be shorter or longer. No text sets a maximum
 *   (GAPS 116): an exercice over twelve months gets the notice of the interim
 *   inventory L123-12 asks for (`Ccom_l123_12` of @kledg/law);
 * - for a company subject to corporate tax, when no exercice closes in the
 *   year of creation, the first tax period runs from the start of activity
 *   to the closing of the first exercice and at the latest to 31 December of
 *   the following year (CGI art. 209, I): a first exercice closing later is
 *   taxed in two periods.
 */

import { z } from 'zod'
import * as Ccom_l224_2 from '@kledg/law/Ccom_l224_2'
import * as Ccom_l123_12 from '@kledg/law/Ccom_l123_12'
import { textInForce, date, isoDate as isoDay, cents, money } from '@kledg/law/valeurs'
import * as Cgi_209 from '@kledg/law/Cgi_209'
import { LEGAL_TYPES } from './legal-forms'
import { addIsoDays, formatIsoDateFr, lastDayOfMonth, periodEnd } from '@/lib/utils/date'
import { fiscalYearInventoryNotice } from '@/lib/accounting/fiscal-year-duration'
import { lawToday } from '@/lib/utils/law-format'
import { hasSirenForm, hasSiretForm, sireneFormMessages } from '@/lib/tiers/identifiers'
import { simplifiedVatRegimeAvailability } from './simplified-vat-regime'

export { periodEnd }

/** VAT regimes offered at creation (Company.vatRegime). */
export const VAT_REGIMES = ['normal', 'simplified', 'franchise'] as const
export type VatRegime = (typeof VAT_REGIMES)[number]

/** Corporate tax regimes offered at creation (Company.corporateTaxRegime); null: not subject to IS. */
export const CORPORATE_TAX_REGIMES = ['simplified', 'normal'] as const
export type CorporateTaxRegime = (typeof CORPORATE_TAX_REGIMES)[number]

export const MAX_SHAREHOLDERS = 20

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

function isRealIsoDate(value: string): boolean {
  const m = ISO_DATE.exec(value)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(y, mo - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
}

const isoDate = (message: string) => z.string().refine(isRealIsoDate, message)
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined))

/** Whole months covered by a period (13 for 01/01/2026 to 31/01/2027), rounding a started month up. */
export function periodMonths(startIso: string, endIso: string): number {
  let months = 1
  while (periodEnd(startIso, months) < endIso) months++
  return months
}

export interface FiscalYearCheck {
  /** Blocking problems (the server refuses them too). */
  errors: string[]
  /** Points to read before going on (not blocking). */
  warnings: string[]
  months: number
}

/**
 * Checks the first fiscal year Kledg opens for the company.
 * `isFirst`: it is the company's very first exercice (new company), so it
 * may be shorter or longer than twelve months; otherwise it is a normal 12
 * month exercice.
 */
export function checkFirstFiscalYear(input: {
  startDate: string
  endDate: string
  isFirst: boolean
  subjectToCorporateTax: boolean
  foundationDate?: string | null
}): FiscalYearCheck {
  const errors: string[] = []
  const warnings: string[] = []
  const { startDate, endDate } = input
  if (!isRealIsoDate(startDate) || !isRealIsoDate(endDate)) {
    return { errors: ["Indiquez les dates de début et de fin de l'exercice."], warnings, months: 0 }
  }
  if (endDate <= startDate) {
    return { errors: ["La date de fin de l'exercice doit être après sa date de début."], warnings, months: 0 }
  }
  const months = periodMonths(startDate, endDate)
  if (input.isFirst) {
    // First IS period (CGI art. 209, I, @kledg/law Cgi_209.premierePeriode): from the creation (else the start of the
    // exercice) to the closing, at the latest 31 December of the next year; a balance sheet drawn up in the year of
    // creation (a closing that year) sets the rule aside
    const created = input.foundationDate && isRealIsoDate(input.foundationDate) ? input.foundationDate : startDate
    const known = input.subjectToCorporateTax ? textInForce(Cgi_209, endDate) !== null : null
    const period = known ? Cgi_209.premierePeriode({ dateAppreciationIn: date(endDate), dateCreationIn: date(created), bilanDressePremiereAnneeIn: endDate.slice(0, 4) === created.slice(0, 4) }) : null
    if (known === false) {
      warnings.push(`Kledg ne connaît pas la rédaction de l'article 209 du CGI en vigueur le ${formatIsoDateFr(endDate)}\u00a0: vérifiez la première période d'imposition.`)
    } else if (period?.deuxPeriodes) {
      warnings.push(
        `Pour une société à l'IS, un premier exercice clos après le ${formatIsoDateFr(isoDay(period.finPremierePeriode))} est imposé en deux périodes (CGI art. 209, I). Une clôture au plus tard à cette date simplifie la première déclaration.`,
      )
    }
    if (months < 12 && errors.length === 0) {
      warnings.push(
        `Premier exercice court (${months} mois) : c'est possible, il n'existe pas de durée minimale. La société établira ses premiers comptes annuels plus tôt.`,
      )
    }
    if (input.foundationDate && isRealIsoDate(input.foundationDate) && startDate < input.foundationDate) {
      errors.push("Le premier exercice ne peut pas commencer avant la date de création de la société.")
    }
  } else if (endDate !== periodEnd(startDate, 12)) {
    // Kledg's check: an exercice after the first runs from one closing of the statuts to the next. L123-12 sets no
    // length, it asks for an inventory at least every twelve months (GAPS 179): its article is cited when @kledg/law holds a version of it (Ccom_l123_12)
    const article = textInForce(Ccom_l123_12, startDate) ? ' (Code de commerce, art. L123-12)' : ''
    warnings.push(
      `Hors premier exercice, un exercice va d'une date de clôture à la suivante, en principe un an\u00a0: une autre durée suppose un changement de date de clôture. Aucun texte ne fixe cette durée, la loi impose un inventaire au moins une fois tous les douze mois${article}.`,
    )
  }
  const inventory = fiscalYearInventoryNotice(startDate, endDate)
  if (inventory) warnings.push(inventory)
  return { errors, warnings, months }
}

const ShareholderInputSchema = z
  .object({
    type: z.enum(['PHYSICAL', 'LEGAL']),
    /** Physical person only. */
    firstName: optionalText(100),
    /** Last name of a person, or name of a legal entity. */
    name: z.string().trim().min(1, "Indiquez le nom de l'associé.").max(200),
    numberOfShares: z.number().int().positive('Le nombre de parts doit être positif.').max(1_000_000_000),
  })
  .superRefine((value, ctx) => {
    if (value.type === 'PHYSICAL' && !value.firstName) {
      ctx.addIssue({ code: 'custom', path: ['firstName'], message: "Indiquez le prénom de l'associé." })
    }
  })

export type ShareholderInput = z.infer<typeof ShareholderInputSchema>

/** The lengths the messages quote, C. com. R123-221 (Ccom_r123_221.parametresNumero of @kledg/law, read today). */
const SIRENE_MESSAGES = sireneFormMessages()

export const CreateCompanySchema = z
  .object({
    // Step 1: identity
    name: z.string().trim().min(1, 'Indiquez le nom de la société.').max(200),
    siren: z
      .string()
      .transform((v) => v.replace(/\s+/g, ''))
      .pipe(z.string().refine(hasSirenForm, SIRENE_MESSAGES.siren)),
    legalType: z.enum(LEGAL_TYPES).optional().nullable(),
    activityCode: optionalText(10),
    foundationDate: isoDate('Date de création invalide.').optional().nullable(),
    email: z.union([z.literal(''), z.email('Email invalide.')]).optional(),
    phone: optionalText(30),
    headOffice: z
      .object({
        siret: z
          .string()
          .transform((v) => v.replace(/\s+/g, ''))
          .pipe(z.string().refine((v) => v === '' || hasSiretForm(v), SIRENE_MESSAGES.siret))
          .optional(),
        street: optionalText(200),
        street2: optionalText(200),
        postalCode: optionalText(10),
        city: optionalText(100),
      })
      .optional()
      .nullable(),
    // Step 2: fiscal year and tax regimes
    firstFiscalYear: z.object({
      startDate: isoDate("Date de début de l'exercice invalide."),
      endDate: isoDate("Date de fin de l'exercice invalide."),
      /** The company's very first exercice (new company), of any length. */
      isFirst: z.boolean(),
    }),
    vatRegime: z.enum(VAT_REGIMES, { error: 'Choisissez le régime de TVA.' }),
    corporateTaxRegime: z.enum(CORPORATE_TAX_REGIMES, { error: "Choisissez le régime d'impôt sur les sociétés." }).nullable(),
    includeOptionalAccounts: z.boolean().default(false),
    // Step 3: capital and shareholders
    totalShares: z.number().int().positive('Le nombre de parts doit être positif.').max(1_000_000_000).optional().nullable(),
    /** Nominal value of one share, in cents. */
    shareNominalValueCents: z.number().int().positive('La valeur nominale doit être positive.').max(1_000_000_000_00).optional().nullable(),
    shareholders: z.array(ShareholderInputSchema).max(MAX_SHAREHOLDERS).default([]),
  })
  .superRefine((value, ctx) => {
    const check = checkFirstFiscalYear({
      startDate: value.firstFiscalYear.startDate,
      endDate: value.firstFiscalYear.endDate,
      isFirst: value.firstFiscalYear.isFirst,
      subjectToCorporateTax: value.corporateTaxRegime !== null,
      foundationDate: value.foundationDate,
    })
    for (const message of check.errors) ctx.addIssue({ code: 'custom', path: ['firstFiscalYear', 'endDate'], message })
    // The réel simplifié of VAT ends with loi n° 2025-127, art. 38, VI (simplifiedVatRegimeEnd, GAPS 141): the server refuses it as the wizard hides it
    if (value.vatRegime === 'simplified') {
      const simplified = simplifiedVatRegimeAvailability({ start: value.firstFiscalYear.startDate, asOf: lawToday(), exerciceEnd: value.firstFiscalYear.endDate })
      if (!simplified.offered) ctx.addIssue({ code: 'custom', path: ['vatRegime'], message: simplified.note ?? "Le réel simplifié de TVA n'est plus ouvert pour cet exercice." })
    }
    const capitalError = shareCapitalError(value.legalType, shareCapitalCents(value.totalShares, value.shareNominalValueCents), value.foundationDate ?? value.firstFiscalYear.startDate)
    if (capitalError) ctx.addIssue({ code: 'custom', path: ['shareNominalValueCents'], message: capitalError })
    if (value.shareholders.length > 0) {
      if (!value.totalShares) {
        ctx.addIssue({ code: 'custom', path: ['totalShares'], message: 'Indiquez le nombre total de parts pour répartir le capital.' })
      } else {
        const held = value.shareholders.reduce((sum, s) => sum + s.numberOfShares, 0)
        if (held > value.totalShares) {
          ctx.addIssue({
            code: 'custom',
            path: ['shareholders'],
            message: `Les associés détiennent ${held} parts, plus que les ${value.totalShares} parts du capital.`,
          })
        }
      }
    }
  })

export type CreateCompanyInput = z.input<typeof CreateCompanySchema>
export type CreateCompanyData = z.output<typeof CreateCompanySchema>

/**
 * Why the share capital of a société anonyme or en commandite par actions is
 * too low on `asOf` (Ccom_l224_2.capitalMinimal of @kledg/law, C. com. L224-2); null
 * for the other forms, an unknown capital, or a capital that reaches it.
 */
export function shareCapitalError(legalType: string | null | undefined, capitalCents: number | null, asOf: string): string | null {
  if ((legalType !== 'SA' && legalType !== 'SCA') || capitalCents === null || !isRealIsoDate(asOf)) return null
  if (!textInForce(Ccom_l224_2, asOf)) return `Kledg ne connaît pas le capital minimal d'une ${legalType} (Code de commerce, art. L224-2) en vigueur le ${formatIsoDateFr(asOf)}.`
  const law = Ccom_l224_2.capitalMinimal({ dateAppreciationIn: date(asOf), societeDeRedacteursDePresseIn: false, capitalSocialIn: money(capitalCents, 'shareCapitalCents') })
  if (law.capitalSuffisant) return null
  return `Le capital d'une ${legalType} est d'au moins ${(cents(law.capitalMinimal) / 100).toLocaleString('fr-FR')} € (Code de commerce, art. L224-2) : nombre de parts × valeur nominale donne ${(capitalCents / 100).toLocaleString('fr-FR')} €.`
}

/** Share capital in cents (number of shares times nominal value), or null when either is missing. */
export function shareCapitalCents(totalShares: number | null | undefined, nominalCents: number | null | undefined): number | null {
  return totalShares && nominalCents ? totalShares * nominalCents : null
}

/** Percentage held, two decimals (Shareholder.sharePercentage is Decimal(5, 2)). */
export function sharePercentage(shares: number, totalShares: number): number {
  return Math.round((shares * 10_000) / totalShares) / 100
}

/**
 * A suggested first fiscal year: a new company closes on the 31 December
 * of the year of creation, or of the next year when it was created in the
 * last quarter (a first exercice of less than three months is rarely worth
 * a closing); an existing company starts the 12 month exercice in progress.
 */
export function suggestFirstFiscalYear(input: {
  today: string
  foundationDate?: string | null
  closingMonth?: number
  closingDay?: number
}): { startDate: string; endDate: string; isFirst: boolean } {
  const closingMonth = input.closingMonth ?? 12
  const closingDay = input.closingDay ?? 31
  const closingIn = (year: number) => {
    const last = new Date(Date.UTC(year, closingMonth, 0)).getUTCDate()
    return `${year}-${String(closingMonth).padStart(2, '0')}-${String(Math.min(closingDay, last)).padStart(2, '0')}`
  }
  const foundation = input.foundationDate && isRealIsoDate(input.foundationDate) ? input.foundationDate : null
  // A company created less than a year ago is in its first exercice.
  const isFirst = foundation !== null && foundation > periodEnd(input.today, -12)
  if (isFirst && foundation) {
    const year = Number(foundation.slice(0, 4))
    let endDate = closingIn(year)
    if (endDate < foundation || periodMonths(foundation, endDate) < 3) endDate = closingIn(year + 1)
    return { startDate: foundation, endDate, isFirst: true }
  }
  const year = Number(input.today.slice(0, 4))
  const endYear = input.today <= closingIn(year) ? year : year + 1
  // Starts the day after the previous closing.
  return { startDate: addIsoDays(closingIn(endYear - 1), 1), endDate: closingIn(endYear), isFirst: false }
}
