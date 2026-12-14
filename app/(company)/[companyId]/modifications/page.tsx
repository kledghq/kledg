'use client'

import { Suspense } from 'react'
import { useParams } from 'next/navigation'

import { CompanyChangesPage } from '@/components/features/company-changes/company-changes-page'

export default function ModificationsPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return (
    <Suspense>
      <CompanyChangesPage key={companyId} companyId={companyId} />
    </Suspense>
  )
}
