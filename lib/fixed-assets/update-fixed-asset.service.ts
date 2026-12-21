/**
 * Updates a fixed asset: only the fields present in the input change, read
 * with the creation parsers (lib/fixed-assets/inputs.ts) so an amount, a
 * rate or a date is accepted or refused the same way on both paths. The
 * saved asset comes back with the warnings of the legal checks of its plan
 * (lib/fixed-assets/plan-rules.ts), as on creation: `pcgWarnings`, codes
 * "RULE-...".
 */

import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ValidationError } from '@/lib/accounting/errors'
import { planDurationYears } from './depreciation-plan'
import { decliningCategoryWarning, decliningRefusal, depreciableAmountRefusal, usefulLifeWarnings } from './plan-rules'
import { calendarDayOf } from '@/lib/utils/date'
import { toCents } from '@/lib/utils/money'
import { assertAllOwned } from '@/lib/api/resources'
import { centsToDecimal, type AmountInput } from '@/lib/utils/money'
import { acquisitionTypeOf, amountCents, dateOf, decimalNumber, wholePercent } from './inputs'
import type { PCGWarning } from '@/lib/pcg/services/fixed-assets'
import { assertFixedAssetOwned, FIXED_ASSET_ACCOUNTS_INCLUDE } from './read-fixed-assets.service'
import type { UpdateFixedAssetInput } from './schemas'

const METHODS = ['linear', 'declining', 'none']

/** Cents of a required amount: an empty value is refused like an invalid one. */
function requiredCents(value: AmountInput, field: string): number {
  const cents = amountCents(value, field)
  if (cents === null) throw new ValidationError(`${field} : montant invalide (deux décimales au plus)`)
  return cents
}

/** Optional amount as a decimal string for Prisma; an empty value (or 0) clears it. */
function optionalDecimal(value: AmountInput, field: string): string | null {
  if (!value) return null
  const cents = amountCents(value, field)
  return cents === null ? null : centsToDecimal(cents)
}

/** A required date: empty or invalid is refused. */
function requiredDate(value: string | null | undefined, field: string): Date {
  const date = dateOf(value, field)
  if (!date) throw new ValidationError(`${field} invalide`)
  return date
}

/** The Prisma update of the fields present in `input`. */
export function fixedAssetUpdateData(input: UpdateFixedAssetInput): Prisma.FixedAssetUncheckedUpdateInput {
  const data: Prisma.FixedAssetUncheckedUpdateInput = {}
  if (input.label !== undefined) {
    const label = input.label?.trim()
    if (!label) throw new ValidationError('Le libellé est requis')
    data.label = label
  }
  if (input.comment !== undefined) data.comment = input.comment || null
  if (input.acquisitionDate !== undefined) data.acquisitionDate = requiredDate(input.acquisitionDate, "Date d'acquisition")
  if (input.acquisitionValue !== undefined) {
    data.acquisitionValue = centsToDecimal(requiredCents(input.acquisitionValue, "Valeur d'acquisition"))
  }
  if (input.amortizableAmount !== undefined) data.amortizableAmount = optionalDecimal(input.amortizableAmount, 'Montant amortissable')
  if (input.disposalDate !== undefined) data.disposalDate = dateOf(input.disposalDate, 'Date de cession')
  if (input.depreciationRate !== undefined) {
    data.depreciationRate = input.depreciationRate ? decimalNumber(input.depreciationRate, "Taux d'amortissement") : null
  }
  if (input.depreciationDuration !== undefined) {
    const years = input.depreciationDuration ? decimalNumber(input.depreciationDuration, "Durée d'amortissement") : null
    data.depreciationDuration = years === null ? null : Math.trunc(years)
  }
  if (input.depreciationMethod !== undefined && input.depreciationMethod !== null) {
    if (!METHODS.includes(input.depreciationMethod)) {
      throw new ValidationError("Mode d'amortissement invalide : linear, declining ou none.")
    }
    data.depreciationMethod = input.depreciationMethod
  }
  if (input.decliningCoefficient !== undefined) {
    data.decliningCoefficient = input.decliningCoefficient
      ? decimalNumber(input.decliningCoefficient, 'Coefficient dégressif')
      : null
  }
  // A non-depreciable asset may come without a start date: it keeps its own.
  if (input.depreciationStartDate) data.depreciationStartDate = requiredDate(input.depreciationStartDate, "Date de début d'amortissement")
  if (input.assetAccountId) data.assetAccountId = input.assetAccountId
  if (input.depreciationAccountId) data.depreciationAccountId = input.depreciationAccountId
  if (input.expenseAccountId) data.expenseAccountId = input.expenseAccountId
  if (input.isFullyPaid !== undefined && input.isFullyPaid !== null) data.isFullyPaid = input.isFullyPaid
  if (input.isActive !== undefined && input.isActive !== null) data.isActive = input.isActive
  if (input.acquiredUsed !== undefined && input.acquiredUsed !== null) data.acquiredUsed = input.acquiredUsed
  // The commune and the zone of a fonds commercial or a droit au bail bought (businessPurchaseDuty): null clears
  if (input.registrationFacts !== undefined) data.registrationFacts = input.registrationFacts === null ? Prisma.DbNull : input.registrationFacts
  // VAT borne and reference coefficients (CGI ann. II art. 207, V): an empty value clears
  if (input.initialVat !== undefined) {
    const cents = amountCents(input.initialVat, "TVA supportée à l'acquisition")
    data.initialVat = cents === null ? null : centsToDecimal(cents)
  }
  if (input.vatLiabilityPercent !== undefined) data.vatLiabilityPercent = wholePercent(input.vatLiabilityPercent, "Coefficient d'assujettissement de référence")
  if (input.vatTaxationPercent !== undefined) data.vatTaxationPercent = wholePercent(input.vatTaxationPercent, 'Coefficient de taxation de référence')
  if (input.vatAdmissionPercent !== undefined) data.vatAdmissionPercent = wholePercent(input.vatAdmissionPercent, "Coefficient d'admission de référence")
  if (input.acquisitionType !== undefined && input.acquisitionType !== null) {
    const type = acquisitionTypeOf(input.acquisitionType)
    if (type) data.acquisitionType = type
  }
  // Opening depreciation: the pair together; an empty amount clears both (the database checks they go together)
  if (input.openingDepreciation !== undefined || input.openingDepreciationDate !== undefined) {
    if (!input.openingDepreciation && !input.openingDepreciationDate) {
      data.openingDepreciation = null
      data.openingDepreciationDate = null
    } else {
      const cents = amountCents(input.openingDepreciation, "Amortissements cumulés à l'ouverture")
      const date = dateOf(input.openingDepreciationDate, "Date des amortissements cumulés à l'ouverture")
      if (cents === null || date === null) {
        throw new ValidationError("Indiquez le montant des amortissements cumulés à l'ouverture et la date à laquelle il est arrêté, ou aucun des deux.")
      }
      data.openingDepreciation = centsToDecimal(cents)
      data.openingDepreciationDate = date
    }
  }
  return data
}

/** Updates the fixed asset of the company (404 for another company's) and returns it with its accounts. */
export async function updateFixedAsset(companyId: string, fixedAssetId: string, input: UpdateFixedAssetInput) {
  await assertFixedAssetOwned(companyId, fixedAssetId)
  const data = fixedAssetUpdateData(input)
  if (data.disposalDate !== undefined) {
    // A recorded exit owns its date: its entry is dated that day (record-disposal.service.ts)
    const current = await prisma.fixedAsset.findFirst({ where: { id: fixedAssetId, companyId }, select: { disposalKind: true, disposalDate: true } })
    const changed = (current?.disposalDate?.getTime() ?? null) !== ((data.disposalDate as Date | null)?.getTime() ?? null)
    if (current?.disposalKind && changed) {
      throw new ValidationError("La sortie de cette immobilisation est enregistrée avec son écriture : modifiez-la depuis « Sortie de l'immobilisation », qui prépare l'écriture à la nouvelle date.")
    }
  }

  // Declining method: three years at least, not a used asset, an equipment account (CGI ann. II art. 22)
  const touchesPlan = ['depreciationMethod', 'depreciationDuration', 'depreciationRate', 'acquiredUsed', 'assetAccountId', 'acquisitionValue', 'amortizableAmount'].some(
    (field) => (data as Record<string, unknown>)[field] !== undefined,
  )
  if (touchesPlan) {
    const current = await prisma.fixedAsset.findFirst({
      where: { id: fixedAssetId, companyId },
      select: {
        depreciationMethod: true,
        depreciationDuration: true,
        depreciationRate: true,
        acquiredUsed: true,
        acquisitionDate: true,
        acquisitionValue: true,
        amortizableAmount: true,
        assetAccount: { select: { code: true } },
      },
    })
    const method = data.depreciationMethod !== undefined ? (data.depreciationMethod as string) : current?.depreciationMethod
    if (method === 'declining') {
      const duration = data.depreciationDuration !== undefined ? (data.depreciationDuration as number | null) : (current?.depreciationDuration ?? null)
      const rateValue = data.depreciationRate !== undefined ? data.depreciationRate : current?.depreciationRate
      const acquisitionDate = (data.acquisitionDate as Date | undefined) ?? current?.acquisitionDate
      const account = input.assetAccountId
        ? await prisma.account.findFirst({ where: { id: input.assetAccountId, companyId }, select: { code: true } })
        : current?.assetAccount
      const refusal = decliningRefusal({
        asOf: (acquisitionDate ? calendarDayOf(acquisitionDate) : null) ?? '2000-01-01',
        durationYears: planDurationYears(duration, rateValue === null || rateValue === undefined ? null : Number(rateValue)),
        acquiredUsed: data.acquiredUsed !== undefined ? data.acquiredUsed === true : (current?.acquiredUsed ?? false),
        assetAccountCode: account?.code ?? null,
      })
      if (refusal) throw new ValidationError(refusal)
    }
    // Depreciable amount: the gross value less the residual value, never above the gross value (PCG art. 214-4)
    if (method !== 'none' && (data.acquisitionValue !== undefined || data.amortizableAmount !== undefined)) {
      const gross = toCents((data.acquisitionValue as string | undefined) ?? current?.acquisitionValue ?? 0) ?? 0
      const amortizable = data.amortizableAmount !== undefined ? data.amortizableAmount : current?.amortizableAmount
      const refusedAmount = depreciableAmountRefusal(gross, amortizable === null || amortizable === undefined ? null : (toCents(amortizable as string) ?? null))
      if (refusedAmount) throw new ValidationError(refusedAmount)
    }
  }

  // The accounts must belong to the company
  await assertAllOwned(
    [input.assetAccountId, input.depreciationAccountId, input.expenseAccountId],
    (ids) => prisma.account.count({ where: { id: { in: ids }, companyId } }),
    'Compte introuvable',
  )

  const fixedAsset = await prisma.fixedAsset.update({ where: { id: fixedAssetId }, data, include: FIXED_ASSET_ACCOUNTS_INCLUDE })
  return { ...fixedAsset, pcgWarnings: planRuleWarnings(fixedAsset) }
}

/** The warnings of lib/fixed-assets/plan-rules.ts on a saved asset, in the shape of the PCG ones (codes "RULE-..."). */
export function planRuleWarnings(asset: {
  depreciationMethod: string
  depreciationDuration: number | null
  depreciationRate: { toString(): string } | number | null
  assetAccount: { code: string }
}): PCGWarning[] {
  const warning = (article: string, message: string): PCGWarning => ({ code: `RULE-${article}`, message, severity: 'warning', article })
  const rate = asset.depreciationRate === null ? null : Number(asset.depreciationRate.toString())
  const durationYears = planDurationYears(asset.depreciationDuration, rate)
  const category = decliningCategoryWarning(asset.depreciationMethod, asset.assetAccount.code)
  return [
    ...(category ? [warning('CGI-ann-II-22', category)] : []),
    ...usefulLifeWarnings({ assetAccountCode: asset.assetAccount.code, method: asset.depreciationMethod, durationYears }).map((message) => warning('214-3', message)),
  ]
}
