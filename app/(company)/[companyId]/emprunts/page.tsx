'use client'

import { useParams } from 'next/navigation'

import { LoansPage } from '@/components/features/loans/loans-page'

export default function EmpruntsPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return <LoansPage key={companyId} companyId={companyId} />
}
