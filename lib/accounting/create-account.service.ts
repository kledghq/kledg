/**
 * Creates an account in the chart of a fiscal year (accounts are per fiscal
 * year). A new account is a subdivision of an existing one (PCG art. 1131-1,
 * isSubdivisionOf of @kledg/law): the parent has two digits or more and the
 * longer code starts with the parent's code, it belongs to the same fiscal year and keeps the parent's nomenclature
 * (PCG or not).
 */

import { isSubdivisionOf, pcgAccount } from '@kledg/law'
import { PCG_LIST_FROM } from '@/lib/accounting/pcg-labels'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { validateAccountCode } from '@/lib/accounting/validator'
import { ensureActiveFiscalYear } from '@/lib/accounting/active-fiscal-year.service'
import { ACCOUNT_CODE_MESSAGE } from '@/lib/accounting/account-code'

export interface CreateAccountInput {
  code: string
  label: string
  parentId: string
  /** The active fiscal year by default. */
  fiscalYearId?: string | null
}

export async function createAccount(companyId: string, input: CreateAccountInput) {
  const { code, parentId } = input
  const label = input.label?.trim()
  if (!code || !label || !parentId) throw new ValidationError('Le code, le libellé et le compte parent sont obligatoires')
  if (!validateAccountCode(code)) throw new ValidationError(ACCOUNT_CODE_MESSAGE)

  let fiscalYearId: string
  if (input.fiscalYearId) {
    const fiscalYear = await prisma.fiscalYear.findFirst({ where: { id: input.fiscalYearId, companyId }, select: { id: true } })
    if (!fiscalYear) throw new NotFoundError('Exercice introuvable')
    fiscalYearId = fiscalYear.id
  } else {
    fiscalYearId = (await ensureActiveFiscalYear(companyId)).id
  }

  const existing = await prisma.account.findUnique({
    where: { companyId_code_fiscalYearId: { companyId, code, fiscalYearId } },
    select: { id: true },
  })
  if (existing) throw new ConflictError('Un compte avec ce code existe déjà pour cette société et cet exercice')

  const parent = await prisma.account.findFirst({ where: { id: parentId, companyId } })
  if (!parent) throw new ValidationError('Compte parent invalide')
  if (parent.fiscalYearId !== fiscalYearId) {
    throw new ValidationError('Le compte parent doit appartenir au même exercice fiscal')
  }
  const subdivision = isSubdivisionOf(code, parent.code)
  // A class is not subdivided (PCG art. 1131-1), but an account of the list itself (58 under class 5) may be added
  const listedUnderClass = code.startsWith(parent.code) && isListedAccount(code)
  if (!subdivision.parentSubdivisible && !listedUnderClass) {
    throw new ValidationError(`Le compte ${parent.code} est une classe : choisissez comme parent un compte d'au moins deux chiffres (PCG, art. 1131-1)`)
  }
  if (!subdivision.subdivision && !listedUnderClass) {
    throw new ValidationError(`Le code du compte enfant doit commencer par le code du parent (${parent.code})`)
  }

  return prisma.account.create({
    data: { code, label, companyId, fiscalYearId, parentId, isPCG: parent.isPCG },
  })
}

/** An account of the list of PCG art. 1121-1 (@kledg/law pcgAccount). */
function isListedAccount(code: string): boolean {
  const account = pcgAccount(code, PCG_LIST_FROM)
  return account.applicable && account.inList
}
