'use client'

import { useParams } from 'next/navigation'

import { FeesReturnPage } from '@/components/features/fees-return/fees-return-page'
import { CorrectiveReturnNotice } from '@/components/features/late-obligations/corrective-return-notice'

export default function HonorairesDas2Page() {
  const params = useParams()
  const companyId = params?.companyId as string
  return (
    <>
      <CorrectiveReturnNotice companyId={companyId} rules={['das2']} />
      <FeesReturnPage key={companyId} companyId={companyId} />
    </>
  )
}
