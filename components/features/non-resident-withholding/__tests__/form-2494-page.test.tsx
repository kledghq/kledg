/**
 * The page of the 2494-SD: the recapitulation of page 1 (Ras2494_2026_declaration.declaration of
 * @kledg/law, through form2494Quarter with real law results), the lines by
 * beneficiary, what to check, the PDF and CSV links, the quarter selector.
 * API mocked, fictitious data.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/components/features/companies/company-access', () => ({
  useCompanyAccess: () => ({ can: () => true, denied: () => '' }),
}))

import { form2494Quarter } from '@/lib/invoices/form-2494'
import { purchaseWithholdingOf } from '@/lib/invoices/non-resident-withholding'
import { Form2494Page } from '../form-2494-page'

const w = purchaseWithholdingOf({ day: '2026-10-10', direction: 'PURCHASE', typeCode: '380', supplier: { country: 'US', choice: 'withhold' }, lines: [{ totalExclTaxCents: 100_000, accountCode: '6226', nature: 'SERVICES' }] })
if (w?.status !== 'due') throw new Error('expected a withholding')
const VIEW = {
  ...form2494Quarter({
    year: 2026,
    quarter: 4,
    purchases: [
      { invoiceId: 'i1', number: 'F-1', day: '2026-10-10', supplier: 'Acme Inc.', bookedCents: 25_000, withholding: w },
      { invoiceId: 'i2', number: 'F-2', day: '2026-11-10', supplier: 'Consulting LLC', bookedCents: 0, withholding: w },
    ],
    payslips: [],
  }),
  quarters: ['2026-T4', '2026-T3'],
}

beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(VIEW), { status: 200, headers: { 'content-type': 'application/json' } }))))
afterEach(() => vi.unstubAllGlobals())

describe('Form2494Page', () => {
  it('shows the total, the lines, what to check and the exports of the quarter', async () => {
    render(<Form2494Page companyId="c1" />)
    expect(await screen.findByRole('heading', { name: '4e trimestre 2026' })).toBeInTheDocument()
    expect(screen.getByText('Acme Inc.')).toBeInTheDocument()
    expect(screen.getByText(/^25\s%$/)).toBeInTheDocument()
    expect(screen.getByText(/F-2 de Consulting LLC.*non comptabilisée/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /PDF/ })).toHaveAttribute('href', '/api/companies/c1/non-resident-withholding/export?quarter=2026-T4&format=pdf')
    expect(screen.getByRole('link', { name: /CSV/ })).toHaveAttribute('href', '/api/companies/c1/non-resident-withholding/export?quarter=2026-T4&format=csv')
    expect(screen.getByText(/Formulaire 2494-SD/)).toBeInTheDocument()
  })
})
