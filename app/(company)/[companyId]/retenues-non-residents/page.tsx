'use client'

import { useParams, useSearchParams } from 'next/navigation'

import { Form2494Page } from '@/components/features/non-resident-withholding/form-2494-page'

export default function RetenuesNonResidentsPage() {
  const params = useParams()
  const search = useSearchParams()
  const companyId = params?.companyId as string
  const quarter = search?.get('trimestre')
  return <Form2494Page key={companyId} companyId={companyId} initialQuarter={quarter && /^\d{4}-T[1-4]$/.test(quarter) ? quarter : undefined} />
}
