import { PayrollSettingsPage } from '@/components/features/payroll/payroll-page'

/** Réglages de la paie: what the DSN declares of the company. */
export default async function ReglagesPaiePage({ params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params
  return <PayrollSettingsPage key={companyId} companyId={companyId} />
}
