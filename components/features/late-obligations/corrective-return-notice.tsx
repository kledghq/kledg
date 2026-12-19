'use client'

import * as React from 'react'
import Link from 'next/link'
import { FilePen } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import type { CorrectiveReturnsView } from '@/lib/late-obligations/corrective-returns.service'

/**
 * On a return page (TVA, IS, CFE, DAS2, dividends): the corrections of its
 * returns Kledg proposes (books changed after the filing) or the user
 * drafted, with a link to the section Déclarations rectificatives of the
 * page Obligations en retard. Nothing shown when there is none or the list
 * does not load.
 */
export function CorrectiveReturnNotice({ companyId, rules }: { companyId: string; rules: readonly string[] }) {
  const [items, setItems] = React.useState<CorrectiveReturnsView['items']>([])
  const key = rules.join(',')
  React.useEffect(() => {
    let cancelled = false
    const wanted = new Set(key.split(','))
    fetch(`/api/companies/${encodeURIComponent(companyId)}/corrective-returns`)
      .then((r) => (r.ok ? (r.json() as Promise<CorrectiveReturnsView>) : null))
      .then((data) => !cancelled && data && setItems(data.items.filter((i) => wanted.has(i.ruleId) && i.state !== 'dismissed')))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [companyId, key])
  if (items.length === 0) return null
  const proposed = items.filter((i) => i.state === 'proposed').length
  return (
    <Alert role="note" className="mb-4">
      <FilePen aria-hidden />
      <AlertTitle>{proposed > 0 ? 'Déclaration déposée à rectifier' : 'Déclaration rectificative en brouillon'}</AlertTitle>
      <AlertDescription>
        <p>
          {items.map((i) => i.label).join(', ')}
          {proposed > 0 ? '\u00a0: la comptabilité de la période a changé après le dépôt.' : '.'} Kledg chiffre la régularisation et prépare le brouillon&nbsp;; vous déposez vous-même.
        </p>
        <Button asChild size="sm" variant="outline">
          <Link href={`/${companyId}/obligations-en-retard#corrective-returns-title`}>Voir la rectificative</Link>
        </Button>
      </AlertDescription>
    </Alert>
  )
}
