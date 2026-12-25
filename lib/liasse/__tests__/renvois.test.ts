/**
 * Renvois of the bilan (lib/liasse/renvois.ts): forms 2033-A-SD (renvois 1
 * to 5, notice 2033-NOT-SD), 2033-B-SD (box 018), 2050-SD and 2051-SD
 * (notice 2032-NOT-SD), the boxes rounded and checked by F2033_2025_2033_a.renvois, F2033_2026_2033_a.renvois,
 * F2033_<millésime>_2033_b, F2050_<millésime>_2050 and F2050_<millésime>_2051 of
 * @kledg/law; renvois of the 2053-SD, their accounts from
 * the accounts of the renvois of F2050_<millésime>_2053 and their checks from F2050_2025_2053.renvois, F2050_2026_2053.renvois, F2050_2025_2053.beneficeOuPerte.
 */

import { describe, expect, it } from 'vitest'
import type { AccountYear } from '@/lib/annexe/build-annexe'
import { receivableMaturities } from '@/lib/annexe/maturities'
import { cellByBox, eurosOf } from '../cells'
import { buildRenvois2033A, buildRenvois2050, buildRenvois2053 } from '../renvois'

const year = (code: string, openingCents: number, debitCents: number, creditCents: number): AccountYear => ({ code, label: code, openingCents, debitCents, creditCents })

describe('renvois of the 2033-A-SD', () => {
  // Amounts above 2^31 cents
  const accounts = [year('455100', 0, 3_000_000_000, 0), year('275000', 50_000, 0, 0), year('512000', 0, 0, 10_000)]
  const form = buildRenvois2033A(
    {
      sheetBoxes: { '040': 50_000, '072': 3_000_000_000, '074': 0, '156': 2_500_000_000, '164': 0 },
      accounts,
      receivables: receivableMaturities(accounts),
      debtsOverOneYearCents: 2_400_000_049,
      fixedAssets: { acquisitionsCents: 2_200_000_050, disposalsSalePriceCents: 120_049 },
    },
    2026,
  )

  it('reads 199 in the debit balances of the partners current accounts and 195 in the annexe', () => {
    expect(eurosOf(cellByBox(form, '199'))).toBe(30_000_000)
    expect(eurosOf(cellByBox(form, '195'))).toBe(24_000_000)
    expect(eurosOf(cellByBox(form, '197'))).toBe(0)
    expect(eurosOf(cellByBox(form, '193'))).toBe(0)
  })

  it('gives 182 and 184 rounded to the euro', () => {
    expect(eurosOf(cellByBox(form, '182'))).toBe(22_000_001)
    expect(eurosOf(cellByBox(form, '184'))).toBe(1_200)
  })

  it('leaves box 018 unticked for a company at the impôt sur les sociétés', () => {
    expect(cellByBox(form, '018')?.value).toEqual({ kind: 'flag', value: false })
  })

  it('checks each part against its poste', () => {
    expect(form.checks.every((c) => c.ok)).toBe(true)
    const over = buildRenvois2033A({ sheetBoxes: { '072': 100 }, accounts, receivables: receivableMaturities(accounts), debtsOverOneYearCents: null }, 2026)
    expect(over.checks.find((c) => c.id === '2033-A-199')?.ok).toBe(false)
    expect(cellByBox(over, '195')).toMatchObject({ source: 'manual', value: null })
    expect(cellByBox(over, '182')).toMatchObject({ source: 'manual', value: null })
  })

  it('asks for 193 when a loan granted has no schedule', () => {
    const lent = [year('274000', 100_000, 0, 0)]
    const asked = buildRenvois2033A({ sheetBoxes: {}, accounts: lent, receivables: receivableMaturities(lent), debtsOverOneYearCents: 0 }, 2026)
    expect(cellByBox(asked, '193')).toMatchObject({ source: 'manual', value: null })
  })
})

describe('renvois of the 2050-SD and 2051-SD', () => {
  const accounts = [year('512100', 0, 0, 2_200_000_049), year('512200', 10_000, 0, 0), year('401000', 0, 0, 500_000)]
  const form = buildRenvois2050(
    {
      sheetBoxes: { DU: 2_200_000_049, DX: 500_000, EC: 2_200_500_049 },
      accounts,
      receivables: receivableMaturities(accounts),
      debtsOverOneYearCents: 0,
    },
    2026,
  )

  it('reads EH in the credit balances of the bank accounts (line VG of the 2057-SD)', () => {
    expect(eurosOf(cellByBox(form, 'EH'))).toBe(22_000_000)
    expect(cellByBox(form, 'EH')?.accounts).toEqual(['512100'])
  })

  it('gives EG as the debts less their part at more than one year', () => {
    expect(eurosOf(cellByBox(form, 'EG'))).toBe(22_005_000)
    expect(form.checks.every((c) => c.ok)).toBe(true)
  })

  it('leaves the revaluation reserves to fill by hand', () => {
    expect(cellByBox(form, '1B')).toMatchObject({ source: 'manual', value: null })
    expect(eurosOf(cellByBox(form, 'CR'))).toBe(0)
  })
})

describe('renvois of the 2053-SD', () => {
  // Amounts above 2^31 cents: crédit-bail mobilier 6122 of 25 000 000,49 €
  const accounts = [year('612200', 0, 2_500_000_049, 0), year('612500', 0, 120_000, 20_000), year('623800', 0, 300_000, 0), year('681110', 0, 0, 0), year('606000', 0, 50_000, 0)]
  const incomeBoxes = { FW: 2_500_400_049, HH: 0 }
  const build = (answers = {}) => buildRenvois2053({ accounts, incomeBoxes, answers }, 2026)

  it('takes the balance of the unconditional renvois: HP 6122, HQ 6125, A2 646', () => {
    const form = build()
    expect(eurosOf(cellByBox(form, 'HP'))).toBe(25_000_000)
    expect(cellByBox(form, 'HP')).toMatchObject({ source: 'books', accounts: ['612200'] })
    expect(eurosOf(cellByBox(form, 'HQ'))).toBe(1_000)
    expect(eurosOf(cellByBox(form, 'A2'))).toBe(0)
  })

  it('proposes the balance of a conditional renvoi to confirm (HX, 6238), zero when its accounts have none (HS, 68111)', () => {
    const form = build()
    expect(cellByBox(form, 'HX')).toMatchObject({ source: 'manual', value: null, hint: { kind: 'amount', euros: 3_000 } })
    expect(eurosOf(cellByBox(form, 'HS'))).toBe(0)
  })

  it('takes the part typed in the liasse answers', () => {
    const form = build({ conditional2053: { HX: { '6238': 120_050 } } })
    expect(cellByBox(form, 'HX')).toMatchObject({ source: 'answer' })
    expect(eurosOf(cellByBox(form, 'HX'))).toBe(1_201)
  })

  it('leaves the renvois no account bears to fill by hand (HO, 1J)', () => {
    const form = build()
    expect(cellByBox(form, 'HO')).toMatchObject({ source: 'manual', value: null })
    expect(cellByBox(form, '1J')).toMatchObject({ source: 'manual', value: null })
  })

  it('checks each renvoi against its poste of the layout, and flags one that exceeds it', () => {
    expect(build().checks.every((c) => c.ok)).toBe(true)
    const over = buildRenvois2053({ accounts, incomeBoxes: { FW: 100_000 }, answers: {} }, 2026)
    expect(over.checks.find((c) => c.id === '2053-HP')?.ok).toBe(false)
  })
})
