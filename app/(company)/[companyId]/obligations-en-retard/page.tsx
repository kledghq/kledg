'use client'

import { useParams } from 'next/navigation'

import { LateObligationsPage } from '@/components/features/late-obligations/late-obligations-view'

export default function ObligationsEnRetardPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return <LateObligationsPage key={companyId} companyId={companyId} />
}
