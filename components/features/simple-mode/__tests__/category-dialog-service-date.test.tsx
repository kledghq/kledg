/**
 * Simple mode "Modifier" dialog, a service of a supplier established
 * outside France (GAPS 35): the day the service was performed is asked only
 * once the answer is the foreign supplier (self-assessed VAT, due on that
 * day, CGI art. 269, 2, b bis), and goes with the choice as serviceDate;
 * nothing is sent when it is left empty or when the VAT is French.
 */

import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CategoryDialog } from '../category-dialog'
import { suggestCategory } from '@/lib/simple/suggest'
import type { ExpenseToReview } from '@/lib/simple/expenses-to-review.service'

function software(answers: Record<string, string> = {}): ExpenseToReview {
  const label = 'PRLV ABONNEMENT'
  const suggestion = suggestCategory({ side: 'debit', amountCents: 2_000, label, counterpartyName: null, bankCategory: null }, { history: [], askMealGuests: false })
  return {
    id: 't1',
    date: '2026-03-05',
    side: 'debit',
    amountCents: 2_000,
    name: 'Abonnement',
    label,
    suggestion: { ...suggestion, categoryId: 'logiciels', ruleId: null, invoice: null, answers, pendingQuestion: null },
    hasReceipt: false,
    canUploadReceipt: false,
    blockedReason: null,
    mealRule: 'none',
    mealRuleExplanation: null,
    withholdingWarning: null,
  }
}

const FIELD = /Date de réalisation de la prestation/

describe('CategoryDialog, service of a supplier established outside France', () => {
  it('asks the day of the service only for the foreign supplier, and sends it', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn(async () => {})
    render(<CategoryDialog expense={software()} onOpenChange={() => {}} onConfirm={onConfirm} onReceipt={async () => {}} initialNote="" busy={false} />)
    // French VAT by default: nothing to date
    expect(screen.queryByLabelText(FIELD)).toBeNull()

    await user.click(screen.getByRole('button', { name: /Non, fournisseur hors de France/ }))
    await user.type(screen.getByLabelText(FIELD), '20/01/2026')
    await user.click(screen.getByRole('button', { name: 'Classer la dépense' }))
    expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), {
      categoryId: 'logiciels',
      answers: { 'supplier-vat': 'foreign' },
      note: '',
      serviceDate: '2026-01-20',
    })
  })

  it('sends no serviceDate when the field is left empty', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn(async () => {})
    render(<CategoryDialog expense={software({ 'supplier-vat': 'foreign' })} onOpenChange={() => {}} onConfirm={onConfirm} onReceipt={async () => {}} initialNote="" busy={false} />)
    expect(screen.getByLabelText(FIELD)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Classer la dépense' }))
    expect(onConfirm).toHaveBeenCalledWith(expect.anything(), { categoryId: 'logiciels', answers: { 'supplier-vat': 'foreign' }, note: '' })
  })

  it('drops the day typed when the answer goes back to French VAT', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn(async () => {})
    render(<CategoryDialog expense={software({ 'supplier-vat': 'foreign' })} onOpenChange={() => {}} onConfirm={onConfirm} onReceipt={async () => {}} initialNote="" busy={false} />)
    await user.type(screen.getByLabelText(FIELD), '20/01/2026')
    await user.click(screen.getByRole('button', { name: 'Oui, TVA française' }))
    expect(screen.queryByLabelText(FIELD)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Classer la dépense' }))
    expect(onConfirm).toHaveBeenCalledWith(expect.anything(), { categoryId: 'logiciels', answers: { 'supplier-vat': 'french' }, note: '' })
  })
})
