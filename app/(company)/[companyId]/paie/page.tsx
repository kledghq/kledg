import { notFound } from 'next/navigation'

import { PayrollPage } from '@/components/features/payroll/payroll-page'
import { payrollEnabled } from '@/lib/payroll/feature'

/** Payroll, a beta module the instance turns on (KLEDG_PAYROLL=beta, lib/payroll/feature.ts): 404 when it is off. */
export default async function PaiePage({ params }: { params: Promise<{ companyId: string }> }) {
  if (!payrollEnabled()) notFound()
  const { companyId } = await params
  return <PayrollPage key={companyId} companyId={companyId} />
}
