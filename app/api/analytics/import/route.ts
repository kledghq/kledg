import { NextResponse } from 'next/server'
import { companyRoute, fromForm } from '@/lib/api/route'
import { importAnalytics, previewAnalyticImport, readAnalyticImportForm } from '@/lib/analytics/import-analytics.service'
import { enforceRateLimit } from '@/lib/rate-limit'

/**
 * POST /api/analytics/import (multipart: companyId, fiscalYearId, file,
 * mode "preview" or "import", createMissingTags "true"): analytic tags of
 * existing entry lines from a CSV file (docs/analytique.md). The preview
 * never writes; the import parses the file again and writes all of it or
 * nothing. Creating the missing tags also needs the right to manage the
 * ledger, like creating a tag on the axes page. The wrapper caps the body at
 * the upload limit before the form is parsed; the service caps the file.
 */
export const POST = companyRoute(
  { company: fromForm(), permission: { entries: ['update'] }, multipart: true },
  async ({ request, companyId, user, authorize }) => {
    await enforceRateLimit('import', user.id)
    const { mode, input } = await readAnalyticImportForm(await request.formData())
    if (input.createMissingTags) authorize({ ledger: ['manage'] })
    return NextResponse.json(mode === 'import' ? await importAnalytics(companyId, input) : await previewAnalyticImport(companyId, input))
  },
)
