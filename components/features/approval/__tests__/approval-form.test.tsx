/**
 * The approval form (components/features/approval/approval-form.tsx):
 * labels follow the legal form (gérant for a SARL, président for a SASU,
 * no attendance for an associé unique), an edit shows the unsaved changes
 * bar and cancelling it removes it (regression: optional fields missing
 * from the defaults kept the form dirty after a save), and the saved values
 * are sent through the shared schema.
 */

import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { ApprovalForm } from '../approval-form'
import { buildApprovalPack } from '@/lib/approval/pack'
import type { ApprovalView } from '@/lib/approval/get-approval.service'
import { complete, contextFor, details } from '@/lib/approval/__tests__/fixtures'

function viewFor(legalType: string, saved = details()): ApprovalView {
  const context = contextFor(legalType)
  return { context, details: saved, saved: null, pack: buildApprovalPack(context, saved), persons: [{ id: 'p1', name: 'Jeanne Martin' }], sources: [] }
}

describe('ApprovalForm', () => {
  it('asks a SARL for its gérant, the presence of each associé and the votes', () => {
    render(<ApprovalForm view={viewFor('SARL')} saving={false} onSave={vi.fn()} />)
    expect(screen.getByText('Le gérant signe les documents.')).toBeInTheDocument()
    expect(screen.getByText('Présence et votes')).toBeInTheDocument()
    expect(screen.getByLabelText("Date de l'assemblée")).toBeInTheDocument()
    expect(screen.getByText('Résultat des votes')).toBeInTheDocument()
    expect(screen.getByText('Deuxième consultation')).toBeInTheDocument()
  })

  it('shows the payment delays Kledg writes in the report of a company whose accounts are certified (C. com. D441-6)', () => {
    const saved = complete({ hasAuditor: true, size: { category: 'medium', employees: 60 }, managementReport: { produce: true, activity: 'Ventes.', outlook: 'Stable.' } })
    const late = { direction: 'SALE' as const, creditNote: false, issueDate: '2025-10-01', dueDate: '2025-10-31', totalInclTaxCents: 300_000, paidAtClosingCents: 0, paymentDayUnknown: false }
    const context = contextFor('SAS', { delayInvoices: { invoices: [late], truncated: false } })
    render(<ApprovalForm view={{ context, details: saved, saved: null, pack: buildApprovalPack(context, saved), persons: [], sources: [] }} saving={false} onSave={vi.fn()} />)
    const issued = screen.getByRole('table', { name: 'Factures émises non réglées à la clôture' })
    expect(issued).toHaveTextContent('61 à 90 jours')
    expect(issued).toHaveTextContent('Total (1 jour et plus)')
    expect(screen.getByRole('table', { name: 'Factures reçues non réglées à la clôture' })).toBeInTheDocument()
  })

  it('asks a SAS that controls a company for the group figures and the request of a third of the capital (C. com. L227-9-1)', async () => {
    const context = contextFor('SAS', {
      companyFacts: { averageHeadcount: 3, previousAverageHeadcount: null, employeesAtClosing: 3, previousEmployeesAtClosing: null, holdings: [{ name: 'Filiale Gamma', ownershipBp: 8_000 }], corporateHolders: [], nextFiscalYearEnd: '2026-12-31' },
    })
    const saved = complete()
    const onSave = vi.fn(async () => {})
    render(<ApprovalForm view={{ context, details: saved, saved: null, pack: buildApprovalPack(context, saved), persons: [], sources: [] }} saving={false} onSave={onSave} />)
    expect(screen.getByLabelText(/Total du bilan cumulé du groupe/)).toBeInTheDocument()
    expect(screen.getByText('Avec Filiale Gamma.')).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText(/Des associés détenant au moins le tiers du capital/))
    await userEvent.click(screen.getByRole('button', { name: /Enregistrer/ }))
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect((onSave.mock.calls[0] as unknown as [{ auditorFacts: unknown }])[0].auditorFacts).toEqual({ groupFigures: null, groupHeadRequired: null, associatesRequest: true })
  })

  it('asks a SASU for its président and the date of the decision, without votes', () => {
    render(<ApprovalForm view={viewFor('SASU')} saving={false} onSave={vi.fn()} />)
    expect(screen.getByText(/Le président signe les documents/)).toBeInTheDocument()
    expect(screen.queryByText(/gérant/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Date de la décision')).toBeInTheDocument()
    expect(screen.queryByText('Résultat des votes')).not.toBeInTheDocument()
    expect(screen.getByText('Associé unique', { selector: 'span' })).toBeInTheDocument()
  })

  it('shows the unsaved changes bar after an edit, and removes it when the edit is cancelled', async () => {
    const user = userEvent.setup()
    render(<ApprovalForm view={viewFor('SARL', complete())} saving={false} onSave={vi.fn()} />)
    expect(screen.queryByText('Modifications non enregistrées')).not.toBeInTheDocument()
    const rcs = screen.getByLabelText('Ville du greffe (RCS)')
    await user.clear(rcs)
    await user.type(rcs, 'Villeurbanne')
    expect(await screen.findByText('Modifications non enregistrées')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Annuler les modifications' }))
    await waitFor(() => expect(screen.queryByText('Modifications non enregistrées')).not.toBeInTheDocument())
    expect(screen.getByLabelText('Ville du greffe (RCS)')).toHaveValue('Lyon')
  })

  it('sends the details validated by the shared schema', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async () => {})
    render(<ApprovalForm view={viewFor('SARL', complete())} saving={false} onSave={onSave} />)
    const city = screen.getByLabelText('Ville de signature')
    await user.clear(city)
    await user.type(city, '  Lyon 2e  ')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    const sent = (onSave.mock.calls[0] as unknown[])[0] as { signatureCity: string; rcsCity: string; decisionMode: string; votes: Record<string, unknown> }
    expect(sent).toMatchObject({ signatureCity: 'Lyon 2e', rcsCity: 'Lyon', decisionMode: 'meeting' })
    expect(sent.votes.allocation).toEqual({ unanimous: false, for: 600, against: 400, abstain: 0 })
  })
  it('asks for the clauses of the statuts the decision depends on (GAPS 56, 57, 61)', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async () => {})
    // Written consultation of a SARL: the clause of the statuts (C. com. L223-27)
    const written = render(<ApprovalForm view={viewFor('SARL', complete({ decisionMode: 'written', statutesAllowWrittenConsultation: false }))} saving={false} onSave={onSave} />)
    await user.click(screen.getByLabelText('Les statuts prévoient la consultation écrite'))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    expect((onSave.mock.calls[0] as unknown[])[0]).toMatchObject({ decisionMode: 'written', statutesAllowWrittenConsultation: true })
    written.unmount()

    // Second consultation of a SARL: the clause that sets the rule aside (L223-29)
    const second = render(<ApprovalForm view={viewFor('SARL', complete({ meeting: { ...complete().meeting, secondCall: true } }))} saving={false} onSave={vi.fn()} />)
    expect(screen.getByLabelText('Les statuts écartent la règle de la deuxième consultation')).not.toBeChecked()
    expect(screen.queryByLabelText('Les statuts prévoient la consultation écrite')).not.toBeInTheDocument()
    // Allocation: statutory reserves and distribution drawn on the reserves (L232-11)
    expect(screen.getByLabelText('Réserves statutaires')).toBeInTheDocument()
    expect(screen.getByLabelText('Distribution prélevée sur les autres réserves')).toBeInTheDocument()
    // CGI art. 243 bis: the part of a prior dividend eligible to the 40 % allowance, asked for the years with a dividend
    expect(screen.getByLabelText(/Dont éligible à l'abattement de 40\s% \(2023\)/)).toHaveValue('1 000,00')
    expect(screen.queryByLabelText(/Dont éligible à l'abattement de 40\s% \(2024\)/)).not.toBeInTheDocument()
    second.unmount()

    // SA: higher quorum of the statuts on first call (L225-98)
    render(<ApprovalForm view={viewFor('SA', complete())} saving={false} onSave={vi.fn()} />)
    expect(screen.getByLabelText(/Quorum des statuts/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Les statuts écartent la règle de la deuxième consultation')).not.toBeInTheDocument()
  })
  it('asks the quorum of the statuts for the extraordinary decision of an SA or a SARL under the 2005 rule (GAPS 57)', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async () => {})
    const viewOf = (legalType: string, saved = complete()): ApprovalView => {
      const context = contextFor(legalType, { equityCents: 400_000 })
      return { context, details: saved, saved: null, pack: buildApprovalPack(context, saved), persons: [], sources: [] }
    }
    // No early dissolution to decide: the field is not shown
    const healthy = render(<ApprovalForm view={viewFor('SA', complete())} saving={false} onSave={vi.fn()} />)
    expect(screen.queryByLabelText(/Quorum des statuts pour les décisions extraordinaires/)).not.toBeInTheDocument()
    healthy.unmount()

    const sa = render(<ApprovalForm view={viewOf('SA')} saving={false} onSave={onSave} />)
    const quorum = screen.getByLabelText(/Quorum des statuts pour les décisions extraordinaires/)
    expect(screen.getByText(/plus élevé que 25\s% des actions ayant le droit de vote pour la décision sur la dissolution anticipée \(Code de commerce, art\. L225-96/)).toBeInTheDocument()
    await user.type(quorum, '50')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    const sent = (onSave.mock.calls[0] as unknown[])[0] as Parameters<typeof buildApprovalPack>[1]
    expect(sent.extraordinaryStatutoryQuorum).toEqual({ firstCallPercent: 50, secondCallPercent: null })
    // A quorum below the legal quarter is refused with its reason
    await user.clear(quorum)
    await user.type(quorum, '10')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    expect(await screen.findByText('Le quorum des statuts ne peut être inférieur au quart')).toBeInTheDocument()
    expect(onSave).toHaveBeenCalledTimes(1)
    sa.unmount()

    // Second call: the quorum of that call, a fifth by law
    const second = render(<ApprovalForm view={viewOf('SARL', complete({ meeting: { ...complete().meeting, secondCall: true } }))} saving={false} onSave={vi.fn()} />)
    expect(screen.getByLabelText(/Quorum des statuts pour les décisions extraordinaires, deuxième convocation/)).toBeInTheDocument()
    expect(screen.getByText(/plus élevé que 20\s% des parts sociales pour la décision sur la dissolution anticipée \(Code de commerce, art\. L223-30/)).toBeInTheDocument()
    second.unmount()

    // A SARL under the former rule (three quarters of all the parts, no quorum) and a SAS are not asked
    const former = render(<ApprovalForm view={viewOf('SARL', complete({ sarlBefore2005: true }))} saving={false} onSave={vi.fn()} />)
    expect(screen.queryByLabelText(/Quorum des statuts pour les décisions extraordinaires/)).not.toBeInTheDocument()
    former.unmount()
    render(<ApprovalForm view={viewOf('SAS')} saving={false} onSave={vi.fn()} />)
    expect(screen.queryByLabelText(/Quorum des statuts pour les décisions extraordinaires/)).not.toBeInTheDocument()
  })

  it('takes the stakes of the year with their percentages and says which fractions of L233-6 they crossed (GAPS 64)', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async () => {})
    render(<ApprovalForm view={viewFor('SAS', complete())} saving={false} onSave={onSave} />)
    expect(screen.queryByLabelText('Société')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ajouter une participation' }))
    await user.type(screen.getByLabelText('Société'), 'Atelier Boréal')
    expect(screen.getByTestId('stake-outcome-0')).toHaveTextContent('Aucun seuil franchi pendant l’exercice')
    await user.type(screen.getByLabelText("Part à l'ouverture (%)"), '4')
    await user.type(screen.getByLabelText('Part à la clôture (%)'), '12,5')
    expect(screen.getByTestId('stake-outcome-0')).toHaveTextContent(/Seuil franchi\s: plus du vingtième, du dixième du capital\. Mention portée au rapport/)
    // A seat outside France: no mention
    await user.click(screen.getByLabelText('Siège social en France'))
    expect(screen.getByTestId('stake-outcome-0')).toHaveTextContent(/Siège hors de France/)
    await user.click(screen.getByLabelText('Siège social en France'))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    const sent = (onSave.mock.calls[0] as unknown[])[0] as Parameters<typeof buildApprovalPack>[1]
    expect(sent.stakesTaken).toEqual([{ company: 'Atelier Boréal', seatInFrance: true, openingPercent: 4, closingPercent: 12.5, controlTaken: false }])
    expect(buildApprovalPack(contextFor('SAS'), sent).managementReport.stakes[0]).toMatchObject({ crossed: ['twentieth', 'tenth'], mentionRequired: true })
    // Removing the row removes the stake
    await user.click(screen.getByRole('button', { name: 'Retirer cette participation' }))
    expect(screen.queryByLabelText('Société')).not.toBeInTheDocument()
  })

  it('splits the prior dividends by category of shares when the company has several (GAPS 81, CGI art. 243 bis)', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async () => {})
    render(<ApprovalForm view={viewFor('SAS', complete())} saving={false} onSave={onSave} />)
    // One category: the amounts of each year, as before
    expect(screen.getByLabelText('Exercice 2023')).toHaveValue('1 500,00')
    await user.type(screen.getByLabelText(/Catégories d'actions ou de parts/), 'Actions ordinaires, Actions de préférence')
    expect(screen.queryByLabelText('Exercice 2023')).not.toBeInTheDocument()
    const fill = async (label: string | RegExp, amount: string) => {
      await user.clear(screen.getByLabelText(label))
      await user.type(screen.getByLabelText(label), amount)
    }
    await fill('Actions ordinaires (2023)', '1000')
    await fill(/Dont éligible à l'abattement de 40\s% \(Actions ordinaires, 2023\)/, '1000')
    await fill('Actions de préférence (2023)', '500')
    await fill(/Dont éligible à l'abattement de 40\s% \(Actions de préférence, 2023\)/, '0')
    // No eligible part asked for a category without dividend
    expect(screen.queryByLabelText(/Dont éligible à l'abattement de 40\s% \(Actions ordinaires, 2024\)/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    const sent = (onSave.mock.calls[0] as unknown[])[0] as Parameters<typeof buildApprovalPack>[1]
    expect(sent.shareCategories).toEqual(['Actions ordinaires', 'Actions de préférence'])
    expect(sent.priorDividends?.find((d) => d.year === 2023)).toEqual({
      year: 2023,
      amountCents: 150_000,
      eligibleCents: 100_000,
      byCategory: [
        { category: 'Actions ordinaires', amountCents: 100_000, eligibleCents: 100_000 },
        { category: 'Actions de préférence', amountCents: 50_000, eligibleCents: 0 },
      ],
    })
    expect(buildApprovalPack(contextFor('SAS'), sent).documents.find((d) => d.id === 'decision')?.missing).toEqual([])
    // Back to one category: the split goes, the amounts of the year stay
    await user.clear(screen.getByLabelText(/Catégories d'actions ou de parts/))
    expect(screen.getByLabelText('Exercice 2023')).toHaveValue('1 500,00')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2))
    const again = (onSave.mock.calls[1] as unknown[])[0] as Parameters<typeof buildApprovalPack>[1]
    expect(again.shareCategories).toEqual([])
    expect(again.priorDividends?.find((d) => d.year === 2023)).toEqual({ year: 2023, amountCents: 150_000, eligibleCents: 100_000, byCategory: [] })
  })

  it('asks a company not subject to corporate tax for its prior distributions, without the eligible part nor the expenses of CGI art. 39, 4 (GAPS 81)', () => {
    render(<ApprovalForm view={viewFor('SCI', complete({ statutoryRule: null }))} saving={false} onSave={vi.fn()} />)
    expect(screen.getByText(/Dividendes des 3 exercices précédents/)).toBeInTheDocument()
    expect(screen.getByLabelText('Exercice 2023')).toHaveValue('1 500,00')
    expect(screen.queryByLabelText(/Dont éligible à l'abattement/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Dépenses non déductibles/)).not.toBeInTheDocument()
  })

  it('lets a company in sauvegarde say so when its equity is below half the capital (GAPS 59)', async () => {
    const user = userEvent.setup()
    const onSave = vi.fn(async () => {})
    expect(viewFor('SARL', complete()).pack.equityAlert).toBeNull()
    const context = contextFor('SARL', { equityCents: 400_000 })
    const saved = complete()
    const view: ApprovalView = { context, details: saved, saved: null, pack: buildApprovalPack(context, saved), persons: [], sources: [] }
    expect(view.pack.equityAlert).not.toBeNull()
    render(<ApprovalForm view={view} saving={false} onSave={onSave} />)
    await user.click(screen.getByLabelText(/Société en sauvegarde ou en redressement judiciaire/))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    const sent = (onSave.mock.calls[0] as unknown[])[0] as Parameters<typeof buildApprovalPack>[1]
    expect(sent.safeguardProceedings).toBe(true)
    expect(buildApprovalPack(context, sent).equityAlert).toBeNull()
  })
})
