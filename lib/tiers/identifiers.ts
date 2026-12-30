/**
 * French company identifiers on plain values. The tiers form and the server
 * share it (docs/conventions.md, client and server boundary): it imports
 * only @kledg/law, by name.
 *
 * - SIREN: 9 digits, SIRET: SIREN + 5 digits of the establishment (NIC),
 *   the form of C. com. art. R123-221 (Ccom_r123_221.formeDuNumero of @kledg/law, read on
 *   the day of the check). INSEE gives both a Luhn check digit; La Poste
 *   (SIREN 356 000 000) is the documented exception, whose establishments
 *   have SIRET numbers whose digits sum to a multiple of 5 instead.
 * - French VAT number (numéro de TVA intracommunautaire): "FR" + a key of two
 *   characters + the SIREN; the numeric key is (12 + 3 x (SIREN mod 97))
 *   mod 97, the key the DGFiP gives the numbers it assigns. Other member states' numbers are only checked for
 *   their shape (two letters, 2 to 12 characters).
 */

import * as Ccom_r123_221 from '@kledg/law/Ccom_r123_221'
import { date, int, integer, textInForce } from '@kledg/law/valeurs'

const LA_POSTE_SIREN = '356000000'

const today = () => new Date().toISOString().slice(0, 10)

/** Digits of a typed identifier (spaces and dots removed), or null when other characters remain. */
export function normalizeIdentifier(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const compact = value.replace(/[\s. ]/g, '')
  return compact === '' ? null : compact
}

function luhnValid(digits: string): boolean {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let digit = Number(digits[digits.length - 1 - i])
    if (i % 2 === 1) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
  }
  return sum % 10 === 0
}

/** The digits of C. com. art. R123-221 on `asOf` (Ccom_r123_221.parametresNumero of @kledg/law): 9 for a SIREN, 14 for a SIRET since 2023; null before its first version. */
function lengths(asOf: string = today()): { sirenDigits: number; siretDigitsMin: number; siretDigitsMax: number } | null {
  if (!textInForce(Ccom_r123_221, asOf)) return null
  const p = Ccom_r123_221.parametresNumero({ dateAppreciationIn: date(asOf) })
  const siren = int(p.chiffresSiren)
  return { sirenDigits: siren, siretDigitsMin: siren + int(p.chiffresComplementMinimum), siretDigitsMax: siren + int(p.chiffresComplementMaximum) }
}

/** The SIREN a SIRET starts with: its first `sirenDigits` digits. */
const sirenOf = (siret: string): string => {
  const law = lengths()
  return law ? siret.slice(0, law.sirenDigits) : siret
}

/**
 * Whether a SIRET is the number of an establishment of a SIREN: its nine digits followed by a complement (C. com.
 * art. R123-221, Ccom_r123_221.numeroDeLEtablissement of @kledg/law, read on `asOf`, default today). Digits only.
 */
export function isEstablishmentOf(siren: string, siret: string, asOf: string = today()): boolean {
  // Numbers of digits only, short enough to be read as whole numbers (a SIRET has 14 digits)
  if (!/^\d{1,15}$/.test(siren) || !/^\d{1,15}$/.test(siret)) return false
  const r = Ccom_r123_221.numeroDeLEtablissement({ dateAppreciationIn: date(asOf), numeroUniteLegaleIn: integer(Number(siren)), numeroEtablissementIn: integer(Number(siret)), chiffresDuNumeroEtablissementIn: integer(siret.length) })
  return r.applicable && r.deLUniteLegale
}

/** Whether a SIREN, and a SIRET when given, have the form of C. com. art. R123-221 today (Ccom_r123_221.formeDuNumero of @kledg/law). */
function hasLegalForm(siren: string, siret?: string): boolean {
  const asOf = today()
  if (!textInForce(Ccom_r123_221, asOf)) return false
  // The establishment number: what the SIRET adds to the SIREN; a SIRET that does not start with the SIREN has none
  const complement = siret === undefined ? '' : isEstablishmentOf(siren, siret, asOf) ? siret.slice(siren.length) : null
  const law = Ccom_r123_221.formeDuNumero({
    dateAppreciationIn: date(asOf),
    seulementDesChiffresIn: /^\d+$/.test(siren),
    nombreDeChiffresIn: integer(siren.length),
    complementSeulementDesChiffresIn: complement !== null && /^\d*$/.test(complement),
    chiffresDuComplementIn: integer(complement?.length ?? 0),
  })
  return siret === undefined ? law.sirenConforme : law.sirenConforme && complement !== null && law.siretConforme
}

/** Whether a SIREN has the form of C. com. art. R123-221 today (nine digits), key not checked. */
export const hasSirenForm = (siren: string): boolean => hasLegalForm(siren)

/** Whether a SIRET has the form of C. com. art. R123-221 today (its SIREN followed by five digits), key not checked. */
export const hasSiretForm = (siret: string): boolean => /^\d+$/.test(siret) && hasLegalForm(sirenOf(siret), siret)

/**
 * What a form says when a SIREN or a SIRET does not have the form of C. com.
 * art. R123-221 on `asOf` (default today): the digits Ccom_r123_221.parametresNumero of
 * @kledg/law gives (9, and 14 for a SIRET since 2023; 11 to 14 before).
 */
export function sireneFormMessages(asOf: string = today()): { siren: string; siret: string } {
  const law = lengths(asOf)
  if (!law) return { siren: "Le SIREN n'a pas la forme attendue.", siret: "Le SIRET n'a pas la forme attendue." }
  const siret = law.siretDigitsMin === law.siretDigitsMax ? `exactement ${law.siretDigitsMax}` : `de ${law.siretDigitsMin} à ${law.siretDigitsMax}`
  return { siren: `Le SIREN compte exactement ${law.sirenDigits} chiffres.`, siret: `Le SIRET compte ${siret} chiffres.` }
}

// The Luhn key of SIREN and SIRET numbers and the La Poste exception are INSEE practice (the SIRENE register): no official text states them, C. com. art. R123-221 (Ccom_r123_221.formeDuNumero) gives only the digits
/** Whether a SIREN has the legal form (9 digits) with a valid Luhn key (La Poste accepted). */
export function isValidSiren(value: string): boolean {
  if (!hasLegalForm(value)) return false
  return value === LA_POSTE_SIREN || luhnValid(value)
}

/** Whether a SIRET has the legal form (SIREN + 5 digits) with a valid key (Luhn, or the La Poste rule). */
export function isValidSiret(value: string): boolean {
  if (!/^\d+$/.test(value) || !hasLegalForm(sirenOf(value), value)) return false
  if (value.startsWith(LA_POSTE_SIREN)) {
    const sum = value.split('').reduce((total, digit) => total + Number(digit), 0)
    return sum % 5 === 0
  }
  return luhnValid(value)
}

/** The French VAT number of a SIREN (FR + numeric key + SIREN). */
export function frenchVatNumberOf(siren: string): string {
  const key = (12 + 3 * (Number(siren) % 97)) % 97
  return `FR${String(key).padStart(2, '0')}${siren}`
}

/** A VAT number in its canonical form: uppercase, without spaces or dots. */
export function normalizeVatNumber(value: string | null | undefined): string | null {
  const compact = normalizeIdentifier(value)
  return compact ? compact.toUpperCase() : null
}

/**
 * Whether a VAT number is well formed. A French number must end with a
 * valid SIREN and, when its key is numeric, carry the key of that SIREN.
 */
export function isValidVatNumber(value: string): boolean {
  if (value.startsWith('FR')) {
    const match = /^FR([0-9A-Z]{2})(\d{9})$/.exec(value)
    if (!match) return false
    const [, key, siren] = match
    if (!isValidSiren(siren)) return false
    return /^\d{2}$/.test(key) ? frenchVatNumberOf(siren) === value : true
  }
  return /^[A-Z]{2}[0-9A-Z+*.]{2,12}$/.test(value)
}

export interface IdentifierInput {
  siren?: string | null
  siret?: string | null
  vatNumber?: string | null
}

export interface NormalizedIdentifiers {
  siren: string | null
  siret: string | null
  vatNumber: string | null
}

/**
 * Normalizes and checks the identifiers of a tiers. Returns the French
 * reasons they are refused (empty when they are accepted); the SIREN is
 * derived from the SIRET when only the SIRET is given.
 */
export function checkIdentifiers(input: IdentifierInput): { values: NormalizedIdentifiers; errors: string[] } {
  const errors: string[] = []
  const siret = normalizeIdentifier(input.siret)
  let siren = normalizeIdentifier(input.siren)
  const vatNumber = normalizeVatNumber(input.vatNumber)
  const law = lengths()
  const sirenDigits = law ? `${law.sirenDigits} chiffres` : 'le nombre de chiffres attendu'
  const siretDigits = !law ? 'le nombre de chiffres attendu' : law.siretDigitsMin === law.siretDigitsMax ? `${law.siretDigitsMax} chiffres` : `de ${law.siretDigitsMin} à ${law.siretDigitsMax} chiffres`
  if (siren !== null && !isValidSiren(siren)) {
    errors.push(`Le SIREN doit compter ${sirenDigits} et sa clé de contrôle doit être exacte\u00a0: vérifiez-le sur l’avis de situation Sirene.`)
  }
  if (siret !== null && !isValidSiret(siret)) {
    errors.push(`Le SIRET doit compter ${siretDigits} et sa clé de contrôle doit être exacte.`)
  }
  if (siret !== null && siren !== null && isValidSiret(siret) && !isEstablishmentOf(siren, siret)) {
    errors.push('Le SIRET doit commencer par le SIREN du tiers.')
  }
  if (siren === null && siret !== null && isValidSiret(siret)) siren = sirenOf(siret)
  if (vatNumber !== null && !isValidVatNumber(vatNumber)) {
    errors.push('Le numéro de TVA intracommunautaire est mal formé (ex. FR40303265045).')
  }
  if (vatNumber !== null && siren !== null && vatNumber.startsWith('FR') && isValidVatNumber(vatNumber) && !vatNumber.endsWith(siren)) {
    errors.push('Le numéro de TVA français doit se terminer par le SIREN du tiers.')
  }
  return { values: { siren, siret, vatNumber }, errors }
}
