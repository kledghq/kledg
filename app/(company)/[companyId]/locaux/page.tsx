'use client'

import { useParams } from 'next/navigation'

import { PremisesPage } from '@/components/features/premises/premises-page'

export default function LocauxPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return <PremisesPage key={companyId} companyId={companyId} />
}
