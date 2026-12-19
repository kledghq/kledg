/**
 * Conditions of the option or authorisation to self-assess import VAT
 * (CGI art. 1695, II, 2015 to 2021): the fields of the version of the day
 * and what importVatOptionEligibility of @kledg/law says of them.
 */

import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ImportVatConditionsFields } from '../import-vat-conditions'

describe('ImportVatConditionsFields', () => {
  const met = { establishedInEu: true, importsLastTwelveMonths: 4, recordsSystem: true, noSeriousInfringement: true, solvent: true }

  it('asks for the conditions until they are recorded', () => {
    render(<ImportVatConditionsFields authorisationOn="2019-03-10" value={null} onChange={vi.fn()} disabled={false} />)
    expect(screen.getByText(/Conditions remplies le 10\/03\/2019/)).toBeInTheDocument()
    expect(screen.getByLabelText(/Solvabilité financière/)).toBeInTheDocument()
    expect(screen.getByText(/Renseignez les conditions/)).toBeInTheDocument()
  })

  it('says whether the conditions recorded allowed the authorisation, and records a change', async () => {
    const onChange = vi.fn()
    const { rerender } = render(<ImportVatConditionsFields authorisationOn="2019-03-10" value={met} onChange={onChange} disabled={false} />)
    expect(screen.getByRole('status')).toHaveTextContent(/permettaient l’autoliquidation .*CGI, art\. 1695, II/)
    await userEvent.click(screen.getByLabelText(/Solvabilité financière/))
    expect(onChange).toHaveBeenCalledWith({ ...met, solvent: false })
    rerender(<ImportVatConditionsFields authorisationOn="2019-03-10" value={{ ...met, solvent: false }} onChange={onChange} disabled={false} />)
    expect(screen.getByRole('status')).toHaveTextContent(/ne permettaient pas/)
  })

  it('shows the clearance approval of 2015 and 2016 instead', () => {
    render(<ImportVatConditionsFields authorisationOn="2015-05-01" value={{ establishedInEu: true, singleDomiciliationApproval: true }} onChange={vi.fn()} disabled={false} />)
    expect(screen.getByLabelText(/domiciliation unique/)).toBeInTheDocument()
    expect(screen.queryByLabelText(/Solvabilité/)).toBeNull()
    expect(screen.getByRole('status')).toHaveTextContent(/permettaient/)
  })
})
