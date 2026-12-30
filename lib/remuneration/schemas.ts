/**
 * Inputs of the "Rémunération et dividendes" simulator
 * (docs/remuneration-dividendes.md): one zod schema for the page, the
 * routes, the saved scenarios and the MCP tool. Amounts in cents, shares
 * and rates in basis points (10 000 = 100 %). Usable on both sides (zod
 * only).
 */

import { z } from 'zod'
import { TNS_TRAINING_KINDS } from './rules'

const MAX_CENTS = 100_000_000_000_000
const cents = (message: string) => z.number({ error: message }).int(message).min(0, message).max(MAX_CENTS, 'Montant trop élevé')
const signedCents = (message: string) => z.number({ error: message }).int(message).min(-MAX_CENTS, 'Montant trop élevé').max(MAX_CENTS, 'Montant trop élevé')
const bp = (message: string) => z.number({ error: message }).int(message).min(0, message).max(10_000, message)

/** Social status of the director: assimilé salarié (président of SAS, minority gérant) or travailleur non salarié (majority gérant of SARL, EURL). */
export const DIRECTOR_STATUSES = ['assimile', 'tns'] as const
export type DirectorStatus = (typeof DIRECTOR_STATUSES)[number]

/** Family situation for the quotient familial (CGI art. 194): célibataire or divorcé, married or PACS taxed jointly, veuf (Cgi_194.SituationFamille). */
export const FAMILY_SITUATIONS = ['single', 'married', 'widowed'] as const
export type FamilySituation = (typeof FAMILY_SITUATIONS)[number]

/** How the dividends are taxed at the income tax: the flat tax, the progressive scale, or the better of the two for each scenario. */
export const DIVIDEND_TAXATIONS = ['best', 'pfu', 'bareme'] as const
export type DividendTaxation = (typeof DIVIDEND_TAXATIONS)[number]

export const RemunerationInputsSchema = z.object({
  /** Result of the year before the director's pay and before the IS (the budget to share). */
  resultBeforePayCents: signedCents('Indiquez le résultat avant rémunération du dirigeant'),
  status: z.enum(DIRECTOR_STATUSES, { error: 'Statut du dirigeant inconnu : assimilé salarié ou non salarié' }),
  /** The 15 % rate of CGI art. 219, I, b applies. */
  reducedRate: z.boolean(),
  /** Profit taxed at 15 %, prorated for a fiscal year that is not of twelve months. */
  reducedRateCeilingCents: cents('Plafond du taux réduit invalide'),
  /** Whether the legal reserve applies (C. com. L232-10: SARL and sociétés par actions). */
  legalReserveRequired: z.boolean(),
  capitalCents: cents('Capital invalide'),
  legalReserveCents: cents('Réserve légale invalide'),
  priorLossesCents: cents('Report à nouveau débiteur invalide'),
  /** Share of the capital held by the director himself, in basis points: his dividends. */
  shareBp: bp('Part du capital invalide : entre 0 et 100 %'),
  /** Share premiums held by the director, the spouse or PACS partner and the minor children (TNS threshold of CSS art. L136-3, II, 2°). */
  premiumsCents: cents('Primes d’émission invalides'),
  /** Average balance over the year of the current accounts of the same persons (TNS threshold of CSS art. L136-3, II, 2°). */
  currentAccountCents: cents('Compte courant invalide'),
  /**
   * Family situation of the household (CGI art. 6 and 194): single (célibataire, divorcé, or spouses taxed
   * apart), married (married or PACS partners taxed jointly) or widowed. With the children, it gives the parts
   * of quotient familial (@kledg/law Cgi_194.quotientFamilial). Absent: single, or read from `householdParts`.
   */
  familySituation: z.enum(FAMILY_SITUATIONS, { error: 'Situation de famille inconnue\u00a0: single, married ou widowed' }).optional(),
  /** Children in the exclusive or main charge of the household (CGI art. 194, I). Absent: none. */
  children: z.number({ error: 'Nombre d’enfants invalide' }).int('Nombre d’enfants invalide').min(0, 'Nombre d’enfants invalide').max(30, 'Nombre d’enfants trop élevé').optional(),
  /** Minor children in alternating residence (CGI art. 194, I, third paragraph). Absent: none. */
  alternatingChildren: z.number({ error: 'Nombre d’enfants en résidence alternée invalide' }).int('Nombre d’enfants en résidence alternée invalide').min(0, 'Nombre d’enfants en résidence alternée invalide').max(30, 'Nombre d’enfants trop élevé').optional(),
  /** A single or divorced parent who lives alone (CGI art. 194, II). Absent: no. */
  livesAlone: z.boolean({ error: 'Indiquez si vous vivez seul' }).optional(),
  /**
   * Parts of quotient familial typed in a scenario saved before the family situation was asked, by quarters.
   * Read only when `familySituation` is absent: the simulation then takes a couple from two parts and the extra
   * parts as children, and says so.
   */
  householdParts: z
    .number({ error: 'Nombre de parts invalide' })
    .min(1, 'Au moins une part')
    .max(20, 'Nombre de parts trop élevé')
    .refine((v) => Number.isInteger(v * 4), 'Les parts vont par quarts (1 ; 1,25 ; 1,5...)')
    .optional(),
  /** Other net taxable income of the household (salaries after the 10 % deduction, pensions...), before this pay and these dividends. */
  otherIncomeCents: cents('Autres revenus invalides'),
  dividendTaxation: z.enum(DIVIDEND_TAXATIONS, { error: 'Imposition des dividendes inconnue' }),
  /** Share of the year's distributable profit paid as dividends. */
  distributionBp: bp('Part distribuée invalide : entre 0 et 100 %'),
  /** Share of the budget spent on the director's pay in the "mix" scenario (slider). */
  mixBp: bp('Part de la rémunération invalide : entre 0 et 100 %'),
  /**
   * TNS: share of the capital held by the spouse or PACS partner and the minor children. Their capital and
   * their dividends count with the director's in the 10 % threshold (CSS art. L136-3, II, 2°). Absent: none.
   */
  familyShareBp: bp('Part du capital du conjoint et des enfants invalide\u00a0: entre 0 et 100 %').optional(),
  /** Year of the social security ceiling and of the SMIC (the year the fiscal year ends). Absent: the rules year. */
  ceilingYear: z.number({ error: 'Année du plafond invalide' }).int('Année du plafond invalide').min(2000, 'Année du plafond invalide').max(2100, 'Année du plafond invalide').optional(),
  /** TNS: training contribution of a trader (0,25 % of the ceiling), with a conjoint collaborateur (0,34 %) or of a craft business (0,29 %). Absent: trader. */
  tnsTraining: z.enum(TNS_TRAINING_KINDS, { error: 'Contribution à la formation inconnue\u00a0: trade, trade_with_spouse ou craft' }).optional(),
  /** Assimilé salarié: annual headcount of the company (the thresholds of the FNAL, forfait social, versement mobilité and training contribution, read from @kledg/law). Absent: none. */
  headcount: z.number({ error: 'Effectif invalide' }).int('Effectif invalide').min(0, 'Effectif invalide').max(1_000_000, 'Effectif invalide').optional(),
  /**
   * Assimilé salarié: annual headcounts of the five previous calendar years, most recent first, for the five-year
   * rule of CSS art. L130-1, II. Absent: the headcount of the year, those five years.
   */
  previousHeadcounts: z
    .array(z.number({ error: 'Effectif invalide' }).int('Effectif invalide').min(0, 'Effectif invalide').max(1_000_000, 'Effectif invalide'), { error: 'Effectifs des années précédentes invalides' })
    .max(5, 'Cinq années précédentes au plus')
    .optional(),
  /** Assimilé salarié: AT/MP rate notified to the company, in basis points. Absent: Kledg's default (PRODUCT_DEFAULTS, not a legal value). */
  accidentRateBp: z.number({ error: 'Taux d’accidents du travail invalide' }).int('Taux d’accidents du travail invalide').min(0, 'Taux d’accidents du travail invalide').max(10_000, 'Taux d’accidents du travail invalide').optional(),
  /** Assimilé salarié: rate of the versement mobilité where the company is set up, in basis points; applied from eleven employees. Absent: none. */
  mobilityRateBp: z.number({ error: 'Taux du versement mobilité invalide' }).int('Taux du versement mobilité invalide').min(0, 'Taux du versement mobilité invalide').max(500, 'Taux du versement mobilité invalide\u00a0: 5 % au plus').optional(),
  /**
   * Assimilé salarié: months of the fiscal year the director is in office and paid, from 1 to 24. The social
   * security ceiling and its multiples are those of these months (CSS art. R242-2: monthly ceiling, reduced for
   * the periods not covered, regularised over the year). Absent: twelve months.
   */
  payMonths: z.number({ error: 'Nombre de mois de rémunération invalide' }).int('Nombre de mois de rémunération invalide').min(1, 'Au moins un mois de rémunération').max(24, 'Vingt-quatre mois de rémunération au plus').optional(),
  /**
   * Other amounts of the household's revenu fiscal de référence (CGI art. 1417, IV, 1°, a to e: PER and other
   * deducted contributions, exempt profits, income under a withholding tax that discharges the income tax...).
   * Absent: none.
   */
  otherReferenceIncomeCents: cents('Autres montants du revenu fiscal de référence invalides').optional(),
  /**
   * Revenus fiscaux de référence of the two previous years, for the smoothing of an exceptional income of the
   * contribution on high incomes (CGI art. 223 sexies, II, 1), and whether the household was liable to the
   * income tax for more than half of its income both years. Absent: no smoothing.
   */
  highIncomeSmoothing: z
    .object({
      previousYearCents: cents('Revenu fiscal de référence de l’année précédente invalide'),
      yearBeforeCents: cents('Revenu fiscal de référence de l’avant-dernière année invalide'),
      liableBothYears: z.boolean({ error: 'Indiquez si le foyer était imposable les deux années précédentes' }),
    })
    .optional(),
  /**
   * The director is not domiciled in France for tax purposes (CGI art. 4 B): the income tax is the higher of the scale
   * and the minimum tax of CGI art. 197 A, and the pay bears the withholding of art. 182 A, set off against it.
   * Absent: domiciled in France.
   */
  nonResident: z.boolean({ error: 'Indiquez si le dirigeant est domicilié fiscalement hors de France' }).optional(),
  /** Dependants of the household (CGI art. 196 to 196 B), for the contribution différentielle of art. 224. Absent: the children. */
  dependents: z.number({ error: 'Nombre de personnes à charge invalide' }).int('Nombre de personnes à charge invalide').min(0, 'Nombre de personnes à charge invalide').max(40, 'Nombre de personnes à charge trop élevé').optional(),
})
export type RemunerationInputs = z.infer<typeof RemunerationInputsSchema>

/** Inputs changed by the user, over the defaults read from the books. */
export const RemunerationOverridesSchema = RemunerationInputsSchema.partial()
export type RemunerationOverrides = z.infer<typeof RemunerationOverridesSchema>

export const ScenarioNameSchema = z.string({ error: 'Nom du scénario requis' }).trim().min(1, 'Nom du scénario requis').max(80, 'Nom du scénario trop long (80 caractères au plus)')
