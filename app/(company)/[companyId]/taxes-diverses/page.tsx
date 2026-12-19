'use client'

import { useParams } from 'next/navigation'

import { OtherTaxesPage } from '@/components/features/other-taxes/other-taxes-page'

export default function TaxesDiversesPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return <OtherTaxesPage key={companyId} companyId={companyId} />
}
