'use client'

import { useParams } from 'next/navigation'

import { TaxAuditPage } from '@/components/features/tax-audit/tax-audit-page'

export default function ControleFiscalPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return <TaxAuditPage key={companyId} companyId={companyId} />
}
