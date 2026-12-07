'use client'

import * as React from 'react'
import Link from 'next/link'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { responseError } from '@/hooks/use-cursor-list'
import type { AnalyticDocumentKind, DocumentAnalytics } from '@/lib/analytics/document-analytics.service'
import { AnalyticTargetFields, offeredAxes, useAnalyticAxes, type AnalyticTargetValue } from './analytic-target-fields'

const PATH: Record<AnalyticDocumentKind, string> = { invoice: 'invoices', expense_report: 'expense-reports' }
const NOUN: Record<AnalyticDocumentKind, string> = { invoice: 'la facture', expense_report: 'la note de frais' }

const toValue = (analytics: DocumentAnalytics['analytics']): AnalyticTargetValue[] =>
  analytics.map((a) => ({ axisId: a.axisId, ...(a.tagId ? { tagId: a.tagId } : { keyId: a.keyId ?? undefined }), label: a.name }))
const sameValue = (a: AnalyticTargetValue[], b: AnalyticTargetValue[]) => {
  const key = (v: AnalyticTargetValue[]) => JSON.stringify([...v].map((x) => [x.axisId, x.tagId ?? null, x.keyId ?? null]).sort())
  return key(a) === key(b)
}

/**
 * "Analytique" card of an invoice or an expense report (#197 phase 3): per
 * axis, the tag or key given to the charges and products of its entry when
 * it is posted. Read only once posted: the entry holds the tags then. Hidden
 * while the company has no axis and the document no tags.
 */
export function DocumentAnalyticsCard({ companyId, kind, documentId, posted, canEdit }: { companyId: string; kind: AnalyticDocumentKind; documentId: string; posted: boolean; canEdit: boolean }) {
  const axes = useAnalyticAxes(companyId)
  const [saved, setSaved] = React.useState<DocumentAnalytics | null>(null)
  const [value, setValue] = React.useState<AnalyticTargetValue[]>([])
  const [saving, setSaving] = React.useState(false)
  const url = `/api/${PATH[kind]}/${documentId}/analytics`

  React.useEffect(() => {
    let cancelled = false
    fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: DocumentAnalytics | null) => {
        if (cancelled || !Array.isArray(data?.analytics)) return
        setSaved(data)
        setValue(toValue(data.analytics))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
    // Posting or unposting changes what may be edited
  }, [url, posted])

  if (axes === null || saved === null) return null
  const { active } = offeredAxes(axes, value)
  if (active.length === 0 && saved.analytics.length === 0) return null
  const editable = saved.editable && canEdit
  const dirty = !sameValue(value, toValue(saved.analytics))

  const save = async () => {
    setSaving(true)
    try {
      const response = await fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ analytics: value.map((a) => ({ axisId: a.axisId, tagId: a.tagId ?? null, keyId: a.keyId ?? null })) }),
      })
      if (!response.ok) {
        toast.error(await responseError(response, "Les étiquettes n'ont pas été enregistrées. Réessayez dans un instant."))
        return
      }
      const data = (await response.json()) as DocumentAnalytics
      setSaved(data)
      setValue(toValue(data.analytics))
      toast.success('Étiquettes enregistrées')
    } catch {
      toast.error("Le serveur n'a pas répondu. Vérifiez votre connexion puis réessayez.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Analytique</CardTitle>
        <CardDescription>
          {saved.editable ? (
            <>Les charges et les produits de l’écriture de {NOUN[kind]} recevront ces étiquettes quand vous la comptabiliserez. Une clé partage chaque ligne entre plusieurs étiquettes.</>
          ) : (
            <>
              Données à l’écriture quand {NOUN[kind]} a été comptabilisée. Pour les changer, ligne par ligne, ouvrez{' '}
              {saved.entryId ? (
                <Link href={`/${companyId}/entries/${saved.entryId}`} className="underline underline-offset-2">
                  son écriture
                </Link>
              ) : (
                'son écriture'
              )}
              .
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <AnalyticTargetFields idPrefix={`${kind}-axis`} axes={axes} value={value} onChange={setValue} disabled={!editable} />
        {editable && dirty ? (
          <div className="flex justify-end">
            <Button size="sm" onClick={save} loading={saving}>
              Enregistrer les étiquettes
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
