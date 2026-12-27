/**
 * Creates a fixed asset (immobilisation) with its depreciation plan settings.
 * Used by POST /api/fixed-assets and the MCP server.
 *
 * A depreciable asset is checked against the PCG rules first
 * (lib/pcg/services/fixed-assets.ts: PCG art. 213-1 to 213-3, the entry
 * value by entry mode, fixed_assets.acquisitionType; art. 214-1 to 214-19
 * depreciation plan). A non-depreciable asset
 * (depreciationMethod "none": land, goodwill) has no plan: its depreciation
 * and expense accounts fall back to the asset account, never debited since no
 * allowance is generated for it.
 *
 * A fonds commercial (207) or a droit au bail (206) bought comes with the
 * registration duties of its purchase (lib/registration-duties: amount,
 * deadline, form 2672 without a deed, entry), returned as a warning; the
 * deadline calendar shows the registration.
 *
 * createFixedAssetInTx runs in the caller's transaction: simple mode creates
 * the asset of a durable purchase with the entry that books it
 * (lib/simple/confirm-expense.service.ts), and records that entry as the
 * asset's acquisition entry (fixed_assets.acquisitionEntryId).
 */

import * as Pcg_1212_28 from '@kledg/law/Pcg_1212_28'
import * as Pcg_1221_68 from '@kledg/law/Pcg_1221_68'
import { optional, UNIT } from '@kledg/law/valeurs'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { logger } from '@/lib/logger'
import { ValidationError } from '@/lib/accounting/errors'
import { centsToDecimal, fromCents, type AmountInput } from '@/lib/utils/money'
import { acquisitionTypeOf, amountCents, dateOf, decimalNumber, wholePercent } from './inputs'
import { planDurationYears } from './depreciation-plan'
import { decliningCategoryWarning, decliningRefusal, depreciableAmountRefusal, usefulLifeWarnings } from './plan-rules'
import { calendarDayOf } from '@/lib/utils/date'
import { assertAllOwned } from '@/lib/api/resources'
import { validateFixedAssetBeforeCreation, type PCGWarning } from '@/lib/pcg/services/fixed-assets'
import type { ExchangeFactsInput } from '@/lib/pcg/assets/initial-valuation'
import { businessPurchaseOf, isBusinessAccount } from '@/lib/registration-duties/rules'
import type { BusinessRegistrationFacts } from '@/lib/registration-duties/schemas'

export interface CreateFixedAssetInput {
  label?: string | null
  comment?: string | null
  acquisitionDate?: string | Date | null
  acquisitionValue?: AmountInput
  amortizableAmount?: AmountInput
  disposalDate?: string | Date | null
  /** Annual rate in percent. */
  depreciationRate?: number | string | null
  /** Years. */
  depreciationDuration?: number | string | null
  depreciationMethod?: 'linear' | 'declining' | 'none' | string | null
  decliningCoefficient?: number | string | null
  depreciationStartDate?: string | Date | null
  assetAccountId?: string | null
  depreciationAccountId?: string | null
  expenseAccountId?: string | null
  isFullyPaid?: boolean | null
  openingDepreciation?: AmountInput
  openingDepreciationDate?: string | Date | null
  /** Already used when the company acquired it: no declining depreciation (CGI ann. II art. 22). */
  acquiredUsed?: boolean | null
  /** A fonds commercial or a droit au bail bought: the commune and the zone of CGI art. 722 bis (businessPurchaseDutyOf). */
  registrationFacts?: BusinessRegistrationFacts | null
  /** VAT borne on the acquisition and the reference coefficients of its deduction, whole percents (CGI ann. II art. 207, V). */
  initialVat?: AmountInput
  vatLiabilityPercent?: number | string | null
  vatTaxationPercent?: number | string | null
  vatAdmissionPercent?: number | string | null
  /** How the asset entered the books (PCG art. 213-1 to 213-3); a purchase when absent. */
  acquisitionType?: string | null
  /** A contribution in kind of isolated assets, valued as an exchange (PCG art. 213-2). */
  isolatedAssets?: boolean | null
  /**
   * The facts of an exchange (PCG art. 213-3), all four or none: with them
   * the value entered must be the one Pcg_213_3.actifEchange, Pcg_213_2.apportEnNature, Pcg_213_1.valeurEntree of @kledg/law gives
   * (market value received, or carrying amount given when the exchange has
   * no commercial substance or no reliable market value). Not stored.
   */
  exchangeCommercialSubstance?: boolean | null
  exchangeMarketValueReliable?: boolean | null
  exchangeMarketValue?: AmountInput
  exchangeCarryingAmountGiven?: AmountInput
}

/** The facts of an exchange typed with an asset (all four or none), in euros. */
export function exchangeFactsOf(input: Pick<CreateFixedAssetInput, 'exchangeCommercialSubstance' | 'exchangeMarketValueReliable' | 'exchangeMarketValue' | 'exchangeCarryingAmountGiven'>): ExchangeFactsInput | undefined {
  const marketCents = amountCents(input.exchangeMarketValue, 'Valeur vénale de l\'actif reçu')
  const carryingCents = amountCents(input.exchangeCarryingAmountGiven, 'Valeur comptable de l\'actif remis')
  const flags = [input.exchangeCommercialSubstance, input.exchangeMarketValueReliable]
  const given = [...flags, marketCents, carryingCents].filter((v) => v !== null && v !== undefined).length
  if (given === 0) return undefined
  if (given < 4) {
    throw new ValidationError("Pour un échange, indiquez la substance commerciale, la fiabilité de la valeur vénale, la valeur vénale de l'actif reçu et la valeur comptable de l'actif remis (PCG, art. 213-3), ou aucune.")
  }
  return {
    commercialSubstance: input.exchangeCommercialSubstance === true,
    marketValueReliable: input.exchangeMarketValueReliable === true,
    marketValue: fromCents(marketCents as number),
    carryingAmountGiven: fromCents(carryingCents as number),
  }
}

/** A warning of the legal checks of lib/fixed-assets/plan-rules.ts, in the shape of the PCG ones. */
const ruleWarning = (article: string, message: string): PCGWarning => ({ code: `RULE-${article}`, message, severity: 'warning', article })

const MISSING_FIELDS = "Champs obligatoires manquants : libellé, date et valeur d'acquisition, compte d'immobilisation."

type Db = Prisma.TransactionClient | typeof prisma

export interface CreateFixedAssetOptions {
  /** Entry that books the acquisition, created in the same transaction. */
  acquisitionEntryId?: string | null
}

/**
 * The depreciation booked before Kledg followed the asset (issue #30): an
 * amount and the day it is counted at, both or neither, the day on or after
 * the start of depreciation, the amount at most the depreciable base.
 */
export function openingDepreciationOf(
  input: { openingDepreciation?: AmountInput; openingDepreciationDate?: string | Date | null },
  depreciationStart: Date,
  baseCents: number,
): { cents: number; date: Date } | null {
  const cents = amountCents(input.openingDepreciation, "Amortissements cumulés à l'ouverture")
  const date = dateOf(input.openingDepreciationDate, "Date des amortissements cumulés à l'ouverture")
  if (cents === null && date === null) return null
  if (cents === null || date === null) {
    throw new ValidationError("Indiquez le montant des amortissements cumulés à l'ouverture et la date à laquelle il est arrêté, ou aucun des deux.")
  }
  if (date < depreciationStart) throw new ValidationError("La date des amortissements cumulés à l'ouverture précède le début de l'amortissement.")
  if (cents > baseCents) throw new ValidationError("Les amortissements cumulés à l'ouverture dépassent le montant amortissable.")
  return { cents, date }
}

export async function createFixedAsset(companyId: string, input: CreateFixedAssetInput) {
  return createFixedAssetInTx(prisma, companyId, input)
}

/** createFixedAsset with the caller's client (a transaction), see the module header. */
export async function createFixedAssetInTx(db: Db, companyId: string, input: CreateFixedAssetInput, options: CreateFixedAssetOptions = {}) {
  const label = input.label?.trim()
  const acquisitionDate = dateOf(input.acquisitionDate, "Date d'acquisition")
  const acquisitionCents = amountCents(input.acquisitionValue, "Valeur d'acquisition")
  const assetAccountId = input.assetAccountId
  if (!label || !acquisitionDate || !acquisitionCents || !assetAccountId) throw new ValidationError(MISSING_FIELDS)

  const method = input.depreciationMethod || 'linear'
  if (method !== 'linear' && method !== 'declining' && method !== 'none') {
    throw new ValidationError("Mode d'amortissement invalide : linear, declining ou none.")
  }
  const depreciable = method !== 'none'
  const rate = depreciable ? decimalNumber(input.depreciationRate, "Taux d'amortissement") : null
  const durationNumber = depreciable ? decimalNumber(input.depreciationDuration, "Durée d'amortissement") : null
  const duration = durationNumber === null ? null : Math.trunc(durationNumber)
  const coefficient = depreciable ? decimalNumber(input.decliningCoefficient, 'Coefficient dégressif') : null
  const amortizableCents = amountCents(input.amortizableAmount, 'Montant amortissable')
  const disposalDate = dateOf(input.disposalDate, 'Date de cession')
  const startDate = dateOf(input.depreciationStartDate, "Date de début d'amortissement")

  if (depreciable && !startDate) throw new ValidationError("La date de début d'amortissement est obligatoire.")
  if (depreciable && !rate && !duration) {
    throw new ValidationError("Indiquez un taux ou une durée d'amortissement.")
  }
  const acquiredUsed = input.acquiredUsed === true
  const acquisitionType = acquisitionTypeOf(input.acquisitionType) ?? 'purchase'
  const exchange = exchangeFactsOf(input)
  const isolatedAssets = input.isolatedAssets === true
  const refusedAmount = depreciable ? depreciableAmountRefusal(acquisitionCents, amortizableCents) : null
  if (refusedAmount) throw new ValidationError(refusedAmount)
  const initialVatCents = amountCents(input.initialVat, "TVA supportée à l'acquisition")
  const vatPercents = {
    vatLiabilityPercent: wholePercent(input.vatLiabilityPercent, "Coefficient d'assujettissement de référence"),
    vatTaxationPercent: wholePercent(input.vatTaxationPercent, 'Coefficient de taxation de référence'),
    vatAdmissionPercent: wholePercent(input.vatAdmissionPercent, "Coefficient d'admission de référence"),
  }

  const depreciationAccountId = depreciable ? input.depreciationAccountId : input.depreciationAccountId || assetAccountId
  const expenseAccountId = depreciable ? input.expenseAccountId : input.expenseAccountId || assetAccountId
  if (!depreciationAccountId || !expenseAccountId) {
    // The accounts of a depreciation allowance (PCG art. 1221-68, 1212-28: @kledg/law `Pcg_1221_68.dotation`)
    const allowance = Pcg_1221_68.dotation({ elementIn: Pcg_1221_68.Element.Amortissement(UNIT), rubriqueIn: Pcg_1212_28.Rubrique.Exploitation(UNIT) })
    throw new ValidationError(`Choisissez le compte d'amortissement (${optional(allowance.compteCredite) ?? ''}) et le compte de dotation (${optional(allowance.subdivisionDebitee) ?? allowance.compteDebite}).`)
  }
  const depreciationStartDate = startDate ?? acquisitionDate
  const opening = openingDepreciationOf(input, depreciationStartDate, amortizableCents ?? acquisitionCents)

  await assertAllOwned(
    [assetAccountId, depreciationAccountId, expenseAccountId],
    (ids) => db.account.count({ where: { id: { in: ids }, companyId } }),
    'Compte introuvable',
  )

  const assetAccount = await db.account.findFirst({ where: { id: assetAccountId, companyId }, select: { code: true } })
  const assetAccountCode = assetAccount?.code ?? ''
  const planYears = planDurationYears(duration, rate)
  if (method === 'declining') {
    const refusal = decliningRefusal({ asOf: calendarDayOf(acquisitionDate) as string, durationYears: planYears, acquiredUsed, assetAccountCode })
    if (refusal) throw new ValidationError(refusal)
  }

  let warnings: PCGWarning[] = []
  if (depreciable) {
    const validation = await validateFixedAssetBeforeCreation({
      companyId,
      label,
      comment: input.comment || undefined,
      acquisitionDate,
      acquisitionValue: fromCents(acquisitionCents),
      amortizableAmount: amortizableCents === null ? undefined : fromCents(amortizableCents),
      disposalDate: disposalDate ?? undefined,
      depreciationRate: rate ?? undefined,
      depreciationDuration: duration ?? undefined,
      depreciationMethod: method,
      decliningCoefficient: coefficient ?? undefined,
      depreciationStartDate,
      assetAccountId,
      depreciationAccountId,
      expenseAccountId,
      isFullyPaid: input.isFullyPaid || false,
      acquisitionType,
      isolatedAssets,
      exchange,
    }, db)
    if (!validation.valid) throw new ValidationError(`Validation PCG échouée : ${validation.errors.join(', ')}`)
    warnings = validation.warnings
    if (warnings.length > 0) {
      logger.warn(`PCG Warnings for fixed asset creation: ${warnings.map((w) => w.message).join('; ')}`, { companyId, label })
    }
  }
  const category = decliningCategoryWarning(method, assetAccountCode)
  if (category) warnings = [...warnings, ruleWarning('CGI-ann-II-22', category)]
  warnings = [...warnings, ...usefulLifeWarnings({ assetAccountCode, method, durationYears: planYears }).map((message) => ruleWarning('214-3', message))]
  // A fonds commercial or a droit au bail bought: its registration duties, deadline and entry (businessPurchaseDutyOf, compiled modules of @kledg/law, CGI art. 719, 635, 638)
  const businessPurchase = acquisitionType === 'purchase' && isBusinessAccount(assetAccountCode)
  const registrationFacts = businessPurchase ? (input.registrationFacts ?? null) : null
  if (businessPurchase) {
    const registration = businessPurchaseOf({ date: calendarDayOf(acquisitionDate) as string, valueCents: acquisitionCents, assetAccountCode, registration: registrationFacts })
    warnings = [...warnings, ruleWarning('CGI-719', registration.message)]
  }

  const fixedAsset = await db.fixedAsset.create({
    data: {
      companyId,
      label,
      comment: input.comment || null,
      acquisitionDate,
      acquisitionValue: centsToDecimal(acquisitionCents),
      amortizableAmount: amortizableCents === null ? null : centsToDecimal(amortizableCents),
      disposalDate,
      depreciationRate: rate,
      depreciationDuration: duration,
      depreciationMethod: method,
      decliningCoefficient: coefficient,
      depreciationStartDate,
      assetAccountId,
      depreciationAccountId,
      expenseAccountId,
      isFullyPaid: input.isFullyPaid || false,
      openingDepreciation: opening ? centsToDecimal(opening.cents) : null,
      openingDepreciationDate: opening?.date ?? null,
      acquiredUsed,
      initialVat: initialVatCents === null ? null : centsToDecimal(initialVatCents),
      ...vatPercents,
      acquisitionType,
      ...(registrationFacts ? { registrationFacts } : {}),
      acquisitionEntryId: options.acquisitionEntryId ?? null,
    },
    include: { assetAccount: true, depreciationAccount: true, expenseAccount: true },
  })
  return { fixedAsset, warnings }
}
