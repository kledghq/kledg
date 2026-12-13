/**
 * The 2777-SD of a month and the IFU of a year as PDF worksheets
 * (lib/pdf/templates/dividends-pdf.tsx), from the same view as the page.
 * The IFU carries the identity the company record holds for each associé
 * (address, birth, SIRET); with beneficiaryId, the copy of one beneficiary.
 * Worksheets, never the official forms.
 */

import { renderToStream } from '@react-pdf/renderer'
import { prisma } from '@/lib/prisma'
import { NotFoundError } from '@/lib/accounting/errors'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { Form2777PDF, IfuPDF, type DividendsPdfCompany, type IfuIdentity } from '@/lib/pdf/templates/dividends-pdf'
import { fileNamePart } from '@/lib/reports/export-reports.service'
import { calendarDayOf, formatIsoDateFr, todayUtc } from '@/lib/utils/date'
import { loadDividends } from './load-dividends.service'
import { withheldCents } from './rules'
import type { DividendsExportQuery } from './schemas'

async function renderPdf(document: Parameters<typeof renderToStream>[0]): Promise<Buffer> {
  const chunks: Uint8Array[] = []
  for await (const chunk of await renderToStream(document)) {
    chunks.push(chunk instanceof Uint8Array ? chunk : Buffer.from(String(chunk)))
  }
  return Buffer.concat(chunks)
}

type AddressRow = { street: string; street2: string | null; postalCode: string; city: string; country: string } | null
const addressText = (a: AddressRow) => (a ? [a.street, a.street2, `${a.postalCode} ${a.city}`, a.country === 'FR' ? null : a.country].filter(Boolean).join(', ') : null)

async function companyOf(companyId: string): Promise<DividendsPdfCompany> {
  const company = await prisma.company.findUnique({ where: { id: companyId }, select: { name: true, siren: true, address: { select: { street: true, street2: true, postalCode: true, city: true, country: true } } } })
  if (!company) throw new NotFoundError('Société non trouvée')
  return { name: company.name, siren: company.siren, address: addressText(company.address) }
}

/** What the IFU prints of each associé: address, birth of a natural person, SIREN or SIRET of a legal one. */
async function identitiesOf(companyId: string, shareholderIds: string[]): Promise<Map<string, IfuIdentity>> {
  if (shareholderIds.length === 0) return new Map()
  const address = { select: { street: true, street2: true, postalCode: true, city: true, country: true } }
  const rows = await prisma.shareholder.findMany({
    where: { companyId, id: { in: shareholderIds } },
    take: shareholderIds.length,
    select: {
      id: true,
      siret: true,
      person: { select: { birthDate: true, birthCity: true, birthDepartment: true, birthCountry: true, address } },
      companyShareholder: { select: { siren: true, address } },
    },
  })
  return new Map(
    rows.map((r) => {
      const lines: string[] = []
      const addr = addressText(r.person?.address ?? r.companyShareholder?.address ?? null)
      if (addr) lines.push(`Adresse : ${addr}`)
      const birth = calendarDayOf(r.person?.birthDate ?? null)
      if (birth) lines.push(`Né(e) le ${formatIsoDateFr(birth)}${r.person?.birthCity ? ` à ${r.person.birthCity}` : ''}${r.person?.birthDepartment ? ` (${r.person.birthDepartment})` : ''}`)
      const id = r.companyShareholder?.siren ?? r.siret
      if (id) lines.push(`${id.length === 14 ? 'SIRET' : 'SIREN'} ${id}`)
      return [r.id, { lines }]
    }),
  )
}

export async function exportDividends(companyId: string, query: DividendsExportQuery, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const [view, company] = await Promise.all([loadDividends(companyId, options), companyOf(companyId)])
  const generatedOn = calendarDayOf(todayUtc(options.now)) as string
  if (query.document === '2777') {
    const form = view.forms2777.find((f) => f.month === query.month)
    if (!form) throw new NotFoundError('Aucun prélèvement retenu sur les dividendes de ce mois : il n’y a pas de 2777.')
    const names = new Map(view.distributions.flatMap((d) => d.payments.map((p) => [p.id, p] as const)))
    const payments = form.paymentIds.flatMap((id) => {
      const p = names.get(id)
      return p ? [{ paidOn: p.paidOn, beneficiaryName: p.beneficiaryName, grossCents: p.grossCents, withheldCents: withheldCents(p) }] : []
    })
    return {
      content: await renderPdf(<Form2777PDF form={form} payments={payments} company={company} generatedOn={generatedOn} />),
      fileName: `2777_${query.month}_${fileNamePart(company.name)}.pdf`,
      contentType: PDF_CONTENT_TYPE,
    }
  }
  const ifu = view.ifus.find((i) => i.year === query.year)
  if (!ifu) throw new NotFoundError(`Aucun dividende payé en ${query.year} : il n’y a pas d’IFU.`)
  const only = query.beneficiaryId ? ifu.beneficiaries.find((b) => b.beneficiaryId === query.beneficiaryId || b.shareholderId === query.beneficiaryId) : undefined
  if (query.beneficiaryId && !only) throw new NotFoundError('Bénéficiaire introuvable dans l’IFU de cette année')
  const identities = await identitiesOf(companyId, ifu.beneficiaries.flatMap((b) => (b.shareholderId ? [b.shareholderId] : [])))
  const suffix = only ? `_${fileNamePart(only.name)}` : ''
  return {
    content: await renderPdf(<IfuPDF ifu={ifu} company={company} generatedOn={generatedOn} identities={identities} only={only} />),
    fileName: `IFU_${query.year}_${fileNamePart(company.name)}${suffix}.pdf`,
    contentType: PDF_CONTENT_TYPE,
  }
}
