'use client'

import { useParams } from 'next/navigation'

import { LocalTaxesPage } from '@/components/features/local-taxes/local-taxes-page'
import { CorrectiveReturnNotice } from '@/components/features/late-obligations/corrective-return-notice'

export default function ImpotsLocauxPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return (
    <>
      <CorrectiveReturnNotice companyId={companyId} rules={['cfe-1447c', 'cfe-1447m']} />
      <LocalTaxesPage key={companyId} companyId={companyId} />
    </>
  )
}
