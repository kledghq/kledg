/**
 * Allocation of the previous year's result (affectation du résultat), as
 * voted by the shareholders. Pure: amounts in cents, no database access.
 *
 * Sources:
 * - Code de commerce art. L. 232-10 (LEGIARTI000051322888; SARL and sociétés
 *   par actions: SA, SAS, SASU, SCA): on the year's profit, less prior
 *   losses, at least one twentieth (5 %) goes to the legal reserve (1061),
 *   until the reserve reaches one tenth of the share capital. The twentieth
 *   and the tenth are rounded up to the cent ("un vingtième au moins",
 *   "atteint le dixième").
 * - Code de commerce art. L. 232-11 (LEGIARTI000006229026):
 *   - al. 1: the distributable profit is the year's profit, less prior
 *     losses and the sums the law or the statuts send to reserves (legal
 *     reserve, réserves statutaires 1063), plus the report à nouveau
 *     bénéficiaire;
 *   - al. 2: the meeting may also distribute sums drawn on the reserves at
 *     its disposal (autres réserves, 1068), the decision naming the reserve
 *     accounts drawn on; dividends are taken first on the distributable
 *     profit of the year;
 *   - al. 3: no distribution when the capitaux propres are, or would become
 *     after it, lower than the capital plus the reserves the law or the
 *     statuts do not allow to distribute (legal reserve 1061, réserves
 *     indisponibles 1062, réserves statutaires 1063, écart de réévaluation
 *     105, al. 4).
 * - PCG art. 1211-10, 1211-11, 1211-12, 1214-45: the accounts of the entry,
 *   120 / 129 (result), 1061 (réserve légale), 1063 (réserves statutaires ou
 *   contractuelles), 1068 (autres réserves), 110 / 119 (report à nouveau
 *   créditeur / débiteur), 1209 (acomptes sur dividendes), 457 (dividendes à
 *   payer), given by @kledg/law (`Pcg_1211_12.soldeDuResultat`,
 *   `Pcg_1211_10.reserve`, `Pcg_1214_45.dividendesAPayer`, `Pcg_1211_12.affectation`).
 *
 * A profit goes, in this order, to the legal reserve, the statutory
 * reserves, the dividends, the other reserves, then to clear a debit report
 * à nouveau (119), the rest to 110. A loss goes to 119.
 *
 * - Code de commerce art. L. 232-12 (LEGIARTI000006229027): al. 1, the
 *   dividend voted after the approval of the accounts stays within the
 *   distributable sums (`Ccom_l232_12.dividende`); al. 2, an interim dividend
 *   (1209) needs a balance sheet certified by a commissaire aux comptes
 *   showing a profit and stays within it (`Ccom_l232_12.acompteSurDividendes`),
 *   otherwise it is a fictitious dividend (L. 242-6, 1°, applied to the SAS
 *   by L. 244-1). Kledg books no interim dividend itself: it finds them on
 *   1209 and warns when no commissaire aux comptes is recorded for the
 *   exercice.
 *
 * The forms subject to the legal reserve, the legal reserve, the
 * distributable profit, the limit of al. 3 and the dividend checks are the
 * Catala rules of @kledg/law (`Ccom_l232_10.societeSoumise`, `Ccom_l232_10.reserveLegale`,
 * `Ccom_l232_11.beneficeDistribuable`, `Ccom_l232_11.limiteDeDistribution`, `Ccom_l232_12.dividende`,
 * `Ccom_l232_12.acompteSurDividendes`), read on the day of the allocation decision (`asOf`,
 * yyyy-mm-dd); a day before the first version they hold throws. The
 * remuneration simulator, a client component, imports this module by named
 * imports only.
 */

import * as Pcg_1211_10 from '@kledg/law/Pcg_1211_10'
import * as Pcg_1211_12 from '@kledg/law/Pcg_1211_12'
import * as Pcg_1214_45 from '@kledg/law/Pcg_1214_45'
import { money, UNIT, cents, date, textInForce, type Unit } from '@kledg/law/valeurs'
import * as Ccom_l232_12 from '@kledg/law/Ccom_l232_12'
import * as Ccom_l232_10 from '@kledg/law/Ccom_l232_10'
import * as Ccom_l232_11 from '@kledg/law/Ccom_l232_11'
import { listed } from '@/lib/accounting/pcg-labels'
import { isLegalType, type LegalType } from '@/lib/companies/legal-forms'

export interface AllocationBalances {
  /** Result to allocate: credit balance of 120 minus debit balance of 129. */
  resultCents: number
  /** Current legal reserve (credit balance of 1061). */
  legalReserveCents: number
  /** Share capital (credit balance of 101). */
  capitalCents: number
  /** Report à nouveau créditeur (credit balance of 110). */
  retainedEarningsCents: number
  /** Report à nouveau débiteur, prior losses (debit balance of 119). */
  priorLossesCents: number
  /** Interim dividends already paid out of this result (debit balance of 1209, PCG art. 1211-12); 0 when none. */
  interimDividendsCents?: number
  /**
   * The interim dividends were paid on a balance sheet certified by a
   * commissaire aux comptes (L. 232-12, al. 2): true when the company has
   * one for the exercice; false or not given, a warning when 1209 holds
   * interim dividends.
   */
  interimCertifiedBalanceSheet?: boolean
  /**
   * Capitaux propres before the distribution, the result to allocate
   * included (classes 10 to 14): the limit of L. 232-11 al. 3 is checked
   * when given.
   */
  equityCents?: number
  /**
   * Reserves the law or the statuts do not allow to distribute, before this
   * allocation: credit balances of 1061, 1062, 1063 and 105. Default: the
   * legal reserve.
   */
  nonDistributableReservesCents?: number
  /** Reserves at the meeting's disposal (credit balance of 1068): the most a distribution may draw on them, when given. */
  freeReservesCents?: number
}

export interface AllocationChoice {
  /** Dividends taken on the distributable profit of the year. */
  dividendsCents: number
  otherReservesCents: number
  /** Sums the statuts send to reserves (réserves statutaires, 1063), taken before the distributable profit (L. 232-11 al. 1). */
  statutoryReservesCents?: number
  /** Distribution drawn on the autres réserves (1068), on top of the dividends taken on the profit (L. 232-11 al. 2). */
  fromReservesCents?: number
}

export interface AllocationPlan {
  resultCents: number
  /** Whether the legal reserve rule applies (SARL, EURL, SA, SAS, SASU, SCA). */
  legalReserveRequired: boolean
  legalReserveCents: number
  /** Most the shareholders may distribute (L. 232-11). */
  distributableCents: number
  dividendsCents: number
  otherReservesCents: number
  /** Allocation to the réserves statutaires (1063). */
  statutoryReservesCents: number
  /** Distribution drawn on the autres réserves (1068). */
  fromReservesCents: number
  /**
   * Most that may be distributed in all (dividends and reserves, interim
   * dividends already paid left out) without the capitaux propres falling
   * below the capital plus the non-distributable reserves (L. 232-11 al. 3);
   * null when the capitaux propres are not given.
   */
  maxDistributionCents: number | null
  /** Part of the profit that clears prior losses (119). */
  priorLossesClearedCents: number
  /** Rest to report à nouveau: 110 (credit) when positive, 119 (debit) for a loss. */
  retainedEarningsCents: number
  lines: Array<{ code: string; debitCents: number; creditCents: number }>
  /** What blocks the allocation. */
  errors: string[]
  /** What the allocation books anyway but the user must look at (interim dividends without a certified balance sheet). */
  warnings: string[]
}

/**
 * Whether the company funds a legal reserve (Code de commerce L. 232-10:
 * SARL and sociétés par actions, EURL, SELARL, SASU, SELAS included), on
 * the day of the decision. A form the law does not list (none set) does
 * not; a day before the first version of L. 232-10 throws.
 */
export function legalReserveApplies(legalType: string | null | undefined, asOf: string): boolean {
  if (!legalType || !isLegalType(legalType)) return false
  if (!textInForce(Ccom_l232_10, asOf)) throw new RangeError(`No version of Code de commerce art. L232-10 on ${asOf}`)
  return Ccom_l232_10.societeSoumise({ dateAppreciationIn: date(asOf), formeIn: FORME_SOCIALE[legalType](UNIT) }).soumise
}

/** Kledg's legal types as the forms of C. com. L232-10 (Ccom_l232_10.FormeSociale). */
const FORME_SOCIALE: Record<LegalType, (v: Unit) => Ccom_l232_10.FormeSociale> = {
  SARL: Ccom_l232_10.FormeSociale.SocieteAResponsabiliteLimitee,
  EURL: Ccom_l232_10.FormeSociale.EntrepriseUnipersonnelleAResponsabiliteLimitee,
  SELARL: Ccom_l232_10.FormeSociale.SocieteDExerciceLiberalAResponsabiliteLimitee,
  SA: Ccom_l232_10.FormeSociale.SocieteAnonyme,
  SAS: Ccom_l232_10.FormeSociale.SocieteParActionsSimplifiee,
  SASU: Ccom_l232_10.FormeSociale.SocieteParActionsSimplifieeUnipersonnelle,
  SELAS: Ccom_l232_10.FormeSociale.SocieteDExerciceLiberalParActionsSimplifiee,
  SCA: Ccom_l232_10.FormeSociale.SocieteEnCommanditeParActions,
  SNC: Ccom_l232_10.FormeSociale.SocieteEnNomCollectif,
  SCS: Ccom_l232_10.FormeSociale.SocieteEnCommanditeSimple,
  SCI: Ccom_l232_10.FormeSociale.SocieteCivile,
  EI: Ccom_l232_10.FormeSociale.EntrepreneurIndividuel,
}

/** Accounts of the allocation entry (PCG art. 1211-10, 1211-11, 1211-12, 1214-45), from @kledg/law. */
/** Where the remainder of a company goes (PCG art. 1211-12, Pcg_1211_12.affectation): 110 (positive) or 119 (negative). */
function remainderAccount(remainderCents: number): string {
  return String(Pcg_1211_12.affectation({ entiteIn: Pcg_1211_12.FormeDeLEntite.Societe(UNIT), reliquatIn: money(remainderCents, 'remainderCents'), comptes110Et119OuvertsIn: true }).compte)
}

/** The result account of a company (Pcg_1211_12.soldeDuResultat, 120 and 129, 110 and 119 open), with its label. */
const companyResult = (profit: boolean) => Pcg_1211_12.soldeDuResultat({ formeIn: Pcg_1211_12.FormeDeLEntite.Societe(UNIT), beneficeIn: profit, comptes120Et129In: true, comptes110Et119In: true })
/** The subdivision of 106 of a reserve (Pcg_1211_10.reserve), with its label. */
const reserveAccount = (nature: Pcg_1211_10.NatureDeReserve) => listed(Pcg_1211_10.reserve({ reserveIn: nature }).subdivision)
/** Dividends decided on the result: 457 credited (Pcg_1214_45.dividendesAPayer). */
const dividendsPayable = () => listed(Pcg_1214_45.dividendesAPayer({ origineIn: Pcg_1214_45.Origine.ResultatDeLExercice(UNIT), distributionInterditeIn: false }).compteCredite)

function allocationAccounts() {
  const profit = companyResult(true)
  return {
    profit: listed(profit.compteDuResultat),
    loss: listed(companyResult(false).compteDuResultat),
    legalReserve: reserveAccount(Pcg_1211_10.NatureDeReserve.ReserveLegale(UNIT)),
    statutoryReserves: reserveAccount(Pcg_1211_10.NatureDeReserve.ReservesStatutairesOuContractuelles(UNIT)),
    otherReserves: reserveAccount(Pcg_1211_10.NatureDeReserve.AutresReserves(UNIT)),
    interimDividends: listed(profit.compteDesAcomptesSurDividendes),
    dividendsPayable: dividendsPayable(),
    /** Report à nouveau créditeur (110) and débiteur (119): where a positive or negative remainder goes. */
    retainedEarnings: remainderAccount(1),
    priorLosses: remainderAccount(-1),
  }
}

/** Label of each account the allocation entry may use, from the PCG list of @kledg/law. */
export function allocationAccountLabels(): Record<string, string> {
  const a = companyResult(true)
  const l = companyResult(false)
  return Object.fromEntries(
    [
      listed(a.compteDuResultat),
      listed(l.compteDuResultat),
      listed(a.compteDuSoldeNonAffecte),
      listed(l.compteDuSoldeNonAffecte),
      reserveAccount(Pcg_1211_10.NatureDeReserve.ReserveLegale(UNIT)),
      reserveAccount(Pcg_1211_10.NatureDeReserve.ReservesStatutairesOuContractuelles(UNIT)),
      reserveAccount(Pcg_1211_10.NatureDeReserve.AutresReserves(UNIT)),
      listed(a.compteDesAcomptesSurDividendes),
      dividendsPayable(),
    ].map(
      (r) => [r.number, r.label]
    )
  )
}

/**
 * Legal reserve to set aside: 5 % of the profit less prior losses, up to
 * 10 % of the capital. Both are rounded up to the cent: a reserve one cent
 * short of the tenth has not reached it (capital of 1 000,05 €: the tenth is
 * 100,01 €, not 100,00 €).
 */
export function legalReserveFor(balances: AllocationBalances, asOf: string): number {
  if (!textInForce(Ccom_l232_10, asOf)) throw new RangeError(`No version of Code de commerce art. L232-10 on ${asOf}`)
  const law = Ccom_l232_10.reserveLegale({
    dateAppreciationIn: date(asOf),
    societeSoumiseIn: true,
    beneficeIn: money(balances.resultCents, 'profitCents'),
    pertesAnterieuresIn: money(Math.max(0, balances.priorLossesCents), 'priorLossesCents'),
    reserveLegaleIn: money(balances.legalReserveCents, 'legalReserveCents'),
    capitalSocialIn: money(balances.capitalCents, 'shareCapitalCents'),
  })
  return cents(law.dotationMinimale)
}

/** Distributable profit of L. 232-11 al. 1, at least 0. */
function distributableFor(balances: AllocationBalances, reserveAllocationsCents: number, asOf: string): number {
  if (!textInForce(Ccom_l232_11, asOf)) throw new RangeError(`No version of Code de commerce art. L232-11 on ${asOf}`)
  const law = Ccom_l232_11.beneficeDistribuable({
    dateAppreciationIn: date(asOf),
    beneficeIn: money(balances.resultCents, 'profitCents'),
    pertesAnterieuresIn: money(balances.priorLossesCents, 'priorLossesCents'),
    dotationsAuxReservesIn: money(reserveAllocationsCents, 'reserveAllocationsCents'),
    reportBeneficiaireIn: money(balances.retainedEarningsCents, 'retainedEarningsCents'),
  })
  return cents(law.beneficeDistribuable)
}

/**
 * L. 232-11 al. 3: the most that may still be distributed without the
 * capitaux propres falling below the capital plus the non-distributable
 * reserves, the reserves this allocation sets aside (legal, statutory)
 * included. Null when the capitaux propres are not given.
 */
export function maxDistributionFor(balances: AllocationBalances, asOf: string, newNonDistributableCents = 0): number | null {
  if (balances.equityCents === undefined) return null
  if (!textInForce(Ccom_l232_11, asOf)) throw new RangeError(`No version of Code de commerce art. L232-11 on ${asOf}`)
  const law = Ccom_l232_11.limiteDeDistribution({
    dateAppreciationIn: date(asOf),
    capitauxPropresIn: money(balances.equityCents, 'equityCents'),
    capitalSocialIn: money(balances.capitalCents, 'shareCapitalCents'),
    reservesNonDistribuablesIn: money((balances.nonDistributableReservesCents ?? balances.legalReserveCents) + newNonDistributableCents, 'nonDistributableReservesCents'),
    distributionIn: money(0),
  })
  return cents(law.distributionMaximale)
}

const euros = (cents: number) =>
  `${(cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`

/** L. 232-12, al. 1: the dividend voted with the approved accounts stays within the distributable sums. */
function dividendWithin(distributableCents: number, dividendCents: number, asOf: string): boolean {
  if (!textInForce(Ccom_l232_12, asOf)) throw new RangeError(`No version of Code de commerce art. L232-12 on ${asOf}`)
  if (dividendCents < 0) throw new RangeError(`dividendCents must be zero or more, got ${dividendCents}`)
  const law = Ccom_l232_12.dividende({ dateAppreciationIn: date(asOf), comptesApprouvesIn: true, sommesDistribuablesIn: money(distributableCents), dividendeIn: money(dividendCents) })
  // A dividend of zero is not "allowed" (nothing distributed) but not fictitious either
  return !law.dividendeFictif
}

/**
 * L. 232-12, al. 2: the interim dividends found on 1209, against the
 * distributable sums of the approved accounts (the profit of the certified
 * interim balance sheet is not in the books; one above the final sums is
 * already refused as a dividend above them). A warning, in French, when the
 * law calls them fictitious: no certified balance sheet recorded.
 */
function interimDividendWarning(balances: AllocationBalances, interimCents: number, profitCents: number, asOf: string): string | null {
  if (interimCents <= 0) return null
  if (!textInForce(Ccom_l232_12, asOf)) throw new RangeError(`No version of Code de commerce art. L232-12 on ${asOf}`)
  const law = Ccom_l232_12.acompteSurDividendes({
    dateAppreciationIn: date(asOf),
    bilanCertifieIn: balances.interimCertifiedBalanceSheet === true,
    beneficeIn: money(Math.max(profitCents, 0)),
    acomptesDejaDistribuesIn: money(0),
    acompteIn: money(interimCents),
  })
  if (!law.dividendeFictif) return null
  if (balances.interimCertifiedBalanceSheet !== true) {
    return `Des acomptes sur dividendes de ${euros(interimCents)} ont été versés (compte 1209) sans commissaire aux comptes indiqué pour l'exercice\u00a0: un acompte n'est permis que sur un bilan certifié par un commissaire aux comptes faisant apparaître un bénéfice, et dans la limite de ce bénéfice. Sinon, c'est un dividende fictif (Code de commerce art. L. 232-12, al. 2, et L. 242-6, 1°).`
  }
  return `Les acomptes sur dividendes (${euros(interimCents)}, compte 1209) dépassent le bénéfice distribuable (${euros(cents(law.plafond))})\u00a0: au-delà, c'est un dividende fictif (Code de commerce art. L. 232-12, al. 2, et L. 242-6, 1°).`
}

export function planAllocation(
  balances: AllocationBalances,
  choice: AllocationChoice,
  /** asOf: day of the allocation decision (yyyy-mm-dd). */
  options: { legalReserveRequired: boolean; asOf: string }
): AllocationPlan {
  const { asOf } = options
  const errors: string[] = []
  const lines: AllocationPlan['lines'] = []
  const accounts = allocationAccounts()
  const statutory = choice.statutoryReservesCents ?? 0
  const fromReserves = choice.fromReservesCents ?? 0
  const plan: AllocationPlan = {
    resultCents: balances.resultCents,
    legalReserveRequired: options.legalReserveRequired,
    legalReserveCents: 0,
    distributableCents: 0,
    dividendsCents: 0,
    otherReservesCents: 0,
    statutoryReservesCents: 0,
    fromReservesCents: 0,
    maxDistributionCents: maxDistributionFor(balances, asOf),
    priorLossesClearedCents: 0,
    retainedEarningsCents: 0,
    lines,
    errors,
    warnings: [],
  }
  if (choice.dividendsCents < 0 || choice.otherReservesCents < 0 || statutory < 0 || fromReserves < 0) {
    errors.push('Les montants affectés ne peuvent pas être négatifs.')
    return plan
  }
  if (balances.resultCents === 0) {
    errors.push("Aucun résultat à affecter : les comptes 120 et 129 sont soldés (le résultat a peut-être déjà été affecté).")
    return plan
  }
  // L. 232-11 al. 2: sums drawn on the reserves at the meeting's disposal, within their balance
  if (fromReserves > 0 && balances.freeReservesCents !== undefined && fromReserves > balances.freeReservesCents) {
    errors.push(
      `Le prélèvement sur les autres réserves (${euros(fromReserves)}) dépasse leur solde (${euros(Math.max(0, balances.freeReservesCents))}, compte 1068).`
    )
  }
  const interim = balances.interimDividendsCents ?? 0
  /** L. 232-11 al. 3: interim dividends already paid have left the capitaux propres, the rest of the distribution must fit. */
  const checkDistributionLimit = (newNonDistributableCents: number) => {
    const max = maxDistributionFor(balances, asOf, newNonDistributableCents)
    plan.maxDistributionCents = max
    const remaining = choice.dividendsCents + fromReserves - interim
    if (max !== null && remaining > 0 && remaining > max) {
      errors.push(
        `La distribution (${euros(remaining)}) ferait passer les capitaux propres sous le montant du capital augmenté des réserves non distribuables\u00a0: ${euros(max)} au plus peuvent être distribués (Code de commerce art. L. 232-11, al. 3).`
      )
    }
  }

  if (balances.resultCents < 0) {
    if (choice.dividendsCents > 0 || choice.otherReservesCents > 0 || statutory > 0) {
      errors.push('Une perte ne peut pas être distribuée ni mise en réserve : elle est reportée à nouveau (compte 119).')
    }
    const loss = -balances.resultCents
    plan.retainedEarningsCents = balances.resultCents
    const interimWarning = interimDividendWarning(balances, interim, Math.max(0, balances.resultCents - balances.priorLossesCents + balances.retainedEarningsCents) + fromReserves, asOf)
    if (interimWarning) plan.warnings.push(interimWarning)
    lines.push({ code: accounts.priorLosses, debitCents: loss, creditCents: 0 }, { code: accounts.loss.number, debitCents: 0, creditCents: loss })
    if (fromReserves > 0) {
      // Dividends come first out of the distributable profit: a report à nouveau bénéficiaire above the loss is one
      if (balances.resultCents - balances.priorLossesCents + balances.retainedEarningsCents > 0) {
        errors.push(
          "Le report à nouveau bénéficiaire dépasse la perte\u00a0: les dividendes se prélèvent par priorité sur ce bénéfice distribuable (Code de commerce art. L. 232-11, al. 2), ce que Kledg ne comptabilise pas pour un exercice déficitaire. Passez l'écriture de distribution à la main."
        )
      }
      checkDistributionLimit(0)
      plan.fromReservesCents = fromReserves
      if (errors.length === 0) {
        lines.push(
          { code: accounts.otherReserves.number, debitCents: fromReserves, creditCents: 0 },
          { code: accounts.dividendsPayable.number, debitCents: 0, creditCents: fromReserves }
        )
      }
    }
    return plan
  }

  const legal = options.legalReserveRequired ? legalReserveFor(balances, asOf) : 0
  const distributable = distributableFor(balances, legal + statutory, asOf)
  plan.legalReserveCents = legal
  plan.distributableCents = distributable
  plan.dividendsCents = choice.dividendsCents
  plan.otherReservesCents = choice.otherReservesCents
  plan.statutoryReservesCents = statutory
  plan.fromReservesCents = fromReserves
  const interimWarning = interimDividendWarning(balances, interim, distributable + fromReserves, asOf)
  if (interimWarning) plan.warnings.push(interimWarning)

  if (!dividendWithin(distributable, choice.dividendsCents, asOf)) {
    errors.push(
      `Les dividendes (${euros(choice.dividendsCents)}) dépassent le bénéfice distribuable (${euros(distributable)}, Code de commerce art. L. 232-11).`
    )
  } else if (fromReserves > 0 && choice.dividendsCents < distributable) {
    errors.push(
      `Les dividendes se prélèvent par priorité sur le bénéfice distribuable de l'exercice (Code de commerce art. L. 232-11, al. 2)\u00a0: distribuez d'abord ce bénéfice (${euros(distributable)}) avant de prélever sur les réserves.`
    )
  }
  checkDistributionLimit(legal + statutory)
  // This allocation spends the year's profit; dividends taken on the
  // existing report à nouveau come out of 110.
  let rest = balances.resultCents - legal - statutory - choice.otherReservesCents
  if (rest < 0) {
    errors.push(
      `Les réserves (${euros(legal + statutory + choice.otherReservesCents)}) dépassent le bénéfice de l'exercice (${euros(balances.resultCents)}).`
    )
    return plan
  }
  const fromProfit = Math.min(choice.dividendsCents, rest)
  const fromRetained = choice.dividendsCents - fromProfit
  rest -= fromProfit
  const cleared = Math.min(rest, balances.priorLossesCents)
  rest -= cleared
  plan.priorLossesClearedCents = cleared
  plan.retainedEarningsCents = rest - fromRetained
  if (errors.length > 0) return plan

  // Interim dividends already paid are part of the dividend voted: they settle 1209, only the rest goes to 457
  const distributed = choice.dividendsCents + fromReserves
  if (interim > distributed) {
    errors.push(
      `Les dividendes votés (${euros(distributed)}) doivent couvrir les acomptes sur dividendes déjà versés (${euros(interim)}, compte 1209).`
    )
    return plan
  }

  lines.push({ code: accounts.profit.number, debitCents: balances.resultCents, creditCents: 0 })
  if (fromRetained > 0) lines.push({ code: accounts.retainedEarnings, debitCents: fromRetained, creditCents: 0 })
  if (fromReserves > 0) lines.push({ code: accounts.otherReserves.number, debitCents: fromReserves, creditCents: 0 })
  if (legal > 0) lines.push({ code: accounts.legalReserve.number, debitCents: 0, creditCents: legal })
  if (statutory > 0) lines.push({ code: accounts.statutoryReserves.number, debitCents: 0, creditCents: statutory })
  if (choice.otherReservesCents > 0) lines.push({ code: accounts.otherReserves.number, debitCents: 0, creditCents: choice.otherReservesCents })
  if (interim > 0) lines.push({ code: accounts.interimDividends.number, debitCents: 0, creditCents: interim })
  if (distributed - interim > 0) lines.push({ code: accounts.dividendsPayable.number, debitCents: 0, creditCents: distributed - interim })
  if (cleared > 0) lines.push({ code: accounts.priorLosses, debitCents: 0, creditCents: cleared })
  if (rest > 0) lines.push({ code: accounts.retainedEarnings, debitCents: 0, creditCents: rest })
  return plan
}
