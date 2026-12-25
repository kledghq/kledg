/**
 * Form 2065-SD 2026, déclaration de résultat de l'impôt sur les sociétés
 * (CGI art. 223), and its annexe 2065 bis-SD, on plain values (pure): the
 * fields Kledg holds (identification of the company, exercice, regime, the
 * tax result of the impôt sur les sociétés worksheet, the software keeping
 * the books) and every other field listed as to fill by hand.
 *
 * The paper form prints no box codes: fields are named by their frame
 * (cadre A to K) and their label as printed. The tax result is split by
 * rate, as the notice of the form asks ("Le résultat fiscal doit être
 * ventilé en fonction des différents taux applicables à l'entreprise"):
 * cadre C1 is `declaration` of the 2065 module (CGI art. 219, I: the profit at
 * 15 % within the ceiling prorated to the exercice, the chiffre d'affaires
 * threshold and the capital conditions; the rest at the normal rate; the
 * loss), from the taxable result of the impôt sur les sociétés worksheet.
 * Cadre G of the 2065 bis-SD is `annexe` of the 2065 bis module (lines a,
 * d, i, j and the total a à h).
 */

import * as Cgi_158 from '@kledg/law/Cgi_158'
import * as Cgi219 from '@kledg/law/Cgi_219'
import { date, integer, money, percentOf, textInForce, UNIT, absent } from '@kledg/law/valeurs'
import { DureeExercice } from '@kledg/law/Cgi_219'
import * as F2065_2025 from '@kledg/law/F2065_2025_2065'
import * as F2065_2026 from '@kledg/law/F2065_2026_2065'
import * as F2065Bis2025 from '@kledg/law/F2065_2025_2065_bis'
import * as F2065Bis2026 from '@kledg/law/F2065_2026_2065_bis'
import { percentOf4 } from '@/lib/law/numbers'
import type { CorporateTaxRegime } from '@/lib/corporate-tax/compute'
import { durationOf, liasseMillesimeOf } from '@/lib/corporate-tax/rules'
import { millesimeWarning, nearestHeldMillesime } from '@/lib/forms/millesime'
import { formatBp } from '@/lib/utils/law-format'
import { addressLine, type CompanyIdentity } from './capital'
import { amount, cell, check, field, flag, lawEuros, manual, text, type LiasseCell, type LiasseCheck, type LiasseForm, type LiasseSection } from './cells'

// LAW-IN-KLEDG: the millésimes of the 2065-SD and 2065 bis-SD held (2025 and 2026), each to its module; cadre F (CES) is printed from the millésime 2026 only
const F2065 = { 2025: { RegimeDImposition: F2065_2025.RegimeDImposition, Visa: F2065_2025.Visa, declaration: F2065_2025.declaration }, 2026: { RegimeDImposition: F2065_2026.RegimeDImposition, contributionExceptionnelleGrandesEntreprises: F2065_2026.contributionExceptionnelleGrandesEntreprises, declaration: F2065_2026.declaration } } as const
const F2065Bis: Record<number, { annexe: typeof F2065Bis2026.annexe }> = { 2025: { annexe: F2065Bis2025.annexe }, 2026: { annexe: F2065Bis2026.annexe } }
const F2065_CES: Record<number, { contributionExceptionnelleGrandesEntreprises: typeof F2065_2026.contributionExceptionnelleGrandesEntreprises }> = { 2026: { contributionExceptionnelleGrandesEntreprises: F2065_2026.contributionExceptionnelleGrandesEntreprises } }

export interface CoverInput {
  regime: CorporateTaxRegime
  company: CompanyIdentity & { email: string | null; activityCode: string | null }
  fiscalYear: { startDate: string; endDate: string }
  /** The impôt sur les sociétés worksheet of the year; null when there is none (`why` says why). */
  corporateTax: {
    /** Taxable result after deficits (2033-B 370, 2058-A XN), or minus the deficit of the exercice carried forward; cents. */
    taxResultCents: number
    /** Chiffre d'affaires HT of the exercice (not brought to twelve months: the law does it), cents. */
    turnoverCents: number
    /** Capital conditions of CGI art. 219, I, b; null: not answered, the reduced rate is not applied. */
    capitalPaidUp: boolean | null
    naturalPersons75: boolean | null
    reliable: boolean
  } | null
  why: string
  /** Debit balance of 641 (rémunérations du personnel), a hint for cadre J. */
  salariesCents: number
  /**
   * What cadre F (contribution exceptionnelle des grandes entreprises) reads:
   * the chiffre d'affaires of the exercice and of the one before, brought to
   * twelve months, and their IS at the rates of art. 219; null for a figure
   * Kledg does not hold (no worksheet, the previous return not recorded).
   */
  exceptionalContribution: { turnoverCents: number | null; previousTurnoverCents: number | null; corporateTaxCents: number | null; previousCorporateTaxCents: number | null }
  /**
   * Cadre G of the 2065 bis-SD: the dividends paid during the exercice as
   * recorded in Kledg (lib/dividends), gross, and the part paid to natural
   * persons domiciled in France (eligible to the allowance of CGI art. 158,
   * 3, 2°); null when none is recorded.
   */
  distributions?: { grossCents: number; eligibleCents: number } | null
  /** Debit balance of the partners' current accounts (455) at the closing: sums the company lent its associés. */
  partnerLoansCents?: number
  /** Rents subject to the contribution sur les revenus locatifs of the IS worksheet (cadre E); null when none. */
  rentalIncomeCents?: number | null
  /** Where those rents come from: typed on the worksheet, or read from the premises let and the books (CGI art. 234 nonies, `rentalIncomeScope`). */
  rentalIncomeFrom?: 'typed' | 'premises' | null
}

const frDay = (iso: string) => iso.split('-').reverse().join('/')
const sections = (list: Array<[string, string, LiasseCell[]]>): LiasseSection[] =>
  list.map(([id, title, cells]) => ({ id, title, columns: null, rows: cells.map((c, i) => field(`${id}-${i}`, c)) }))

const CES_LABEL = "Contribution exceptionnelle sur les bénéfices des grandes entreprises : base, chiffre d'affaires, taux"

/**
 * Cadre F of the company (`contributionExceptionnelleGrandesEntreprises` of
 * the 2065 module of the millésime of the closing, notice 2065-SD): due or not on the chiffre
 * d'affaires of the two years, its rate, base and amount; a field to fill
 * by hand when Kledg lacks a figure or the module of the form.
 */
function exceptionalContributionCell(closing: string, figures: CoverInput['exceptionalContribution']): LiasseCell {
  const { turnoverCents, previousTurnoverCents, corporateTaxCents, previousCorporateTaxCents } = figures
  if (turnoverCents === null || previousTurnoverCents === null || corporateTaxCents === null || previousCorporateTaxCents === null) {
    return manual(null, CES_LABEL, "Due par les plus grandes entreprises selon le chiffre d'affaires de l'exercice et du précédent (notice 2065-SD) : Kledg ne connaît pas le chiffre d'affaires ou l'impôt de l'exercice précédent (déclaration non enregistrée sur la page Impôt sur les sociétés).")
  }
  const millesime = liasseMillesimeOf(closing)
  // No fallback to another millésime: the contribution is temporary, its rates and the exercices it covers are those of the loi de finances of each year
  const cesModule = F2065_CES[millesime]
  if (!cesModule) return manual(null, CES_LABEL, `Kledg ne tient pas ce cadre du formulaire 2065-SD du millésime ${millesime}\u00a0: la contribution, temporaire, suit la loi de finances de chaque année, Kledg ne la calcule pas sur le formulaire d'une autre année. Remplissez-le à la main d'après la notice 2065-SD de l'année.`)
  const r = cesModule.contributionExceptionnelleGrandesEntreprises({
    chiffreDAffairesExerciceIn: money(turnoverCents, 'turnoverCents'),
    chiffreDAffairesExercicePrecedentIn: money(previousTurnoverCents, 'previousTurnoverCents'),
    impotExerciceIn: money(corporateTaxCents, 'corporateTaxCents'),
    impotExercicePrecedentIn: money(previousCorporateTaxCents, 'previousCorporateTaxCents'),
  })
  const form = { liable: r.redevable, ratePercent: percentOf(r.taux), base: lawEuros(r.base), contribution: lawEuros(r.contribution) }
  if (!form.liable) return cell(null, CES_LABEL, text('Non due'), 'worksheet', { note: "Chiffre d'affaires de l'exercice et du précédent sous le seuil de la contribution (notice 2065-SD)." })
  return cell(null, CES_LABEL, amount(form.contribution * 100, closing), 'worksheet', {
    note: `Base de ${form.base.toLocaleString('fr-FR')} €, moyenne de l'impôt sur les sociétés des deux exercices, au taux de ${formatBp(Math.round(form.ratePercent * 100))} (notice 2065-SD).`,
  })
}

/**
 * The rates the labels of the form name, in force at the closing (@kledg/law
 * `Cgi_219.impotSurLesSocietes` and `Cgi_219.tauxPlusValueLongTerme`, `Cgi_158.abattementDividendes`), as "à
 * 15 %"; when the law holds no rate for the day, the label says so.
 */
function labelRates(closing: string) {
  const unknown = 'à un taux que Kledg ne connaît pas pour cette date'
  const known = textInForce(Cgi219, closing) !== null
  const bp = (rate: Parameters<typeof percentOf>[0]) => `à ${formatBp(Math.round(percentOf(rate) * 100))}`
  const gain = (nature: Cgi219.NatureGain) => Cgi219.tauxPlusValueLongTerme({ dateAppreciationIn: date(closing), natureIn: nature })
  const longTerm = (nature: Cgi219.NatureGain) => (known ? bp(gain(nature).taux) : unknown)
  const abatementPercent = textInForce(Cgi_158, closing) ? percentOf4(Cgi_158.abattementDividendes({ dateAppreciationIn: date(closing), dividendesIn: money(0) }).tauxAbattement) : null
  const reduced = known
    ? Cgi219.impotSurLesSocietes({ dateAppreciationIn: date(closing), beneficeImposableIn: money(0), chiffreAffairesIn: money(0), dureeExerciceIn: Cgi219.DureeExercice.MoisEntiers(integer(12)), capitalEntierementLibereIn: true, detentionPersonnesPhysiquesIn: true }).tauxReduit
    : null
  return {
    reduced: reduced ? bp(reduced) : 'au taux réduit',
    patent: longTerm(Cgi219.NatureGain.ResultatNetArticle238(UNIT)),
    ventureCapital: longTerm(Cgi219.NatureGain.PartsDeCapitalRisque(UNIT)),
    realEstate: longTerm(Cgi219.NatureGain.TitresPreponderanceImmobiliereCotes(UNIT)),
    participations: longTerm(Cgi219.NatureGain.TitresDeParticipation(UNIT)),
    // CGI art. 219, IV (19 %), the "autres plus-values imposables à 19 %"
    article219IV: known ? bp(gain(Cgi219.NatureGain.AutreElementActif(UNIT)).tauxDuIv) : unknown,
    abatement: abatementPercent !== null ? `de ${formatBp(Math.round(abatementPercent * 100))}` : 'prévu à l’article 158, 3, 2° du CGI',
  }
}

/**
 * Cadre G of the 2065 bis-SD (`annexe` of the 2065 bis module): line a, the dividends
 * paid by the company during the exercice (lib/dividends); line d, the
 * sums lent to the associés (debit balance of 455); lines i and j, the part
 * eligible to the allowance of CGI art. 158, 3, 2° and the rest; the total
 * (a à h). Without a payment recorded, line a and the total stay to fill:
 * Kledg cannot tell no dividend from one not recorded. Lines b, c and e to
 * h (paid by a bank, hidden or other distributions) are left to the user.
 */
function bisDistributions(millesime: number, paid: { grossCents: number; eligibleCents: number } | null, loansCents: number | undefined) {
  const zero = money(0)
  const noLoss = { aLOuverture: zero, imputee: zero, realisee: zero }
  const r = F2065Bis[millesime]!.annexe({
    ligneAIn: money(paid?.grossCents ?? 0, 'distributions.a'),
    ligneBIn: zero,
    ligneCIn: zero,
    ligneDIn: money(loansCents ?? 0, 'distributions.d'),
    ligneEIn: zero,
    ligneFIn: zero,
    ligneGIn: zero,
    ligneHIn: zero,
    ligneIIn: money(paid?.eligibleCents ?? 0, 'distributions.i'),
    ligneJIn: money(paid ? paid.grossCents - paid.eligibleCents : 0, 'distributions.j'),
    remunerationsIn: [],
    salairesIn: zero,
    retrocessionsIn: zero,
    moinsValues0In: noLoss,
    moinsValues15In: noLoss,
    moinsValues19In: noLoss,
    donsIn: zero,
    nombreDeRecusIn: integer(0),
  })
  return { distributions: { a: lawEuros(r.caseA), d: lawEuros(r.caseD), i: lawEuros(r.caseI), j: lawEuros(r.caseJ) }, total: lawEuros(r.totalAAH) }
}

function distributionCells(input: CoverInput, abatement: string): LiasseCell[] {
  const closing = input.fiscalYear.endDate
  const paid = input.distributions ?? null
  const loansCents = input.partnerLoansCents !== undefined ? Math.max(input.partnerLoansCents, 0) : undefined
  // The millésime of the closing, else the nearest one held until the form of the year is published (said in the note)
  const held = nearestHeldMillesime(liasseMillesimeOf(closing), (m) => m in F2065Bis)
  const law = held ? { ...held, ...bisDistributions(held.millesime, paid, loansCents) } : null
  const other = law ? millesimeWarning('2065 bis-SD', law) : null
  const otherNote = other ? ` ${other}` : ''
  const gross =
    paid && law
      ? cell(null, 'Montant global brut des distributions', amount(law.distributions.a * 100, closing), 'record', { note: `Dividendes mis en paiement au cours de l’exercice, enregistrés dans Kledg (page Dividendes), ligne a.${otherNote}` })
      : manual(null, 'Montant global brut des distributions', "Distributions mises en paiement au cours de la période : selon les décisions des associés et l'IFU (2561).")
  const split =
    paid && law
      ? [
          cell(null, `Revenus distribués éligibles à l'abattement ${abatement}`, amount(law.distributions.i * 100, closing), 'record', { note: 'Versés à des personnes physiques domiciliées en France (CGI, art. 158, 3, 2°), ligne i.' }),
          cell(null, `Revenus distribués non éligibles à l'abattement ${abatement}`, amount(law.distributions.j * 100, closing), 'record', { note: 'Versés à des personnes morales ou à des non-résidents, ligne j.' }),
        ]
      : [manual(null, `Revenus distribués éligibles et non éligibles à l'abattement ${abatement}`, 'Selon la qualité des bénéficiaires.')]
  const loans =
    loansCents !== undefined && law
      ? cell(null, 'Prêts, avances ou acomptes consentis aux associés', amount(law.distributions.d * 100, closing), 'books', { accounts: ['455'], note: "Solde débiteur des comptes courants d'associés à la clôture, ligne d." })
      : manual(null, 'Prêts, avances ou acomptes consentis aux associés', "Le solde débiteur des comptes courants d'associés en fait partie.")
  const total =
    paid && law
      ? cell(null, 'Montant des revenus répartis, total (a à h)', amount(law.total * 100, closing), 'record', { note: `Lignes a et d de Kledg, à compléter des lignes b, c et e à h s'il y en a.${otherNote}` })
      : manual(null, 'Montant des revenus répartis, total (a à h)', 'Somme des lignes a à h.')
  return [gross, manual(null, 'Distributions dont la société ne désigne pas les bénéficiaires', 'Rémunérations ou avantages occultes.'), loans, ...split, total]
}

/**
 * Cadre C1 of the 2065-SD (`declaration` of the 2065 module of the
 * millésime of the closing, else the nearest one held): the profit at the
 * normal rate, at 15 % and the loss, in whole euros, with a note when the
 * form is another year's. Null when Kledg holds no 2065-SD.
 */
function resultBoxes(input: CoverInput) {
  const is = input.corporateTax
  if (!is) return null
  const { startDate, endDate } = input.fiscalYear
  const duration = durationOf(startDate, endDate)
  const held = nearestHeldMillesime(liasseMillesimeOf(endDate), (m) => m in F2065)
  if (!held) return null
  const zero = money(0)
  const months = duration.months
  const positive = (n: number, name: string) => {
    if (!Number.isSafeInteger(n) || n <= 0) throw new RangeError(`${name} must be a positive whole number, got ${n}`)
    return integer(n)
  }
  const common = {
    exerciceOuvertLeIn: date(startDate),
    exerciceClosLeIn: date(endDate),
    dureeExerciceIn: months !== null ? DureeExercice.MoisEntiers(positive(months, 'length.months')) : DureeExercice.Jours(positive(duration.days, 'length.days')),
    resultatDEnsembleDuGroupeIn: false,
    pmeInnovanteIn: false,
    taxationAuTonnageIn: false,
    dateDEntreeDansLeGroupeIn: absent,
    changementDActiviteIn: false,
    resultatFiscalIn: money(is.taxResultCents, 'taxResultCents'),
    chiffreDAffairesIn: money(is.turnoverCents, 'turnoverCents'),
    // An unanswered condition leaves the reduced rate out, as the worksheet does
    capitalEntierementLibereIn: is.capitalPaidUp === true,
    detentionPersonnesPhysiquesIn: is.naturalPersons75 === true,
    resultatNetDesBrevetsIn: zero,
    pvLongTerme15In: zero,
    pvLongTerme19In: zero,
    pvExonerees238QuindeciesIn: zero,
    autresPv19In: zero,
    pvLongTerme0In: zero,
    abattementsIn: [],
    option244QuaterWIn: false,
    imputationRevenusMobiliersIn: zero,
    imputationCreditDImpotConventionnelIn: zero,
    recettesNettesLocativesIn: zero,
    comptabiliteInformatiseeIn: true,
  }
  const r =
    held.millesime === 2025
      ? F2065[2025].declaration({
          ...common,
          regimeIn: input.regime === 'simplified' ? F2065[2025].RegimeDImposition.RegimeSimplifieDImposition(UNIT) : F2065[2025].RegimeDImposition.RegimeReelNormal(UNIT),
          visaIn: F2065[2025].Visa.AucunVisa(UNIT),
        })
      : F2065[2026].declaration({
          ...common,
          regimeIn: input.regime === 'simplified' ? F2065[2026].RegimeDImposition.RegimeSimplifieDImposition(UNIT) : F2065[2026].RegimeDImposition.RegimeReelNormal(UNIT),
          cesChiffreDAffairesExercicePrecedentIn: zero,
          cesImpotExerciceIn: zero,
          cesImpotExercicePrecedentIn: zero,
          ctmResultatExploitationExerciceIn: zero,
          ctmResultatExploitationExercicePrecedentIn: zero,
          dateDeLExamenDeConformiteIn: absent,
        })
  const law = { ...held, profitNormalRate: lawEuros(r.beneficeImposableAuTauxNormal), profit15: lawEuros(r.beneficeImposableA15), loss: lawEuros(r.deficit) }
  return law ? { profitNormalRate: law.profitNormalRate, profit15: law.profit15, loss: law.loss, other: millesimeWarning('2065-SD', law) } : null
}

export function buildCoverForm(input: CoverInput): LiasseForm {
  const { company, corporateTax: is } = input
  const fromWorksheet = 'Calcul de la page Impôt sur les sociétés.'
  const rates = labelRates(input.fiscalYear.endDate)
  const reducedLabel = `Bénéfice imposable ${rates.reduced}`
  const boxes = resultBoxes(input)
  const unanswered = is !== null && (is.capitalPaidUp === null || is.naturalPersons75 === null)
  const note = `${fromWorksheet}${boxes?.other ? ` ${boxes.other}` : ''}`
  const why = is && !boxes ? "Kledg ne tient pas le formulaire 2065-SD de cet exercice : reportez le résultat de la page Impôt sur les sociétés." : input.why
  const result: LiasseCell[] = boxes
    ? [
        cell(null, 'Bénéfice imposable au taux normal', amount(boxes.profitNormalRate * 100, input.fiscalYear.endDate), 'worksheet', {
          note: unanswered ? `${note} Le taux réduit n'est pas appliqué tant que ses conditions ne sont pas confirmées.` : note,
        }),
        cell(null, reducedLabel, amount(boxes.profit15 * 100, input.fiscalYear.endDate), 'worksheet', { note }),
        cell(null, 'Déficit', amount(boxes.loss * 100, input.fiscalYear.endDate), 'worksheet', { note }),
      ]
    : [manual(null, 'Bénéfice imposable au taux normal', why), manual(null, reducedLabel, why), manual(null, 'Déficit', why)]
  result.push(
    manual(
      null,
      `Résultat net de cession, de concession ou de sous-concession des brevets et droits de propriété industrielle assimilés imposable ${rates.patent}`,
      "Seulement en cas d'option pour le régime de l'article 238 du CGI.",
    ),
  )
  const capitalGains = [`PV à long terme imposables ${rates.ventureCapital}`, `PV à long terme imposables ${rates.realEstate}`, 'PV exonérées (art. 238 quindecies)', `Autres PV imposables ${rates.article219IV}`, `PV à long terme imposables ${rates.participations}`].map((label) =>
    manual(null, label, 'Les plus-values de cession ne sont pas calculées par Kledg (tableaux 2033-C cadre III, 2059-A à 2059-D).'),
  )
  const exemptions = manual(null, 'Abattements sur le bénéfice et exonérations (jeunes entreprises innovantes, entreprises nouvelles, zones...)', "Kledg n'applique aucun régime d'exonération : à remplir si la société en relève.")
  const where = "Renseignez l'adresse de l'établissement principal (le siège) dans Société, Informations, Établissements."
  const isSimplified = input.regime === 'simplified'

  const list: Array<[string, string, LiasseCell[]]> = [
    [
      'header',
      'Exercice et régime',
      [
        cell(null, 'Exercice ouvert le', text(frDay(input.fiscalYear.startDate)), 'record'),
        cell(null, 'Et clos le', text(frDay(input.fiscalYear.endDate)), 'record'),
        cell(null, "Régime simplifié d'imposition", flag(isSimplified), 'record', { note: "Régime d'impôt sur les sociétés de la société à la clôture." }),
        cell(null, 'Régime réel normal', flag(!isSimplified), 'record'),
        manual(null, "Déclaration souscrite pour le résultat d'ensemble du groupe", 'Seulement pour la société mère d\'un groupe fiscal intégré.'),
        manual(null, 'PME innovantes', 'Case à cocher si la société en relève.'),
        manual(null, 'Option pour le régime de taxation au tonnage (art. 209-0 B)', 'Entreprises de transport maritime seulement.'),
      ],
    ],
    [
      'identification',
      "A. Identification de l'entreprise",
      [
        cell(null, 'Désignation de la société', text(company.name), 'record'),
        company.address ? cell(null, 'Adresse du siège social', text(addressLine(company.address)), 'record') : manual(null, 'Adresse du siège social', where),
        company.siret ? cell(null, 'SIRET', text(company.siret), 'record', { note: 'Établissement du siège.' }) : manual(null, 'SIRET', 'Ajoutez l\'établissement du siège avec son SIRET dans Société, Informations.'),
        company.email ? cell(null, 'Mél', text(company.email), 'record') : manual(null, 'Mél', "Aucune adresse e-mail dans les informations de la société."),
        manual(null, 'Adresse du principal établissement', 'Si elle diffère du siège.'),
        manual(null, 'Ancienne adresse en cas de changement', 'Seulement en cas de changement.'),
        manual(null, 'Régime fiscal des groupes : date d\'entrée et société mère', 'Seulement pour une société membre d\'un groupe fiscal intégré (art. 223 A à U du CGI).'),
      ],
    ],
    [
      'activity',
      'B. Activité',
      [
        manual(null, 'Activités exercées', 'Décrivez l\'activité réellement exercée.', company.activityCode ? text(`Code APE ${company.activityCode}`) : undefined),
        manual(null, "Changement d'activité (case à cocher)", "Seulement si l'activité a changé."),
      ],
    ],
    ['result', 'C. Récapitulation des éléments d\'imposition : 1. Résultat fiscal', result],
    ['gains', 'C. 2. Plus-values', capitalGains],
    ['exemptions', 'C. 3. Abattements sur le bénéfice et exonérations ; 4. Crédit d\'impôt outre-mer', [exemptions, manual(null, "Option pour le crédit d'impôt outre-mer (art. 244 quater W du CGI)", 'Case à cocher, secteur productif outre-mer.')]],
    [
      'contributions',
      'Contributions exceptionnelles (CES, CTM)',
      [
        exceptionalContributionCell(input.fiscalYear.endDate, input.exceptionalContribution),
        manual(null, 'Contribution exceptionnelle des grandes entreprises de transport maritime : base, taux', 'Seulement pour les entreprises de transport maritime au régime de la taxation au tonnage.'),
      ],
    ],
    [
      'imputations',
      'D. Imputations ; E. Contribution annuelle sur les revenus locatifs',
      [
        manual(null, "Imputations au titre des revenus mobiliers (certificats de crédits d'impôt)", 'Selon les certificats reçus.'),
        manual(null, "Imputations au titre des revenus étrangers ouvrant droit à un crédit d'impôt conventionnel", 'Selon les conventions fiscales.'),
        input.rentalIncomeCents != null
          ? cell(null, 'Recettes nettes soumises à la contribution de 2,5 %', amount(input.rentalIncomeCents, input.fiscalYear.endDate), 'worksheet', { note: input.rentalIncomeFrom === 'premises' ? 'Loyers des locaux donnés en location (immeubles achevés depuis quinze ans au moins, hors TVA), lus dans les comptes.' : 'Loyers indiqués comme soumis sur la page Impôt sur les sociétés.' })
          : manual(null, 'Recettes nettes soumises à la contribution de 2,5 %', 'Seulement pour les revenus locatifs concernés : décrivez les locaux donnés en location sur la page Locaux, ou indiquez les loyers sur la page Impôt sur les sociétés.'),
      ],
    ],
    [
      'software',
      'F. Comptabilité informatisée',
      [
        cell(null, "L'entreprise dispose-t-elle d'une comptabilité informatisée ?", flag(true), 'record', { note: 'La comptabilité est tenue dans Kledg.' }),
        cell(null, 'Indication du logiciel utilisé', text('Kledg'), 'record'),
      ],
    ],
    [
      'signatories',
      'Professionnels, conformité et signature',
      [
        manual(null, "Nom et adresse du professionnel de l'expertise comptable", "S'il y en a un."),
        manual(null, 'Nom et adresse du conseil', "S'il y en a un."),
        manual(null, 'Examen de conformité fiscale (prestataire)', "S'il y en a un."),
        manual(null, 'Identité du déclarant, qualité et nom du signataire', 'Le représentant légal qui dépose la déclaration.'),
      ],
    ],
    [
      'distributions',
      '2065 bis-SD, G. Répartition des produits des actions et parts sociales et revenus distribués',
      [
        ...distributionCells(input, rates.abatement),
      ],
    ],
    [
      'remunerations',
      '2065 bis-SD, H. Rémunérations nettes versées aux membres de certaines sociétés',
      [manual(null, 'Sommes versées à chaque associé (SARL, EURL, SCA, sociétés de personnes ayant opté pour l\'IS)', 'Traitements, indemnités, frais et parts détenues par associé.')],
    ],
    [
      'misc',
      '2065 bis-SD, I. Divers',
      [manual(null, 'Nom et adresse du propriétaire du fonds (en cas de gérance libre)', 'Seulement en cas de location-gérance.'), manual(null, 'Adresses des autres établissements', 'Établissements autres que le siège.')],
    ],
  ]
  if (isSimplified) {
    list.push([
      'simplified',
      '2065 bis-SD, J. Cadre ne concernant que les entreprises placées sous le régime simplifié d\'imposition',
      [
        manual(
          null,
          'Montant brut des salaires (a)',
          "Bases brutes fiscales des DSN, sans les sommes versées aux apprentis sous contrat et aux handicapés (notice 2065-SD) : la DSN fait foi.",
          input.salariesCents > 0 ? amount(input.salariesCents, input.fiscalYear.endDate) : undefined,
        ),
        manual(null, "Rétrocessions d'honoraires, de commissions et de courtages (b)", 'Kledg ne les distingue pas des honoraires.'),
        manual(null, `Moins-values à long terme (MVLT) ${rates.participations}, ${rates.ventureCapital} et ${rates.realEstate}`, 'Kledg ne suit pas les moins-values à long terme.'),
      ],
    ])
  }
  list.push(['donations', '2065 bis-SD, K. Organismes bénéficiaires de dons (article 222 bis du CGI)', [manual(null, 'Montant cumulé des dons et nombre de reçus délivrés', 'Seulement pour les organismes bénéficiaires de dons.')]])

  const checks: LiasseCheck[] = is
    ? [check('corporate-tax', "Calcul de l'impôt sur les sociétés", is.reliable, "Le calcul de l'impôt sur les sociétés signale des points à régler (écritures en brouillon, questions sans réponse, déficits inconnus...) : voyez la page Impôt sur les sociétés.")]
    : [check('corporate-tax', "Calcul de l'impôt sur les sociétés", false, input.why)]
  return {
    id: '2065',
    number: '2065-SD',
    title: 'Impôt sur les sociétés : déclaration de résultat',
    sections: sections(list),
    checks,
    warnings: [],
    required: { value: true, reason: null },
  }
}
