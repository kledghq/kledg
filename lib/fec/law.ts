/**
 * The fichier des écritures comptables (LPF art. A47 A-1) as the compiled
 * module `Lpf_a47_a_1` of @kledg/law reads it, and back: the field names of
 * the article's tables, the regime and the presentation of the file, the
 * "Sens" values, and the reading of a date and of a number (XII). Catala has
 * no strings: the reading of characters is done here, in TypeScript, as the
 * article says (XII); what each field must hold, which may be blank, the
 * order of the entries and the numbering are decided by the module.
 * Client-safe: the import wizard and the entry form use it.
 */

import * as Lpf_a47_a_1 from '@kledg/law/Lpf_a47_a_1'
import { absent, date, isoDate, present, UNIT, type Option } from '@kledg/law/valeurs'

/** Debit and credit columns, or "Montant" and "Sens" (VII 2°, VIII 4°, 6°, 8°). */
export type FecPresentation = 'debitCredit' | 'amountDirection'
export type FecFieldType = 'alphanumeric' | 'date' | 'numeric'

/** A field of the FEC, as `Lpf_a47_a_1.champs` lists it. */
export interface FecFieldInfo {
  /** 1-based position in the line. */
  rank: number
  name: string
  type: FecFieldType
  /** "(à blanc si non utilisé)". */
  optional: boolean
}

/** Field names as the article's tables write them. */
const FIELD_NAMES: Record<Lpf_a47_a_1.Champ['tag'], string> = {
  JournalCode: 'JournalCode',
  JournalLib: 'JournalLib',
  EcritureNum: 'EcritureNum',
  EcritureDate: 'EcritureDate',
  CompteNum: 'CompteNum',
  CompteLib: 'CompteLib',
  CompAuxNum: 'CompAuxNum',
  CompAuxLib: 'CompAuxLib',
  PieceRef: 'PieceRef',
  PieceDate: 'PieceDate',
  EcritureLib: 'EcritureLib',
  Debit: 'Debit',
  Credit: 'Credit',
  // VIII 7° names field 13 "Crédit".
  CreditAccentue: 'Crédit',
  EcritureLet: 'EcritureLet',
  DateLet: 'DateLet',
  ValidDate: 'ValidDate',
  Montantdevise: 'Montantdevise',
  Idevise: 'Idevise',
  Montant: 'Montant',
  Sens: 'Sens',
  DateRglt: 'DateRglt',
  ModeRglt: 'ModeRglt',
  NatOp: 'NatOp',
  IdClient: 'IdClient',
}
const FIELDS_BY_NAME = new Map(Object.entries(FIELD_NAMES).map(([tag, name]) => [name, tag as Lpf_a47_a_1.Champ['tag']]))
const TYPES = { Alphanumerique: 'alphanumeric', DateAAAAMMJJ: 'date', Numerique: 'numeric' } as const

/** The name of a field as the article writes it. */
export function fecFieldName(champ: Lpf_a47_a_1.Champ): string {
  return FIELD_NAMES[champ.tag]
}

/** The field names of a header as `Lpf_a47_a_1.enTete` takes them (`nomsIn`): absent for a name the article does not use. */
export function fecHeaderNames(names: string[]): Option<Lpf_a47_a_1.Champ>[] {
  return names.map((name) => {
    const tag = FIELDS_BY_NAME.get(name)
    return tag === undefined ? absent : present(Lpf_a47_a_1.Champ[tag](UNIT))
  })
}

/** The fields of `Lpf_a47_a_1.champs`, in order. */
export function fecFields(r: Lpf_a47_a_1.Champs): FecFieldInfo[] {
  return r.informations.map((i) => ({ rank: Number(i.rang), name: FIELD_NAMES[i.champ.tag], type: TYPES[i.typeDeChamp.tag], optional: i.facultative }))
}

/** Kledg keeps accounts under commercial law (VII). */
export const FEC_REGIME: Lpf_a47_a_1.Regime = Lpf_a47_a_1.Regime.DroitCommercial(UNIT)

export function fecPresentation(p: FecPresentation = 'debitCredit'): Lpf_a47_a_1.Presentation {
  return p === 'debitCredit' ? Lpf_a47_a_1.Presentation.DebitEtCredit(UNIT) : Lpf_a47_a_1.Presentation.MontantEtSens(UNIT)
}

const SENS = { D: 'D', C: 'C', '+1': 'PlusUn', '-1': 'MoinsUn' } as const

/** A "Sens" value (X), trimmed by the caller: D, C, +1 or -1, else any other value. */
export function fecSens(value: string | undefined): Lpf_a47_a_1.ValeurDeSens {
  const tag = SENS[(value ?? '') as keyof typeof SENS]
  return tag ? Lpf_a47_a_1.ValeurDeSens[tag](UNIT) : Lpf_a47_a_1.ValeurDeSens.AutreValeur(UNIT)
}

// LAW-IN-KLEDG: the characters of a date and of a number of the FEC (LPF art. A47 A-1, XII 2° and 4°): Catala has no
// strings, so Kledg cuts the digits out of the zone; the law reads them (`dateAAAAMMJJ`, `valeurNumerique`).

/** A date AAAAMMJJ, no separator, that is a calendar day (XII 4°, `Lpf_a47_a_1.dateAAAAMMJJ` read on `asOf`, default today). */
export function isFecDate(value: string, asOf: string = new Date().toISOString().slice(0, 10)): boolean {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(value)
  if (!m) return false
  return Lpf_a47_a_1.dateAAAAMMJJ({ dateAppreciationIn: date(asOf), aaaaIn: BigInt(m[1]), mmIn: BigInt(m[2]), jjIn: BigInt(m[3]) }).jourDuCalendrier
}

/**
 * A number as XII 2° writes it: decimal digits, the comma before the
 * decimals, no thousands separator, possibly signed by its first character
 * or by its last one, right of the decimals.
 */
export function isFecNumber(value: string): boolean {
  return /^[+-]?\d+(,\d+)?$/.test(value) || /^\d+(,\d+)?[+-]$/.test(value)
}

/**
 * A number of the FEC (XII 2°) split as `Lpf_a47_a_1.valeurNumerique` takes
 * it (sign, whole part, decimal digits and their count); null when it is not
 * a FEC number.
 */
export function fecNumberParts(value: string): { negatifIn: boolean; partieEntiereIn: bigint; chiffresDecimauxIn: bigint; nombreDeDecimalesIn: bigint } | null {
  const v = value.trim()
  const m = /^([+-]?)(\d+)(?:,(\d+))?$/.exec(v) ?? /^()(\d+)(?:,(\d+))?([+-])$/.exec(v)
  if (!m) return null
  const sign = m[1] || m[4] || ''
  const decimals = m[3] ?? ''
  return { negatifIn: sign === '-', partieEntiereIn: BigInt(m[2]), chiffresDecimauxIn: BigInt(decimals === '' ? '0' : decimals), nombreDeDecimalesIn: BigInt(decimals.length) }
}

/**
 * The zones of one line as `Lpf_a47_a_1.ligne` reads them, against the
 * fields of `Lpf_a47_a_1.champs` (`fields`: the zones, split on the
 * separator): filled or not, written as XII says for its type, the three
 * first characters digits (CompteNum, VII 1°); and the "Sens" value (X).
 */
export function fecLineZones(spec: Lpf_a47_a_1.Champs, fields: string[]): { zonesIn: { renseignee: boolean; bienFormee: boolean; troisPremiersChiffres: boolean }[]; sensIn: Lpf_a47_a_1.ValeurDeSens } {
  const zonesIn = fields.map((value, i) => {
    const type = spec.informations[i]?.typeDeChamp.tag
    const v = value.trim()
    return { renseignee: v !== '', bienFormee: type === 'DateAAAAMMJJ' ? isFecDate(v) : type === 'Numerique' ? isFecNumber(v) : true, troisPremiersChiffres: /^\d{3}/.test(v) }
  })
  const sensRank = spec.informations.find((i) => i.champ.tag === 'Sens')?.rang
  return { zonesIn, sensIn: fecSens(sensRank === undefined ? undefined : fields[Number(sensRank) - 1]?.trim()) }
}

/** An entry of the file as Kledg describes it to `Lpf_a47_a_1.ecritures`. */
export interface FecEntry {
  /** Position of EcritureNum in its sequence (a whole number). */
  number: number
  /** Validation day (yyyy-mm-dd). */
  validatedOn: string
  /** Entry carrying forward the balances of the previous fiscal year (à-nouveaux). */
  opening?: boolean
  /** Centralisation entry of an auxiliary journal. */
  centralisation?: boolean
  /** Entry that closes the income and expense accounts (classes 6 and 7) into the result. */
  incomeExpenseClosing?: boolean
}

/** The entries as `Lpf_a47_a_1.ecritures` takes them (`ecrituresIn`); its results give 1-based ranks (`exclues`, `horsOrdreDeValidation`) or numbers. */
export function fecEcritures(entries: FecEntry[]): Lpf_a47_a_1.Ecriture[] {
  return entries.map((e, i) => {
    if (!Number.isSafeInteger(e.number)) throw new RangeError(`entries[${i}].number must be a whole number, got ${e.number}`)
    return {
      numero: BigInt(e.number),
      dateDeValidation: date(e.validatedOn),
      repriseDesSoldes: e.opening ?? false,
      centralisation: e.centralisation ?? false,
      soldeDesChargesEtProduits: e.incomeExpenseClosing ?? false,
    }
  })
}

/** A Kledg FEC as `Lpf_a47_a_1.champs` and `Lpf_a47_a_1.enTete` read it: accounts kept under commercial law, "Debit" and "Credit". */
export const FEC_DEBIT_CREDIT = { regimeIn: FEC_REGIME, presentationIn: fecPresentation('debitCredit') }

/** The name of the file, "SirenFECAAAAMMJJ" (IX), from `Lpf_a47_a_1.nomDuFichier` (the date of the name). */
export function fecFileNameOf(siren: string, r: Lpf_a47_a_1.NomDuFichier): string {
  if (!/^\d{9}$/.test(siren)) throw new RangeError(`siren must be 9 digits, got ${siren}`)
  return `${siren}FEC${isoDate(r.dateDuNom).replace(/-/g, '')}`
}

export type FecCharacterSet = 'ascii' | 'iso8859-15' | 'utf8' | 'ebcdic' | 'other'
const CHARACTER_SETS = { ascii: 'Ascii', 'iso8859-15': 'Iso8859_15', utf8: 'Utf8', ebcdic: 'Ebcdic', other: 'AutreJeu' } as const

/** The character set as `Lpf_a47_a_1.codageDesCaracteres` takes it (`jeuIn`, XII 1°). */
export function fecJeu(characterSet: FecCharacterSet): Lpf_a47_a_1.JeuDeCaracteres {
  return Lpf_a47_a_1.JeuDeCaracteres[CHARACTER_SETS[characterSet]](UNIT)
}

/** The zone separators of VI 1° c as characters, with the value `Lpf_a47_a_1.separateurs` takes (`separateurDeZoneIn`). */
export const FEC_ZONE_SEPARATORS: ReadonlyArray<readonly [string, Lpf_a47_a_1.SeparateurDeZone]> = [
  ['\t', Lpf_a47_a_1.SeparateurDeZone.Tabulation(UNIT)],
  ['|', Lpf_a47_a_1.SeparateurDeZone.BarreVerticale(UNIT)],
]

/** CR/LF between records, as `Lpf_a47_a_1.separateurs` takes it (`separateurDEnregistrementIn`). */
export const FEC_CRLF: Lpf_a47_a_1.SeparateurDEnregistrement = Lpf_a47_a_1.SeparateurDEnregistrement.RetourChariotEtFinDeLigne(UNIT)
