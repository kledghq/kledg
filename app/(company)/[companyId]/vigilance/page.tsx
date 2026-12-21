'use client'

import { useParams } from 'next/navigation'

import { VigilancePage } from '@/components/features/vigilance/vigilance-page'

export default function VigilanceFournisseursPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return <VigilancePage key={companyId} companyId={companyId} />
}
