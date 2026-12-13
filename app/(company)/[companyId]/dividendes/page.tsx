'use client'

import { useParams } from 'next/navigation'

import { DividendsPage } from '@/components/features/dividends/dividends-page'

export default function DividendesPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return <DividendsPage key={companyId} companyId={companyId} />
}
