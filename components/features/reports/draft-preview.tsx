'use client'

/**
 * Preview of the reports with the draft entries (#269): the « Inclure les
 * écritures en brouillon » checkbox, off by default and kept in the URL
 * (?includeDrafts=1, so a link or a reload keeps the preview), and the
 * « État provisoire » banner of a report computed with drafts. The preview
 * never changes an entry (lib/reports/draft-preview.ts).
 */

import { useCallback, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { FileWarning } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { StatusBadge } from '@/components/shared'
import { PROVISIONAL_LABEL, PROVISIONAL_NOTICE, parseIncludeDrafts } from '@/lib/reports/draft-preview'

/** The name of the query string parameter, on the page and on the API routes. */
export const INCLUDE_DRAFTS_PARAM = 'includeDrafts'

/** The flag, read from the URL on load and written back to it (without a navigation) when it changes. */
export function useIncludeDrafts(): [boolean, (value: boolean) => void] {
  const searchParams = useSearchParams()
  const [includeDrafts, setIncludeDrafts] = useState(() => parseIncludeDrafts(searchParams?.get(INCLUDE_DRAFTS_PARAM)))
  const update = useCallback((value: boolean) => {
    setIncludeDrafts(value)
    const url = new URL(window.location.href)
    if (value) url.searchParams.set(INCLUDE_DRAFTS_PARAM, '1')
    else url.searchParams.delete(INCLUDE_DRAFTS_PARAM)
    window.history.replaceState(null, '', url)
  }, [])
  return [includeDrafts, update]
}

/** The query string entry for the API routes: nothing when off, so the requests stay as they were. */
export function includeDraftsParams(includeDrafts: boolean): Record<string, string> {
  return includeDrafts ? { [INCLUDE_DRAFTS_PARAM]: '1' } : {}
}

interface ToggleProps {
  id: string
  checked: boolean
  onCheckedChange: (value: boolean) => void
}

/** « Inclure les écritures en brouillon » checkbox of the report pages. */
export function IncludeDraftsToggle({ id, checked, onCheckedChange }: ToggleProps) {
  return (
    <div className="flex items-start gap-3">
      <Checkbox id={id} checked={checked} onCheckedChange={(value) => onCheckedChange(value === true)} className="mt-0.5" />
      <div className="space-y-0.5">
        <Label htmlFor={id} className="cursor-pointer font-normal">
          Inclure les écritures en brouillon
        </Label>
        <p className="text-xs text-muted-foreground">
          Aperçu des soldes avant validation. Les brouillons ne sont ni validés ni modifiés, et le FEC n&apos;en tient pas
          compte.
        </p>
      </div>
    </div>
  )
}

/** « État provisoire » banner above a report computed with the drafts. */
export function ProvisionalBanner() {
  return (
    <Alert className="border-warning/40 bg-warning/5">
      <FileWarning aria-hidden />
      <AlertTitle>{PROVISIONAL_LABEL}</AlertTitle>
      <AlertDescription>
        <p>
          {PROVISIONAL_NOTICE} Les lignes concernées portent la mention « Brouillon ». Décochez la case pour revenir aux
          chiffres validés.
        </p>
      </AlertDescription>
    </Alert>
  )
}

/** The mark of a line, an account or an entry line the drafts touch. */
export function DraftMark() {
  return <StatusBadge tone="warning">Brouillon</StatusBadge>
}
