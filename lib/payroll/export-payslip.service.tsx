/**
 * A payslip as a PDF (lib/pdf/templates/payslip-pdf.tsx): the stored
 * payslip, the employer and its establishment (employer-identity.ts) and the
 * employee with the contract of the payslip. Payslips imported from a DSN
 * have no lines and are not printed.
 */

import { renderToStream } from '@react-pdf/renderer'
import { prisma } from '@/lib/prisma'
import { ConflictError, NotFoundError } from '@/lib/accounting/errors'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { PayslipPDF } from '@/lib/pdf/templates/payslip-pdf'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { calendarDayOf } from '@/lib/utils/date'
import { loadEmployerIdentity } from './employer-identity'
import { contractKindOf } from './officer'
import { loadPayslip, monthBounds } from './pay-period.service'

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']

async function renderPdf(document: Parameters<typeof renderToStream>[0]): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  for await (const chunk of await renderToStream(document)) chunks.push(chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk)))
  return Buffer.concat(chunks)
}

export async function exportPayslip(companyId: string, payslipId: string): Promise<GeneratedFile> {
  const payslip = await loadPayslip(companyId, payslipId)
  if (payslip.source === 'dsn') throw new ConflictError('Ce bulletin vient d’une DSN importée : son détail est dans l’ancien logiciel de paie.')
  const [employer, employee, contract] = await Promise.all([
    loadEmployerIdentity(companyId),
    prisma.employee.findFirst({ where: { id: payslip.employeeId, companyId }, select: { firstName: true, lastName: true, usageName: true, jobTitle: true, employeeNumber: true, nir: true, addressLine: true, postalCode: true, city: true } }),
    prisma.employmentContract.findFirst({ where: { id: payslip.contractId, companyId }, select: { kind: true, executive: true, startDate: true, idcc: true } }),
  ])
  if (!employee || !contract) throw new NotFoundError('Bulletin introuvable')
  const [year, month] = payslip.month.split('-').map(Number)
  const periodLabel = `${MONTHS[month - 1]} ${year}`
  const name = `${employee.firstName} ${employee.usageName ?? employee.lastName}`
  const content = await renderPdf(
    <PayslipPDF
      payslip={payslip}
      employer={employer}
      employee={{ name, jobTitle: employee.jobTitle, employeeNumber: employee.employeeNumber, nir: employee.nir, addressLine: employee.addressLine, postalCode: employee.postalCode, city: employee.city, contractKind: contractKindOf(contract.kind), executive: contract.executive, startDate: calendarDayOf(contract.startDate) as string, idcc: contract.idcc }}
      periodLabel={periodLabel}
      period={monthBounds(payslip.month)}
    />,
  )
  return { content, fileName: `Bulletin_${payslip.month}_${fileNamePart(name)}.pdf`, contentType: PDF_CONTENT_TYPE }
}
