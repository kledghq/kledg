'use client'

import { useParams } from 'next/navigation'

import { DividendsPage } from '@/components/features/dividends/dividends-page'
import { CorrectiveReturnNotice } from '@/components/features/late-obligations/corrective-return-notice'

export default function DividendesPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return (
    <>
      <CorrectiveReturnNotice companyId={companyId} rules={['dividendes-2777']} />
      <DividendsPage key={companyId} companyId={companyId} />
    </>
  )
}
