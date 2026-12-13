'use client'

import { useParams } from 'next/navigation'

import { GeneralExpensesPage } from '@/components/features/general-expenses/general-expenses-page'

export default function FraisGenerauxPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return <GeneralExpensesPage key={companyId} companyId={companyId} />
}
