/**
 * Equity below half the share capital (docs/approbation-des-comptes.md):
 * when the accounts show capitaux propres below half the share capital,
 * the associates decide within four months of the approval of those
 * accounts whether to dissolve the company early, the decision is
 * published, and unless they dissolve, the equity is restored to at least
 * half the capital (or the capital reduced) by the close of the second
 * exercice following the one in which the losses were noted
 * (C. com. art. L223-42 for a SARL or an EURL, L225-248 for a SA, applied
 * to a SAS or a SASU by L227-1). A société civile is not concerned.
 *
 * Since 11 March 2023 (loi n° 2023-171, al. 4 of both articles): a company
 * whose equity is still not restored at that close, and whose capital is
 * above a threshold, brings its capital down to the threshold by the close
 * of the second exercice after that deadline. The threshold is 1 % of the
 * balance sheet total of the last closing (R223-37), or for an SA the
 * minimum capital of L224-2 when it is higher (R225-166-1).
 *
 * The articles do not apply to a company in sauvegarde or redressement
 * judiciaire, or under such a plan (last alinéa): the user says so.
 *
 * The test, the four months, the version read on the approval day, the
 * threshold and the application of L225-248 to the SAS (L227-1) are the
 * Catala rules of @kledg/law (`Ccom_l223_42.capitauxPropres`,
 * `Ccom_l225_248.capitauxPropres`, their `parametresCapitauxPropres` and
 * `reductionDuCapital`, `Ccom_l227_1.regleDesSocietesAnonymes`); the minimum
 * capital of an SA (L224-2) is `Ccom_l224_2.capitalMinimal`. A day before the
 * first version the law holds throws.
 * The closes come from the fiscal years Kledg holds: the exercice in which
 * the losses are noted is the one the approval falls in, and the exercices
 * Kledg does not hold yet are assumed to last twelve months.
 *
 * Capitaux propres are those of the balance sheet (rubrique of PCG art.
 * 821-1, balanceSheetPlacement): capital, reserves, report à nouveau,
 * result of the year, investment grants and provisions réglementées.
 *
 * Pure: no database, no clock. Server side only (it imports @kledg/law).
 */

import * as Ccom_l223_42 from '@kledg/law/Ccom_l223_42'
import * as Ccom_l225_248 from '@kledg/law/Ccom_l225_248'
import { capitalMinimal, texteApplicable as minimumCapitalText } from '@kledg/law/Ccom_l224_2'
import { regleDesSocietesAnonymes, RegleSocieteAnonyme, texteApplicable as sasRulesText } from '@kledg/law/Ccom_l227_1'
import { cents, date, isoDate, money, percentOf, UNIT } from '@kledg/law/valeurs'

import { addMonthsEom } from '@/lib/deadlines/engine'
import { addIsoDays } from '@/lib/utils/date'
import { equityOfBalances, type EquityBalanceRow } from '@/lib/accounting/equity-accounts'
import { APPROVAL_FORMS, type ApprovalForm } from './legal-regime'
import { SOURCES, type LegalSource } from './sources'

interface YearSpan {
  startDate: string
  endDate: string
}

export interface EquityInput {
  form: ApprovalForm | null
  /** Share capital: the company record, else the credit balance of 101. */
  capitalCents: number | null
  /** Capitaux propres at the close, the result of the year included. */
  equityCents: number
  fiscalYear: YearSpan
  /** Day the accounts were approved, when recorded. */
  approvedOn: string | null
  /**
   * Day the approval is expected, until it is recorded (the planned decision
   * day, or today): it picks the version of the article. Default: the day
   * after the closing.
   */
  expectedApprovalOn?: string | null
  /** The fiscal years of the company after this one, when Kledg holds them; later ones are assumed to last twelve months. */
  followingYears?: readonly YearSpan[]
  /** In sauvegarde or redressement judiciaire, or under such a plan: the articles do not apply (last alinéa). */
  inSafeguardOrReceivership?: boolean
  /** Balance sheet total at the close, for the capital threshold of al. 4; null or absent when not read. */
  totalAssetsCents?: number | null
}

export interface EquityCapitalReduction {
  /** 1 % of the balance sheet total, or the minimum capital of an SA when higher; null when the total is not read. */
  thresholdCents: number | null
  /** The capital exceeds the threshold; null when the total is not read. */
  capitalAboveThreshold: boolean | null
  /** Close of the second exercice after `restoreBy`: last day to bring the capital down to the threshold. */
  reduceBy: string
}

export interface EquityAlert {
  equityCents: number
  halfCapitalCents: number
  /** Last day to decide on an early dissolution: four months after the approval; null until it is recorded. */
  decisionDeadline: string | null
  /** Close of the second exercice after the one in which the losses are noted. */
  restoreBy: string
  /** `restoreBy` rests on exercices Kledg does not hold yet, assumed to last twelve months. */
  restoreByAssumed: boolean
  /** Al. 4 of the 2023 version: the capital reduction due when the equity is still not restored at `restoreBy`; null under the earlier version. */
  capitalReduction: EquityCapitalReduction | null
  message: string
  sources: LegalSource[]
}

/** The form of the article: L223-42 (SARL, EURL), L225-248 (SA), L225-248 by L227-1 (SAS, SASU). */
const RULE_FORM: Partial<Record<ApprovalForm, 'SARL' | 'SA' | 'SAS'>> = { SARL: 'SARL', EURL: 'SARL', SA: 'SA', SAS: 'SAS', SASU: 'SAS' }

/** The articles in the version read on the approval day (`reduction`: the 2023 version, with its décret). */
function sourcesOf(form: ApprovalForm, reduction: boolean): LegalSource[] {
  const article =
    RULE_FORM[form] === 'SARL'
      ? reduction
        ? [SOURCES.L223_42, SOURCES.R223_37]
        : [SOURCES.L223_42_2003]
      : reduction
        ? [SOURCES.L225_248, SOURCES.R225_166_1]
        : [SOURCES.L225_248_2000]
  return form === 'SAS' || form === 'SASU' ? [...article, SOURCES.L227_1] : article
}

/** The approval form of a company's legal type, when it is one Kledg knows. */
export function approvalFormOf(legalType: string | null): ApprovalForm | null {
  return (APPROVAL_FORMS as readonly string[]).includes(legalType ?? '') ? (legalType as ApprovalForm) : null
}

/**
 * Capitaux propres and share capital from the balances of a year without its
 * closing entry, closing on `asOf`: the rubrique Capitaux propres and the
 * poste Capital of the balance sheet (equityOfBalances, PCG art. 821-1), the
 * result of the year included. One computation for the approval pack and
 * the deadline calendar.
 */
export function equityFromBalances(rows: ReadonlyArray<EquityBalanceRow>, asOf: string): { equityCents: number; capitalCents: number } {
  const { equityCents, capitalCents } = equityOfBalances(rows, asOf)
  return { equityCents, capitalCents }
}

const euros = (cents: number) =>
  (cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/\u202f/g, '\u00a0') + '\u00a0€'

/**
 * Closes of the exercices from the one the approval falls in: closeAt(0) is
 * the exercice in which the losses are noted, closeAt(n) the n-th one after
 * it. Exercices Kledg does not hold are assumed to last twelve months;
 * `known` counts the exercices after the noted one that come from held years.
 */
function closesFromApproval(fiscalYear: YearSpan, following: readonly YearSpan[], approvalDay: string | null): { closeAt: (index: number) => string; known: number } {
  const held = [...following].filter((y) => y.endDate > fiscalYear.endDate).sort((a, b) => a.endDate.localeCompare(b.endDate))
  const ends = held.map((y) => y.endDate)
  let last = ends.at(-1) ?? fiscalYear.endDate
  const endAt = (index: number) => {
    while (ends.length <= index) {
      last = addMonthsEom(last, 12)
      ends.push(last)
    }
    return ends[index]
  }
  // The approval follows the closing: the exercice after this one at the earliest
  let noted = 0
  while (approvalDay !== null && endAt(noted) < approvalDay && noted < 50) noted++
  return { closeAt: (index: number) => endAt(noted + index), known: Math.max(0, held.length - noted) }
}

const frDay = (iso: string) => iso.split('-').reverse().join('/')

const MONTH_COUNT_WORDS: Record<number, string> = { 2: 'deux', 3: 'trois', 4: 'quatre', 5: 'cinq', 6: 'six' }

/** "deuxième exercice": the rank of an exercice after another, in words. */
const ordinal = (n: number) => ({ 1: 'premier', 2: 'deuxième', 3: 'troisième', 4: 'quatrième' } as Record<number, string>)[n] ?? `${n}e`

type RuleForm = 'SARL' | 'SA' | 'SAS'

/**
 * The article of the form read on `readOn`: L223-42 for a SARL, L225-248 for
 * an SA, and for an SAS L225-248 when L227-1, al. 3 applies it (it does not
 * set it aside); null when no version holds.
 */
function equityArticle(ruleForm: RuleForm, readOn: string) {
  const asOf = date(readOn)
  if (ruleForm === 'SARL') {
    const { texte } = Ccom_l223_42.texteApplicable({ dateAppreciationIn: asOf })
    return texte.tag === 'AucunTexte' ? null : { module: Ccom_l223_42, reductionVersion: texte.tag === 'Ccoml22342_2023_03_11' }
  }
  const { texte } = Ccom_l225_248.texteApplicable({ dateAppreciationIn: asOf })
  if (texte.tag === 'AucunTexte') return null
  if (ruleForm === 'SAS' && sasRulesText({ dateAppreciationIn: asOf }).texte.tag === 'AucunTexte') return null
  if (ruleForm === 'SAS' && !regleDesSocietesAnonymes({ dateAppreciationIn: asOf, dispositionIn: RegleSocieteAnonyme.ArticleL225_248(UNIT) }).applicable) return null
  return { module: Ccom_l225_248, reductionVersion: texte.tag === 'Ccoml225248_2023_03_11' }
}

/** The alert when the equity is below half the share capital; null otherwise, or when the rule does not apply or the capital is unknown. */
export function equityBelowHalfCapital(input: EquityInput): EquityAlert | null {
  const ruleForm = input.form ? RULE_FORM[input.form] : undefined
  if (!input.form || !ruleForm || input.capitalCents === null || input.capitalCents <= 0) return null
  const readOn = input.approvedOn ?? input.expectedApprovalOn ?? addIsoDays(input.fiscalYear.endDate, 1)
  const { closeAt, known } = closesFromApproval(input.fiscalYear, input.followingYears ?? [], input.approvedOn)
  const article = equityArticle(ruleForm, readOn)
  if (!article) throw new RangeError(`No version of Code de commerce art. ${ruleForm === 'SARL' ? 'L223-42' : 'L225-248'} on ${readOn}`)
  const asOf = date(readOn)
  const capital = money(input.capitalCents, 'capitalCents')
  // How many exercices after the noted one the equity is restored by and the capital reduced by, the delay to decide and
  // the threshold as a share of the balance sheet total (parametresCapitauxPropres, read on the approval day)
  const params = article.module.parametresCapitauxPropres({ dateAppreciationIn: asOf })
  const figures = {
    decisionMonths: Number(params.delaiDecisionMois),
    restoreByExercice: Number(params.exercicesRegularisation),
    capitalReduction: article.reductionVersion ? { totalAssetsSharePercent: percentOf(params.partTotalBilan), reduceByExercice: Number(params.exercicesReduction) } : null,
  }
  const restoreIndex = figures.restoreByExercice
  const reduceIndex = restoreIndex + (figures.capitalReduction?.reduceByExercice ?? 0)
  // Minimum capital of an SA (L224-2), the floor of its capital threshold (R225-166-1, b); none for an SAS (L227-1)
  let minimumCents: number | null = null
  if (input.form === 'SA') {
    if (minimumCapitalText({ dateAppreciationIn: asOf }).texte.tag === 'AucunTexte') throw new RangeError(`No version of Code de commerce art. L224-2 on ${readOn}`)
    minimumCents = cents(capitalMinimal({ dateAppreciationIn: asOf, societeDeRedacteursDePresseIn: false, capitalSocialIn: capital }).capitalMinimal)
  }
  const equity = article.module.capitauxPropres({
    dateAppreciationIn: asOf,
    capitauxPropresIn: money(input.equityCents, 'equityCents'),
    capitalSocialIn: capital,
    clotureExerciceConstatationIn: date(closeAt(0)),
    enSauvegardeOuRedressementIn: input.inSafeguardOrReceivership ?? false,
  })
  const reductionIn = { dateAppreciationIn: asOf, capitalSocialIn: capital, echeanceRegularisationIn: equity.dateLimiteRegularisation }
  const reductionLaw =
    !article.reductionVersion || input.totalAssetsCents == null
      ? null
      : ruleForm === 'SARL'
        ? Ccom_l223_42.reductionDuCapital({ ...reductionIn, totalBilanIn: money(input.totalAssetsCents, 'totalAssetsCents') })
        : Ccom_l225_248.reductionDuCapital({ ...reductionIn, totalBilanIn: money(input.totalAssetsCents, 'totalAssetsCents'), capitalMinimalIn: money(minimumCents ?? 0, 'minimumCapitalCents') })
  const rule = {
    applies: equity.articleApplicable,
    decisionDeadline: isoDate(equity.dateLimiteDecision),
    restoreBy: isoDate(equity.dateLimiteRegularisation),
    capitalReduction: reductionLaw && { thresholdCents: cents(reductionLaw.seuilDeCapital), capitalAboveThreshold: reductionLaw.capitalSuperieurAuSeuil, reduceBy: isoDate(reductionLaw.dateLimiteReduction) },
  }
  // Half the capital, exact: the rule compares twice the equity with the capital
  if (!rule.applies) return null
  const halfCapitalCents = Math.ceil(input.capitalCents / 2)
  const decisionDeadline = input.approvedOn ? rule.decisionDeadline : null
  // The losses are noted when the accounts are approved, during the next exercice. The law counts twelve-month exercices
  // from the one the losses are noted in (rule.restoreBy, rule.capitalReduction.reduceBy): its dates when Kledg holds no
  // exercice after that one, the closes of the exercices Kledg holds otherwise, as many exercices on as the law says
  const restoreByAssumed = known < restoreIndex + 1
  const reduceByAssumed = known < reduceIndex + 1
  const lawDates = known <= 1
  const restoreBy = lawDates ? rule.restoreBy : closeAt(restoreIndex)
  // Al. 4 (capital reduction) only in the versions that have it (from 2023-03-11)
  const reductionVersion = figures.capitalReduction !== null
  const capitalReduction: EquityCapitalReduction | null = reductionVersion
    ? {
        thresholdCents: rule.capitalReduction?.thresholdCents ?? null,
        capitalAboveThreshold: rule.capitalReduction?.capitalAboveThreshold ?? null,
        reduceBy: lawDates && rule.capitalReduction ? rule.capitalReduction.reduceBy : closeAt(reduceIndex),
      }
    : null
  const decision = decisionDeadline
    ? `au plus tard le ${decisionDeadline.split('-').reverse().join('/')}`
    : `dans les ${MONTH_COUNT_WORDS[figures.decisionMonths] ?? String(figures.decisionMonths)} mois qui suivent l'approbation des comptes`
  const minimumText = minimumCents ? `le capital minimal de ${minimumCents % 100 === 0 ? euros(minimumCents).replace(/,00(?=\u00a0€$)/, '') : euros(minimumCents)} s’il est plus élevé` : null
  const share = `${String(figures.capitalReduction?.totalAssetsSharePercent ?? '').replace('.', ',')}\u00a0%`
  const threshold =
    capitalReduction?.thresholdCents != null
      ? `${euros(capitalReduction.thresholdCents)}, soit ${share} du total du bilan${minimumText ? ` ou ${minimumText}` : ''}`
      : `${share} du total du bilan de la dernière clôture${minimumText ? `, ou ${minimumText}` : ''}`
  const reduction =
    capitalReduction && capitalReduction.capitalAboveThreshold !== false
      ? ` Si les capitaux propres ne sont toujours pas reconstitués à cette date et que le capital social dépasse alors le seuil fixé par décret (${threshold}), il doit être ramené à ce seuil au plus tard à la clôture du ${ordinal(figures.capitalReduction?.reduceByExercice ?? 0)} exercice suivant (le ${frDay(capitalReduction.reduceBy)}${reduceByAssumed ? ' pour des exercices de douze mois' : ''}).`
      : ''
  const message =
    `Les capitaux propres (${euros(input.equityCents)}) sont inférieurs à la moitié du capital social (${euros(halfCapitalCents)}). ` +
    `Les associés doivent décider ${decision} s'il y a lieu à dissolution anticipée de la société, et cette décision est publiée. ` +
    `Sans dissolution, les capitaux propres doivent être reconstitués à hauteur de la moitié du capital, ou le capital réduit, ` +
    `au plus tard à la clôture du ${ordinal(restoreIndex)} exercice suivant (le ${restoreBy.split('-').reverse().join('/')}${restoreByAssumed ? ' pour des exercices de douze mois' : ''}).` +
    reduction
  return {
    equityCents: input.equityCents,
    halfCapitalCents,
    decisionDeadline,
    restoreBy,
    restoreByAssumed,
    capitalReduction,
    message,
    sources: sourcesOf(input.form, reductionVersion),
  }
}

export interface EquityRestoration {
  /** The exercice whose approved accounts first showed the equity below half the capital. */
  notedYear: number
  /** Close by which the equity had to be restored: the close of this exercice. */
  restoreBy: string
  equityCents: number
  halfCapitalCents: number
  restored: boolean
  /**
   * Smallest reduction of the capital by absorbing losses that brings the
   * equity back to half the capital at least (the capital is then at most
   * twice the equity); null when the equity is nil or negative: a reduction
   * alone cannot restore it.
   */
  minimumReductionCents: number | null
  message: string
  sources: LegalSource[]
}

/**
 * At the close by which the equity had to be restored (C. com. L225-248,
 * al. 2, by L227-1; L223-42, al. 2), whether it is: at least half the share
 * capital. When it is not, the capital is reduced by at least the losses
 * that cannot be charged to the reserves, which a reduction by absorbing
 * losses does (page Modifications de la société, capital reduction for
 * losses): the equity is unchanged, the capital becomes at most twice the
 * equity. Pure.
 */
export function equityRestoration(input: { form: ApprovalForm; notedYear: number; restoreBy: string; capitalCents: number; equityCents: number; reductionVersion: boolean }): EquityRestoration {
  const halfCapitalCents = Math.ceil(input.capitalCents / 2)
  const restored = input.equityCents * 2 >= input.capitalCents
  const minimumReductionCents = restored ? 0 : input.equityCents > 0 ? input.capitalCents - input.equityCents * 2 : null
  const message = restored
    ? `Les capitaux propres (${euros(input.equityCents)}) atteignent de nouveau la moitié du capital social au ${frDay(input.restoreBy)}\u00a0: la situation constatée sur les comptes de l’exercice ${input.notedYear} est régularisée.`
    : minimumReductionCents !== null
      ? `Les capitaux propres (${euros(input.equityCents)}) ne sont pas reconstitués à hauteur de la moitié du capital social (${euros(halfCapitalCents)}) à la clôture du ${frDay(input.restoreBy)}, date limite fixée après les comptes de l’exercice ${input.notedYear}. Le capital doit être réduit d’au moins ${euros(minimumReductionCents)} par imputation des pertes (page Modifications de la société, réduction du capital motivée par des pertes), ou les capitaux propres reconstitués par un apport.`
      : `Les capitaux propres (${euros(input.equityCents)}) sont nuls ou négatifs à la clôture du ${frDay(input.restoreBy)}, date limite de reconstitution fixée après les comptes de l’exercice ${input.notedYear}\u00a0: une réduction du capital ne suffit pas, il faut un apport (augmentation de capital ou réduction suivie d’une augmentation), à défaut tout intéressé peut demander en justice la dissolution de la société.`
  return { notedYear: input.notedYear, restoreBy: input.restoreBy, equityCents: input.equityCents, halfCapitalCents, restored, minimumReductionCents, message, sources: sourcesOf(input.form, input.reductionVersion) }
}
