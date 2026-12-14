import { DsnPage } from '@/components/features/payroll/payroll-page'

/** DSN: the export of a month and the import of past months. */
export default async function PaieDsnPage({ params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params
  return <DsnPage key={companyId} companyId={companyId} />
}
