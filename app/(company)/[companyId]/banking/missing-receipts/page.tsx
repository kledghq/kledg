'use client'

import * as React from 'react'
import Link from 'next/link'
import { useParams, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowRight, ExternalLink, FileCheck2, Paperclip, RefreshCw, RotateCw } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { AmountInput } from '@/components/ui/amount-input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow, TableSkeleton } from '@/components/ui/table'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Amount, DateDisplay, EmptyState, HelpTip, PageHeader, StatusBadge } from '@/components/shared'
import { FiscalYearSelector } from '@/components/features/accounting/fiscal-year-selector'
import { bankAccountName } from '@/components/features/banking/format'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { responseError } from '@/hooks/use-cursor-list'
import { centsToDecimal } from '@/lib/utils/money'
import { plural } from '@/lib/utils/plural'
import * as Ccom_l123_22 from '@kledg/law/Ccom_l123_22'
import { date, int, textInForce } from '@kledg/law/valeurs'
import { lawToday } from '@/lib/utils/law-format'
import type { MissingReceipts, MissingReceipt } from '@/lib/banking/missing-receipts.service'
import type { AiPromptTarget } from '@/lib/ai-assist/prompts'
import { ProposeWithAiButton } from '@/components/features/ai-assist/propose-with-ai-button'
import { ReceiptDropZone } from '@/components/features/receipts/receipt-drop-zone'
import { ReceiptInboxCard } from '@/components/features/receipts/receipt-inbox-card'
import { ReceiptMailboxCard } from '@/components/features/receipts/receipt-mailbox-card'
import { useAttachReceipt } from '@/components/features/receipts/use-attach-receipt'

type Side = 'debit' | 'credit' | 'all'

/** Direction asked by a link (?side=all from the simple mode home, which counts both), expenses by default. */
function sideFromUrl(params: URLSearchParams | null): Side {
  const side = params?.get('side')
  return side === 'credit' || side === 'all' ? side : 'debit'
}
const ALL_ACCOUNTS = '__all__'

/** The page description, with the retention period of a supporting document (C. com. L123-22, al. 2, through @kledg/law). */
function receiptsDescription(): string {
  const today = lawToday()
  const retention = textInForce(Ccom_l123_22, today) ? { years: int(Ccom_l123_22.conservation({ dateAppreciationIn: date(today) }).dureeAnnees) } : null
  const keep = retention ? `, à conserver ${retention.years} ans (Code de commerce, art. L123-22, al. 2)` : ''
  return `Les opérations bancaires sans pièce justificative. Chaque écriture s'appuie sur une pièce${keep} : déposez-la ci-dessous, ou dans votre banque puis synchronisez.`
}
const THRESHOLD_KEY = 'kledg:missingReceipts:threshold'

function readThreshold(): number | null {
  try {
    const value = window.localStorage.getItem(THRESHOLD_KEY)
    return value && /^\d+$/.test(value) ? Number(value) : null
  } catch {
    return null
  }
}

function writeThreshold(cents: number | null) {
  try {
    if (cents === null) window.localStorage.removeItem(THRESHOLD_KEY)
    else window.localStorage.setItem(THRESHOLD_KEY, String(cents))
  } catch {
    // Storage blocked: the threshold is only remembered for this visit.
  }
}

/** The request of "Proposer avec l'IA" for one transaction without receipt. */
function missingReceiptTarget(t: MissingReceipt): AiPromptTarget {
  return {
    kind: 'missing_receipt',
    id: t.id,
    date: t.date,
    label: t.counterpartyName || t.label || '',
    amountCents: t.amountCents,
    supplier: t.supplier ? { name: t.supplier.name, vendorId: t.supplier.vendorId } : null,
    bankProvider: t.bankProvider,
  }
}

/** "Fournisseur" for a known vendor or a supplier tiers, "Client" for a customer tiers. */
function supplierRole(supplier: NonNullable<MissingReceipt['supplier']>): string {
  return supplier.kind === 'CUSTOMER' ? 'Client' : 'Fournisseur'
}

/** The supplier recognised from the label, and the page of its invoices when known; nothing when none. */
function SupplierHint({ t }: { t: MissingReceipt }) {
  if (!t.supplier) return null
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
      <span className="text-muted-foreground truncate">
        {supplierRole(t.supplier)}&nbsp;: <span className="text-foreground">{t.supplier.name}</span>
      </span>
      {t.supplier.invoicesUrl ? (
        <a
          href={t.supplier.invoicesUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="text-link inline-flex items-center gap-1 underline-offset-4 hover:underline"
          aria-label={`Où trouver la facture ${t.supplier.name} (nouvel onglet)`}
        >
          Où trouver la facture
          <ExternalLink className="size-3" aria-hidden />
        </a>
      ) : null}
    </span>
  )
}

/** The transactions list filtered on one transaction: its account, its day, without receipt, its label. */
function transactionHref(companyId: string, t: MissingReceipt): string {
  const query = new URLSearchParams({ bankAccountId: t.bankAccount.id, startDate: t.date, endDate: t.date, hasAttachments: 'without' })
  const search = t.counterpartyName || t.label
  if (search) query.set('search', search)
  return `/${companyId}/transactions?${query}`
}

export default function MissingReceiptsPage() {
  const params = useParams()
  const companyId = params?.companyId as string
  const { can } = useCompanyAccess()
  const [fiscalYearId, setFiscalYearId] = React.useState('')
  const [bankAccounts, setBankAccounts] = React.useState<Array<{ id: string; name: string; displayName?: string | null; iban?: string | null }>>([])
  const [bankAccountId, setBankAccountId] = React.useState(ALL_ACCOUNTS)
  const [thresholdCents, setThresholdCents] = React.useState<number | null>(null)
  const searchParams = useSearchParams()
  const [side, setSide] = React.useState<Side>(() => sideFromUrl(searchParams))
  const [data, setData] = React.useState<MissingReceipts | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [syncing, setSyncing] = React.useState(false)
  const [version, setVersion] = React.useState(0)
  // A receipt picked on a row goes to that transaction: the row then leaves the list
  const attachReceipt = useAttachReceipt(() => setVersion((n) => n + 1))
  const mayAttach = can({ expenses: ['submit'] }) && can({ banking: ['reconcile'] })
  const attachButton = (t: MissingReceipt, compact: boolean) =>
    mayAttach ? (
      <Button
        size={compact ? 'icon-sm' : 'xs'}
        variant={compact ? 'ghost' : 'default'}
        loading={attachReceipt.busyId === t.id}
        aria-label={`Joindre un justificatif à ${t.counterpartyName || t.label || 'cette opération'}`}
        title="Joindre un justificatif"
        onClick={() => attachReceipt.start({ companyId, transactionId: t.id, label: t.counterpartyName || t.label || '', toQonto: t.bankProvider === 'QONTO' })}
      >
        <Paperclip aria-hidden />
        {compact ? null : 'Joindre'}
      </Button>
    ) : null

  React.useEffect(() => {
    setThresholdCents(readThreshold())
  }, [])

  React.useEffect(() => {
    if (!companyId) return
    let cancelled = false
    fetch(`/api/banking/accounts?companyId=${companyId}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((result) => {
        if (!cancelled && result) setBankAccounts(result.accounts ?? [])
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [companyId])

  React.useEffect(() => {
    if (!companyId || !fiscalYearId) return
    let cancelled = false
    setLoading(true)
    setError(null)
    const query = new URLSearchParams({ companyId, fiscalYearId, side })
    if (bankAccountId !== ALL_ACCOUNTS) query.set('bankAccountId', bankAccountId)
    if (thresholdCents) query.set('minAmount', centsToDecimal(thresholdCents))
    fetch(`/api/banking/missing-receipts?${query}`)
      .then(async (response) => {
        if (!response.ok) throw new Error(await responseError(response, "La liste ne s'est pas chargée. Réessayez dans un instant."))
        return response.json() as Promise<MissingReceipts>
      })
      .then((result) => {
        if (!cancelled) setData(result)
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [companyId, fiscalYearId, bankAccountId, thresholdCents, side, version])

  const syncReceipts = async () => {
    setSyncing(true)
    try {
      const response = await fetch('/api/banking/attachments/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId }),
      })
      if (!response.ok) throw new Error(await responseError(response, "La synchronisation des justificatifs n'a pas abouti. Réessayez."))
      toast.success('Justificatifs synchronisés')
      setVersion((n) => n + 1)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSyncing(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Justificatifs"
        description={receiptsDescription()}
        actions={
          can({ banking: ['reconcile'] }) ? (
            <Button variant="outline" onClick={syncReceipts} disabled={syncing} loading={syncing}>
              <RefreshCw aria-hidden />
              Synchroniser les justificatifs
            </Button>
          ) : null
        }
      />

      {can({ banking: ['reconcile'] }) ? <ReceiptInboxCard companyId={companyId} canManage={can({ settings: ['update'] })} /> : null}
      {can({ banking: ['reconcile'] }) ? <ReceiptMailboxCard companyId={companyId} canManage={can({ settings: ['update'] })} onRead={() => setVersion((n) => n + 1)} /> : null}
      <ReceiptDropZone companyId={companyId} canAttach={can({ banking: ['reconcile'] })} onAttached={() => setVersion((n) => n + 1)} />

      <Card>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-2">
            <Label htmlFor="receipts-fiscal-year">Exercice</Label>
            <FiscalYearSelector companyId={companyId} value={fiscalYearId} onValueChange={setFiscalYearId} showLabel={false} showPeriod={false} id="receipts-fiscal-year" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="receipts-account">Compte bancaire</Label>
            <Select value={bankAccountId} onValueChange={setBankAccountId}>
              <SelectTrigger id="receipts-account" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_ACCOUNTS}>Tous les comptes</SelectItem>
                {bankAccounts.map((account) => (
                  <SelectItem key={account.id} value={account.id}>
                    {bankAccountName(account)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="receipts-threshold" className="flex items-center gap-1.5">
              À partir de
              <HelpTip term="Seuil">Les opérations d&apos;un montant inférieur sont masquées. Laissez vide pour tout afficher.</HelpTip>
            </Label>
            <AmountInput
              id="receipts-threshold"
              value={thresholdCents}
              placeholder="ex. 50,00"
              onValueChange={(cents) => {
                setThresholdCents(cents)
                writeThreshold(cents)
              }}
            />
          </div>
          <div className="space-y-2">
            <span className="text-sm leading-none font-medium" id="receipts-side-label">
              Sens
            </span>
            <ToggleGroup
              type="single"
              variant="outline"
              value={side}
              onValueChange={(value) => {
                if (value) setSide(value as Side)
              }}
              aria-labelledby="receipts-side-label"
              className="w-full"
            >
              <ToggleGroupItem value="debit" className="flex-1">
                Dépenses
              </ToggleGroupItem>
              <ToggleGroupItem value="credit" className="flex-1">
                Recettes
              </ToggleGroupItem>
              <ToggleGroupItem value="all" className="flex-1">
                Toutes
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
        </CardContent>
      </Card>

      {error ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-3" role="alert">
            <p className="text-sm">{error}</p>
            <Button size="sm" variant="outline" onClick={() => setVersion((n) => n + 1)}>
              <RotateCw aria-hidden />
              Réessayer
            </Button>
          </CardContent>
        </Card>
      ) : data && data.count === 0 && !loading ? (
        <EmptyState
          bordered
          icon={FileCheck2}
          tone="success"
          title="Aucun justificatif manquant"
          description="Toutes les opérations de la période et du seuil choisis ont leur pièce justificative."
        />
      ) : (
        <Card aria-busy={loading || undefined}>
          <CardHeader>
            <CardTitle>
              {data ? plural(data.count, 'opération sans justificatif', 'opérations sans justificatif') : 'Opérations sans justificatif'}
            </CardTitle>
            {data ? (
              <CardDescription>
                Total <Amount value={data.totalCents / 100} />
                {data.truncated ? `, les ${data.transactions.length} plus récentes affichées` : ''}.
              </CardDescription>
            ) : null}
          </CardHeader>
          <CardContent>
            <ul className="divide-y rounded-md border lg:hidden" aria-label="Opérations sans justificatif">
              {(data?.transactions ?? []).map((t) => (
                <li key={t.id}>
                  <div className="flex items-center gap-1 pr-2">
                    <Link href={transactionHref(companyId, t)} className="hover:bg-muted/60 flex min-w-0 flex-1 items-start justify-between gap-3 px-3 py-2.5">
                      <span className="min-w-0">
                        <span className="block truncate text-sm">{t.counterpartyName || t.label || 'Opération sans libellé'}</span>
                        <span className="text-muted-foreground block truncate text-xs">
                          <DateDisplay value={t.date} /> · {bankAccountName(t.bankAccount)}
                        </span>
                      </span>
                      <Amount value={t.amountCents / 100} sign="always" className="shrink-0 text-sm" />
                    </Link>
                    {attachButton(t, true)}
                    <ProposeWithAiButton icon target={missingReceiptTarget(t)} />
                  </div>
                  {t.supplier ? (
                    <div className="px-3 pb-2.5">
                      <SupplierHint t={t} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
            <div className="hidden rounded-md border lg:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-28">Date</TableHead>
                    <TableHead>Opération</TableHead>
                    <TableHead>Compte bancaire</TableHead>
                    <TableHead numeric>Montant</TableHead>
                    <TableHead className="w-28">Rapprochement</TableHead>
                    <TableHead className="w-60">
                      <span className="sr-only">Action</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading && !data ? (
                    <TableSkeleton columns={6} />
                  ) : !data || data.transactions.length === 0 ? (
                    <TableEmpty colSpan={6}>Aucune opération.</TableEmpty>
                  ) : (
                    data.transactions.map((t) => (
                      <TableRow key={t.id}>
                        <TableCell>
                          <DateDisplay value={t.date} />
                        </TableCell>
                        <TableCell className="max-w-80">
                          <span className="block truncate">{t.counterpartyName || t.label || 'Opération sans libellé'}</span>
                          {t.counterpartyName && t.label ? <span className="text-muted-foreground block truncate text-xs">{t.label}</span> : null}
                          <SupplierHint t={t} />
                        </TableCell>
                        <TableCell className="text-muted-foreground">{bankAccountName(t.bankAccount)}</TableCell>
                        <TableCell numeric>
                          <Amount value={t.amountCents / 100} sign="always" />
                        </TableCell>
                        <TableCell>
                          {t.reconciled ? <StatusBadge tone="success">Rapprochée</StatusBadge> : <StatusBadge tone="neutral">À rapprocher</StatusBadge>}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            {attachButton(t, false)}
                            <ProposeWithAiButton icon target={missingReceiptTarget(t)} />
                            <Button asChild size="xs" variant="outline">
                              <Link href={transactionHref(companyId, t)}>
                                Voir la transaction
                                <ArrowRight aria-hidden />
                              </Link>
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}
      {attachReceipt.element}
    </div>
  )
}
