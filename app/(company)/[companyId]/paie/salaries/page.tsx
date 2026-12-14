import { EmployeesPage } from '@/components/features/payroll/payroll-page'

/** Salariés: the employees, the président and their contracts. */
export default async function SalariesPage({ params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params
  return <EmployeesPage key={companyId} companyId={companyId} />
}
