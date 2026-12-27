/**
 * Account code helpers (lib/accounting/pcg-utils.ts): lookup in the PCG 2026
 * chart of accounts (list of accounts, PCG art. 1121-1), code format and class.
 */

import { describe, expect, it } from 'vitest'
import { getAccountByCode, getAccountClass } from '../pcg-utils'
import { PCG_ACCOUNTS } from '../pcg-data'
import { isAccountCode, isAccountReference } from '../account-code'
import { validateAccountCode } from '../validator'
import * as Pcg_1111_1 from '@kledg/law/Pcg_1111_1'
import { accountClassIn, classAccounts } from '../pcg-labels'

describe('getAccountByCode', () => {
  it('finds the account of the chart with its parent', () => {
    expect(getAccountByCode('512')).toEqual({ code: '512', label: 'Banques', parentCode: '51' })
    expect(getAccountByCode('2154')).toEqual({ code: '2154', label: 'Matériels industriels', parentCode: '215' })
    expect(getAccountByCode('2')).toEqual({ code: '2', label: "Comptes d'immobilisations" })
  })

  it('returns undefined for a code outside the chart', () => {
    expect(getAccountByCode('999')).toBeUndefined()
    expect(getAccountByCode('512000')).toBeUndefined()
  })
})

describe('account number format (KLEDG-R3-QUAL-27, lib/accounting/account-code.ts)', () => {
  it.each([
    ['51', true],
    ['512', true],
    ['51200000', true],
    // Longer and alphanumeric numbers of FEC charts, and 62568 padded by Kledg
    ['625680000', true],
    ['401DUPONT', true],
    ['5', false],
    ['512a', false],
    ['0123', false],
    // PCG art. 1111-1: eight classes, no account starts with 9
    ['9', false],
    ['91', false],
    ['921000', false],
    ['80', true],
    ['8011', true],
    ['', false],
    ['1'.repeat(21), false],
  ])('%s -> %s', (code, valid) => {
    expect(isAccountCode(code)).toBe(valid)
    expect(validateAccountCode(code)).toBe(valid)
  })
})

describe('existing account referenced (lib/accounting/account-code.ts)', () => {
  // PCG art. 1111-1: class 9 is outside the cadre comptable, so no account is created there (isAccountCode);
  // a class 9 account a chart imported earlier already holds is still accepted where it is referenced
  it.each([
    ['921000', true],
    ['90', true],
    ['9ANA', true],
    ['512', true],
    ['80', true],
    ['9', false],
    ['0123', false],
    ['92a', false],
    ['9'.repeat(21), false],
    [921000, false],
  ])('%s -> %s', (code, valid) => {
    expect(isAccountReference(code)).toBe(valid)
  })

  it('accepts every number a new account may take', () => {
    for (const code of ['51', '401DUPONT', '625680000', '8011']) {
      expect(isAccountCode(code)).toBe(true)
      expect(isAccountReference(code)).toBe(true)
    }
    expect(isAccountCode('921000')).toBe(false)
  })
})

describe('account classes of the cadre comptable (PCG art. 1111-1, https://www.anc.gouv.fr, PCG au 1er janvier 2026)', () => {
  it('accepts exactly the classes the PCG holds, as @kledg/law reads them', () => {
    for (let digit = 0; digit <= 9; digit++) {
      const code = `${digit}12`
      expect(isAccountCode(code), code).toBe(Pcg_1111_1.classeDeCompte(accountClassIn(code)).dansLeCadreComptable)
    }
    expect(Pcg_1111_1.classeDeCompte(accountClassIn('912')).dansLeCadreComptable).toBe(false)
    expect(classAccounts(Pcg_1111_1.classeDeCompte(accountClassIn('801')))).toBe('Speciaux')
  })

  it('holds no class 8 account outside those of art. 1231-80, 1231-88 and 1231-89', () => {
    const classEight = PCG_ACCOUNTS.filter((a) => a.code.startsWith('8') && a.code.length === 2).map((a) => a.code)
    expect(classEight.sort()).toEqual(['80', '88', '89'])
  })
})

describe('getAccountClass', () => {
  it('reads the class from the first digit', () => {
    expect(getAccountClass('411000')).toBe(4)
    expect(getAccountClass('801')).toBe(8)
    expect(getAccountClass('X12')).toBeNull()
    expect(getAccountClass('')).toBeNull()
  })
})
