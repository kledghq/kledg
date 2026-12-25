/**
 * FEC validator: each rule of LPF art. A47 A-1 / BOI-CF-IOR-60-40-20 it
 * enforces, checked on a file broken on purpose.
 */

import { readFileSync } from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { FEC_FIELDS } from '../format'
import { entryCounterOf, validateFec } from '../validator'

const GOLDEN = readFileSync(path.join(__dirname, 'fixtures', '123456789FEC20251231.txt'), 'utf8')
const HEADER = FEC_FIELDS.join('\t')

type Row = Partial<Record<(typeof FEC_FIELDS)[number], string>>

function row(values: Row): string {
  const base: Row = {
    JournalCode: 'OD',
    JournalLib: 'Opérations diverses',
    EcritureNum: '1',
    EcritureDate: '20250115',
    CompteNum: '512000',
    CompteLib: 'Banque',
    PieceRef: 'P1',
    PieceDate: '20250115',
    EcritureLib: 'Test',
    Debit: '0,00',
    Credit: '0,00',
    ValidDate: '20250115',
  }
  const merged = { ...base, ...values }
  return FEC_FIELDS.map((f) => merged[f] ?? '').join('\t')
}

const file = (...rows: string[]) => [HEADER, ...rows].join('\r\n') + '\r\n'
const balanced = (n: string, extra: Row = {}) => [
  row({ EcritureNum: n, Debit: '100,00', ...extra }),
  row({ EcritureNum: n, CompteNum: '706000', CompteLib: 'Ventes', Credit: '100,00', ...extra }),
]
const messages = (content: string, options = {}) => validateFec(content, options).errors.map((e) => e.message).join('\n')

describe('validateFec', () => {
  it('accepts a compliant file', () => {
    const report = validateFec(file(...balanced('1'), ...balanced('2')))
    expect(report.errors).toEqual([])
    expect(report.valid).toBe(true)
  })

  it('accepts the pipe separator', () => {
    expect(validateFec(file(...balanced('1')).replace(/\t/g, '|')).errors).toEqual([])
  })

  it('refuses a header that is not the 18 fields in order', () => {
    const swapped = file(...balanced('1')).replace('JournalCode\tJournalLib', 'JournalLib\tJournalCode')
    expect(messages(swapped)).toContain('En-tête non conforme')
    expect(messages(file(...balanced('1')).replace(/\t/g, ';'))).toContain('Séparateur de zones absent')
  })

  it('refuses records without 18 fields', () => {
    expect(messages(file(...balanced('1'), 'OD\tx'))).toContain('2 zones au lieu de 18')
  })

  it('refuses blank mandatory fields', () => {
    const content = file(...balanced('1', { PieceRef: '' }))
    expect(messages(content)).toContain('Zone PieceRef obligatoire non renseignée')
    expect(messages(file(...balanced('1', { ValidDate: '' })))).toContain('Zone ValidDate obligatoire')
  })

  it('refuses dates that are not AAAAMMJJ calendar days', () => {
    expect(messages(file(...balanced('1', { EcritureDate: '2025-01-15' })))).toContain('EcritureDate « 2025-01-15 »')
    expect(messages(file(...balanced('1', { PieceDate: '20250230' })))).toContain('PieceDate « 20250230 »')
  })

  it('refuses amounts with a dot, a thousands separator or three decimals', () => {
    expect(messages(file(row({ Debit: '100.00' }), row({ CompteNum: '706000', Credit: '100,00' })))).toContain('Debit « 100.00 »')
    expect(messages(file(row({ Debit: '1 000,00' }), row({ CompteNum: '706000', Credit: '1000,00' })))).toContain('sans séparateur de milliers')
    expect(messages(file(row({ Debit: '1,005' }), row({ CompteNum: '706000', Credit: '1,005' })))).toContain('Debit « 1,005 »')
  })

  it('refuses a line with both debit and credit', () => {
    const content = file(row({ Debit: '100,00', Credit: '100,00' }), row({ CompteNum: '706000', Credit: '0,00', Debit: '0,00' }))
    expect(messages(content)).toContain('Débit et crédit renseignés sur la même ligne')
  })

  it('accepts signed amounts, the sign first or last (A47 A-1, XII 2°)', () => {
    const content = file(row({ Debit: '-100,00' }), row({ CompteNum: '706000', Credit: '100,00-' }))
    expect(validateFec(content).errors).toEqual([])
    expect(messages(file(row({ Debit: '-100,00' }), row({ CompteNum: '706000', Debit: '-100,00' })))).toContain('non équilibrée')
  })

  it('reads the Montant and Sens presentation (A47 A-1, VII 2° and X)', () => {
    const header = HEADER.replace('Debit\tCredit', 'Montant\tSens')
    const line = (n: string, account: string, sens: string) =>
      row({ EcritureNum: n, CompteNum: account, Debit: '100,00', Credit: sens })
    const letters = [header, line('1', '512000', 'D'), line('1', '706000', 'C'), line('2', '512000', 'D'), line('2', '706000', 'C')].join('\r\n') + '\r\n'
    const report = validateFec(letters)
    expect(report.errors).toEqual([])
    expect(report.stats.totalDebit).toBe('200,00')
    const digits = [header, line('1', '512000', '+1'), line('1', '706000', '-1')].join('\r\n') + '\r\n'
    expect(validateFec(digits).errors).toEqual([])
    // One convention for the whole file (X, Lpf_a47_a_1.conventionDeSens, #144)
    const mixed = [header, line('1', '512000', 'D'), line('1', '706000', 'C'), line('2', '512000', '+1'), line('2', '706000', '-1')].join('\r\n') + '\r\n'
    expect(validateFec(mixed).errors).toEqual([expect.objectContaining({ line: null, field: 'Sens', message: expect.stringContaining('mêle D/C et +1/-1') })])
    const wrong = [header, line('1', '512000', 'X'), line('1', '706000', 'C')].join('\r\n') + '\r\n'
    expect(messages(wrong)).toContain('Sens « X »')
  })

  it('refuses an account number whose first three characters are not digits (A47 A-1, VII 1°)', () => {
    expect(messages(file(row({ CompteNum: 'CLI001', Debit: '1,00' }), row({ CompteNum: '706000', Credit: '1,00' })))).toContain('CompteNum « CLI001 »')
  })

  it('refuses an unbalanced entry and an unbalanced file', () => {
    const content = file(row({ Debit: '100,00' }), row({ CompteNum: '706000', Credit: '99,99' }))
    const text = messages(content)
    expect(text).toContain('Écriture OD n° 1 non équilibrée : débit 100,00, crédit 99,99')
    expect(text).toContain('Fichier non équilibré')
  })

  it('finds a file balanced when its totals pass 2^53 cents', () => {
    // Two entries of 50 000 000 000 000,00 € each: 10^16 cents in all, above 2^53.
    const big = (n: string) => [row({ EcritureNum: n, Debit: '50000000000000,00' }), row({ EcritureNum: n, CompteNum: '706000', CompteLib: 'Ventes', Credit: '50000000000000,00' })]
    expect(messages(file(...big('1'), ...big('2')))).not.toContain('Fichier non équilibré')
  })

  it('balances 0,10 + 0,20 against 0,30 exactly', () => {
    const content = file(row({ Debit: '0,10' }), row({ Debit: '0,20' }), row({ CompteNum: '706000', Credit: '0,30' }))
    expect(validateFec(content).errors).toEqual([])
  })

  it('refuses a single-line entry and an entry with several dates', () => {
    expect(messages(file(row({ Debit: '0,00' })))).toContain('une seule ligne')
    const twoDates = file(row({ Debit: '1,00' }), row({ CompteNum: '706000', Credit: '1,00', EcritureDate: '20250116' }))
    expect(messages(twoDates)).toContain("plusieurs dates d'écriture")
  })

  it('refuses gaps in a global numbering', () => {
    expect(messages(file(...balanced('1'), ...balanced('3')))).toContain('Numérotation non continue : rupture entre 1 et 3')
  })

  it('checks a per-journal numbering journal by journal', () => {
    const content = file(
      ...balanced('1'),
      ...balanced('1', { JournalCode: 'VE', JournalLib: 'Ventes' }),
      ...balanced('2', { JournalCode: 'VE', JournalLib: 'Ventes' }),
    )
    const report = validateFec(content)
    expect(report.errors).toEqual([])
    expect(report.stats.numbering).toBe('journal')
    const gap = file(...balanced('1'), ...balanced('1', { JournalCode: 'VE' }), ...balanced('3', { JournalCode: 'VE' }))
    expect(messages(gap)).toContain('Numérotation du journal VE non continue')
  })

  it('refuses opening entries that do not carry the first numbers, warns on the validation order (A47 A-1, VII 1° and 3°)', () => {
    const report = validateFec(file(...balanced('1', { ValidDate: '20250120' }), ...balanced('2'), ...balanced('3', { JournalCode: 'AN' })))
    expect(report.errors.map((e) => e.message).join('\n')).toContain("Écriture d'à-nouveaux AN n° 3")
    expect(report.warnings.map((w) => w.message).join('\n')).toContain("dans l'ordre de leur validation")
    expect(validateFec(file(...balanced('1', { JournalCode: 'AN' }), ...balanced('2'))).errors).toEqual([])
  })

  it('warns when the entries are not recorded chronologically (C. com. L123-12)', () => {
    const report = validateFec(file(...balanced('1', { EcritureDate: '20250120', PieceDate: '20250120' }), ...balanced('2')))
    expect(report.errors).toEqual([])
    expect(report.warnings.map((w) => w.message).join('\n')).toContain('L123-12')
  })

  it('warns when entries of a day are out of number order or opening entries come late', () => {
    const report = validateFec(file(...balanced('2'), ...balanced('1'), ...balanced('3', { JournalCode: 'AN' })))
    const warnings = report.warnings.map((w) => w.message).join('\n')
    expect(warnings).toContain('Écriture OD n° 1 classée après l’écriture OD n° 2, validée le même jour'.replace('’', "'"))
    expect(warnings).toContain("d'à-nouveaux")
  })

  it('checks the file name SirenFECAAAAMMJJ', () => {
    expect(messages(GOLDEN, { fileName: 'FEC_societe_2025.txt' })).toContain('Nom de fichier')
    expect(messages(GOLDEN, { fileName: '123456789FEC20251231.txt', closingDate: '20241231' })).toContain('date de clôture')
    expect(validateFec(GOLDEN, { fileName: '123456789FEC20251231.txt', closingDate: '20251231' }).valid).toBe(true)
  })

  it('warns about lettrage and auxiliary account fields used alone', () => {
    const report = validateFec(file(...balanced('1', { EcritureLet: 'AA', CompAuxNum: 'C1' })))
    const warnings = report.warnings.map((w) => w.message).join('\n')
    expect(warnings).toContain('EcritureLet renseignée sans DateLet')
    expect(warnings).toContain('CompAuxNum et CompAuxLib')
  })
})

/** A balanced entry of journal `journal`, number `n`, dated and validated on 2025-01-`day`. */
const entry = (journal: string, n: string, day: number, validDay = day) => {
  const date = `202501${String(day).padStart(2, '0')}`
  const valid = `202501${String(validDay).padStart(2, '0')}`
  return balanced(n, { JournalCode: journal, JournalLib: journal, EcritureDate: date, PieceDate: date, ValidDate: valid })
}
const warningsOf = (content: string) => validateFec(content).warnings.map((w) => w.message).join('\n')

describe('validateFec: numbering and validation chronology (#270)', () => {
  it('reads the example of #270 as one sequence for all journals, TEST-T2 as a reference', () => {
    // In validation order, on distinct days: AN 1, BQ 2, VE 3, BQ 4, OD TEST-T2
    const content = file(...entry('AN', '1', 1), ...entry('BQ', '2', 2), ...entry('VE', '3', 3), ...entry('BQ', '4', 4), ...entry('OD', 'TEST-T2', 5))
    const report = validateFec(content)
    expect(report.errors).toEqual([])
    expect(messages(content)).not.toContain('rupture')
    expect(report.stats).toMatchObject({ numbering: 'global', references: 1 })
    expect(report.stats.sequences).toEqual([{ example: '1', reading: 'global', entries: 4, journals: ['AN', 'BQ', 'VE'] }])
    expect(report.warnings.map((w) => w.message)).toEqual([
      "Numéro d'écriture OD n° TEST-T2 hors séquence\u00a0: il ne suit aucun compteur du fichier, sa continuité n'a pas pu être vérifiée",
    ])
    expect(report.warnings[0].line).toBe(10)
  })

  it('flags TEST-T2 listed next to entry 2, out of validation order', () => {
    const content = file(...entry('AN', '1', 1), ...entry('BQ', '2', 2), ...entry('OD', 'TEST-T2', 5), ...entry('VE', '3', 3), ...entry('BQ', '4', 4))
    expect(validateFec(content).errors).toEqual([])
    expect(warningsOf(content)).toContain(
      "Écriture VE n° 3 (validée le 03/01/2025) classée après l'écriture OD n° TEST-T2 (validée le 05/01/2025)\u00a0: les écritures se suivent dans l'ordre de leur validation",
    )
  })

  it('checks one sequence for all journals', () => {
    const ok = file(...entry('VE', '1', 1), ...entry('BQ', '2', 2), ...entry('AC', '3', 3))
    expect(validateFec(ok).errors).toEqual([])
    expect(validateFec(ok).stats.numbering).toBe('global')
    const gap = file(...entry('VE', '1', 1), ...entry('BQ', '2', 2), ...entry('AC', '4', 3))
    expect(messages(gap)).toBe('Numérotation non continue\u00a0: rupture entre 2 et 4')
  })

  it('reports a number given twice in one sequence, not gaps in every journal', () => {
    const content = file(...entry('OD', '1', 1), ...entry('VE', '2', 2), ...entry('BQ', '2', 3), ...entry('OD', '3', 4), ...entry('VE', '4', 5), ...entry('BQ', '5', 6))
    const report = validateFec(content)
    expect(report.stats.numbering).toBe('global')
    expect(messages(content)).toBe('Numérotation\u00a0: le n° 2 (VE n° 2, BQ n° 2) est attribué à plusieurs écritures')
  })

  it('checks one sequence per journal, prefixed by the journal code or not', () => {
    const prefixed = file(...entry('VT', 'VT-1', 1), ...entry('AC', 'AC-1', 2), ...entry('VT', 'VT-2', 3), ...entry('AC', 'AC-2', 4), ...entry('BQ', '1', 5))
    const report = validateFec(prefixed)
    expect(report.errors).toEqual([])
    expect(report.stats).toMatchObject({ numbering: 'journal', references: 0 })
    const gap = file(...entry('VT', 'VT-1', 1), ...entry('AC', 'AC-1', 2), ...entry('VT', 'VT-2', 3), ...entry('AC', 'AC-3', 4), ...entry('VT', 'VT-3', 5))
    expect(messages(gap)).toBe('Numérotation du journal AC non continue\u00a0: rupture entre 1 et 3')
  })

  it('keeps Kledg legacy numbers "OD-42", "VE-43" as one sequence', () => {
    const content = file(...entry('OD', 'OD-42', 1), ...entry('VE', 'VE-43', 2), ...entry('VE', '44', 3))
    const report = validateFec(content)
    expect(report.errors).toEqual([])
    expect(report.stats.numbering).toBe('global')
  })

  it('reports as ambiguous numbers continuous per journal only, with no shared number', () => {
    const content = file(...entry('VE', '1', 1), ...entry('VE', '2', 2), ...entry('BQ', '5', 3), ...entry('BQ', '6', 4))
    const report = validateFec(content)
    expect(report.errors).toEqual([])
    expect(report.stats.numbering).toBe('ambiguous')
    expect(warningsOf(content)).toContain(
      'Numérotation ambiguë\u00a0: continue dans chaque journal (VE, BQ), elle présente des ruptures si elle est commune à tous les journaux (entre 2 et 5)',
    )
  })

  it('reports as ambiguous numbers that both readings explain equally badly', () => {
    // One sequence with number 2 given twice, or one per journal with a gap in BQ
    const content = file(...entry('AN', '1', 1), ...entry('BQ', '2', 2), ...entry('VE', '3', 3), ...entry('BQ', '4', 4), ...entry('VE', '2', 5))
    const report = validateFec(content)
    expect(report.stats.numbering).toBe('ambiguous')
    expect(messages(content)).toBe(
      'Numérotation ambiguë et non continue\u00a0: commune à tous les journaux, elle présente le n° 2 (BQ n° 2, VE n° 2) attribué plusieurs fois\u00a0; propre à chaque journal, elle présente BQ\u00a0: rupture entre 2 et 4. Vérifiez les numéros de ces écritures.',
    )
  })

  it('takes the last group of digits of mixed alphanumeric numbers, and leaves references aside', () => {
    const content = file(
      ...entry('OD', '2025-0001', 1),
      ...entry('VE', '2025-0002', 2),
      ...entry('VE', 'FA-0012', 3),
      ...entry('BQ', '2025-0003', 4),
      ...entry('BQ', 'VIREMENT', 5),
      ...entry('OD', 'TR-1732000000000', 6),
    )
    const report = validateFec(content)
    expect(report.errors).toEqual([])
    expect(report.stats).toMatchObject({ numbering: 'global', references: 3 })
    expect(warningsOf(content)).toContain('3 numéros d\'écriture hors séquence (VE n° FA-0012, BQ n° VIREMENT, OD n° TR-1732000000000)')
    const gap = file(...entry('OD', '2025-0001', 1), ...entry('VE', '2025-0003', 2), ...entry('VE', 'FA-2', 3))
    expect(messages(gap)).toBe('Numérotation non continue\u00a0: rupture entre 1 et 3')
  })

  it('checks each sequence of a file with several shapes of number', () => {
    const content = file(...entry('VE', 'F1', 1), ...entry('VE', 'F2', 2), ...entry('OD', 'X-1', 3), ...entry('OD', 'X-3', 4))
    expect(messages(content)).toBe('Numérotation des numéros du type « X-1 » non continue\u00a0: rupture entre 1 et 3')
  })

  it('leaves the numbering unchecked when no number follows a counter', () => {
    const report = validateFec(file(...entry('OD', 'A', 1), ...entry('VE', 'B', 2)))
    expect(report.errors).toEqual([])
    expect(report.stats).toMatchObject({ numbering: 'unchecked', references: 2 })
  })

  it('checks the validation chronology apart from the numbering', () => {
    // Continuous numbers, but number 2 was validated before number 1
    const content = file(...entry('OD', '1', 1, 10), ...entry('VE', '2', 2, 5), ...entry('BQ', '3', 3, 11))
    const report = validateFec(content)
    expect(report.errors).toEqual([])
    const warnings = warningsOf(content)
    expect(warnings).toContain(
      "Numérotation non chronologique\u00a0: l'écriture VE n° 2 a été validée le 05/01/2025, avant l'écriture OD n° 1 (validée le 10/01/2025)",
    )
    expect(warnings).toContain("Écriture VE n° 2 (validée le 05/01/2025) classée après l'écriture OD n° 1 (validée le 10/01/2025)")
    // Opening entries may be validated late (BOFiP § 110)
    expect(validateFec(file(...entry('AN', '3', 1, 20), ...entry('VE', '1', 2), ...entry('BQ', '2', 3))).warnings).toEqual([])
  })
})

describe('entryCounterOf', () => {
  it.each([
    ['OD', '42', '#', 42],
    ['OD', '0042', '#', 42],
    ['VT', 'VT-12', '#', 12],
    ['VT', 'vt12', '#', 12],
    ['OD', '2026-2', '2026-#', 2],
    ['OD', 'TEST-T2', 'TEST-T#', 2],
    ['A', 'AN-3', 'AN-#', 3],
    ['OD', 'F12-B', 'F#-B', 12],
  ])('%s %s -> %s %d', (journal, number, pattern, seq) => {
    expect(entryCounterOf(journal, number)).toEqual({ pattern, seq })
  })

  it('finds no counter in numbers without digits, provisional numbers and timestamps', () => {
    expect(entryCounterOf('OD', 'VIREMENT')).toBeNull()
    expect(entryCounterOf('OD', 'BR-1A2B3C')).toBeNull()
    expect(entryCounterOf('OD', 'TR-1732000000000')).toBeNull()
  })
})
