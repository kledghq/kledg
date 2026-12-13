'use client'

import { useParams } from 'next/navigation'

import { PayrollPage } from '@/components/features/payroll/payroll-page'

export default function PaiePage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return <PayrollPage key={companyId} companyId={companyId} />
}
