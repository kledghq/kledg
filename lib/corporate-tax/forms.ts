/**
 * Forms of the impôt sur les sociétés and what stays to fill by hand
 * (docs/impot-societes.md). Pure data.
 *
 * - Régime simplifié: déclaration 2065-SD with the liasse 2033-SD, the
 *   tax result on the 2033-B-SD (lines 312 to 372, 2026 form);
 * - régime normal: 2065-SD with the liasse 2050, the tax result on the
 *   2058-A-SD (lines WA to XO, 2026 form);
 * - acomptes on the relevé 2571-SD, balance on the relevé 2572-SD.
 */

import type { CorporateTaxComputation, CorporateTaxRegime } from './compute'
import { CORPORATE_TAX_SOURCES, type CorporateTaxSource } from './sources'
import { carryBackClaimRefund, carryBackClaimUse, form2039, longTermGainRate, type LongTermGainKind } from '@kledg/law'
import { formatBp, formatEuros } from '@/lib/utils/law-format'
import { releve2571Rates } from './acomptes'
import { applyRate, carryBackCap, corporateTaxRates, held, largeCompanyTurnoverCents, LawNotHeldError, mulDivRound, nonProfitAcompteTurnoverCents, parentSubsidiaryNonProfitThresholds, parentSubsidiaryThresholdBp, roundTaxToEuro } from './rules'
import { readNearestMillesime, type MillesimeChoice } from '@/lib/forms/millesime'

export const FORM_TITLES: Record<CorporateTaxRegime, string> = {
  simplified: 'Déclaration 2065-SD et tableau 2033-B-SD (régime simplifié)',
  normal: 'Déclaration 2065-SD et tableau 2058-A-SD (régime réel normal)',
}

/**
 * What Kledg cannot read in the books: listed with every worksheet (page,
 * PDF, CSV, MCP tool). The rates and thresholds cited are those of `asOf`
 * (the closing day), from @kledg/law (`longTermGainRate`,
 * `parentSubsidiaryRegime`, `isInstalment2571`, `lastInstalmentMinimum`,
 * `instalmentExemption`).
 */
export function notFromTheBooks(asOf: string): string[] {
  const rate = (kind: LongTermGainKind) => held(longTermGainRate({ asOf, kind }), 'les taux des plus-values à long terme (CGI, art. 219, I, a)', asOf)
  const participation = rate('participation_shares')
  const nonProfit = parentSubsidiaryNonProfitThresholds(asOf)
  const rentalBp = Math.round(releve2571Rates(asOf).rentalRatePercent * 100)
  return [
    'Les opérations qui ne sont pas comptabilisées dans Kledg, et les écritures validées après la préparation.',
    'Dépenses somptuaires (chasse, pêche, yachts, résidences de plaisance) et charges non déductibles de l’article 39, 4 du CGI, dont le montant est soumis à l’approbation des associés (art. 223 quater).',
    'Amortissements excédentaires des véhicules de tourisme (CGI, art. 39, 4) : calculés pour les véhicules du registre possédés par la société et rattachés à une immobilisation. Pour un véhicule en crédit-bail ou loué plus de trois mois, la part du loyer à réintégrer est indiquée par le bailleur ; pour un véhicule hors du registre, ajoutez la ligne à la main.',
    'Avantages personnels non déductibles, rémunérations excessives, cadeaux au-delà des limites admises.',
    'Provisions non déductibles qui ne sont pas suivies dans les provisions de Kledg avec la case « non déductible » (tableau 2033-D ou 2058-B), et la neutralisation de leurs reprises déjà taxées.',
    'Amortissement d’un fonds commercial acquis auprès d’une entreprise liée ou contrôlée par la même personne physique (CGI, art. 39, 1, 2°).',
    'Taxe sur les actifs non professionnels (CGI, art. 235 ter C) : Kledg signale les sociétés qui peuvent la devoir, sans la calculer (elle porte sur la valeur vénale des actifs, que les comptes ne donnent pas).',
    'Intérêts excédentaires des comptes courants d’associés (CGI, art. 39, 1, 3°) : calculés quand vous indiquez les sommes moyennes laissées par les associés et le taux limite de l’exercice, publié chaque trimestre. Le plafonnement des charges financières nettes (art. 212 bis) est vérifié sur les comptes 661 et 762 à 768 : au-delà, Kledg le signale sans calculer l’EBITDA fiscal. La limite des intérêts versés à une entreprise liée ou associée (art. 212, I) n’est pas calculée : Kledg ne distingue pas les prêteurs du compte 6615.',
    `Plus-values à long terme imposées à ${formatBp(rate('patent_income').rateBp)} (brevets, CGI, art. 238), ${formatBp(rate('venture_capital_units').rateBp)} (parts de fonds de capital-risque) ou ${formatBp(rate('listed_real_estate_shares').rateBp)} (titres de sociétés immobilières cotées), et qualification des titres de participation : Kledg applique le taux de ${formatBp(participation.rateBp)} et la quote-part de ${formatBp(participation.costShareBp)} aux plus-values et moins-values que vous saisissez comme telles.`,
    `Dividendes d’une participation que les associés enregistrés ne montrent pas${nonProfit ? `, ou détenue entre ${formatBp(nonProfit.capitalBp)} et ${formatBp(parentSubsidiaryThresholdBp(asOf))} du capital avec ${formatBp(nonProfit.votingBp)} des droits de vote` : ''} (CGI, art. 145).`,
    'Réductions et crédits d’impôt : famille, apprentissage, investissements outre-mer (CGI, art. 244 quater W)... à ajouter comme lignes de crédit d’impôt. La réduction mécénat est calculée à partir des dons saisis, le crédit d’impôt recherche et innovation à partir des dépenses saisies par catégorie (les catégories que Kledg ne propose pas se saisissent comme une ligne de crédit d’impôt). Kledg ne suit pas les créances de crédit d’impôt recherche des exercices antérieurs.',
    'État de suivi des plus-values en sursis d’imposition et registre des plus-values sur biens non amortissables (CGI, art. 54 septies), après une fusion, un apport partiel d’actif, une scission ou un apport de titres : Kledg le rappelle quand des plus-values de fusion ou d’apport sont saisies sur le 2059-B-SD ou des déficits transférés sur l’impôt, sans le préparer.',
    'Formulaire 2039-SD du report en arrière d’un déficit : Kledg en calcule les montants (déficit, bénéfice d’imputation, déficit reporté, créance, CGI, art. 220 quinquies) sans reproduire ses cases. Régimes d’exonération (zones, jeunes entreprises innovantes), intégration fiscale.',
    `Contribution sur les revenus locatifs : Kledg applique ${formatBp(rentalBp)} aux loyers que vous indiquez comme soumis, sans les reconnaître dans les comptes. Estimation de l’impôt de l’exercice en cours pour le dernier acompte des sociétés dont le chiffre d’affaires atteint ${formatEuros(largeCompanyTurnoverCents(asOf))}, dispense d’acomptes des organismes sans but lucratif (chiffre d’affaires inférieur à ${formatEuros(nonProfitAcompteTurnoverCents(asOf))}) ou imposés au taux de l’article 219 bis, contributions exceptionnelles sur les relevés d’acompte (2571 lignes B07 à B11) et contribution des entreprises de transport maritime (2572 partie VI). La contribution exceptionnelle des grandes entreprises est calculée sur le chiffre d’affaires des comptes 70, non sur celui réalisé en France ni sur celui du groupe, et son versement anticipé n’est pas enregistré.`,
    'Taxes annuelles sur les véhicules de tourisme (émissions de CO2 et de polluants, CIBS, art. L. 421-94 et suivants) : calculées à partir du registre des véhicules. Ne sont pas calculés les véhicules de salariés ou de dirigeants dont la société rembourse les frais (barème kilométrique et minoration), la taxe incitative des flottes de 100 véhicules et plus, la taxe sur les véhicules lourds.',
  ]
}

export function sourcesFor(regime: CorporateTaxRegime): CorporateTaxSource[] {
  const s = CORPORATE_TAX_SOURCES
  return [
    regime === 'simplified' ? s.form2033 : s.form2050,
    s.form2065,
    regime === 'simplified' ? s.notice2033 : s.notice2032,
    s.form2571,
    s.notice2571,
    s.form2572,
    s.notice2572,
    s.cgi219,
    s.cgi219LongTerm,
    s.bofipLiqRate,
    s.cgi209,
    s.cgi220quinquies,
    s.bofipDeficits,
    s.cgi213,
    s.cgi39,
    s.cgi145,
    s.cgi216,
    s.bofipParent,
    s.cgi235terZC,
    s.cgi235terC,
    s.cgi238bis,
    s.cgi1668,
    s.cgiAnn3Art359,
    s.cgi1668D,
    s.bofipAcomptes,
    s.bofipNewCompanies,
  ]
}

/** A figure of form 2039-SD (report en arrière de déficit), in whole euros. */
export interface CarryBackFormLine {
  id: 'deficit' | 'previous-profit' | 'distributed' | 'excluded' | 'imputation-base' | 'legal-cap' | 'carried-back' | 'carried-forward' | 'receivable'
  label: string
  euros: number
}

export interface CarryBackForm {
  lines: CarryBackFormLine[]
  /** Exercices whose IS the créance may pay: closed from `useFrom` to `refundAfter` (`carryBackClaimUse`, CGI art. 220 quinquies, I, fifth paragraph). */
  useFrom: string
  /** End of the five years after the year of the closing: the créance not used by then is refunded (`carryBackClaimRefund`, same paragraph). */
  refundAfter: string
  /** The millésime of the form filled: the year after the closing, else the nearest one @kledg/law holds (lib/forms/millesime.ts); null when none is held. */
  millesime: MillesimeChoice | null
  /** A notice (French): @kledg/law holds no millésime of the form (no lines). */
  notice: string | null
}

/**
 * The figures of form 2039-SD (report en arrière de déficit), from
 * `form2039` of @kledg/law: the millésime is the year after the closing
 * (the form is filed with the return), the latest one held for a later
 * closing. The profit of the exercice before goes in its two columns as it
 * was taxed (25 % and 15 %, CGI art. 219, I); what the user took off it as
 * distributed (line 3) and as paid with credits (lines 5 and 7, the tax at
 * the rate of the column) is shared between the columns in proportion of
 * their profit, as Kledg does not hold the split by column: the form then
 * carries back what `carryBack` gives the worksheet. Null without the
 * option or when the previous profit is not known.
 * Sources: form and notice 2039-SD 2027; CGI art. 220 quinquies, I
 * (https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053560738);
 * BOI-IS-DEF-20-10 § 180.
 */
export function carryBackForm2039(carryBack: CorporateTaxComputation['carryBack'], closing: string): CarryBackForm | null {
  if (!carryBack || !carryBack.previousKnown || !carryBack.previous) return null
  const previous = carryBack.previous
  const rates = corporateTaxRates(previous.closingDate)
  const total = previous.normalProfitCents + previous.reducedProfitCents
  // Distributed and credit-paid profit, by column in proportion of its profit (the 15 % column takes the rest)
  const split = (cents: number) => {
    const normal = total > 0 ? mulDivRound(Math.min(cents, total), previous.normalProfitCents, total) : 0
    return { normal, reduced: Math.min(cents - normal, previous.reducedProfitCents) }
  }
  const distributed = split(carryBack.distributedCents)
  const excluded = split(carryBack.excludedCents)
  const input = (millesime: number) =>
    form2039({
      millesime,
      closingDate: closing,
      normal: { profitCents: previous.normalProfitCents, distributionsCents: distributed.normal, otherCreditsCents: roundTaxToEuro(applyRate(excluded.normal, rates.normalBp), previous.closingDate) },
      reduced: { profitCents: previous.reducedProfitCents, distributionsCents: distributed.reduced, otherCreditsCents: roundTaxToEuro(applyRate(excluded.reduced, rates.reducedBp), previous.closingDate) },
      deficitCents: carryBack.deficitCents,
      optionCents: carryBack.requestedCents,
    })
  // The form of the year after the closing, else the nearest one held (said in `millesime`)
  const year = Number(closing.slice(0, 4)) + 1
  const form = readNearestMillesime(year, input)
  const claim = held(carryBackClaimRefund({ asOf: closing, claimCents: carryBack.receivableCents, usedCents: 0, requestOn: closing }), 'le remboursement de la créance de report en arrière (CGI, art. 220 quinquies)', closing)
  const use = held(carryBackClaimUse({ asOf: closing, availableCents: carryBack.receivableCents, exerciceClosing: closing, taxDueCents: 0 }), 'l’imputation de la créance de report en arrière (CGI, art. 220 quinquies)', closing)
  const dates = { useFrom: use.firstClosing, refundAfter: claim.term }
  if (!form) return { lines: [], ...dates, millesime: null, notice: new LawNotHeldError(`le formulaire 2039-SD du millésime ${year}`, closing).message }
  const lines: CarryBackFormLine[] = [
    { id: 'deficit', label: 'Déficit de l’exercice (ligne 16)', euros: form.line16 },
    { id: 'previous-profit', label: 'Bénéfice déclaré de l’exercice précédent (ligne 2)', euros: Math.round(carryBack.previousProfitCents / 100) },
    { id: 'distributed', label: 'Fraction distribuée de ce bénéfice (ligne 3)', euros: Math.round(carryBack.distributedCents / 100) },
    {
      id: 'excluded',
      label: 'Bénéfice dont l’impôt a été payé par des crédits ou réductions d’impôt, part non distribuée (lignes 7 et 10)',
      euros: form.normal.line7 + form.normal.line10 + form.reduced.line7 + form.reduced.line10,
    },
    { id: 'imputation-base', label: 'Bénéfice d’imputation (ligne 12)', euros: form.normal.line12 + form.reduced.line12 },
    { id: 'legal-cap', label: 'Plafond légal', euros: Math.round(carryBackCap(closing) / 100) },
    { id: 'carried-back', label: 'Déficit reporté en arrière (ligne 17)', euros: form.line17 },
    { id: 'carried-forward', label: 'Déficit restant reportable en avant (ligne 18)', euros: form.line18 },
    { id: 'receivable', label: 'Créance née du report en arrière (ligne 19)', euros: form.line19 },
  ]
  return { lines, ...dates, millesime: { millesime: form.millesime, requestedMillesime: form.requestedMillesime }, notice: null }
}
