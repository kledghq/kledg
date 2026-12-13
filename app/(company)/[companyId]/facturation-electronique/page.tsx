'use client'

import { useParams } from 'next/navigation'

import { EInvoicingPage } from '@/components/features/e-invoicing/e-invoicing-page'

export default function FacturationElectroniquePage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return <EInvoicingPage key={companyId} companyId={companyId} />
}
