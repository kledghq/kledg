import { PayslipPage } from '@/components/features/payroll/payroll-page'

/** A payslip on its own page. */
export default async function BulletinPage({ params }: { params: Promise<{ companyId: string; id: string }> }) {
  const { companyId, id } = await params
  return <PayslipPage key={`${companyId}:${id}`} companyId={companyId} payslipId={id} />
}
