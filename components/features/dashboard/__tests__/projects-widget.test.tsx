import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProjectsData } from '@/lib/dashboard/load-widget-data.service'
import { getWidget, type WidgetDefinition } from '@/lib/dashboard/widgets'
import { DashboardDataProvider } from '../dashboard-data'
import { ProjetsList } from '../widgets/projects-widget'

const onboarding = { data: null, loading: false, reload: vi.fn(), setDismissed: vi.fn(), nextStep: null }
const fetchMock = vi.fn()

beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const fiscalYear = { id: 'fy-2026', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false }

function renderWidget(data: ProjectsData) {
  fetchMock.mockImplementation(async () => Response.json(data))
  const widget = getWidget('list-projets') as WidgetDefinition
  return render(
    <DashboardDataProvider companyId="c1" fiscalYearId="fy-2026" onboarding={onboarding}>
      <ProjetsList widget={widget} size="M" editing={false} />
    </DashboardDataProvider>,
  )
}

describe('ProjetsList (#197 phase 4)', () => {
  it('lists each project with a budget, its result against the budget to date, and links to its budget', async () => {
    renderWidget({
      fiscalYear,
      throughMonth: '2026-03',
      total: 7,
      projects: [
        { budgetId: 'b1', tagId: 't1', tagName: 'Chantier Dupont', axisName: 'Projet', archived: false, produitsCents: 600_000, chargesCents: 200_000, resultatCents: 400_000, budgetResultatCents: 300_000, annualBudgetResultatCents: 1_200_000, favorable: true, empty: false },
        { budgetId: 'b2', tagId: 't2', tagName: 'Formation', axisName: 'Activité', archived: true, produitsCents: 0, chargesCents: 50_000, resultatCents: -50_000, budgetResultatCents: 10_000, annualBudgetResultatCents: 40_000, favorable: false, empty: false },
      ],
    })
    const dupont = await screen.findByRole('link', { name: /Chantier Dupont/ })
    expect(dupont).toHaveAttribute('href', '/c1/budget?tagId=t1')
    expect(dupont).toHaveTextContent('Prévu atteint')
    expect(screen.getByRole('link', { name: /Formation/ })).toHaveTextContent(/archivée.*En dessous du prévu/)
    expect(screen.getByText(/Résultat à fin mars 2026/)).toBeInTheDocument()
    expect(screen.getByText('5 autres projets dans Budget.')).toBeInTheDocument()
    expect(fetchMock.mock.calls[0][0]).toContain('source=projects')
  })

  it('does not call an empty budget a target met', async () => {
    renderWidget({
      fiscalYear,
      throughMonth: '2026-03',
      total: 1,
      projects: [
        { budgetId: 'b1', tagId: 't1', tagName: 'Chantier Dupont', axisName: 'Projet', archived: false, produitsCents: 600_000, chargesCents: 0, resultatCents: 600_000, budgetResultatCents: 0, annualBudgetResultatCents: 0, favorable: true, empty: true },
      ],
    })
    const dupont = await screen.findByRole('link', { name: /Chantier Dupont/ })
    expect(dupont).toHaveTextContent('Budget à compléter')
    expect(dupont).not.toHaveTextContent('Prévu atteint')
  })

  it('explains how to follow a project when none has a budget', async () => {
    renderWidget({ fiscalYear, throughMonth: '2026-03', total: 0, projects: [] })
    expect(await screen.findByText('Aucun projet suivi')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ouvrir le budget' })).toHaveAttribute('href', '/c1/budget')
  })
})
