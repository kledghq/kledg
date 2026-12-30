'use client'

import { useState, useEffect, useMemo } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useForm, useFieldArray, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { AmountInput } from '@/components/ui/amount-input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { toast } from 'sonner'
import { Plus, Trash2 } from 'lucide-react'
import { Amount, Field, PageHeader, formatAmount } from '@/components/shared'
import { AccountCombobox, type AccountTiersOption } from '@/components/features/accounting/account-combobox'
import { EntryLineTiers, type EntryTiersOption } from '@/components/features/accounting/entry-line-tiers'
import { FiscalYearSelector } from '@/components/features/accounting/fiscal-year-selector'
import { DatePicker } from '@/components/ui/date-picker'
import { logger } from '@/lib/logger'
import { centsToDecimal, parseCents, sumCents } from '@/lib/utils/money'
import * as Lpf_a47_a_1 from '@kledg/law/Lpf_a47_a_1'
import * as Pcg_1031_1 from '@kledg/law/Pcg_1031_1'
import { date as lawDate, money, textInForce } from '@kledg/law/valeurs'
import { lawToday } from '@/lib/utils/law-format'
import { isoDateToLocal, localDateToIso } from '@/lib/utils/date'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { offeredAxes, useAnalyticAxes } from '@/components/features/analytics/analytic-target-fields'
import { EntryLineAnalytics } from '@/components/features/analytics/entry-line-analytics'
import { isAnalyticAccount, lineAmountCents, shareToPercent } from '@/lib/analytics/allocations'
import type { EntryAnalytics, EntryAnalyticsLine } from '@/lib/analytics/set-entry-analytics.service'
import { collectiveAccountOfTiers, tiersKindOfAccount } from '@/lib/tiers/entry-line-tiers'
import { TIERS_KIND_LABELS } from '@/lib/tiers/rules'

/** Exact total of a side in cents (no floating point drift). */
function totalCents(lines: Array<{ debit: number; credit: number }>, side: 'debit' | 'credit'): bigint {
  return sumCents(lines.map((line) => parseCents(line[side] || 0) ?? 0))
}

/** ISO 4217 code of a foreign currency as typed: three letters, not the euro (the line is already in euros); a Kledg format, the FEC text names the field only. */
const isForeignCurrencyCode = (code: string) => /^[A-Za-z]{3}$/.test(code) && code.toUpperCase() !== 'EUR'

// Montants négatifs autorisés (ex. compte en découvert)
const entryLineSchema = z.object({
  accountId: z.string().min(1, 'Compte requis'),
  debit: z.number(),
  credit: z.number(),
  description: z.string().optional(),
  /**
   * Operation in a foreign currency: the amount in that currency, in
   * hundredths, and its ISO code (FEC Montantdevise and Idevise, LPF art.
   * A47 A-1). Receivables, debts and cash carrying them are converted at the
   * closing rate (PCG art. 420-5, 420-7). Both or none.
   */
  currencyAmountCents: z.number().int().positive().nullish(),
  currencyCode: z.string().optional(),
  /** Customer (41 account) or supplier (40 account) of the line: its auxiliary account (#268). */
  auxiliaryAccountNumber: z.string().optional(),
  auxiliaryAccountLabel: z.string().optional(),
  /** The saved line this one comes from (edit of a draft): its analytic tags are shown. */
  lineId: z.string().optional(),
  /** Class 6 and 7 lines: per axis, a tag or an allocation key (#197). */
  analytics: z
    .array(z.object({ axisId: z.string(), tagId: z.string().optional(), keyId: z.string().optional(), label: z.string().optional() }))
    .optional(),
})

/**
 * Double entry (PCG art. 1031-1, `Pcg_1031_1.ecriture` of @kledg/law): two lines
 * at least, debits equal to credits to the cent, and some amount.
 */
function checkEntryBalance(lines: Array<z.infer<typeof entryLineSchema>>, ctx: z.RefinementCtx) {
  const balance = Pcg_1031_1.ecriture({ lignesIn: lines.map((line) => ({ debit: money(parseCents(line.debit || 0) ?? 0), credit: money(parseCents(line.credit || 0) ?? 0) })) })
  if (!balance.auMoinsDeuxLignes) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Au moins 2 lignes requises' })
  else if (balance.totalDebit !== balance.totalCredit) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Le total débit doit être égal au total crédit' })
  else if (balance.sansMontant) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Saisissez au moins un montant au débit et au crédit' })
}

/**
 * Checks the foreign amount and currency of each line: Montantdevise and
 * Idevise go together (`Lpf_a47_a_1.zonesLiees` of @kledg/law, LPF art. A47 A-1, VII
 * 1°, on the day of the entry), and the code is a foreign ISO code. No pairing
 * check on a day the FEC text does not cover.
 */
function checkLineCurrencies(date: string, lines: Array<z.infer<typeof entryLineSchema>>, ctx: z.RefinementCtx) {
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : lawToday()
  lines.forEach((line, index) => {
    const code = line.currencyCode?.trim() ?? ''
    if (code && !isForeignCurrencyCode(code)) {
      ctx.addIssue({ code: 'custom', path: ['lines', index, 'currencyCode'], message: 'Devise invalide\u00a0: le code à trois lettres de la devise étrangère, par exemple USD' })
      return
    }
    if (!textInForce(Lpf_a47_a_1, asOf)) return
    const paired = Lpf_a47_a_1.zonesLiees({
      dateAppreciationIn: lawDate(asOf),
      zonesIn: { compAuxNum: false, compAuxLib: false, ecritureLet: false, dateLet: false, montantdevise: line.currencyAmountCents != null, idevise: code !== '' },
    })
    // `zonesSeules` names the field filled alone
    const alone = new Set(paired.zonesSeules.map((champ) => champ.tag))
    if (alone.has('Montantdevise')) {
      ctx.addIssue({ code: 'custom', path: ['lines', index, 'currencyCode'], message: 'Indiquez la devise du montant, par exemple USD' })
    } else if (alone.has('Idevise')) {
      ctx.addIssue({ code: 'custom', path: ['lines', index, 'currencyAmountCents'], message: 'Indiquez le montant en devise' })
    }
  })
}

type LineAnalytics = NonNullable<z.infer<typeof entryLineSchema>['analytics']>

const lineCents = (line: { debit: number; credit: number }) =>
  lineAmountCents(parseCents(line.debit || 0) ?? 0, parseCents(line.credit || 0) ?? 0)

const formatPercent = (value: number) => value.toLocaleString('fr-FR', { maximumFractionDigits: 2 })

/** Saved allocations of a line grouped by axis. */
function allocationsByAxis(line: EntryAnalyticsLine) {
  const byAxis = new Map<string, EntryAnalyticsLine['allocations']>()
  for (const a of line.allocations) byAxis.set(a.axisId, [...(byAxis.get(a.axisId) ?? []), a])
  return byAxis
}

/** The axes on which a saved line goes to one tag: what the pickers of the form start from. */
function singleTagsOf(line: EntryAnalyticsLine): LineAnalytics {
  return [...allocationsByAxis(line)].flatMap(([axisId, shares]) => (shares.length === 1 ? [{ axisId, tagId: shares[0].tagId, label: shares[0].tagName }] : []))
}

const entrySchema = z
  .object({
    // The field starts empty (undefined): the type error needs its own French message.
    journalId: z.string({ error: 'Journal requis' }).min(1, 'Journal requis'),
    date: z.string().min(1, 'Date requise'),
    description: z.string().optional(),
    reference: z.string().optional(),
    lines: z.array(entryLineSchema),
  })
  .superRefine((data, ctx) => checkEntryBalance(data.lines, ctx))
  .superRefine((data, ctx) => checkLineCurrencies(data.date, data.lines, ctx))

type EntryFormData = z.infer<typeof entrySchema>

interface Journal {
  id: string
  code: string
  label: string
}

interface Account {
  id: string
  code: string
  label: string
  parentId?: string | null
}

interface EntryFormProps {
  companyId: string
  journals: Journal[]
  accounts: Account[]
  entryId?: string
  hideTitle?: boolean
  initialData?: {
    journalId: string
    date: string
    description?: string | null
    reference?: string | null
    fiscalYearId?: string | null
    lines: Array<{
      /** Id of the saved line (edit of a draft). */
      id?: string
      accountId: string
      debit: number
      credit: number
      description?: string | null
      /** Amount in a foreign currency, in hundredths, and its ISO code: kept and shown when the draft is edited. */
      currencyAmountCents?: number | null
      currencyCode?: string | null
      auxiliaryAccountNumber?: string | null
      auxiliaryAccountLabel?: string | null
    }>
  }
}

/** A line of initialData in the shape of the form (absent texts are undefined). */
function formLine(line: NonNullable<EntryFormProps['initialData']>['lines'][number]) {
  return {
    accountId: line.accountId || '',
    debit: line.debit || 0,
    credit: line.credit || 0,
    description: line.description ?? undefined,
    currencyAmountCents: line.currencyAmountCents ?? undefined,
    currencyCode: line.currencyCode ?? undefined,
    auxiliaryAccountNumber: line.auxiliaryAccountNumber ?? undefined,
    auxiliaryAccountLabel: line.auxiliaryAccountLabel ?? undefined,
    lineId: line.id,
  }
}

export function EntryForm({ companyId, journals, accounts: initialAccounts, entryId, hideTitle = false, initialData }: EntryFormProps) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nextEntryNumber, setNextEntryNumber] = useState<string | null>(null)
  const [selectedFiscalYearId, setSelectedFiscalYearId] = useState<string>('')
  const [accounts, setAccounts] = useState<Account[]>(initialAccounts)
  const [loadingAccounts, setLoadingAccounts] = useState(false)
  // Analytic tags (#197): for users who may change the tags of an entry, when the company has an active axis
  const { can } = useCompanyAccess()
  const canTag = can({ entries: ['update'] })
  const axes = useAnalyticAxes(companyId, { enabled: canTag })
  const activeAxes = useMemo(() => offeredAxes(axes ?? [], []).active, [axes])
  /** Saved lines of the edited draft with their tags, or 'error' when they could not be read. */
  const [savedLines, setSavedLines] = useState<Map<string, EntryAnalyticsLine> | 'error' | null>(null)
  // Foreign currency fields of the lines: shown on demand, and at once for a draft that carries some
  const [currencyShown, setCurrencyShown] = useState(false)
  const [currencySeen, setCurrencySeen] = useState<EntryFormProps['initialData']>(undefined)
  if (initialData !== currencySeen) {
    setCurrencySeen(initialData)
    if (initialData?.lines.some((line) => line.currencyCode || line.currencyAmountCents != null)) setCurrencyShown(true)
  }

  const {
    register,
    handleSubmit,
    control,
    watch,
    reset,
    getValues,
    setValue,
    formState: { errors },
  } = useForm<EntryFormData>({
    resolver: zodResolver(entrySchema),
    defaultValues: initialData ? {
      ...initialData,
      description: initialData.description ?? undefined,
      reference: initialData.reference ?? undefined,
      lines: initialData.lines.map(formLine),
    } : {
      // Today as the user sees it (a UTC day would be yesterday in the evening west of Greenwich)
      date: localDateToIso(new Date()),
      lines: [
        { accountId: '', debit: 0, credit: 0, description: '' },
        { accountId: '', debit: 0, credit: 0, description: '' },
      ],
    },
  })

  // Load accounts when fiscal year changes
  useEffect(() => {
    if (selectedFiscalYearId) {
      loadAccountsForFiscalYear(selectedFiscalYearId)
    }
  }, [selectedFiscalYearId])

  // Initialize fiscal year from initialData or load most recent
  useEffect(() => {
    if (initialData?.fiscalYearId) {
      setSelectedFiscalYearId(initialData.fiscalYearId)
    } else if (companyId && !selectedFiscalYearId) {
      // Load most recent fiscal year
      fetch(`/api/companies/${companyId}/fiscal-years`)
        .then((res) => res.json())
        .then((fiscalYears) => {
          if (fiscalYears && fiscalYears.length > 0) {
            // Sort by year descending and take the first (most recent)
            const sorted = [...(fiscalYears as Array<{ id: string; year: number }>)].sort((a, b) => b.year - a.year)
            setSelectedFiscalYearId(sorted[0].id)
          }
        })
        .catch((err) => {
          logger.error('Error loading fiscal years:', err)
        })
    }
  }, [companyId, initialData?.fiscalYearId])

  const loadAccountsForFiscalYear = async (fiscalYearId: string) => {
    if (!fiscalYearId) return

    setLoadingAccounts(true)
    try {
      const response = await fetch(`/api/accounts?companyId=${companyId}&fiscalYearId=${fiscalYearId}`)
      if (response.ok) {
        const accountsData = await response.json()
        setAccounts(accountsData)
      } else {
        logger.error('Error loading accounts for fiscal year')
        toast.error('Erreur lors du chargement des comptes')
      }
    } catch (error) {
      logger.error('Error loading accounts:', error)
      toast.error('Erreur lors du chargement des comptes')
    } finally {
      setLoadingAccounts(false)
    }
  }

  const { fields, append, remove, replace } = useFieldArray({
    control,
    name: 'lines',
  })

  // Reset form when initialData is set (e.g. edit mode). Depend on entryId so we only
  // run when editing a specific entry, avoiding loops from unstable initialData reference.
  useEffect(() => {
    if (!initialData) return

    const formattedLines = initialData.lines.map(formLine)

    const formattedData = {
      ...initialData,
      description: initialData.description ?? undefined,
      reference: initialData.reference ?? undefined,
      lines: formattedLines,
    }

    replace(formattedLines)
    reset(formattedData)
  }, [entryId, initialData, reset, replace])

  // Drafts have no number: show the number the next validation will give
  useEffect(() => {
    if (!companyId) return
    fetch(`/api/entries/next-number?companyId=${companyId}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.nextNumber) {
          setNextEntryNumber(data.nextNumber)
        }
      })
      .catch((err) => {
        logger.error('Error fetching next entry number:', err)
      })
  }, [companyId])

  // Customers and suppliers, for the 41 and 40 lines (#268)
  const [tiers, setTiers] = useState<EntryTiersOption[] | null>(null)
  useEffect(() => {
    if (!companyId) return
    let cancelled = false
    fetch(`/api/tiers?${new URLSearchParams({ companyId, limit: '500' })}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: { tiers: EntryTiersOption[] }) => {
        if (!cancelled) setTiers(data.tiers ?? [])
      })
      .catch((err) => {
        logger.warn('Tiers of the company not loaded', { error: err })
        if (!cancelled) setTiers([])
      })
    return () => {
      cancelled = true
    }
  }, [companyId])
  /** The tiers offered in the account field, each with the account of the chart it posts to. */
  const tiersInAccountField = useMemo<AccountTiersOption[]>(
    () =>
      (tiers ?? []).flatMap((t) => {
        const account = collectiveAccountOfTiers(t, accounts)
        return account ? [{ auxiliaryAccountNumber: t.auxiliaryAccountNumber, name: t.name, kindLabel: TIERS_KIND_LABELS[t.kind], account }] : []
      }),
    [tiers, accounts],
  )

  // The tags of the edited draft: single tags fill the pickers, splits show read-only
  const loadSavedTags = canTag && activeAxes.length > 0 && !!entryId
  useEffect(() => {
    if (!loadSavedTags) return
    let cancelled = false
    fetch(`/api/entries/${entryId}/analytics`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data: EntryAnalytics) => {
        if (cancelled) return
        const byId = new Map(data.lines.map((line) => [line.id, line]))
        getValues('lines').forEach((line, index) => {
          const saved = line.lineId ? byId.get(line.lineId) : undefined
          if (saved && !line.analytics) setValue(`lines.${index}.analytics`, singleTagsOf(saved))
        })
        setSavedLines(byId)
      })
      .catch((err) => {
        logger.warn('Analytic tags of the entry not loaded', { error: err })
        if (!cancelled) setSavedLines('error')
      })
    return () => {
      cancelled = true
    }
  }, [loadSavedTags, entryId, getValues, setValue])

  const watchedLines = watch('lines')
  // Without the saved tags of a draft, the form shows no picker and sends no tag: the saved ones are kept
  const tagging = canTag && activeAxes.length > 0 && (!entryId || savedLines instanceof Map)
  const codeOf = (accountId: string) => accounts.find((a) => a.id === accountId)?.code
  const taggable = (line: { accountId: string }) => {
    const code = codeOf(line.accountId)
    return !!code && isAnalyticAccount(code)
  }
  /**
   * Axes on which a saved line is split between several tags, as text. Only
   * while the line keeps its account and amount: otherwise the split no
   * longer adds up to it and the line loses it when saved.
   */
  const splitsOf = (line: { lineId?: string; accountId: string; debit: number; credit: number }) => {
    const splits = new Map<string, string>()
    const saved = line.lineId && savedLines instanceof Map ? savedLines.get(line.lineId) : undefined
    if (!saved || saved.accountCode !== codeOf(line.accountId) || saved.amountCents !== lineCents(line)) return splits
    for (const [axisId, shares] of allocationsByAxis(saved)) {
      if (shares.length < 2) continue
      splits.set(axisId, shares.map((a) => `${a.tagName} ${formatPercent(shareToPercent(a.amountCents, saved.amountCents))}\u00a0%`).join(', '))
    }
    return splits
  }
  /**
   * The tags sent with a line: per active axis not split, the tag or key
   * chosen. On a draft being edited, an axis left without tag is sent too,
   * so a tag removed in the form is removed from the line.
   */
  const analyticsOf = (line: EntryFormData['lines'][number]) => {
    if (!tagging || !taggable(line)) return undefined
    const splits = splitsOf(line)
    const chosen = new Map((line.analytics ?? []).map((a) => [a.axisId, a]))
    const sent = activeAxes
      .filter((axis) => !splits.has(axis.id))
      .map((axis) => {
        const a = chosen.get(axis.id)
        return a?.tagId ? { axisId: axis.id, tagId: a.tagId } : a?.keyId ? { axisId: axis.id, keyId: a.keyId } : { axisId: axis.id }
      })
      .filter((a) => entryId || 'tagId' in a || 'keyId' in a)
    return sent.length > 0 ? sent : undefined
  }
  /** Unticked: the entry is in euros only, so the foreign amounts typed are dropped with their fields. */
  const toggleCurrency = (shown: boolean) => {
    setCurrencyShown(shown)
    if (shown) return
    getValues('lines').forEach((_, index) => {
      setValue(`lines.${index}.currencyAmountCents`, undefined, { shouldDirty: true })
      setValue(`lines.${index}.currencyCode`, '', { shouldDirty: true, shouldValidate: false })
    })
  }
  /** Customer or supplier of a 41 or 40 line, null for another account. */
  const lineTiersKind = (index: number) => (watchedLines[index] ? tiersKindOfAccount(codeOf(watchedLines[index].accountId)) : null)
  const setLineTiers = (index: number, value: { auxiliaryAccountNumber?: string; auxiliaryAccountLabel?: string }) => {
    setValue(`lines.${index}.auxiliaryAccountNumber`, value.auxiliaryAccountNumber, { shouldDirty: true })
    setValue(`lines.${index}.auxiliaryAccountLabel`, value.auxiliaryAccountLabel, { shouldDirty: true })
  }
  const debitCents = totalCents(watchedLines, 'debit')
  const creditCents = totalCents(watchedLines, 'credit')
  const totalDebit = Number(debitCents) / 100
  const totalCredit = Number(creditCents) / 100
  const title = entryId ? "Modifier l'écriture" : 'Nouvelle écriture'
  const isBalanced = debitCents === creditCents

  const onSubmit = async (data: EntryFormData) => {
    setLoading(true)
    setError(null)

    if (!selectedFiscalYearId) {
      setError("Choisissez l'exercice de l'écriture.")
      toast.error("Choisissez l'exercice de l'écriture.")
      setLoading(false)
      return
    }

    try {
      const url = entryId ? `/api/entries/${entryId}` : '/api/entries'
      const method = entryId ? 'PATCH' : 'POST'
      
      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          companyId,
          fiscalYearId: selectedFiscalYearId,
          ...data,
          // The form's own fields (lineId, the picked labels) stay in the form
          lines: data.lines.map((line) => {
            const analytics = analyticsOf(line)
            const currencyCode = line.currencyCode?.trim().toUpperCase()
            return {
              accountId: line.accountId,
              debit: line.debit,
              credit: line.credit,
              description: line.description,
              // Exact decimal of the hundredths typed ("1000.50"), never a float
              ...(currencyCode && line.currencyAmountCents != null && { currencyAmount: centsToDecimal(line.currencyAmountCents), currencyCode }),
              // The lines are replaced on save: a line without tiers sends none
              ...(line.auxiliaryAccountNumber && {
                auxiliaryAccountNumber: line.auxiliaryAccountNumber,
                auxiliaryAccountLabel: line.auxiliaryAccountLabel ?? null,
              }),
              ...(analytics && { analytics }),
            }
          }),
        }),
      })

      if (response.ok) {
        toast.success(entryId ? 'Écriture modifiée avec succès' : 'Écriture créée avec succès')
        router.push(`/${companyId}/entries`)
        router.refresh()
      } else {
        const errorData = await response.json()
        const errorMessage = errorData.error || (entryId ? 'Erreur lors de la modification' : 'Erreur lors de la création')
        setError(errorMessage)
        toast.error(errorMessage)
      }
    } catch (error) {
      logger.error(`Error ${entryId ? 'updating' : 'creating'} entry:`, error)
      const errorMessage = entryId ? 'Erreur lors de la modification de l\'écriture' : 'Erreur lors de la création de l\'écriture'
      setError(errorMessage)
      toast.error(errorMessage)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-6">
      {!hideTitle && (
        <PageHeader
          title={title}
          description={
            entryId
              ? "Un brouillon reste modifiable jusqu'à sa validation."
              : "Chaque écriture équilibre ses débits et ses crédits. Elle reste un brouillon modifiable jusqu'à sa validation."
          }
        />
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Informations générales</CardTitle>
            <CardDescription>Le journal, la date et la pièce justificative de l&apos;écriture.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-4">
              <FiscalYearSelector
                companyId={companyId}
                value={selectedFiscalYearId}
                onValueChange={setSelectedFiscalYearId}
                disabled={!!entryId}
              />
              {loadingAccounts && (
                <p className="text-xs text-muted-foreground">
                  Chargement des comptes...
                </p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Journal" htmlFor="journalId" required error={errors.journalId?.message}>
                <Controller
                  name="journalId"
                  control={control}
                  render={({ field }) => (
                    <Select onValueChange={field.onChange} value={field.value}>
                      <SelectTrigger id="journalId" className="w-full" aria-invalid={errors.journalId ? true : undefined}>
                        <SelectValue placeholder="Choisir un journal" />
                      </SelectTrigger>
                      <SelectContent>
                        {journals.map((journal) => (
                          <SelectItem key={journal.id} value={journal.id}>
                            <span className="font-mono text-xs">{journal.code}</span> {journal.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>

              <Field
                label="Numéro d'écriture"
                hint={
                  nextEntryNumber
                    ? `Un brouillon n'a pas de numéro\u00a0: il le reçoit à sa validation, sans rupture de séquence (prochain numéro\u00a0: ${nextEntryNumber}).`
                    : "Un brouillon n'a pas de numéro\u00a0: il le reçoit à sa validation, sans rupture de séquence."
                }
              >
                <Input id="entryNumber" value="Attribué à la validation" disabled readOnly />
              </Field>

              <Field label="Date" htmlFor="date" required error={errors.date?.message}>
                <Controller
                  name="date"
                  control={control}
                  render={({ field }) => (
                    <DatePicker
                      id="date"
                      date={field.value ? isoDateToLocal(field.value) : undefined}
                      onDateChange={(d) => field.onChange(d ? localDateToIso(d) : '')}
                      placeholder="Choisir la date de l'écriture"
                    />
                  )}
                />
              </Field>

              <Field label="Référence" optional>
                <Input id="reference" {...register('reference')} placeholder="ex. FA-2026-042" />
              </Field>
            </div>

            <Field label="Description" optional>
              <Input id="description" {...register('description')} placeholder="ex. Loyer de mars" />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Lignes d&apos;écriture</CardTitle>
            <CardDescription>Une ligne par compte mouvementé&nbsp;: le total des débits égale celui des crédits.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/*
              One grid row per line on wide containers, one card per line on
              narrow ones (phones): the same fields, so nothing typed is lost
              when the screen rotates. Column titles are shown once above the
              rows, or as small labels inside each card.
            */}
            <div className="@container/lines">
              <div
                aria-hidden
                className="text-muted-foreground hidden h-9 grid-cols-[minmax(0,1fr)_12rem_9rem_9rem_2.75rem] items-center gap-3 border-b px-1 text-xs font-medium @min-[44rem]/lines:grid"
              >
                <span>Compte</span>
                <span>Libellé</span>
                <span className="text-right">Débit</span>
                <span className="text-right">Crédit</span>
                <span />
              </div>
              <ol className="space-y-3 @min-[44rem]/lines:space-y-0">
                {fields.map((field, index) => {
                  const n = index + 1
                  return (
                    <li
                      key={field.id}
                      aria-label={`Ligne ${n}`}
                      className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg border p-3 @min-[44rem]/lines:grid-cols-[minmax(0,1fr)_12rem_9rem_9rem_2.75rem] @min-[44rem]/lines:items-center @min-[44rem]/lines:rounded-none @min-[44rem]/lines:border-0 @min-[44rem]/lines:border-b @min-[44rem]/lines:px-1 @min-[44rem]/lines:py-2"
                    >
                      <div className="col-start-1 row-start-1 flex items-center @min-[44rem]/lines:hidden">
                        <span className="text-sm font-medium">Ligne {n}</span>
                      </div>
                      <div className="col-span-2 min-w-0 space-y-1 @min-[44rem]/lines:col-span-1 @min-[44rem]/lines:space-y-0">
                        <span aria-hidden className="text-muted-foreground block text-xs @min-[44rem]/lines:hidden">
                          Compte
                        </span>
                        <Label htmlFor={`line-${index}-account`} className="sr-only">
                          Compte, ligne {n}
                        </Label>
                        <Controller
                          name={`lines.${index}.accountId`}
                          control={control}
                          render={({ field: fieldController }) => (
                            <AccountCombobox
                              id={`line-${index}-account`}
                              label={`Compte, ligne ${n}`}
                              accounts={accounts}
                              value={fieldController.value || 'none'}
                              onValueChange={(value) => {
                                const next = value === 'none' ? '' : value
                                // Another kind of account (customer, supplier, other): the tiers no longer fits
                                if (tiersKindOfAccount(codeOf(next)) !== tiersKindOfAccount(codeOf(fieldController.value))) setLineTiers(index, {})
                                fieldController.onChange(next)
                              }}
                              placeholder="Choisir un compte"
                              tiers={tiersInAccountField}
                              onTiersSelect={(t) => {
                                fieldController.onChange(t.account.id)
                                setLineTiers(index, { auxiliaryAccountNumber: t.auxiliaryAccountNumber, auxiliaryAccountLabel: t.name })
                              }}
                            />
                          )}
                        />
                      </div>
                      <div className="col-span-2 min-w-0 space-y-1 @min-[44rem]/lines:col-span-1 @min-[44rem]/lines:space-y-0">
                        <span aria-hidden className="text-muted-foreground block text-xs @min-[44rem]/lines:hidden">
                          Libellé
                        </span>
                        <Input {...register(`lines.${index}.description`)} placeholder="Libellé" aria-label={`Libellé, ligne ${n}`} />
                      </div>
                      {(['debit', 'credit'] as const).map((side) => (
                        <div key={side} className="min-w-0 space-y-1 @min-[44rem]/lines:space-y-0">
                          <span aria-hidden className="text-muted-foreground block text-xs @min-[44rem]/lines:hidden">
                            {side === 'debit' ? 'Débit' : 'Crédit'}
                          </span>
                          <Controller
                            name={`lines.${index}.${side}`}
                            control={control}
                            render={({ field: amount }) => {
                              const cents = parseCents(amount.value || 0) ?? 0
                              return (
                                <AmountInput
                                  aria-label={`${side === 'debit' ? 'Débit' : 'Crédit'}, ligne ${n}`}
                                  placeholder="0,00"
                                  allowNegative
                                  value={cents === 0 ? null : cents}
                                  onValueChange={(next) => amount.onChange(next === null ? 0 : next / 100)}
                                  onBlur={amount.onBlur}
                                />
                              )
                            }}
                          />
                        </div>
                      ))}
                      {/* First row of the card on narrow containers, last column on wide ones */}
                      <div className="col-start-2 row-start-1 flex justify-end @min-[44rem]/lines:col-start-auto @min-[44rem]/lines:row-start-auto">
                        {fields.length > 2 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="hover:text-destructive"
                            onClick={() => remove(index)}
                            aria-label={`Supprimer la ligne ${n}`}
                            title={`Supprimer la ligne ${n}`}
                          >
                            <Trash2 aria-hidden />
                          </Button>
                        )}
                      </div>
                      {currencyShown ? (
                        <div className="col-span-2 grid min-w-0 grid-cols-2 gap-x-3 gap-y-1 @min-[44rem]/lines:col-span-5 @min-[44rem]/lines:grid-cols-[minmax(0,1fr)_9rem_6rem] @min-[44rem]/lines:items-center">
                          <span aria-hidden className="text-muted-foreground col-span-2 text-xs @min-[44rem]/lines:col-span-1 @min-[44rem]/lines:text-right">
                            Montant en devise
                          </span>
                          <Controller
                            name={`lines.${index}.currencyAmountCents`}
                            control={control}
                            render={({ field: amount }) => (
                              <AmountInput
                                aria-label={`Montant en devise, ligne ${n}`}
                                aria-invalid={errors.lines?.[index]?.currencyAmountCents ? true : undefined}
                                placeholder="0,00"
                                value={amount.value ?? null}
                                onValueChange={(next) => amount.onChange(next === null || next === 0 ? undefined : next)}
                                onBlur={amount.onBlur}
                              />
                            )}
                          />
                          <Input
                            {...register(`lines.${index}.currencyCode`)}
                            aria-label={`Devise, ligne ${n}`}
                            aria-invalid={errors.lines?.[index]?.currencyCode ? true : undefined}
                            placeholder="USD"
                            maxLength={3}
                            autoCapitalize="characters"
                            className="uppercase"
                          />
                          {errors.lines?.[index]?.currencyAmountCents || errors.lines?.[index]?.currencyCode ? (
                            <p role="alert" className="text-destructive col-span-2 text-xs @min-[44rem]/lines:col-span-3 @min-[44rem]/lines:text-right">
                              {errors.lines?.[index]?.currencyAmountCents?.message ?? errors.lines?.[index]?.currencyCode?.message}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                      {lineTiersKind(index) ? (
                        <div className="col-span-2 min-w-0 @min-[44rem]/lines:col-span-5">
                          <EntryLineTiers
                            companyId={companyId}
                            index={index}
                            kind={lineTiersKind(index)!}
                            tiers={tiers}
                            value={{
                              auxiliaryAccountNumber: watchedLines[index].auxiliaryAccountNumber,
                              auxiliaryAccountLabel: watchedLines[index].auxiliaryAccountLabel,
                            }}
                            onChange={(value) => setLineTiers(index, value)}
                          />
                        </div>
                      ) : null}
                      {tagging && watchedLines[index] && taggable(watchedLines[index]) ? (
                        <div className="col-span-2 min-w-0 @min-[44rem]/lines:col-span-5">
                          <EntryLineAnalytics
                            index={index}
                            axes={activeAxes}
                            value={watchedLines[index].analytics ?? []}
                            onChange={(value) => setValue(`lines.${index}.analytics`, value, { shouldDirty: true })}
                            splits={splitsOf(watchedLines[index])}
                            cardHref={entryId ? `/${companyId}/entries/${entryId}` : undefined}
                          />
                        </div>
                      ) : null}
                    </li>
                  )
                })}
              </ol>
              <div className="grid grid-cols-2 gap-3 px-1 pt-3 text-sm font-medium @min-[44rem]/lines:grid-cols-[minmax(0,1fr)_12rem_9rem_9rem_2.75rem] @min-[44rem]/lines:items-center">
                <span className="hidden text-right @min-[44rem]/lines:col-span-2 @min-[44rem]/lines:block">Total</span>
                <p className="flex items-baseline justify-between gap-2 @min-[44rem]/lines:block @min-[44rem]/lines:text-right">
                  <span className="text-muted-foreground text-xs font-normal @min-[44rem]/lines:sr-only">Total débit</span>{' '}
                  <Amount value={totalDebit} />
                </p>
                <p className="flex items-baseline justify-between gap-2 @min-[44rem]/lines:block @min-[44rem]/lines:text-right">
                  <span className="text-muted-foreground text-xs font-normal @min-[44rem]/lines:sr-only">Total crédit</span>{' '}
                  <Amount value={totalCredit} />
                </p>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => append({ accountId: '', debit: 0, credit: 0, description: '' })}
            >
              <Plus aria-hidden />
              Ajouter une ligne
            </Button>

            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Checkbox id="entry-currency" checked={currencyShown} onCheckedChange={(checked) => toggleCurrency(checked === true)} aria-describedby="entry-currency-hint" />
                <Label htmlFor="entry-currency" className="text-sm font-normal">
                  Opération en devise étrangère
                </Label>
              </div>
              <p id="entry-currency-hint" className="text-muted-foreground text-xs">
                Les débits et crédits restent en euros. Indiquez en plus, sur les lignes concernées, le montant dans la devise et son code (USD, GBP, CHF)&nbsp;: à la clôture, les
                créances, dettes et liquidités en devises sont converties au dernier cours (PCG art. 420-5 et 420-7).
              </p>
            </div>

            {tagging && watchedLines.some(taggable) ? (
              <p className="text-muted-foreground text-xs">
                Analytique&nbsp;: sur une ligne de charges (classe 6) ou de produits (classe 7), choisissez pour chaque axe
                l&apos;étiquette qui reçoit toute la ligne, ou une clé de répartition. Pour répartir une ligne entre plusieurs
                étiquettes à votre façon,{' '}
                {entryId ? (
                  <Link className="text-link underline-offset-4 hover:underline" href={`/${companyId}/entries/${entryId}`}>
                    utilisez la carte Analytique de l&apos;écriture
                  </Link>
                ) : (
                  "enregistrez l'écriture puis utilisez la carte Analytique de sa page"
                )}
                .
              </p>
            ) : null}
            {canTag && activeAxes.length > 0 && savedLines === 'error' ? (
              <p className="text-muted-foreground text-xs">
                Les étiquettes analytiques de l&apos;écriture ne se sont pas chargées&nbsp;: elles restent inchangées. Modifiez-les
                sur la page de l&apos;écriture.
              </p>
            ) : null}

            {!isBalanced && (
              <Alert variant="destructive">
                <AlertDescription>
                  Le total débit ({formatAmount(totalDebit)}) doit être égal au total crédit ({formatAmount(totalCredit)}).
                </AlertDescription>
              </Alert>
            )}

            {errors.lines && (
              <Alert variant="destructive">
                <AlertDescription>{errors.lines.message}</AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>

        {/*
          Phones: the actions stay at the bottom of the screen above the home
          indicator while the lines are typed, with the balance in view.
        */}
        <div className="bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-none">
          <p className="text-muted-foreground num w-full text-xs sm:hidden" aria-hidden>
            {isBalanced ? 'Écriture équilibrée' : `Écart de ${formatAmount(Number(debitCents > creditCents ? debitCents - creditCents : creditCents - debitCents) / 100)} entre débit et crédit`}
          </p>
          <Button type="submit" loading={loading} disabled={!isBalanced}>
            Enregistrer
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => router.push(`/${companyId}/entries`)}
          >
            Annuler
          </Button>
        </div>
      </form>
    </div>
  )
}
