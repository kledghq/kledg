'use client'

import { useParams, useSearchParams } from 'next/navigation'

import { OtherTaxesPage } from '@/components/features/other-taxes/other-taxes-page'

export default function TaxesDiversesPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  const asked = Number(useSearchParams()?.get('year'))
  return <OtherTaxesPage key={companyId} companyId={companyId} initialYear={Number.isInteger(asked) && asked >= 2000 && asked <= 2100 ? asked : null} />
}
