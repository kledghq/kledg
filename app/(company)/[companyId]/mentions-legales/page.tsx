'use client'

import { useParams } from 'next/navigation'

import { LegalMentionsPage } from '@/components/features/legal-mentions/legal-mentions-page'

export default function MentionsLegalesPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  return <LegalMentionsPage key={companyId} companyId={companyId} />
}
