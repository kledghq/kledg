'use client'

import { useParams } from 'next/navigation'

import { LatePaymentsPage } from '@/components/features/late-payments/late-payments-page'

export default function RetardsDePaiementPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return <LatePaymentsPage key={companyId} companyId={companyId} />
}
