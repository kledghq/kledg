'use client'

import { useParams, useSearchParams } from 'next/navigation'
import { BudgetPage } from '@/components/features/budgets/budget-page'

export default function CompanyBudgetPage() {
  const params = useParams()
  // ?tagId= opens the budget of a tag (a project), from the dashboard widget
  const tagId = useSearchParams().get('tagId') ?? undefined
  return <BudgetPage companyId={params.companyId as string} initialTagId={tagId} />
}
