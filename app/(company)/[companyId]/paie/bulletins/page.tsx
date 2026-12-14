import { PayslipsPage } from '@/components/features/payroll/payroll-page'

/** Bulletins de paie: the payslips of a month. */
export default async function BulletinsPage({ params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params
  return <PayslipsPage key={companyId} companyId={companyId} />
}
