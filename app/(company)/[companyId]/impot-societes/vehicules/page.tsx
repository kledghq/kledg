'use client'

import { useParams } from 'next/navigation'

import { VehiclesPage } from '@/components/features/corporate-tax/vehicles-page'

export default function VehiculesPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return <VehiclesPage key={companyId} companyId={companyId} />
}
