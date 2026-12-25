/**
 * The approval page (components/features/approval/approval-page.tsx):
 * each document cites its legal sources once (regression: the decision of
 * a SAS, a SASU or an EURL repeated the article that governs both the
 * decision and its register, "(C. com., art. L227-9, C. com., art. L227-9)");
 * the commissaire aux comptes and the documents de gestion prévisionnelle
 * the closing figures call for (Ccom_l227_9_1.designation, Ccom_l821_43.designationGroupe, Ccom_l823_2_2.designationGroupe, provisionalDocuments of
 * @kledg/law).
 */

import * as React from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { buildApprovalPack } from '@/lib/approval/pack'
import type { ApprovalView } from '@/lib/approval/get-approval.service'
import { complete, contextFor } from '@/lib/approval/__tests__/fixtures'

const state = vi.hoisted(() => ({ view: null as unknown }))

vi.mock('@/components/features/year-end/shared', () => ({
  useJson: () => ({ data: state.view, error: null, reload: () => {} }),
  sendJson: vi.fn(),
}))
vi.mock('@/components/features/accounting/fiscal-year-selector', () => ({
  FiscalYearSelector: ({ onValueChange }: { onValueChange: (id: string) => void }) => {
    React.useEffect(() => onValueChange('fy25'), [onValueChange])
    return null
  },
}))

import { ApprovalPage } from '../approval-page'

function viewFor(legalType: string): ApprovalView {
  const context = contextFor(legalType)
  const details = complete()
  return { context, details, saved: null, pack: buildApprovalPack(context, details), persons: [], sources: [] }
}

describe('ApprovalPage', () => {
  it.each(['SASU', 'SAS', 'EURL'])('cites each source of the %s decision once', (legalType) => {
    state.view = viewFor(legalType)
    render(<ApprovalPage companyId="atelier-lumen" />)
    const paragraphs = screen.getAllByText(/approuve(nt)? les comptes et décide(nt)? de l’affectation du résultat/)
    expect(paragraphs).toHaveLength(1)
    const citation = paragraphs[0].textContent?.match(/\(([^)]*)\)\s*$/)?.[1] ?? ''
    const labels = citation.split(/,\s(?=C\.)/)
    expect(labels.length).toBeGreaterThan(0)
    expect(new Set(labels).size).toBe(labels.length)
  })

  it('cites every source once in the documents of every legal form', () => {
    for (const legalType of ['SARL', 'EURL', 'SAS', 'SASU', 'SA', 'SCI']) {
      const { pack } = viewFor(legalType)
      for (const doc of pack.documents) {
        const labels = doc.sources.map((s) => s.label)
        expect(new Set(labels).size, `${legalType} ${doc.id}`).toBe(labels.length)
      }
      const deadlines = pack.deadlines.sources.map((s) => s.label)
      expect(new Set(deadlines).size, `${legalType} deadlines`).toBe(deadlines.length)
    }
  })

  it('shows the commissaire aux comptes to appoint and the documents de gestion prévisionnelle with their days', () => {
    const context = contextFor('SASU', {
      figures: { revenueCents: 12_000_000_000, totalAssetsCents: 6_000_000_000, previous: null },
      companyFacts: { averageHeadcount: 12, previousAverageHeadcount: null, employeesAtClosing: 12, previousEmployeesAtClosing: null, holdings: [], corporateHolders: [], nextFiscalYearEnd: '2026-12-31' },
    })
    const details = complete({ hasAuditor: false })
    state.view = { context, details, saved: null, pack: buildApprovalPack(context, details), persons: [], sources: [] }
    render(<ApprovalPage companyId="atelier-lumen" />)
    const auditor = screen.getByRole('region', { name: 'Commissaire aux comptes' })
    expect(auditor).toHaveTextContent('Obligatoire')
    expect(auditor).toHaveTextContent('La société doit désigner un commissaire aux comptes')
    const docs = screen.getByRole('region', { name: 'Documents de gestion prévisionnelle' })
    expect(docs).toHaveTextContent('À établir')
    expect(docs).toHaveTextContent('établi au plus tard le 30/04/2026, adressé au plus tard le 08/05/2026')
  })

  it('shows no such card for a SARL below the thresholds', () => {
    // The payroll says 3 employees at the closing; 300 000 € of turnover
    const context = contextFor('SARL', { companyFacts: { averageHeadcount: 3, previousAverageHeadcount: null, employeesAtClosing: 3, previousEmployeesAtClosing: null, holdings: [], corporateHolders: [], nextFiscalYearEnd: '2026-12-31' } })
    const details = complete()
    state.view = { context, details, saved: null, pack: buildApprovalPack(context, details), persons: [], sources: [] }
    render(<ApprovalPage companyId="atelier-lumen" />)
    expect(screen.queryByRole('region', { name: 'Commissaire aux comptes' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Documents de gestion prévisionnelle' })).toHaveTextContent('Non dus')
  })
})
