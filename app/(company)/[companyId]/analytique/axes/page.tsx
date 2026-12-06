'use client'

import { useParams } from 'next/navigation'
import { AnalyticAxesPage } from '@/components/features/analytics/analytic-axes-page'

export default function CompanyAnalyticAxesPage() {
  const params = useParams()
  return <AnalyticAxesPage companyId={params.companyId as string} />
}
