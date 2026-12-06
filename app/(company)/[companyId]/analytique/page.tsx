'use client'

import { useParams } from 'next/navigation'
import { AnalyticReportPage } from '@/components/features/analytics/analytic-report-page'

export default function CompanyAnalyticReportPage() {
  const params = useParams()
  return <AnalyticReportPage companyId={params.companyId as string} />
}
