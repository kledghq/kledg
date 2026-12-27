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
import * as Cgi_219 from '@kledg/law/Cgi_219'
import * as Cgi_220_quinquies from '@kledg/law/Cgi_220_quinquies'
import * as Rad2039_declaration from '@kledg/law/Rad2039_declaration'
import { cents, date, isoDate, money, percentOf, UNIT } from '@kledg/law/valeurs'
import { formatBp, formatEuros } from '@/lib/utils/law-format'
import { releve2571Rates } from './acomptes'
import { applyRate, carryBackCap, corporateTaxRates, inForce, largeCompanyTurnoverCents, LawNotHeldError, mulDivRound, nonProfitAcompteTurnoverCents, parentSubsidiaryNonProfitThresholds, parentSubsidiaryThresholdBp, roundTaxToEuro } from './rules'
import { nearestHeldMillesime, type MillesimeChoice } from '@/lib/forms/millesime'
import { holdsMillesime, millesimeIn } from '@/lib/law/millesime'
import { citeAll } from '@/lib/law/text-source'

export const FORM_TITLES: Record<CorporateTaxRegime, string> = {
  simplified: 'Déclaration 2065-SD et tableau 2033-B-SD (régime simplifié)',
  normal: 'Déclaration 2065-SD et tableau 2058-A-SD (régime réel normal)',
}

/**
 * What Kledg cannot read in the books: listed with every worksheet (page,
 * PDF, CSV, MCP tool). The rates and thresholds cited are those of `asOf`
 * (the closing day), from @kledg/law (`longTermGainRate`,
 * `parentSubsidiaryRegime`, `releveDAcompte` of the 2571 modules, `lastInstalmentMinimum`,
 * `instalmentExemption`).
 */
export function notFromTheBooks(asOf: string): string[] {
  inForce(Cgi_219, 'les taux des plus-values à long terme (CGI, art. 219, I, a)', asOf)
  const bp = (d: Parameters<typeof percentOf>[0]) => Math.round(percentOf(d) * 100)
  const rate = (natureIn: Cgi_219.NatureGain) => {
    const r = Cgi_219.tauxPlusValueLongTerme({ dateAppreciationIn: date(asOf), natureIn })
    return { rateBp: bp(r.taux), costShareBp: bp(r.tauxQuotePart) }
  }
  const participation = rate(Cgi_219.NatureGain.TitresDeParticipation(UNIT))
  const nonProfit = parentSubsidiaryNonProfitThresholds(asOf)
  const rentalBp = Math.round(releve2571Rates(asOf).rentalRatePercent * 100)
  return [
    'Les opérations qui ne sont pas comptabilisées dans Kledg, et les écritures validées après la préparation.',
    'Dépenses somptuaires (chasse, pêche, yachts, résidences de plaisance) et charges non déductibles de l’article 39, 4 du CGI, dont le montant est soumis à l’approbation des associés (art. 223 quater).',
    'Amortissements excédentaires des véhicules de tourisme (CGI, art. 39, 4) : calculés pour les véhicules du registre possédés par la société et rattachés à une immobilisation. Pour un véhicule en crédit-bail ou loué plus de trois mois, la part du loyer à réintégrer est indiquée par le bailleur ; pour un véhicule hors du registre, ajoutez la ligne à la main.',
    'Avantages personnels non déductibles, rémunérations excessives, cadeaux au-delà des limites admises.',
    'Provisions non déductibles qui ne sont pas suivies dans les provisions de Kledg avec la case « non déductible » (tableau 2033-D ou 2058-B), et la neutralisation de leurs reprises déjà taxées.',
    'Amortissement d’un fonds commercial acquis auprès d’une entreprise liée ou contrôlée par la même personne physique (CGI, art. 39, 1, 2°).',
    'Taxe sur les actifs non professionnels (CGI, art. 235 ter C) : Kledg la calcule sur la valeur vénale des actifs, la part détenue par une personne physique et la base que vous saisissez (les comptes ne donnent que la valeur nette comptable) ; son annexe à la déclaration de résultat se remplit à la main.',
    'Intérêts excédentaires des comptes courants d’associés (CGI, art. 39, 1, 3°) : calculés quand vous indiquez les sommes moyennes laissées par les associés et le taux limite de l’exercice, publié chaque trimestre. Le plafonnement des charges financières nettes (art. 212 bis) est vérifié sur les comptes 661 et 762 à 768 : au-delà, Kledg le signale sans calculer l’EBITDA fiscal. La limite des intérêts versés à une entreprise liée ou associée (art. 212, I) n’est pas calculée : Kledg ne distingue pas les prêteurs du compte 6615.',
    `Plus-values à long terme imposées à ${formatBp(rate(Cgi_219.NatureGain.ResultatNetArticle238(UNIT)).rateBp)} (brevets, CGI, art. 238), ${formatBp(rate(Cgi_219.NatureGain.PartsDeCapitalRisque(UNIT)).rateBp)} (parts de fonds de capital-risque) ou ${formatBp(rate(Cgi_219.NatureGain.TitresPreponderanceImmobiliereCotes(UNIT)).rateBp)} (titres de sociétés immobilières cotées), et qualification des titres de participation : Kledg applique le taux de ${formatBp(participation.rateBp)} et la quote-part de ${formatBp(participation.costShareBp)} aux plus-values et moins-values que vous saisissez comme telles.`,
    `Dividendes d’une participation que les associés enregistrés ne montrent pas${nonProfit ? `, ou détenue entre ${formatBp(nonProfit.capitalBp)} et ${formatBp(parentSubsidiaryThresholdBp(asOf))} du capital avec ${formatBp(nonProfit.votingBp)} des droits de vote` : ''} (CGI, art. 145).`,
    'Réductions et crédits d’impôt : le crédit famille (CGI, art. 244 quater F) se saisit comme montant calculé à part, le crédit outre-mer (art. 244 quater W) se calcule sur la base saisie pour l’investissement, les autres crédits s’ajoutent comme lignes de crédit d’impôt ; Kledg place sur le 2069-RCI-SD la réduction mécénat, les crédits recherche, famille et outre-mer, et ne remplit pas le 2069-A-SD case par case. La réduction mécénat est calculée à partir des dons saisis, le crédit d’impôt recherche et innovation à partir des dépenses saisies par catégorie (les catégories que Kledg ne propose pas se saisissent comme une ligne de crédit d’impôt). Kledg ne suit pas les créances de crédit d’impôt recherche des exercices antérieurs.',
    'État de suivi des plus-values en sursis d’imposition et registre des plus-values sur biens non amortissables (CGI, art. 54 septies), après une fusion, un apport partiel d’actif, une scission ou un apport de titres : Kledg le rappelle quand des plus-values de fusion ou d’apport sont saisies sur le 2059-B-SD ou des déficits transférés sur l’impôt, sans le préparer.',
    'Formulaire 2039-SD du report en arrière d’un déficit : Kledg en calcule les montants (déficit, bénéfice d’imputation, déficit reporté, créance, CGI, art. 220 quinquies) sans reproduire ses cases. Régimes d’exonération (zones, jeunes entreprises innovantes), intégration fiscale.',
    `Contribution sur les revenus locatifs : Kledg applique ${formatBp(rentalBp)} aux loyers des locaux décrits comme donnés en location (immeubles achevés depuis quinze ans au moins, hors TVA), lus dans leur compte de produits, ou aux loyers que vous indiquez comme soumis ; un compte partagé par plusieurs locaux demande le loyer de chacun. Estimation de l’impôt de l’exercice en cours pour le dernier acompte des sociétés dont le chiffre d’affaires atteint ${formatEuros(largeCompanyTurnoverCents(asOf))}, dispense d’acomptes des organismes sans but lucratif (chiffre d’affaires inférieur à ${formatEuros(nonProfitAcompteTurnoverCents(asOf))}) ou imposés au taux de l’article 219 bis, contributions exceptionnelles sur les relevés d’acompte (2571 lignes B07 à B11) et contribution des entreprises de transport maritime (2572 partie VI). La contribution exceptionnelle des grandes entreprises est calculée sur le chiffre d’affaires des comptes 70, non sur celui réalisé en France ni sur celui du groupe, et son versement anticipé se saisit dans les lignes ajoutées à la main.`,
    'Taxes annuelles sur les véhicules de tourisme (émissions de CO2 et de polluants, CIBS, art. L. 421-94 et suivants) : calculées à partir du registre des véhicules. Ne sont pas calculés les véhicules de salariés ou de dirigeants dont la société rembourse les frais (barème kilométrique et minoration), la taxe incitative des flottes de 100 véhicules et plus, la taxe sur les véhicules lourds.',
  ]
}

/** The sources of the worksheet of an exercice closed on `asOf`, the articles in their version in force that day. */
export function sourcesFor(regime: CorporateTaxRegime, asOf: string): CorporateTaxSource[] {
  const s = CORPORATE_TAX_SOURCES
  return citeAll(asOf, [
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
  ])
}

/** A box of form 2039-SD outside the columns (lines 15 to 20), whole euros. */
export interface CarryBackFormLine2039 {
  line: string
  label: string
  euros: number
}

/** A figure of form 2039-SD (report en arrière de déficit), in whole euros. */
export interface CarryBackFormLine {
  id: 'deficit' | 'previous-profit' | 'distributed' | 'excluded' | 'imputation-base' | 'legal-cap' | 'carried-back' | 'carried-forward' | 'receivable'
  label: string
  euros: number
}

/** A line of the 2039-SD with a box in each column (25 % and 15 %, lines 2 to 14), whole euros. */
export interface CarryBackFormColumnLine {
  line: string
  label: string
  normal: number
  reduced: number
}

export interface CarryBackForm {
  /** The figures the worksheet shows (deficit, imputation base, carried back, claim...). */
  lines: CarryBackFormLine[]
  /** The rates of the two columns (line 1), in basis points: the rates the profit of the exercice before bore (CGI art. 219, I). */
  rates: { normalBp: number; reducedBp: number } | null
  /** Lines 2 to 14 of cadre I and II, box by box in each column. */
  columns: CarryBackFormColumnLine[]
  /** Lines 15 to 20 (cadres II to V), one box each. */
  boxes: CarryBackFormLine2039[]
  /**
   * How the distributed part (line 3) and the profit whose tax was paid with credits (line 5) were shared between the
   * columns: typed for the 15 % column, else in proportion of the profit of each column.
   */
  split: 'typed' | 'prorata'
  /** Exercices whose IS the créance may pay: closed from `useFrom` to `refundAfter` (`carryBackClaimUse`, CGI art. 220 quinquies, I, fifth paragraph). */
  useFrom: string
  /** End of the five years after the year of the closing: the créance not used by then is refunded (`carryBackClaimRefund`, same paragraph). */
  refundAfter: string
  /** The millésime of the form filled: the year after the closing, else the nearest one held (lib/forms/millesime.ts); null when none is held. */
  millesime: MillesimeChoice | null
  /** A notice (French): @kledg/law holds no millésime of the form (no lines). */
  notice: string | null
}

/**
 * The figures of form 2039-SD (report en arrière de déficit), from
 * `declaration` of the Rad2039 module: the millésime is the year after the closing
 * (the form is filed with the return), the latest one held for a later
 * closing. The profit of the exercice before goes in its two columns as it
 * was taxed (25 % and 15 %, CGI art. 219, I); what the user took off it as
 * distributed (line 3) and as paid with credits (line 5, the tax at the
 * rate of the column) goes in the 15 % column for the part the user typed
 * for it (manual kinds carry-back-distributed-reduced and
 * carry-back-excluded-reduced), the rest in the 25 % column; when nothing
 * is typed for the 15 % column, both are shared in proportion of the
 * profit of each column (`split` says which). Every box of lines 2 to 20
 * is given by column (`columns`, lines 2 to 14) and alone (`boxes`, 15 to
 * 20). Lines 4 (credits on investment income) and 8 (RES credit) are not
 * held by Kledg: 0. Null without the option or when the previous profit is
 * not known.
 * Sources: form and notice 2039-SD 2027; CGI art. 220 quinquies, I
 * (`Cgi_220_quinquies`);
 * BOI-IS-DEF-20-10 § 180.
 */
export function carryBackForm2039(
  carryBack: CorporateTaxComputation['carryBack'],
  closing: string,
  reducedColumn: { distributedCents: number | null; excludedCents: number | null } = { distributedCents: null, excludedCents: null },
): CarryBackForm | null {
  if (!carryBack || !carryBack.previousKnown || !carryBack.previous) return null
  const previous = carryBack.previous
  const rates = corporateTaxRates(previous.closingDate)
  const total = previous.normalProfitCents + previous.reducedProfitCents
  // The part of the 15 % column typed (within its profit and the total), the 25 % column the rest; else in proportion of their profit
  const typed = reducedColumn.distributedCents !== null || reducedColumn.excludedCents !== null
  const split = (cents: number, reducedTyped: number | null) => {
    if (typed) {
      const reduced = Math.min(Math.max(reducedTyped ?? 0, 0), cents, previous.reducedProfitCents)
      return { normal: Math.min(cents - reduced, previous.normalProfitCents), reduced }
    }
    const normal = total > 0 ? mulDivRound(Math.min(cents, total), previous.normalProfitCents, total) : 0
    return { normal, reduced: Math.min(cents - normal, previous.reducedProfitCents) }
  }
  const distributed = split(carryBack.distributedCents, reducedColumn.distributedCents)
  const excluded = split(carryBack.excludedCents, reducedColumn.excludedCents)
  // Line 5: the IS paid with credits, the profit of the column at its rate
  const credits = { normal: roundTaxToEuro(applyRate(excluded.normal, rates.normalBp), previous.closingDate), reduced: roundTaxToEuro(applyRate(excluded.reduced, rates.reducedBp), previous.closingDate) }
  // The form of the year after the closing, else the nearest one held (said in `millesime`)
  const year = Number(closing.slice(0, 4)) + 1
  const heldMillesime = nearestHeldMillesime(year, (millesime) => holdsMillesime(Rad2039_declaration, millesime))
  const r = heldMillesime
    ? Rad2039_declaration.declaration({
        millesimeIn: millesimeIn(Rad2039_declaration, heldMillesime.millesime, '2039-SD'),
        dateClotureIn: date(closing),
        beneficeNormalIn: money(previous.normalProfitCents, 'normalProfitCents'),
        distributionsNormalIn: money(distributed.normal, 'distributed.normal'),
        creditsRevenusMobiliersNormalIn: money(0),
        autresCreditsNormalIn: money(credits.normal, 'credits.normal'),
        creditResNormalIn: money(0),
        beneficeReduitIn: money(previous.reducedProfitCents, 'reducedProfitCents'),
        distributionsReduitIn: money(distributed.reduced, 'distributed.reduced'),
        creditsRevenusMobiliersReduitIn: money(0),
        autresCreditsReduitIn: money(credits.reduced, 'credits.reduced'),
        creditResReduitIn: money(0),
        deficitIn: money(carryBack.deficitCents, 'deficitCents'),
        montantOptionIn: money(carryBack.requestedCents, 'optionCents'),
        optionExclueIn: carryBack.optionExcluded,
        creditResExerciceNIn: money(0),
      })
    : null
  const euros = (m: Parameters<typeof cents>[0]) => cents(m) / 100
  const columnOf = (c: Rad2039_declaration.Colonne, l13: Parameters<typeof cents>[0], l14: Parameters<typeof cents>[0]) => ({
    line6: euros(c.ligne6), line7: euros(c.ligne7), line9: euros(c.ligne9), line10: euros(c.ligne10),
    line11: euros(c.ligne11), line12: euros(c.ligne12), line13: euros(l13), line14: euros(l14),
  })
  const form = r && heldMillesime
    ? {
        ...heldMillesime,
        normal: columnOf(r.normal, r.ligne13Normal, r.ligne14Normal),
        reduced: columnOf(r.reduit, r.ligne13Reduit, r.ligne14Reduit),
        line15: euros(r.ligne15), line16: euros(r.ligne16), line17: euros(r.ligne17),
        line18: euros(r.ligne18), line19: euros(r.ligne19), line20: euros(r.ligne20),
      }
    : null
  inForce(Cgi_220_quinquies, 'le remboursement de la créance de report en arrière (CGI, art. 220 quinquies)', closing)
  const claim = Cgi_220_quinquies.remboursementDeLaCreance({ dateAppreciationIn: date(closing), creanceIn: money(carryBack.receivableCents), creanceUtiliseeIn: money(0), dateDemandeIn: date(closing), procedureOuverteIn: false, procedureDeConciliationIn: false })
  const use = Cgi_220_quinquies.utilisationDeLaCreance({ dateAppreciationIn: date(closing), creanceDisponibleIn: money(carryBack.receivableCents), dateClotureExerciceIn: date(closing), impotDuIn: money(0) })
  const dates = { useFrom: isoDate(use.premiereCloture), refundAfter: isoDate(claim.dateTerme) }
  const splitKind = typed ? ('typed' as const) : ('prorata' as const)
  if (!form) return { lines: [], rates: null, columns: [], boxes: [], split: splitKind, ...dates, millesime: null, notice: new LawNotHeldError(`le formulaire 2039-SD du millésime ${year}`, closing).message }
  const euro = (cents: number) => Math.round(cents / 100)
  const column = (line: string, label: string, normal: number, reduced: number): CarryBackFormColumnLine => ({ line, label, normal, reduced })
  const columns: CarryBackFormColumnLine[] = [
    column('2', 'Bénéfice déclaré de l’exercice N-1 imposé au taux de la colonne', euro(previous.normalProfitCents), euro(previous.reducedProfitCents)),
    column('3', 'Distributions effectuées par prélèvement sur ce bénéfice', euro(distributed.normal), euro(distributed.reduced)),
    column('4', 'IS acquitté au moyen de crédits d’impôt attachés aux revenus mobiliers', 0, 0),
    column('5', 'IS acquitté au moyen des autres crédits ou réductions d’impôt', euro(credits.normal), euro(credits.reduced)),
    column('6', 'Total des lignes 4 et 5 divisé par le taux de la colonne', form.normal.line6, form.reduced.line6),
    column('7', 'Ligne 6 x [(ligne 2 - ligne 3) : ligne 2]', form.normal.line7, form.reduced.line7),
    column('8', 'Crédit d’impôt rachat d’une entreprise par ses salariés (articles 220 quater et 220 quater A)', 0, 0),
    column('9', 'Ligne 8 divisée par le taux de la colonne', form.normal.line9, form.reduced.line9),
    column('10', 'Ligne 9 x [(ligne 2 - ligne 3 - ligne 7) : ligne 2]', form.normal.line10, form.reduced.line10),
    column('11', 'Montant du bénéfice exclu (lignes 3, 7 et 10)', form.normal.line11, form.reduced.line11),
    column('12', 'Bénéfice d’imputation (ligne 2 - ligne 11)', form.normal.line12, form.reduced.line12),
    column('13', 'Fraction du déficit reporté en arrière', form.normal.line13, form.reduced.line13),
    column('14', 'Créance (ligne 13 x taux de la colonne)', form.normal.line14, form.reduced.line14),
  ]
  const boxes: CarryBackFormLine2039[] = [
    { line: '15', label: 'Montant du déficit reporté en arrière (total des lignes 13)', euros: form.line15 },
    { line: '16', label: 'Montant du déficit constaté au titre de l’exercice', euros: form.line16 },
    { line: '17', label: 'Montant du déficit reporté en arrière (ligne 15)', euros: form.line17 },
    { line: '18', label: 'Montant du déficit reportable en avant (ligne 16 - ligne 17)', euros: form.line18 },
    { line: '19', label: 'Montant de la créance (total des lignes 14)', euros: form.line19 },
    { line: '20', label: 'Crédit d’impôt rachat d’une entreprise par ses salariés obtenu au titre de l’exercice N', euros: form.line20 },
  ]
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
  return { lines, rates, columns, boxes, split: splitKind, ...dates, millesime: { millesime: form.millesime, requestedMillesime: form.requestedMillesime }, notice: null }
}
