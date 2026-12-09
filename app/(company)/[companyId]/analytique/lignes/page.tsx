'use client'

import { useParams } from 'next/navigation'
import { LinesToTagPage } from '@/components/features/analytics/lines-to-tag-page'

export default function CompanyLinesToTagPage() {
  const params = useParams()
  return <LinesToTagPage companyId={params.companyId as string} />
}
