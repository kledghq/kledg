import { PayrollPage } from '@/components/features/payroll/payroll-page'

/** Paie du mois: the month to work on and its steps (docs/paie.md). */
export default async function PaiePage({ params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params
  return <PayrollPage key={companyId} companyId={companyId} />
}
