/**
 * Records the exit of a fixed asset (sale, scrap, destruction, theft) and prepares
 * its exit entry as a draft, from the asset's page or the MCP tool
 * record_fixed_asset_disposal (rules and accounts in disposal.ts).
 *
 * - The day of exit falls in a fiscal year of the company that is not
 *   closed: the entry is dated that day (PCG art. 1031-3, an entry of a
 *   closed year is refused).
 * - Depreciation runs to that day (the plan stops at fixed_assets.
 *   disposalDate): the entry takes back what the register says is
 *   accumulated then, from the records of each year, else the plan. When
 *   the allowance of the year of exit is not booked yet, or was booked for
 *   the whole year, the preview says so: the entry assumes the books hold
 *   the depreciation it takes back.
 * - The entry is a draft the user checks and validates. Recording the exit
 *   again replaces the draft; once it is validated, the exit changes only
 *   after its reversal (contre-passation), like any validated entry.
 * - What Kledg cannot know is said, never guessed: VAT on the sale,
 *   impairment (29) or investment grant still attached to the asset,
 *   exemptions of the gain.
 * - Titres de participation (261, 266) leave through 6671 and 7671; at the
 *   impôt sur les sociétés the preview gives what the tax return takes
 *   (CGI art. 219, I, a quinquies, rates of @kledg/law Cgi_219.tauxPlusValueLongTerme, Cgi_219.impositionPlusValueLongTerme).
 * - VAT deducted on the asset: an exit inside the regularisation period
 *   triggers the global regularisation of CGI ann. II art. 207, III,
 *   computed when the VAT borne is recorded on the asset
 *   (fixed_assets.initialVat), flagged otherwise. From 2027-01-01 the exit
 *   is a "réaffectation" of CIBS art. L223-35 (@kledg/law Cibs_l223_29.taxeResiduelle, Cibs_l223_37.finAnticipee, Cibs_l223_41.reaffectationOuvrantDroit):
 *   the residual tax of the years left is fully deductible on a sale that
 *   opens a right to deduct, taxed or exempt with deduction (art. L223-41),
 *   not deductible on a sale without that right or when the link with the
 *   taxed operations is broken (art. L223-35, 5° and L223-42), passing to
 *   the buyer only when it holds the asset as an investment good (art.
 *   L223-39, 2°, b and L223-40), and deductible as other goods when the asset
 *   only stops being an investment good, as after a destruction or theft
 *   linked to the activity (art. L223-35, 1°, L223-38 and L221-17: no amount).
 *   When computed, the regularisation gets its own draft entry on the day of
 *   exit, reference "COEF-TVA-SORTIE-<asset>" (44562 with 758 or 6352,
 *   lib/vat-deduction/prepare-fixed-asset-regularisation.service.ts),
 *   replaced with the exit and deleted when the exit is cancelled.
 */

import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { ClosedFiscalYearError, ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { ensureAccounts, ensureJournal } from '@/lib/accounting/fiscal-year-closure/ledger'
import { lockFiscalYearRow } from '@/lib/accounting/fiscal-year-closure/lock'
import { createEntryInTx } from '@/lib/accounting/services/entry-lifecycle.service'
import { loadProfitTaxationResolver } from '@/lib/companies/profit-taxation.service'
import { calendarDayOf, formatIsoDateFr } from '@/lib/utils/date'
import { centsToDecimal, formatCentsFr, parseCents, toCents } from '@/lib/utils/money'
import { vatBusinessTransferOf } from '@/lib/registration-duties/law'
import * as Cgi_145 from '@kledg/law/Cgi_145'
import * as Cgi_151_septies from '@kledg/law/Cgi_151_septies'
import * as Cgi_151_septies_b from '@kledg/law/Cgi_151_septies_b'
import * as Cgi_219 from '@kledg/law/Cgi_219'
import { UNIT, cents as centsOf, date, decimalOf, integer, money, percentOf, textInForce } from '@kledg/law/valeurs'
import { formatBp, formatEuros, formatFraction, formatPercent } from '@/lib/utils/law-format'
import { cumulativeDepreciationCents } from './cumulative-depreciation'
import { buildDepreciationPlan, closingMonthOf, sumPlanCentsForPeriod } from './depreciation-plan'
import {
  computeDisposal,
  DISPOSAL_ACCOUNTS,
  DISPOSAL_KIND_LABELS,
  DISPOSAL_KINDS,
  disposalEntryLines,
  INSURANCE_TOTAL_LOSS_ACCOUNT,
  isDisposableAssetAccount,
  isParticipationAccount,
  isDisposalKind,
  SECURITIES_DISPOSAL_ACCOUNTS,
  type DisposalPreview,
} from './disposal'
import { amountCents, dateOf } from './inputs'
import {
  cibsInvestmentGoodsOn,
  disposalVatRegularisation,
  exitInsideVatPeriod,
  fixedAssetVatExitReference,
  residualTaxOnExit,
  vatRegularisationLines,
  type DisposalVatEvent,
  type ExitReallocation,
  type ResidualTaxOnExit,
  type VatFollowedAsset,
} from '@/lib/vat-deduction/fixed-asset-regularisation'
import { deleteVatRegularisationDraftInTx, syncVatRegularisationDraftInTx } from '@/lib/vat-deduction/prepare-fixed-asset-regularisation.service'
import { FIXED_ASSET_NOT_FOUND } from './read-fixed-assets.service'
import { bpRound } from '@/lib/law/numbers'

/** The rate of a long-term gain of nature `nature` on `asOf` (Cgi_219.tauxPlusValueLongTerme): "taux normal" outside the regime, "le taux du texte" when @kledg/law holds none. */
function longTermRateText(asOf: string, nature: Cgi_219.NatureGain): string {
  if (!textInForce(Cgi_219, asOf)) return 'le taux du texte'
  const rule = Cgi_219.tauxPlusValueLongTerme({ dateAppreciationIn: date(asOf), natureIn: nature })
  return rule.regimeLongTerme ? formatBp(bpRound(rule.taux)) : 'taux normal'
}

/** The article of the long-term regime of the IS when @kledg/law holds a version of art. 219 on `asOf`. */
function longTermGainArticle(asOf: string): string {
  return textInForce(Cgi_219, asOf) ? 'CGI, art. 219, I, a à a sexies, et IV' : 'CGI, art. 219, I'
}

/**
 * The shares that leave the long-term regime by their cost price (CGI art.
 * 219, I, a sexies-0): "dont le prix de revient atteint 22 800 000 € sans
 * 5 % du capital", from Cgi_219.tauxPlusValueLongTerme and the threshold of
 * the parent-company regime (Cgi_145.parametresRegimeSocietesMeres).
 */
function highCostSharesText(asOf: string): string {
  if (!textInForce(Cgi_219, asOf) || !textInForce(Cgi_145, asOf)) return 'les titres de participation exclus du régime par leur prix de revient'
  const threshold = Cgi_219.tauxPlusValueLongTerme({ dateAppreciationIn: date(asOf), natureIn: Cgi_219.NatureGain.TitresPrixDeRevientEleve(UNIT) })
  const parent = Cgi_145.parametresRegimeSocietesMeres({ dateAppreciationIn: date(asOf) })
  return `les titres dont le prix de revient atteint ${formatEuros(centsOf(threshold.prixDeRevientTitres))} sans ${formatPercent(percentOf(parent.seuilCapital))} du capital`
}

/** Completed years between two calendar days. */
function completedYears(from: string, to: string): number {
  const years = Number(to.slice(0, 4)) - Number(from.slice(0, 4))
  return to.slice(5) >= from.slice(5) ? years : years - 1
}

/**
 * The exemptions of a gain at the impôt sur le revenu Kledg does not apply,
 * with their figures from @kledg/law: 151 septies (Cgi_151_septies.exonerationPlusValue,
 * the receipts thresholds of II), 151 septies B (Cgi_151_septies_b.abattement,
 * the allowance for the years held, when the asset is operating real estate)
 * and 238 quindecies (a transmission of the whole business or of a branch
 * of activity, valued on all that is transmitted, which a disposal does not
 * know).
 */
function incomeTaxExemptionsText(asOf: string, acquiredOn: string, longTermCents: number | null): string {
  const exemption = (activity: 'VenteOuLogement' | 'AutreActivite') =>
    Cgi_151_septies.exonerationPlusValue({ dateAppreciationIn: date(asOf), activiteIn: Cgi_151_septies.Activite[activity](UNIT), recettesAnnuellesIn: money(0), plusValueNetteIn: money(0), activiteExerceeCinqAnsIn: true, expropriationOuIndemniteDAssuranceIn: false })
  const [sales, other] = textInForce(Cgi_151_septies, asOf) ? [exemption('VenteOuLogement'), exemption('AutreActivite')] : []
  const smallBusiness =
    sales && other
      ? `CGI art. 151 septies, totale si les recettes annuelles moyennes ne dépassent pas ${formatEuros(centsOf(sales.seuilExonerationTotale))} (ventes, hébergement) ou ${formatEuros(centsOf(other.seuilExonerationTotale))} (autres activités), partielle en deçà de ${formatEuros(centsOf(sales.seuilExonerationNulle))} ou ${formatEuros(centsOf(other.seuilExonerationNulle))}, sous condition de durée d'activité`
      : 'CGI art. 151 septies selon les recettes'
  const yearsHeld = completedYears(acquiredOn, asOf)
  const allowance = longTermCents !== null && longTermCents > 0 && textInForce(Cgi_151_septies_b, asOf) ? decimalOf(Cgi_151_septies_b.abattement({ dateAppreciationIn: date(asOf), plusValueLongTermeIn: money(longTermCents, 'longTermCents'), bienImmobilierDExploitationIn: true, anneesDetentionIn: integer(yearsHeld, 'yearsHeld') }).tauxAbattement) : null
  const realEstate =
    allowance !== null && allowance > 0
      ? `CGI art. 151 septies B, abattement de ${formatFraction(allowance)} sur la plus-value à long terme après ${yearsHeld} ans de détention si l'immobilisation est un immeuble affecté à l'exploitation`
      : "CGI art. 151 septies B pour un immeuble d'exploitation, selon la durée de détention"
  return `Exonérations possibles (${smallBusiness} ; ${realEstate} ; CGI art. 238 quindecies pour la transmission de l'entreprise ou d'une branche complète d'activité, selon la valeur de l'ensemble transmis) : Kledg ne les applique pas, vérifiez-les avec votre conseil.`
}

export type { DisposalPreview }

type Db = Prisma.TransactionClient | typeof prisma

const OD_JOURNAL = { code: 'OD', label: 'Opérations diverses' }

/** POST /api/fixed-assets/[id]/disposal and the MCP tool. */
export const RecordDisposalSchema = z.object({
  disposalDate: z.string({ error: 'Indiquez la date de sortie' }).min(1, 'Indiquez la date de sortie').max(32),
  kind: z.enum(DISPOSAL_KINDS, { error: 'Nature de la sortie invalide : sale (cession), scrap (mise au rebut) ou destruction' }),
  /** Sale price, or compensation received, excluding VAT; empty for none. */
  price: z.union([z.number(), z.string()], { error: 'Prix de cession invalide' }).nullish(),
  /** The price is already booked (sale invoice crediting 757): the entry leaves it out. */
  priceRecorded: z.boolean({ error: 'Indicateur de prix comptabilisé invalide' }).nullish(),
  /** The sale is subject to VAT on its whole price (CGI ann. II art. 207, III, 1, 2°; from 2027 it opens a right to deduct, CIBS art. L223-41); false for a sale without VAT (1°; CIBS art. L223-42). Read for the VAT regularisation only; a sale is read as subject to VAT when absent. */
  saleSubjectToVat: z.boolean({ error: 'Indicateur de vente soumise à la TVA invalide' }).nullish(),
  /** From 2027: the sale is exempt with a right to deduct (an export, an intra-EU supply): the residual tax is fully deductible (CIBS art. L223-41). */
  saleExemptWithDeduction: z.boolean({ error: 'Indicateur de vente exonérée ouvrant droit à déduction invalide' }).nullish(),
  /** From 2027, for a sale without a right to deduct: the buyer is a taxable person for whom the good is an investment good, the residual tax passes to it (CIBS art. L223-39, 2°, b and L223-40). */
  buyerHoldsAsInvestmentGood: z.boolean({ error: "Indicateur d'acquéreur assujetti invalide" }).nullish(),
  /**
   * From 2027, for a scrap, a destruction or a theft: the good leaves the economic activity, the link with the
   * taxed operations is broken (CIBS art. L223-35, 5°: residual tax not deductible, art. L223-42, 2°); false when
   * the good only stops being an investment good (1°, art. L223-38), as a destruction or a theft linked to the
   * activity (art. L221-17). Read as true for a scrap and false for a destruction or a theft when absent.
   */
  vatLinkBroken: z.boolean({ error: 'Indicateur de rupture du lien invalide' }).nullish(),
  /**
   * The sale is part of the transfer of a universality of goods: the whole business or a branch able to go on by itself,
   * which the buyer continues (CGI art. 257 bis until 2026, CIBS art. L211-107 and L211-108 from 2027): no VAT supply,
   * and the buyer takes over the regularisations of the deductions (CGI ann. II art. 207, III, 4).
   */
  universalityTransfer: z.boolean({ error: 'Indicateur de transmission d’universalité invalide' }).nullish(),
  /** Until 2026, for a transfer of a universality: the buyer is liable to VAT (CGI art. 257 bis, "entre redevables"); read as true when absent. */
  buyerLiableToVat: z.boolean({ error: 'Indicateur d’acquéreur redevable de la TVA invalide' }).nullish(),
  /** Only compute: nothing is written. */
  dryRun: z.boolean({ error: 'Indicateur de simulation invalide' }).nullish(),
})
export type RecordDisposalInput = z.infer<typeof RecordDisposalSchema>

const DISPOSAL_ASSET_SELECT = {
  id: true,
  label: true,
  acquisitionDate: true,
  acquisitionValue: true,
  amortizableAmount: true,
  depreciationMethod: true,
  depreciationRate: true,
  depreciationDuration: true,
  decliningCoefficient: true,
  depreciationStartDate: true,
  openingDepreciation: true,
  openingDepreciationDate: true,
  initialVat: true,
  vatLiabilityPercent: true,
  vatTaxationPercent: true,
  vatAdmissionPercent: true,
  disposalKind: true,
  assetAccount: { select: { code: true, label: true } },
  depreciationAccount: { select: { code: true, label: true } },
  depreciations: { select: { fiscalYearId: true, amount: true, accountingEntryId: true } },
  disposalEntry: { select: { id: true, entryNumber: true, status: true, reversedBy: { select: { id: true } } } },
  _count: { select: { provisions: true, investmentGrants: true } },
} satisfies Prisma.FixedAssetSelect

type DisposalAsset = Prisma.FixedAssetGetPayload<{ select: typeof DISPOSAL_ASSET_SELECT }>

const day = (value: Date) => calendarDayOf(value) as string
const cents = (value: { toString(): string } | null | undefined) => (value == null ? 0 : (parseCents(value) ?? 0))

/** A validated exit entry not reversed: definitive (PCG art. 1031-3). */
function bookedExit(asset: Pick<DisposalAsset, 'disposalEntry'>) {
  const entry = asset.disposalEntry
  return entry && entry.status === 'validated' && !entry.reversedBy ? entry : null
}

/** The reallocation of CIBS art. L223-35 an exit makes, from what the user said (see RecordDisposalSchema). */
function exitReallocationOf(input: RecordDisposalInput): ExitReallocation {
  if (input.kind === 'sale') {
    return { kind: 'sale', rightToDeduct: input.saleSubjectToVat !== false || input.saleExemptWithDeduction === true, buyerHoldsAsInvestmentGood: input.buyerHoldsAsInvestmentGood === true }
  }
  const linkBroken = input.vatLinkBroken ?? input.kind === 'scrap'
  return linkBroken ? { kind: 'link_broken' } : { kind: 'no_longer_investment_good' }
}

async function loadAsset(db: Db, companyId: string, fixedAssetId: string): Promise<DisposalAsset> {
  const asset = await db.fixedAsset.findFirst({ where: { id: fixedAssetId, companyId }, select: DISPOSAL_ASSET_SELECT })
  if (!asset) throw new NotFoundError(FIXED_ASSET_NOT_FOUND)
  return asset
}

/** The VAT the asset bore and its reference coefficients, as lib/vat-deduction follows them. */
function vatFollowedOf(asset: DisposalAsset, acquisitionDate: string): VatFollowedAsset {
  return {
    assetAccountCode: asset.assetAccount.code,
    acquisitionDate,
    inServiceDate: day(asset.depreciationStartDate),
    initialVatCents: cents(asset.initialVat),
    liabilityPercent: asset.vatLiabilityPercent,
    taxationPercent: asset.vatTaxationPercent,
    admissionPercent: asset.vatAdmissionPercent,
  }
}

/**
 * A sale that is part of the transfer of a universality (vatBusinessTransferOf,
 * compiled modules of @kledg/law: CGI art. 257 bis until 2026, CIBS art. L211-107 and
 * L211-108 from 2027): whether the buyer continues the seller, with the
 * French sentence of the preview.
 */
function universalityOf(disposalDate: string, buyerLiableToVat: boolean): { continues: boolean; message: string } {
  const law = vatBusinessTransferOf({ asOf: disposalDate, continuesActivity: true, sufficientForAutonomousActivity: true, betweenTaxablePersons: buyerLiableToVat })
  if (!law) return { continues: false, message: `TVA : Kledg ne connaît pas la règle de la transmission d'universalité en vigueur le ${formatIsoDateFr(disposalDate)} : la régularisation est calculée comme pour une cession isolée.` }
  const article = law.sources.map((s) => s.label).join(' et ')
  const cessation = " Si la société cesse son activité, renseignez la date de cessation sur la page Informations : Kledg affiche la dernière déclaration de TVA dans le calendrier des échéances."
  if (law.noSupply && law.beneficiaryContinues) {
    return { continues: true, message: `TVA : transmission d'une universalité de biens (${article}) : la cession n'est pas une livraison, le prix ne porte pas de TVA et l'acquéreur continue la société, régularisations des déductions comprises ; aucune régularisation de la TVA déduite n'est faite à la sortie (CGI, annexe II, art. 207, III, 4).${cessation}` }
  }
  return { continues: false, message: `TVA : la cession n'est pas une transmission d'universalité dispensée de TVA (${article}${buyerLiableToVat ? '' : ' : l’acquéreur n’est pas redevable de la TVA'}) : la régularisation est calculée comme pour une cession isolée.${cessation}` }
}

/** The columns of the transfer of a universality: on a sale only, the buyer liable to VAT when not said (CGI art. 257 bis). */
export function universalityColumns(kind: string, input: Pick<RecordDisposalInput, 'universalityTransfer' | 'buyerLiableToVat'>): { disposalUniversalityTransfer: boolean | null; disposalBuyerLiableToVat: boolean | null } {
  if (kind !== 'sale' || input.universalityTransfer === undefined || input.universalityTransfer === null) return { disposalUniversalityTransfer: null, disposalBuyerLiableToVat: null }
  return { disposalUniversalityTransfer: input.universalityTransfer, disposalBuyerLiableToVat: input.universalityTransfer ? input.buyerLiableToVat !== false : null }
}

async function buildPreview(db: Db, companyId: string, asset: DisposalAsset, input: RecordDisposalInput): Promise<DisposalPreview> {
  if (!isDisposableAssetAccount(asset.assetAccount.code)) {
    throw new ValidationError(
      `L'immobilisation est au compte ${asset.assetAccount.code} : Kledg prépare la sortie des immobilisations incorporelles et corporelles (comptes 20 à 23) et des titres de participation (261, 266). Une cession d'autres immobilisations financières (27) se saisit en écriture.`,
    )
  }
  const booked = bookedExit(asset)
  if (booked) {
    throw new ConflictError(
      `La sortie de cette immobilisation est déjà comptabilisée (écriture n° ${booked.entryNumber}, validée) : contre-passez cette écriture avant de modifier la sortie.`,
    )
  }
  if (!isDisposalKind(input.kind)) throw new ValidationError('Nature de la sortie invalide')
  const date = dateOf(input.disposalDate, 'Date de sortie')
  if (!date) throw new ValidationError('Indiquez la date de sortie')
  const disposalDate = day(date)
  const acquisitionDate = day(asset.acquisitionDate)
  if (disposalDate < acquisitionDate) throw new ValidationError(`La date de sortie précède la date d'acquisition (${acquisitionDate}).`)
  const priceCents = input.price === undefined || input.price === null || input.price === '' ? 0 : amountCents(input.price, 'Prix de cession')
  if (priceCents === null || priceCents < 0) throw new ValidationError('Prix de cession invalide : un montant positif, deux décimales au plus')

  const years = await db.fiscalYear.findMany({ where: { companyId }, select: { id: true, year: true, startDate: true, endDate: true, isClosed: true } })
  const fiscalYear = years.find((fy) => fy.startDate <= date && date <= fy.endDate)
  if (!fiscalYear) throw new ValidationError(`Aucun exercice de la société ne couvre le ${disposalDate} : créez-le avant d'enregistrer la sortie.`)
  if (fiscalYear.isClosed) throw new ClosedFiscalYearError(fiscalYear.year)

  const plan = buildDepreciationPlan({ ...asset, fiscalYearClosingMonth: closingMonthOf(fiscalYear.endDate), fiscalYears: years })
  const recorded = new Map<string, number>()
  for (const r of asset.depreciations) recorded.set(r.fiscalYearId, (recorded.get(r.fiscalYearId) ?? 0) + cents(r.amount))
  const participation = isParticipationAccount(asset.assetAccount.code)
  const depreciable = !participation && asset.depreciationMethod !== 'none'
  const depreciationCents = depreciable
    ? cumulativeDepreciationCents({ plan, fiscalYears: years, recordedByFiscalYear: recorded, until: fiscalYear.endDate, disposalDate: date })
    : 0
  const grossCents = toCents(asset.acquisitionValue) ?? 0

  const resolveTaxation = await loadProfitTaxationResolver(companyId, db)
  const taxation = resolveTaxation(disposalDate)
  const result = computeDisposal({ grossCents, depreciationCents, priceCents, acquisitionDate, disposalDate, depreciable, taxation: taxation.taxation, participation })
  const priceRecorded = input.priceRecorded === true
  const lines = disposalEntryLines({
    asset: asset.assetAccount,
    depreciation: depreciable ? asset.depreciationAccount : null,
    grossCents,
    depreciationCents,
    priceCents,
    withPrice: !priceRecorded,
    participation,
    kind: input.kind,
  })

  const warnings: string[] = []
  if (depreciable) {
    const dueCents = sumPlanCentsForPeriod(plan, fiscalYear.startDate, date)
    const yearRecords = asset.depreciations.filter((r) => r.fiscalYearId === fiscalYear.id)
    const postedCents = yearRecords.filter((r) => r.accountingEntryId).reduce((sum, r) => sum + cents(r.amount), 0)
    const recordedCents = recorded.get(fiscalYear.id)
    if (recordedCents !== undefined && recordedCents !== dueCents) {
      warnings.push(
        `L'amortissement enregistré pour l'exercice ${fiscalYear.year} (${formatCentsFr(recordedCents)}) diffère de celui dû jusqu'au ${disposalDate} (${formatCentsFr(dueCents)}) : l'écriture de sortie reprend le montant enregistré. Corrigez l'amortissement de l'exercice si la sortie le change.`,
      )
    } else if (dueCents > 0 && postedCents === 0) {
      warnings.push(
        `La dotation de l'exercice ${fiscalYear.year} jusqu'au ${disposalDate} (${formatCentsFr(dueCents)}) n'est pas encore comptabilisée : générez-la (Amortissements) avant de valider l'écriture de sortie, qui la reprend.`,
      )
    }
  }
  if (priceCents > 0 && !priceRecorded && participation) {
    warnings.push(`Le prix est porté en créance (${SECURITIES_DISPOSAL_ACCOUNTS.receivable.code}) et en produit (${SECURITIES_DISPOSAL_ACCOUNTS.proceeds.code}).`)
  } else if (priceCents > 0 && !priceRecorded && (input.kind === 'destruction' || input.kind === 'theft')) {
    warnings.push(`L'indemnité d'assurance est portée en créance (${DISPOSAL_ACCOUNTS.receivable.code}) et en produit (${INSURANCE_TOTAL_LOSS_ACCOUNT.code}, PCG art. 1222-75).`)
  } else if (priceCents > 0 && !priceRecorded) {
    warnings.push(
      `Le prix est porté HT en créance (${DISPOSAL_ACCOUNTS.receivable.code}) et en produit (${DISPOSAL_ACCOUNTS.proceeds.code}). Si la vente est soumise à la TVA, ajoutez la TVA collectée à l'écriture et portez la créance TTC, ou enregistrez plutôt la facture de vente et indiquez que le prix est déjà comptabilisé.`,
    )
  }
  if (priceRecorded && priceCents > 0) {
    warnings.push(`Le prix n'est pas dans l'écriture : la facture de vente doit le créditer au compte ${participation ? SECURITIES_DISPOSAL_ACCOUNTS.proceeds.code : DISPOSAL_ACCOUNTS.proceeds.code}.`)
  }
  if (asset._count.provisions > 0) {
    warnings.push("Une dépréciation (29) est enregistrée sur cette immobilisation : reprenez-la à la sortie (registre des provisions).")
  }
  if (asset._count.investmentGrants > 0) {
    warnings.push("Une subvention d'investissement finance cette immobilisation : virez au résultat la part qui reste au bilan à la sortie (Subventions d'investissement).")
  }
  if (taxation.taxation === 'IR' && result.gainCents !== 0) {
    // The disposal does not hold the category of activity and the average receipts (151 septies, IV), nor whether it is part of a transmission (238 quindecies): the exemptions are named with their figures, not applied
    warnings.push(incomeTaxExemptionsText(disposalDate, acquisitionDate, result.longTermCents))
  }
  if (taxation.taxation === 'unknown') warnings.push(taxation.explanation)

  if (participation) {
    warnings.push(
      "Dépréciation des titres (296) : reprenez-la à la sortie. Les titres de même nature sont réputés cédés dans l'ordre de leur acquisition (CGI art. 39 duodecies, 6) : le prix de revient et la date d'acquisition retenus sont ceux de la fiche.",
    )
    if (result.participationLongTerm) {
      const lt = result.participationLongTerm
      warnings.push(
        lt.deductedGainCents > 0
          ? `Résultat fiscal (2058-A) : déduisez la plus-value à long terme imposée à ${formatBp(lt.rateBp)} (${formatCentsFr(lt.deductedGainCents)}) et réintégrez la quote-part de frais et charges de ${formatBp(lt.costShareBp)} (${formatCentsFr(lt.costShareCents)}), calculée sur les plus-values brutes de l'exercice (CGI art. 219, I, a quinquies).`
          : `Résultat fiscal (2058-A) : réintégrez la moins-value à long terme (${formatCentsFr(lt.addedBackLossCents)}), qui ne s'impute que sur des plus-values à long terme de même taux (CGI art. 219, I, a quinquies).`,
      )
      warnings.push(
        `Le taux de ${formatBp(lt.rateBp)} ne vaut pas pour les titres de sociétés à prépondérance immobilière (${longTermRateText(disposalDate, Cgi_219.NatureGain.TitresPreponderanceImmobiliereCotes(UNIT))} si cotées, ${longTermRateText(disposalDate, Cgi_219.NatureGain.TitresPreponderanceImmobiliereNonCotes(UNIT))} sinon), ni pour ceux de sociétés d'un État ou territoire non coopératif (${longTermRateText(disposalDate, Cgi_219.NatureGain.TitresEtatNonCooperatif(UNIT))}) ; ${highCostSharesText(disposalDate)} sortent du régime (${longTermGainArticle(disposalDate)}) : vérifiez la qualification des titres.`,
      )
    }
  }

  // VAT deducted on the asset: global regularisation of the years left (CGI ann. II art. 207, III)
  let vatRegularisation: DisposalPreview['vatRegularisation'] = null
  const universality = !participation && input.kind === 'sale' && input.universalityTransfer === true ? universalityOf(disposalDate, input.buyerLiableToVat !== false) : null
  if (universality) warnings.push(universality.message)
  if (universality?.continues) {
    // The buyer continues the seller, its regularisations included: none here (CGI ann. II art. 207, III, 4: globalVatRegularisation exempted)
    const followed = vatFollowedOf(asset, acquisitionDate)
    if (exitInsideVatPeriod(followed, disposalDate) && !cibsInvestmentGoodsOn(disposalDate) && followed.initialVatCents > 0) {
      const exempt = disposalVatRegularisation(followed, disposalDate, 'sale_without_vat', true)
      if (exempt) vatRegularisation = { regime: 'cgi-ann2-207', event: 'sale_without_vat', treatment: null, remainingYears: exempt.remainingYears, regularisationCents: exempt.regularisationCents, certificateVatCents: exempt.certificateVatCents, residualCents: null }
    }
  } else if (!participation) {
    const followed = vatFollowedOf(asset, acquisitionDate)
    const ART_207 = 'CGI, annexe II, art. 207, III'
    if (exitInsideVatPeriod(followed, disposalDate)) {
      if (cibsInvestmentGoodsOn(disposalDate)) {
        const CIBS = 'CIBS, art. L223-35'
        const reallocation = exitReallocationOf(input)
        if (followed.initialVatCents <= 0) {
          warnings.push(
            `TVA : la sortie d'un bien d'investissement pendant sa période de déduction est une réaffectation (${CIBS}), qui clôt la période à la fin de l'année (art. L223-37). La taxe résiduelle des années restantes est intégralement déductible si la cession ouvre droit à déduction (art. L223-41), non déductible sinon (art. L223-42). Renseignez la TVA supportée à l'acquisition sur la fiche pour que Kledg la calcule.`,
          )
        } else {
          const residual = residualTaxOnExit(followed, disposalDate, reallocation)
          if (residual) {
            const event: DisposalVatEvent = reallocation.kind !== 'sale' ? 'no_longer_taxable' : reallocation.rightToDeduct ? 'sale_with_vat' : 'sale_without_vat'
            const years = `${residual.remainingYears} ${residual.remainingYears > 1 ? 'années restantes' : 'année restante'}`
            const what: Record<ResidualTaxOnExit['treatment'], string> = {
              fully_deductible: 'cession ouvrant droit à déduction : intégralement déductible, art. L223-41',
              not_deductible:
                reallocation.kind === 'sale'
                  ? "cession n'ouvrant pas droit à déduction : non déductible, art. L223-42, 1°"
                  : "le bien n'a plus de lien avec les opérations de la société : non déductible, art. L223-35, 5° et L223-42, 2°",
              transferred_to_buyer: "cession n'ouvrant pas droit à déduction à un assujetti pour lequel le bien est un bien d'investissement : la taxe résiduelle est réputée supportée par l'acquéreur, art. L223-39, 2° et L223-40",
              as_other_goods: "le bien ne répond plus à la qualification de bien d'investissement : déductible dans les conditions des autres biens, art. L223-35, 1° et L223-38",
              new_period: 'déductible dans une nouvelle période de déduction, art. L223-39, 1°',
            }
            if (residual.regularisationCents === null) {
              warnings.push(
                `TVA : réaffectation d'un bien d'investissement (${CIBS}) : taxe résiduelle de ${formatCentsFr(residual.residualCents)} (${years}, art. L223-29 ; ${what[residual.treatment]}). Kledg ne calcule pas cette déduction : vérifiez-la avec votre conseil. La période de déduction s'achève à la fin de l'année (art. L223-37).`,
              )
            } else {
              vatRegularisation = {
                regime: 'cibs-l223-35',
                event,
                treatment: residual.treatment,
                remainingYears: residual.remainingYears,
                regularisationCents: residual.regularisationCents,
                certificateVatCents: residual.transferredCents,
                residualCents: residual.residualCents,
              }
              const outcome =
                residual.regularisationCents === 0
                  ? "aucune régularisation de la TVA déduite à l'acquisition"
                  : `${residual.regularisationCents > 0 ? 'déduction complémentaire' : 'reversement'} de ${formatCentsFr(Math.abs(residual.regularisationCents))}, à porter sur la déclaration de TVA ; son écriture est préparée en brouillon avec la sortie`
              warnings.push(
                `TVA : réaffectation d'un bien d'investissement (${CIBS}) : taxe résiduelle de ${formatCentsFr(residual.residualCents)} (${years}, art. L223-29 ; ${what[residual.treatment]}) : ${outcome}. La période de déduction s'achève à la fin de l'année (art. L223-37).`,
              )
            }
            if (residual.transferredCents > 0) {
              warnings.push(
                `TVA : l'acquéreur déduit la taxe résiduelle de ${formatCentsFr(residual.transferredCents)} sur sa propre période de déduction, qui débute quand il commence à utiliser le bien (CIBS, art. L223-40) : indiquez-la lui.`,
              )
            }
            if (reallocation.kind === 'sale' && !reallocation.rightToDeduct && input.buyerHoldsAsInvestmentGood == null) {
              warnings.push(
                "TVA : si l'acquéreur est un assujetti pour lequel le bien est un bien d'investissement, la taxe résiduelle est réputée supportée par lui (CIBS, art. L223-39, 2° et L223-40) : indiquez-le pour que Kledg le mentionne.",
              )
            }
            if (input.kind === 'sale' && input.saleSubjectToVat == null && input.saleExemptWithDeduction == null) {
              const other = residualTaxOnExit(followed, disposalDate, { kind: 'sale', rightToDeduct: false, buyerHoldsAsInvestmentGood: input.buyerHoldsAsInvestmentGood === true })
              if (other?.regularisationCents != null && other.regularisationCents !== residual.regularisationCents) {
                warnings.push(`TVA : si la cession n'ouvre pas droit à déduction, le reversement est de ${formatCentsFr(Math.abs(other.regularisationCents))} (CIBS, art. L223-42, 1°).`)
              }
            }
            if (input.kind !== 'sale' && input.vatLinkBroken == null) {
              warnings.push(
                reallocation.kind === 'link_broken'
                  ? "TVA : une destruction qui n'est pas étrangère à l'activité, ou un vol, ne rompt pas le lien avec les opérations de la société (CIBS, art. L221-17) : le bien perd alors sa qualification de bien d'investissement (art. L223-35, 1°) ; indiquez-le pour que Kledg en tienne compte."
                  : "TVA : Kledg retient une destruction ou un vol liés à l'activité (CIBS, art. L221-17). Si le bien quitte l'activité de la société sans lien avec elle (rupture du lien avec les opérations, art. L223-35, 5°), la taxe résiduelle n'est pas déductible (art. L223-42, 2°) : indiquez-le pour que Kledg calcule le reversement.",
              )
            }
          }
        }
      } else if (input.kind === 'destruction' || input.kind === 'theft') {
        warnings.push(`TVA : aucune régularisation de la TVA déduite n'est due pour un bien détruit ou volé, s'il est justifié de la destruction ou du vol (${ART_207}, 4) : conservez-en la preuve.`)
      } else if (followed.initialVatCents <= 0) {
        warnings.push(
          `TVA : le bien sort pendant sa période de régularisation. Une régularisation globale de la TVA déduite à l'acquisition est due (${ART_207}) : reversement si la cession n'est pas soumise à la TVA ou si le bien cesse d'être utilisé à des opérations imposables, déduction complémentaire si elle y est soumise et que la déduction initiale était partielle. Renseignez la TVA supportée à l'acquisition sur la fiche pour que Kledg la calcule.`,
        )
      } else {
        const event: DisposalVatEvent = input.kind !== 'sale' ? 'no_longer_taxable' : input.saleSubjectToVat === false ? 'sale_without_vat' : 'sale_with_vat'
        const computed = disposalVatRegularisation(followed, disposalDate, event)
        if (computed) {
          vatRegularisation = { regime: 'cgi-ann2-207', event, treatment: null, remainingYears: computed.remainingYears, regularisationCents: computed.regularisationCents, certificateVatCents: computed.certificateVatCents, residualCents: null }
          const amount = formatCentsFr(Math.abs(computed.regularisationCents))
          const years = `${computed.remainingYears} ${computed.remainingYears > 1 ? 'années restantes' : 'année restante'}`
          const what =
            event === 'sale_with_vat'
              ? 'cession soumise à la TVA'
              : event === 'sale_without_vat'
                ? 'cession non soumise à la TVA'
                : "mise au rebut : le bien cesse d'être utilisé à des opérations imposables"
          if (computed.regularisationCents === 0) {
            warnings.push(`TVA : aucune régularisation de la TVA déduite à l'acquisition (${what}, ${years}, ${ART_207}).`)
          } else {
            warnings.push(
              `TVA : régularisation globale de la TVA déduite à l'acquisition (${what}, ${years}, ${ART_207}) : ${computed.regularisationCents > 0 ? 'déduction complémentaire' : 'reversement'} de ${amount}, à porter sur la déclaration de TVA${computed.certificateVatCents > 0 ? ` ; l'attestation remise à l'acquéreur peut mentionner ${formatCentsFr(computed.certificateVatCents)} de TVA (III, 3)` : ''}. Son écriture est préparée en brouillon avec la sortie.`,
            )
          }
          if (input.kind === 'sale' && input.saleSubjectToVat == null) {
            const other = disposalVatRegularisation(followed, disposalDate, 'sale_without_vat')
            if (other && other.regularisationCents !== computed.regularisationCents) {
              warnings.push(`TVA : si la cession n'est pas soumise à la TVA, le reversement est de ${formatCentsFr(Math.abs(other.regularisationCents))} (${ART_207}, 1, 1°).`)
            }
          }
          if (input.kind === 'scrap') {
            warnings.push(`TVA : aucune régularisation n'est due si le bien est détruit et qu'il en est justifié (${ART_207}, 4).`)
          }
        }
      }
    }
  }

  return {
    fixedAsset: { id: asset.id, label: asset.label, assetAccount: asset.assetAccount.code, depreciationAccount: asset.depreciationAccount.code },
    fiscalYear: { id: fiscalYear.id, year: fiscalYear.year },
    disposalDate,
    kind: input.kind,
    kindLabel: DISPOSAL_KIND_LABELS[input.kind],
    grossCents,
    depreciationCents,
    priceCents,
    priceRecorded,
    result,
    taxation: taxation.explanation,
    lines,
    vatRegularisation,
    vatLines: vatRegularisationLines(vatRegularisation?.regularisationCents ?? 0),
    warnings,
    entry: null,
    vatEntry: null,
  }
}

/** What recording the exit would do: nothing is written. */
export async function previewDisposal(companyId: string, fixedAssetId: string, input: RecordDisposalInput): Promise<DisposalPreview> {
  return buildPreview(prisma, companyId, await loadAsset(prisma, companyId, fixedAssetId), input)
}

/**
 * Records the exit on the asset and creates its exit entry as a draft in
 * the OD journal, replacing an earlier draft. With `dryRun`, previews only.
 */
export async function recordDisposal(companyId: string, fixedAssetId: string, input: RecordDisposalInput): Promise<DisposalPreview> {
  if (input.dryRun) return previewDisposal(companyId, fixedAssetId, input)
  return prisma.$transaction(
    async (tx) => {
      const first = await loadAsset(tx, companyId, fixedAssetId)
      const draft = await buildPreview(tx, companyId, first, input)
      // The fiscal year of the exit is locked: no closing runs meanwhile
      const locked = await lockFiscalYearRow(tx, draft.fiscalYear.id, companyId)
      if (!locked) throw new NotFoundError('Exercice comptable introuvable')
      if (locked.closed) throw new ClosedFiscalYearError(locked.year)
      await tx.$queryRaw`SELECT "id" FROM "fixed_assets" WHERE "id" = ${fixedAssetId} AND "companyId" = ${companyId} FOR UPDATE`
      const asset = await loadAsset(tx, companyId, fixedAssetId)
      const preview = await buildPreview(tx, companyId, asset, input)

      if (asset.disposalEntry?.status === 'draft') {
        await tx.fixedAsset.update({ where: { id: asset.id }, data: { disposalEntryId: null } })
        await tx.accountingEntry.deleteMany({ where: { id: asset.disposalEntry.id, companyId, status: 'draft' } })
      }
      const journal = await ensureJournal(tx, companyId, OD_JOURNAL)
      const accountIds = await ensureAccounts(tx, companyId, preview.fiscalYear.id, preview.lines.map(({ code, label }) => ({ code, label })))
      const created = await createEntryInTx(tx, {
        companyId,
        fiscalYearId: preview.fiscalYear.id,
        journalId: journal.id,
        date: dateOf(preview.disposalDate, 'Date de sortie') as Date,
        description: `${preview.kindLabel} - ${asset.label}`,
        reference: `SORTIE-${asset.id.slice(-8)}`,
        status: 'draft',
        lines: preview.lines.map((line) => {
          const accountId = accountIds.get(line.code)
          if (!accountId) throw new Error(`Account ${line.code} missing in fiscal year ${preview.fiscalYear.id}`)
          return { accountId, debit: centsToDecimal(line.debitCents), credit: centsToDecimal(line.creditCents), description: `${preview.kindLabel} - ${asset.label}` }
        }),
      })
      await tx.fixedAsset.update({
        where: { id: asset.id },
        data: {
          disposalDate: dateOf(preview.disposalDate, 'Date de sortie'),
          disposalKind: preview.kind,
          disposalPrice: centsToDecimal(preview.priceCents),
          disposalEntryId: created.id,
          // The transfer of a universality, kept for the cessation deadline (vatBusinessTransferOf, lib/deadlines)
          ...universalityColumns(preview.kind, input),
        },
      })
      const entry = await tx.accountingEntry.findUniqueOrThrow({ where: { id: created.id }, select: { id: true, entryNumber: true } })
      // The regularisation of the VAT deducted on the asset, as its own draft on the day of exit
      const vat = await syncVatRegularisationDraftInTx(tx, companyId, {
        fiscalYearId: preview.fiscalYear.id,
        date: preview.disposalDate,
        description: `Régularisation de TVA - ${preview.kindLabel} - ${asset.label}`,
        reference: fixedAssetVatExitReference(asset.id),
        regularisationCents: preview.vatRegularisation?.regularisationCents ?? 0,
      })
      const warnings =
        vat.status === 'validated'
          ? [...preview.warnings, `TVA : l'écriture de régularisation n° ${vat.entryNumber} est déjà validée, Kledg ne la modifie pas : contre-passez-la si la sortie change son montant.`]
          : preview.warnings
      return {
        ...preview,
        warnings,
        entry,
        vatLines: vat.lines.length > 0 ? vat.lines : preview.vatLines,
        vatEntry: vat.entryId && vat.entryNumber ? { id: vat.entryId, entryNumber: vat.entryNumber, status: vat.status === 'validated' ? ('validated' as const) : ('draft' as const) } : null,
      }
    },
    { maxWait: 10_000, timeout: 60_000 },
  )
}

/**
 * Cancels the exit: deletes its draft entry and puts the asset back in the
 * assets (no date, kind or price). Refused once the entry is validated and
 * not reversed. Returns whether a draft entry was deleted, and whether the
 * draft of the VAT regularisation was (a validated one stays: it is
 * corrected by contre-passation).
 */
export async function cancelDisposal(companyId: string, fixedAssetId: string): Promise<{ deletedEntry: boolean; deletedVatEntry: boolean }> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "fixed_assets" WHERE "id" = ${fixedAssetId} AND "companyId" = ${companyId} FOR UPDATE`
    const asset = await loadAsset(tx, companyId, fixedAssetId)
    if (!asset.disposalKind) throw new ValidationError("Aucune sortie n'est enregistrée pour cette immobilisation.")
    const booked = bookedExit(asset)
    if (booked) {
      throw new ConflictError(`L'écriture de sortie n° ${booked.entryNumber} est validée : contre-passez-la avant d'annuler la sortie.`)
    }
    await tx.fixedAsset.update({
      where: { id: asset.id },
      data: { disposalDate: null, disposalKind: null, disposalPrice: null, disposalEntryId: null, disposalUniversalityTransfer: null, disposalBuyerLiableToVat: null },
    })
    const draft = asset.disposalEntry?.status === 'draft' ? asset.disposalEntry.id : null
    if (draft) await tx.accountingEntry.deleteMany({ where: { id: draft, companyId, status: 'draft' } })
    const deletedVatEntry = await deleteVatRegularisationDraftInTx(tx, companyId, fixedAssetVatExitReference(asset.id))
    return { deletedEntry: draft !== null, deletedVatEntry }
  })
}
