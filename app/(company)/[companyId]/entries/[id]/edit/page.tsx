'use client'

import { useState, useEffect, useMemo } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { EntryForm } from '@/components/features/accounting/entry-form'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { ArrowLeft, FileQuestion, Undo2 } from 'lucide-react'
import { NoCompanySelected } from '@/components/features/companies/no-company-selected'
import { EmptyState, PageHeader } from '@/components/shared'
import { logger } from '@/lib/logger'
import { toIsoDateUtc } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { Alert, AlertDescription } from '@/components/ui/alert'
import Link from 'next/link'
import * as Pcg_1031_3 from '@kledg/law/Pcg_1031_3'

interface Journal {
  id: string
  code: string
  label: string
}

interface Account {
  id: string
  code: string
  label: string
}

interface EntryLine {
  id: string
  debit: number
  credit: number
  description?: string | null
  currencyAmount?: number | string | null
  currencyCode?: string | null
  auxiliaryAccountNumber?: string | null
  auxiliaryAccountLabel?: string | null
  account: {
    id: string
    code: string
    label: string
  }
}

interface Entry {
  id: string
  journalId: string
  date: string
  description?: string | null
  reference?: string | null
  fiscalYearId?: string | null
  status: string
  entryNumber: string
  lines: EntryLine[]
}

export default function EditEntryPage() {
  const params = useParams()
  const router = useRouter()
  const entryId = params.id as string
  const companyId = params.companyId as string
  const [journals, setJournals] = useState<Journal[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [entry, setEntry] = useState<Entry | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function loadData() {
      if (!companyId || !entryId) {
        setLoading(false)
        return
      }

      setLoading(true)
      try {
        const [journalsResponse, entryResponse] = await Promise.all([
          fetch(`/api/journals?companyId=${companyId}`),
          fetch(`/api/entries/${entryId}`),
        ])

        if (journalsResponse.ok) {
          const journalsData = await journalsResponse.json()
          setJournals(journalsData)
        }

        if (entryResponse.ok) {
          const entryData = await entryResponse.json()
          setEntry(entryData)
          // Load accounts for the entry's fiscal year (not the latest one)
          if (entryData.fiscalYearId) {
            const accountsResponse = await fetch(
              `/api/accounts?companyId=${companyId}&fiscalYearId=${entryData.fiscalYearId}`
            )
            if (accountsResponse.ok) {
              const accountsData = await accountsResponse.json()
              setAccounts(accountsData)
            }
          }
        } else if (entryResponse.status === 404) {
          router.push(`/${companyId}/entries`)
        }
      } catch (error) {
        logger.error('Error loading data:', error)
      } finally {
        setLoading(false)
      }
    }

    loadData()
  }, [companyId, entryId, router])

  const initialData = useMemo(() => {
    if (!entry) return null
    return {
      journalId: entry.journalId,
      date: toIsoDateUtc(entry.date),
      description: entry.description || '',
      reference: entry.reference || '',
      fiscalYearId: entry.fiscalYearId || undefined,
      lines: entry.lines.map((line) => ({
        // Its analytic tags are shown and kept by the form (#197)
        id: line.id,
        accountId: line.account.id,
        // Exact cents (no float drift), back to a number with two decimals
        debit: (parseCents(String(line.debit)) ?? 0) / 100,
        credit: (parseCents(String(line.credit)) ?? 0) / 100,
        description: line.description || '',
        // Foreign amount and currency of the line, kept by the form (stored unsigned or signed: the side of the line decides)
        currencyAmountCents: line.currencyAmount == null ? null : Math.abs(parseCents(String(line.currencyAmount)) ?? 0) || null,
        currencyCode: line.currencyCode ?? null,
        // Its customer or supplier (#268), kept when the draft is saved again
        auxiliaryAccountNumber: line.auxiliaryAccountNumber ?? null,
        auxiliaryAccountLabel: line.auxiliaryAccountLabel ?? null,
      })),
    }
  }, [entry])

  if (!companyId) {
    return (
      <NoCompanySelected 
        description="Choisissez une société pour modifier une écriture."
      />
    )
  }

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true">
        <PageHeader title="Modifier l'écriture" description="Chargement du brouillon." />
        <Skeleton className="h-56 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-lg" />
      </div>
    )
  }

  if (!entry) {
    return (
      <div className="space-y-6">
        <PageHeader title="Modifier l'écriture" />
        <EmptyState
          bordered
          icon={FileQuestion}
          title="Écriture introuvable"
          description="Elle a peut-être été supprimée. Retrouvez vos écritures dans la liste."
          action={
            <Button size="sm" variant="outline" asChild>
              <Link href={`/${companyId}/entries`}>Voir les écritures</Link>
            </Button>
          }
        />
      </div>
    )
  }

  // A validated entry is definitive (PCG art. 1031-3, through @kledg/law): no edit form
  if (!Pcg_1031_3.caractereDefinitif({ comptabiliteInformatiseeIn: true, valideIn: entry.status === 'validated' }).modificationPermise) {
    return (
      <div className="space-y-6">
        <PageHeader title={`Écriture n° ${entry.entryNumber}`} description="Écriture validée" />
        <Alert>
          <AlertDescription>
            Cette écriture est validée&nbsp;: elle ne peut plus être modifiée. Pour la corriger, contre-passez-la depuis sa
            fiche puis saisissez l&apos;écriture correcte.
          </AlertDescription>
        </Alert>
        <Button variant="outline" asChild>
          <Link href={`/${companyId}/entries/${entryId}?contrepasser=1`}>
            <Undo2 aria-hidden />
            Contre-passer l&apos;écriture
          </Link>
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Modifier le brouillon"
        description="Un brouillon reste modifiable jusqu'à sa validation, qui lui donne son numéro définitif."
        actions={
          <Button variant="outline" asChild>
            <Link href={`/${companyId}/entries/${entryId}`}>
              <ArrowLeft aria-hidden />
              Retour à l&apos;écriture
            </Link>
          </Button>
        }
      />

      <EntryForm
        companyId={companyId}
        journals={journals}
        accounts={accounts}
        entryId={entryId}
        hideTitle={true}
        initialData={initialData ?? undefined}
      />
    </div>
  )
}
