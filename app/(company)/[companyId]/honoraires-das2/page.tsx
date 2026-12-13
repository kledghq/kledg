'use client'

import { useParams } from 'next/navigation'

import { FeesReturnPage } from '@/components/features/fees-return/fees-return-page'

export default function HonorairesDas2Page() {
  const params = useParams()
  const companyId = params?.companyId as string
  return <FeesReturnPage key={companyId} companyId={companyId} />
}
