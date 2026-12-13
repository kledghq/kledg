'use client'

import { Suspense } from 'react'
import { useParams } from 'next/navigation'

import { RegistersPage } from '@/components/features/registers/registers-page'

export default function RegistresPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return (
    <Suspense>
      <RegistersPage key={companyId} companyId={companyId} />
    </Suspense>
  )
}
