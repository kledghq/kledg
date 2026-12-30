/**
 * The guard of every entry write (entry-guards.ts), through the rules of
 * @kledg/law it calls: Pcg_1031_4.dateDEnregistrement (PCG art. 1031-4, closed year and
 * closed periods) and Pcg_1031_3.caractereDefinitif (PCG art. 1031-3, no deletion of a
 * validated entry, so none in a closed year).
 */

import { describe, expect, it } from 'vitest'
import { assertEntryWritableInFiscalYear, type GuardedFiscalYear } from '../entry-guards'

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`)

const year = (over: Partial<GuardedFiscalYear> = {}): GuardedFiscalYear => ({
  id: 'fy-2025',
  year: 2025,
  startDate: day('2025-01-01'),
  endDate: day('2025-12-31'),
  isClosed: false,
  closedAt: null,
  periodLockedThrough: null,
  ...over,
})

describe('assertEntryWritableInFiscalYear', () => {
  it('lets an entry dated in an open year be written, changed and deleted', () => {
    for (const action of ['create', 'update', 'validate', 'delete', 'reverse', 'import'] as const) {
      expect(() => assertEntryWritableInFiscalYear(year(), '2025-06-30', action)).not.toThrow()
    }
  })

  it('refuses every write in a closed year, deletion included (PCG art. 1031-3 and 1031-4)', () => {
    const closed = year({ isClosed: true, closedAt: day('2026-03-01') })
    expect(() => assertEntryWritableInFiscalYear(closed, '2025-06-30', 'create')).toThrow(/L'exercice 2025 est clôturé : aucune écriture ne peut y être créée/)
    expect(() => assertEntryWritableInFiscalYear(closed, '2025-06-30', 'delete')).toThrow(/ne peut y être supprimée/)
    // A year closed through its closing date only (flag not loaded) is closed too
    expect(() => assertEntryWritableInFiscalYear(year({ closedAt: day('2026-03-01') }), '2025-12-31', 'update')).toThrow(/clôturé/)
  })

  it('refuses an entry dated in a closed period and names the first open day to book it on (PCG art. 1031-4)', () => {
    const locked = year({ periodLockedThrough: day('2025-03-31') })
    expect(() => assertEntryWritableInFiscalYear(locked, '2025-03-15', 'create')).toThrow(/clôturée jusqu'au 31\/03\/2025 .* datez l'écriture du 01\/04\/2025 au plus tôt/)
    expect(() => assertEntryWritableInFiscalYear(locked, '2025-04-01', 'create')).not.toThrow()
    // Deleting a draft of a closed period is left to the database trigger of the period lock
    expect(() => assertEntryWritableInFiscalYear(locked, '2025-03-15', 'delete')).not.toThrow()
  })

  it('refuses a date outside the year', () => {
    expect(() => assertEntryWritableInFiscalYear(year(), '2026-01-01')).toThrow(/hors de l'exercice 2025/)
    expect(() => assertEntryWritableInFiscalYear(null, '2025-01-01')).toThrow(/Exercice introuvable/)
  })
})
