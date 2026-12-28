import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/prisma', async () => (await import('@/lib/__tests__/helpers/prisma-mock')).prismaModuleMock())

import { ossReturnCsv } from '../export-oss-return.service'
import { ossQuarterOf } from '../oss-return'
import type { OssReturn } from '../oss-return.service'

describe('OSS return as a CSV file', () => {
  it('lists the supplies per member state, rate and nature, the corrections and the balances, due on the day of ossReturnDueDate', () => {
    const quarter = ossQuarterOf('2026-T3')!
    const oss: OssReturn = {
      ...quarter,
      rows: [
        { country: 'DE', rateBp: 1900, nature: 'SERVICES', baseCents: 300_000_000_000, vatCents: 57_000_000_000 },
        { country: 'IT', rateBp: 2200, nature: 'GOODS', baseCents: 10_000, vatCents: 2_200 },
      ],
      corrections: [{ country: 'IT', period: '2026-T1', baseCents: -5_000, vatCents: -1_100, lastDay: '2029-04-30', inTime: true, byAmendment: false }],
      countries: [
        { country: 'DE', baseCents: 300_000_000_000, vatCents: 57_000_000_000, correctionVatCents: 0, balanceVatCents: 57_000_000_000 },
        { country: 'IT', baseCents: 10_000, vatCents: 2_200, correctionVatCents: -1_100, balanceVatCents: 1_100 },
      ],
      totalBaseCents: 300_000_010_000,
      totalVatCents: 57_000_002_200,
      totalCorrectionVatCents: -1_100,
      amountDueCents: 57_000_001_100,
      refundedCents: 0,
      invoices: 3,
      payments: 0,
      waiting: [],
      ledgerVatCents: 57_000_001_100,
      elsewhereVatCents: 0,
      hasOssSales: true,
    }
    const csv = ossReturnCsv(oss, 'Ma SASU')
    expect(quarter.dueDate).toBe('2026-10-31')
    expect(csv).toContain('Échéance (dépôt et paiement);2026-10-31')
    expect(csv).toContain('DE;Allemagne;Services;19;3000000000,00;570000000,00')
    expect(csv).toContain('IT;Italie;Biens (ventes à distance);22;100,00;22,00')
    expect(csv).toContain('IT;Italie;2026-T1;-11,00;2029-04-30')
    expect(csv).toContain('IT;Italie;100,00;22,00;-11,00;11,00')
    expect(csv).toContain('À payer (€);570000011,00')
  })
})
