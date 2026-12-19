'use client'

import { useParams } from 'next/navigation'

import { VatReturnPage } from '@/components/features/vat-returns/vat-return-page'
import { CorrectiveReturnNotice } from '@/components/features/late-obligations/corrective-return-notice'

export default function DeclarationsTvaPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return (
    <>
      <CorrectiveReturnNotice companyId={companyId} rules={['tva-ca3', 'tva-ca12']} />
      <VatReturnPage key={companyId} companyId={companyId} />
    </>
  )
}
