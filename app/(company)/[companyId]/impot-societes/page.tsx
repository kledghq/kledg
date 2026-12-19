'use client'

import { useParams } from 'next/navigation'

import { CorporateTaxPage } from '@/components/features/corporate-tax/corporate-tax-page'
import { CorrectiveReturnNotice } from '@/components/features/late-obligations/corrective-return-notice'

export default function ImpotSocietesPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return (
    <>
      <CorrectiveReturnNotice companyId={companyId} rules={['liasse']} />
      <CorporateTaxPage key={companyId} companyId={companyId} />
    </>
  )
}
