'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { Plus, Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { AmountInput } from '@/components/ui/amount-input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Field, HelpTip } from '@/components/shared'
import { responseError } from '@/hooks/use-cursor-list'
import { formatVatRate, frenchVatRatesBp, parseQuantity } from '@/lib/invoices/amounts'
import { REVERSE_CHARGE_KINDS, REVERSE_CHARGE_LABELS, reverseChargeDefaultRateBp } from '@/lib/invoices/reverse-charge'
import { isForeignVatCountry } from '@/lib/invoices/foreign-vat'
import { EU_MEMBER_STATES } from '@/lib/invoices/oss'
import { localDateToIso } from '@/lib/utils/date'
import { formatLawDay } from '@/lib/utils/law-format'
import * as Cgi269 from '@kledg/law/Cgi_269'
import * as Cgi278 from '@kledg/law/Cgi_278'
import * as CibsL2142 from '@kledg/law/Cibs_l214_2'
import * as CibsL213151 from '@kledg/law/Cibs_l213_151'
import { factureDAchat, NatureDeLAchat } from '@kledg/law/Pcg_1214_40'
import { factureDeVente } from '@kledg/law/Pcg_1214_41'
import { compteDeTaxe, Taxe } from '@kledg/law/Pcg_1214_44'
import { date, optional, UNIT, isoDate, textInForce } from '@kledg/law/valeurs'
import * as Ccom_l441_10 from '@kledg/law/Ccom_l441_10'
import { InvoiceTotals } from './invoice-totals'

export type InvoiceDirection = 'SALE' | 'PURCHASE'

/**
 * Value of the VAT select for an exempt training sale: 0 % with the legal
 * basis of CGI art. 261, 4, 4° a (lib/invoices/vat-exemptions.ts), which
 * puts the exemption mention on the invoice.
 */
export const EXEMPT_TRAINING = 'exempt-training'
const rateOf = (value: string) => (value === EXEMPT_TRAINING ? 0 : Number(value))

const lineSchema = z.object({
  label: z.string().trim().min(1, 'La désignation est requise'),
  quantity: z.string().refine((v) => (parseQuantity(v) ?? 0) > 0, 'Quantité positive, trois décimales au plus'),
  unitPriceCents: z.number({ error: 'Prix unitaire requis' }).nullable().refine((v) => v !== null && v >= 0, 'Prix unitaire requis'),
  vatRateBp: z.string(),
  accountCode: z.string().trim().max(20),
  nature: z.enum(['GOODS', 'SERVICES']),
  fixedAsset: z.boolean(),
})

/** Select value of a purchase without reverse charge. */
const NO_REVERSE_CHARGE = 'NONE'

/** Select value of a purchase at French VAT (or none). */
const NO_FOREIGN_VAT = 'NONE'
/** The member states whose VAT a purchase may bear: all of the Union but France (lib/invoices/foreign-vat.ts). */
const FOREIGN_VAT_COUNTRIES = [...EU_MEMBER_STATES].filter(isForeignVatCountry).sort()
/** "1900" shown as "19", "550" as "5,5". */
const bpToPercentText = (bp: string) => (bp === '' || Number.isNaN(Number(bp)) ? '' : String(Number(bp) / 100).replace('.', ','))
/** "19" or "5,5" in basis points ("1900", "550"); empty or not a number: "". */
const percentTextToBp = (text: string) => {
  const value = Number(text.trim().replace(',', '.'))
  return text.trim() === '' || Number.isNaN(value) ? '' : String(Math.round(value * 100))
}

const formSchema = z.object({
  tiersId: z.string().min(1, 'Choisissez le tiers'),
  /** Checked on submit: required only when the number is typed (numberIsTyped). */
  number: z.string().trim().max(60),
  numbering: z.enum(['kledg', 'qonto', 'recorded']),
  /** Created in Qonto: finalized (numbered by Qonto at once) or a draft in Qonto. */
  qontoStatus: z.enum(['finalized', 'draft']).optional(),
  issueDate: z.string().min(1, 'La date est requise'),
  dueDate: z.string(),
  /** Day of the delivery or of the service, when it differs from the invoice date; empty: none. */
  deliveryDate: z.string().optional(),
  /** The buyer's purchase-order number (C. com. L441-9, I); empty: none. */
  purchaseOrderReference: z.string().trim().max(100).optional(),
  /** The delivery note or record of the service the invoice bills (CGI 289, VII, 1°); empty: none. */
  deliveryNoteReference: z.string().trim().max(100).optional(),
  /** A sale: the customer's billing address when it differs from its address (C. com. L441-9, I); empty street: none. */
  billingStreet: z.string().trim().max(200).optional(),
  billingPostalCode: z.string().trim().max(20).optional(),
  billingCity: z.string().trim().max(100).optional(),
  // LAW-MISSING: invoice type codes (380 invoice, 381 credit note, 386 deposit invoice), UNTDID 1001 code list of EN 16931
  // (electronic invoicing, CGI art. 289 bis): @kledg/law holds no e-invoicing code list.
  typeCode: z.enum(['380', '381', '386']),
  /** A credit note: the invoice it corrects (CGI art. 289, I, 5); empty: not chosen. */
  creditedInvoiceId: z.string().optional(),
  label: z.string().max(500),
  lines: z.array(lineSchema).min(1, 'Ajoutez au moins une ligne'),
  /** A purchase whose VAT the company owes (lib/invoices/reverse-charge.ts); absent or NONE: none. */
  reverseCharge: z.enum([NO_REVERSE_CHARGE, ...REVERSE_CHARGE_KINDS]).optional(),
  /** Rate self-assessed, in basis points as a string. */
  reverseChargeRateBp: z.string().optional(),
  /** A purchase bearing the VAT of another member state (lib/invoices/foreign-vat.ts): its ISO code; absent or NONE: French VAT. */
  foreignVatCountry: z.string().optional(),
})

/** The same schema when the number is typed: required. */
const typedNumberSchema = formSchema.extend({ number: z.string().trim().min(1, 'Le numéro est requis').max(60) })

export type InvoiceFormValues = z.infer<typeof formSchema>

/** No credited invoice chosen (a Select item cannot have an empty value). */
const NO_CREDITED = 'none'

interface CreditableInvoice {
  id: string
  number: string | null
  issueDate: string
  typeCode: string
}

interface TiersOption {
  id: string
  name: string
  auxiliaryAccountNumber: string
  defaultAccountCode: string | null
  defaultVatRateBp: number | null
}

/** What the form needs of the company's numbering (GET /api/companies/[id]/invoice-numbering). */
export interface NumberingInfo {
  settings: { mode: 'AUTO' | 'MANUAL' }
  next: { invoice: string | null; creditNote: string | null }
  qonto: { connected: boolean; refusal: string | null; active: boolean }
}

/** The number of an invoice being edited: where it comes from and, for Kledg's series, the number given or the one it would get. */
export interface EditedNumber {
  origin: 'AUTO' | 'MANUAL' | 'RECORDED' | 'QONTO' | 'MANAGEMENT_FEES'
  number: string | null
  provisionalNumber: string | null
}

interface InvoiceFormProps {
  companyId: string
  direction: InvoiceDirection
  /** Editing a draft: its id and values. */
  invoiceId?: string
  initial?: InvoiceFormValues
  edited?: EditedNumber
}

/** Whether the number is typed in the form: a purchase, an invoice already issued, a company typing its numbers, or a draft edited with a typed number. */
function numberIsTyped(sale: boolean, numbering: InvoiceFormValues['numbering'], info: NumberingInfo | null, edited?: EditedNumber): boolean {
  if (!sale) return true
  if (edited) return edited.origin !== 'AUTO' && edited.origin !== 'QONTO'
  if (numbering === 'recorded') return true
  if (numbering === 'qonto') return false
  return info?.settings.mode !== 'AUTO'
}

/** The normal VAT rate of mainland France on `day` (@kledg/law Cgi_278.taux, CGI art. 278; Cibs_l213_151.niveauxTaux from 2027), empty when no rule is held: the user picks one. */
function normalRateOn(day: string): string {
  const dateAppreciationIn = date(day)
  // LAW-IN-KLEDG: the normal rate of mainland France, CIBS art. L213-151 from 2027, CGI art. 278 until 2026
  const rate =
    CibsL213151.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte'
      ? CibsL213151.niveauxTaux({ dateAppreciationIn, territoireIn: CibsL213151.Territoire.Metropole(UNIT) }).normal
      : Cgi278.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte'
        ? Cgi278.taux({ dateAppreciationIn }).taux
        : null
  return rate ? String(Number((rate.num * BigInt(10_000)) / rate.den)) : ''
}

/** Copy of the latest due date of an invoice issued on `day` (Code de commerce, art. L441-10, Ccom_l441_10.delaiMaximalPaiement). */
function dueDateHint(day: string): string {
  const max = day && textInForce(Ccom_l441_10, day) ? isoDate(Ccom_l441_10.delaiMaximalPaiement({ dateAppreciationIn: date(day), facturePeriodiqueIn: false }).echeanceMaximale) : null
  const limit = max ? ` Au plus tard le ${formatLawDay(max)} pour une facture de ce jour (Code de commerce, art. L441-10).` : ' Au plus le délai du Code de commerce (art. L441-10).'
  return `Vide\u00a0: le délai de paiement du tiers, sinon celui de la société.${limit}`
}

/** Copy of a deposit invoice: its account (PCG art. 1214-40, 1214-41) and when its VAT is due (@kledg/law Cgi_269.exigibilite, Cibs_l214_2.exigibiliteLivraison from 2027, on `day`). */
function depositHint(sale: boolean, day: string): string {
  const account = String(sale ? factureDeVente({}).compteDesAvancesRecues : factureDAchat({ natureIn: NatureDeLAchat.BiensOuServices(UNIT) }).compteDesAvancesVersees)
  return `Facture d’acompte\u00a0: comptabilisée en avances et acomptes (${account}), ${day ? goodsAdvanceVat(day) : 'Kledg ne connaît pas la règle d’exigibilité de la TVA à cette date.'}`
}

function goodsAdvanceVat(day: string): string {
  const dateAppreciationIn = date(day)
  // LAW-IN-KLEDG: VAT of goods due on advance payments, CIBS art. L214-2 from 2027, CGI art. 269, 2, a until 2026
  const cibs = CibsL2142.texteApplicable({ dateAppreciationIn }).texte.tag !== 'AucunTexte'
  if (!cibs && Cgi269.texteApplicable({ dateAppreciationIn }).texte.tag === 'AucunTexte') return 'Kledg ne connaît pas la règle d’exigibilité de la TVA à cette date.'
  const advancePaymentsDue = cibs
    ? CibsL2142.exigibiliteLivraison({ dateAppreciationIn }).exigibleALaPerceptionAnticipee
    : Cgi269.exigibilite({ dateAppreciationIn, operationIn: Cgi269.Operation.LivraisonDeBiens(UNIT), optionDebitsIn: false }).acompteExigible
  const source = cibs ? 'CIBS, art. L214-2' : 'CGI, art. 269, 2, a'
  return advancePaymentsDue
    ? `sa TVA est exigible à l’encaissement de l’acompte, y compris pour une livraison de biens (${source}).`
    : `pour une livraison de biens, sa TVA n’est exigible qu’à la livraison (${source}).`
}

const FIXED_ASSET_VAT = (() => {
  const accounts = compteDeTaxe({ taxeIn: Taxe.DeductibleSurImmobilisations(UNIT) })
  return String(optional(accounts.subdivision) ?? accounts.compte)
})()

const emptyLine = (day: string, tiers?: TiersOption): InvoiceFormValues['lines'][number] => ({
  label: '',
  quantity: '1',
  unitPriceCents: null,
  vatRateBp: tiers?.defaultVatRateBp !== undefined && tiers?.defaultVatRateBp !== null ? String(tiers.defaultVatRateBp) : normalRateOn(day),
  accountCode: tiers?.defaultAccountCode ?? '',
  nature: 'SERVICES',
  fixedAsset: false,
})

/**
 * Form of a purchase or sales invoice: tiers, number, dates, lines with
 * their VAT rate, live totals computed with the server's rounding rule
 * (InvoiceTotals). A sales invoice is created in Qonto first, numbered by
 * Kledg's series when posted, or recorded with the number it was issued
 * with (the "Émission" choice, default from the company's numbering).
 */
export function InvoiceForm({ companyId, direction, invoiceId, initial, edited }: InvoiceFormProps) {
  const router = useRouter()
  const sale = direction === 'SALE'
  const [tiers, setTiers] = React.useState<TiersOption[] | null>(null)
  const [numbering, setNumbering] = React.useState<NumberingInfo | null>(null)
  // Read by the resolver: whether the number is typed changes with the "Émission" choice.
  const typedRef = React.useRef(true)
  const [submitting, setSubmitting] = React.useState(false)
  const [formError, setFormError] = React.useState<string | null>(null)

  const form = useForm<InvoiceFormValues>({
    resolver: (values, context, options) => zodResolver(typedRef.current ? typedNumberSchema : formSchema)(values, context, options),
    defaultValues: initial ?? {
      tiersId: '',
      number: '',
      numbering: 'kledg',
      issueDate: localDateToIso(new Date()),
      dueDate: '',
      typeCode: '380',
      label: '',
      lines: [emptyLine(localDateToIso(new Date()))],
    },
  })
  const { control, register, handleSubmit, formState, setValue } = form
  const { fields, append, remove } = useFieldArray({ control, name: 'lines' })
  const lines = useWatch({ control, name: 'lines' })
  const choice = useWatch({ control, name: 'numbering' })
  const typeCode = useWatch({ control, name: 'typeCode' })
  const reverseChargeChoice = useWatch({ control, name: 'reverseCharge' })
  const foreignCountryChoice = useWatch({ control, name: 'foreignVatCountry' })
  const foreign = !sale && !!foreignCountryChoice && foreignCountryChoice !== NO_FOREIGN_VAT
  const issueDateChoice = useWatch({ control, name: 'issueDate' })
  const qontoStatus = useWatch({ control, name: 'qontoStatus' })
  const tiersChoice = useWatch({ control, name: 'tiersId' })
  const [creditable, setCreditable] = React.useState<CreditableInvoice[] | null>(null)

  // A credit note names the invoice it corrects: the numbered invoices of the same customer or supplier
  React.useEffect(() => {
    if (typeCode !== '381' || !tiersChoice) return
    let cancelled = false
    fetch(`/api/invoices?${new URLSearchParams({ companyId, direction, tiersId: tiersChoice, limit: '200' })}`)
      .then((response) => (response.ok ? (response.json() as Promise<{ items: CreditableInvoice[] }>) : { items: [] }))
      .then((result) => {
        if (!cancelled) setCreditable(result.items.filter((i) => i.typeCode !== '381' && i.number && i.id !== invoiceId))
      })
      .catch(() => {
        if (!cancelled) setCreditable([])
      })
    return () => {
      cancelled = true
    }
  }, [companyId, direction, typeCode, tiersChoice, invoiceId])

  // A new sales invoice follows the company's numbering: created in Qonto first when it is on.
  React.useEffect(() => {
    if (!sale || invoiceId) return
    let cancelled = false
    fetch(`/api/companies/${companyId}/invoice-numbering`)
      .then((response) => (response.ok ? (response.json() as Promise<NumberingInfo>) : null))
      .then((info) => {
        if (cancelled || !info) return
        setNumbering(info)
        if (info.qonto.active && form.getValues('typeCode') === '380' && !form.formState.dirtyFields.numbering) setValue('numbering', 'qonto')
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [companyId, sale, invoiceId, form, setValue])

  // Qonto does not let Kledg create credit notes: an avoir is numbered by Kledg.
  React.useEffect(() => {
    if (typeCode !== '380' && choice === 'qonto') setValue('numbering', 'kledg')
  }, [typeCode, choice, setValue])

  const typed = numberIsTyped(sale, choice, numbering, edited)
  React.useEffect(() => {
    typedRef.current = typed
  }, [typed])
  const nextNumber = edited?.provisionalNumber ?? (typeCode === '381' ? numbering?.next.creditNote : numbering?.next.invoice) ?? null

  React.useEffect(() => {
    let cancelled = false
    fetch(`/api/tiers?${new URLSearchParams({ companyId, kind: sale ? 'CUSTOMER' : 'SUPPLIER', limit: '500' })}`)
      .then(async (response) => {
        if (!response.ok) throw new Error(await responseError(response, 'Les tiers ne se sont pas chargés.'))
        return response.json() as Promise<{ tiers: TiersOption[] }>
      })
      .then((result) => {
        if (!cancelled) setTiers(result.tiers)
      })
      .catch((e: Error) => {
        if (!cancelled) {
          setTiers([])
          toast.error(e.message)
        }
      })
    return () => {
      cancelled = true
    }
  }, [companyId, sale])

  // Never lose typed data (docs/design-system.md, Forms)
  React.useEffect(() => {
    if (!formState.isDirty || submitting) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [formState.isDirty, submitting])

  const amountLines = (lines ?? []).map((line) => ({
    quantityThousandths: parseQuantity(line.quantity) ?? 0,
    unitPriceCents: line.unitPriceCents ?? 0,
    // A reverse charged purchase bears no VAT: its total is the amount excluding tax
    vatRateBp: !sale && !foreign && reverseChargeChoice && reverseChargeChoice !== NO_REVERSE_CHARGE ? 0 : rateOf(line.vatRateBp),
  }))

  const onSubmit = async (values: InvoiceFormValues) => {
    setSubmitting(true)
    const foreignVatCountry = !sale && values.foreignVatCountry && values.foreignVatCountry !== NO_FOREIGN_VAT ? values.foreignVatCountry : null
    const reverseCharge = !sale && !foreignVatCountry && values.reverseCharge && values.reverseCharge !== NO_REVERSE_CHARGE ? values.reverseCharge : null
    setFormError(null)
    try {
      const body = {
        companyId,
        ...(invoiceId ? {} : { direction }),
        ...(invoiceId || !sale ? {} : { numbering: values.numbering }),
        ...(!invoiceId && sale && values.numbering === 'qonto' ? { qontoStatus: values.qontoStatus ?? 'finalized' } : {}),
        tiersId: values.tiersId,
        number: typed ? values.number : (edited?.number ?? null),
        issueDate: values.issueDate,
        dueDate: values.dueDate || null,
        deliveryDate: values.deliveryDate || null,
        purchaseOrderReference: values.purchaseOrderReference || null,
        deliveryNoteReference: values.deliveryNoteReference || null,
        ...(sale
          ? { billingAddress: values.billingStreet ? { street: values.billingStreet, postalCode: values.billingPostalCode ?? '', city: values.billingCity ?? '', country: 'FR' } : null }
          : {}),
        typeCode: values.typeCode,
        ...(values.typeCode === '381' ? { creditedInvoiceId: values.creditedInvoiceId || null } : {}),
        label: values.label || null,
        ...(sale
          ? {}
          : reverseCharge
            ? { reverseCharge, reverseChargeRateBp: Number(values.reverseChargeRateBp ?? reverseChargeDefaultRateBp(values.issueDate)), foreignVatCountry: null }
            : { reverseCharge: null, foreignVatCountry }),
        lines: values.lines.map((line) => ({
          label: line.label,
          quantity: line.quantity.replace(',', '.'),
          unitPriceCents: line.unitPriceCents ?? 0,
          // A reverse charged invoice bears no VAT: its lines are at 0 %, Kledg computes the VAT the company owes
          vatRateBp: reverseCharge ? 0 : rateOf(line.vatRateBp),
          vatExemption: sale && line.vatRateBp === EXEMPT_TRAINING ? 'training' : null,
          accountCode: line.accountCode || null,
          nature: line.nature,
          fixedAsset: sale ? false : line.fixedAsset,
        })),
      }
      const response = await fetch(invoiceId ? `/api/invoices/${invoiceId}` : '/api/invoices', {
        method: invoiceId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) throw new Error(await responseError(response, 'La facture n’a pas été enregistrée. Réessayez.'))
      const saved = (await response.json()) as { id: string; number: string | null; origin: string; qontoDraft?: boolean; dueDateWarning?: string | null; vatRateWarning?: string | null }
      toast.success(invoiceId ? 'Facture modifiée' : saved.origin === 'QONTO' ? `${saved.qontoDraft ? 'Brouillon créé dans Qonto' : 'Facture créée dans Qonto'}${saved.number ? ` sous le n°\u00a0${saved.number}` : ''}` : 'Facture enregistrée')
      if (saved.dueDateWarning) toast.warning(saved.dueDateWarning)
      if (saved.vatRateWarning) toast.warning(saved.vatRateWarning)
      form.reset(values)
      router.push(`/${companyId}/invoices/${saved.id}`)
    } catch (e) {
      setFormError((e as Error).message)
      setSubmitting(false)
    }
  }

  const tiersById = new Map((tiers ?? []).map((t) => [t.id, t]))
  const kindLabel = sale ? 'client' : 'fournisseur'

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
      <Card>
        <CardHeader>
          <CardTitle>Facture</CardTitle>
          <CardDescription>
            {sale
              ? 'Une facture émise à un client. Kledg l’enregistre et la comptabilise, il ne l’envoie pas au client.'
              : 'Une facture reçue d’un fournisseur, avec son numéro et ses montants tels qu’ils figurent sur le document.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {sale && !invoiceId ? (
            <div className="space-y-2 sm:col-span-2">
              <p className="text-sm font-medium" id="invoice-numbering-label">
                Émission
              </p>
              <Controller
                control={control}
                name="numbering"
                render={({ field }) => (
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    value={field.value}
                    onValueChange={(value) => value && field.onChange(value)}
                    aria-labelledby="invoice-numbering-label"
                    className="flex-wrap"
                  >
                    {numbering?.qonto.connected ? (
                      <ToggleGroupItem value="qonto" disabled={!numbering.qonto.active || typeCode !== '380'}>
                        Créer la facture dans Qonto
                      </ToggleGroupItem>
                    ) : null}
                    <ToggleGroupItem value="kledg">{numbering?.settings.mode === 'MANUAL' ? 'Saisir le numéro' : 'Numéroter dans Kledg'}</ToggleGroupItem>
                    <ToggleGroupItem value="recorded">Enregistrer une facture déjà émise</ToggleGroupItem>
                  </ToggleGroup>
                )}
              />
              <p className="text-muted-foreground text-xs">
                {choice === 'qonto'
                  ? 'Qonto crée la facture, lui donne son numéro et son PDF ; Kledg la garde et la comptabilise. Une facture créée dans Qonto ne se modifie plus : un avoir l’annule.'
                  : choice === 'recorded'
                    ? 'Une facture émise ailleurs ou avant Kledg : elle garde son numéro, n’est pas envoyée à Qonto et ne prend pas de numéro dans la série de Kledg.'
                    : numbering?.qonto.refusal && numbering.qonto.connected
                      ? numbering.qonto.refusal
                      : numbering?.settings.mode === 'MANUAL'
                        ? 'La société numérote ses factures ailleurs : saisissez le numéro.'
                        : 'Kledg donne le numéro suivant de sa série quand la facture est comptabilisée.'}
              </p>
              {choice === 'qonto' ? (
                <Controller
                  control={control}
                  name="qontoStatus"
                  render={({ field }) => (
                    <ToggleGroup
                      type="single"
                      variant="outline"
                      size="sm"
                      value={field.value ?? 'finalized'}
                      onValueChange={(value) => value && field.onChange(value)}
                      aria-label="Statut dans Qonto"
                    >
                      <ToggleGroupItem value="finalized">Facture finalisée dans Qonto</ToggleGroupItem>
                      <ToggleGroupItem value="draft">Brouillon dans Qonto</ToggleGroupItem>
                    </ToggleGroup>
                  )}
                />
              ) : null}
            </div>
          ) : null}
          <Field label={sale ? 'Client' : 'Fournisseur'} htmlFor="invoice-tiers" required error={formState.errors.tiersId?.message}>
            <Controller
              control={control}
              name="tiersId"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={(id) => {
                    field.onChange(id)
                    const chosen = tiersById.get(id)
                    // Prefill the lines still empty with the tiers' defaults
                    lines.forEach((line, i) => {
                      if (!line.accountCode && chosen?.defaultAccountCode) setValue(`lines.${i}.accountCode`, chosen.defaultAccountCode, { shouldDirty: true })
                      if (!line.unitPriceCents && chosen?.defaultVatRateBp !== null && chosen?.defaultVatRateBp !== undefined) {
                        setValue(`lines.${i}.vatRateBp`, String(chosen.defaultVatRateBp), { shouldDirty: true })
                      }
                    })
                  }}
                  disabled={tiers === null}
                >
                  <SelectTrigger id="invoice-tiers" className="w-full">
                    <SelectValue placeholder={tiers === null ? 'Chargement…' : `Choisissez un ${kindLabel}`} />
                  </SelectTrigger>
                  <SelectContent>
                    {(tiers ?? []).map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name} <span className="text-muted-foreground font-mono text-xs">{t.auxiliaryAccountNumber}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          {typed ? (
            <Field
              label="Numéro"
              required
              error={formState.errors.number?.message}
              hint={
                !sale
                  ? 'Le numéro imprimé sur la facture du fournisseur, tel quel : il est unique pour ce fournisseur.'
                  : choice === 'recorded' && !invoiceId
                    ? 'Le numéro sous lequel la facture a été émise.'
                    : 'Numéro unique, dans la suite chronologique de vos factures.'
              }
            >
              <Input {...register('number')} placeholder={sale ? 'ex. F2026-0042' : 'ex. FA-12345'} autoComplete="off" />
            </Field>
          ) : (
            <div className="space-y-1" data-testid="invoice-number-hint">
              <p className="text-sm font-medium">Numéro</p>
              {edited?.number ? (
                <p className="font-mono text-sm">{edited.number}</p>
              ) : choice === 'qonto' && !edited ? (
                <p className="text-sm">{qontoStatus === 'draft' ? 'Donné par Qonto quand le brouillon sera finalisé dans Qonto' : 'Donné par Qonto à la création'}</p>
              ) : edited?.origin === 'QONTO' ? (
                <p className="text-sm">En attente de Qonto</p>
              ) : (
                <>
                  <p className="text-sm">Numéro attribué à l’émission</p>
                  {nextNumber ? <p className="text-muted-foreground text-xs">Prochain numéro prévu&nbsp;: <span className="font-mono">{nextNumber}</span></p> : null}
                </>
              )}
            </div>
          )}
          <Field label="Date de la facture" htmlFor="invoice-issue-date" required error={formState.errors.issueDate?.message}>
            <Controller control={control} name="issueDate" render={({ field }) => <DateInput id="invoice-issue-date" value={field.value} onValueChange={field.onChange} />} />
          </Field>
          <Field
            label="Échéance"
            htmlFor="invoice-due-date"
            optional
            hint={dueDateHint(issueDateChoice)}
          >
            <Controller control={control} name="dueDate" render={({ field }) => <DateInput id="invoice-due-date" value={field.value} onValueChange={field.onChange} />} />
          </Field>
          <Field
            label={typeCode === '386' ? 'Date de versement de l’acompte' : 'Date de livraison ou de réalisation'}
            htmlFor="invoice-delivery-date"
            optional
            hint={
              sale
                ? 'Si elle diffère de la date de la facture\u00a0: la facture la mentionne (CGI, annexe II, art. 242 nonies A, I, 10°).'
                : 'Si elle diffère de la date de la facture. Pour un achat en autoliquidation, Kledg date la TVA due par la société d’après cette date.'
            }
          >
            <Controller control={control} name="deliveryDate" render={({ field }) => <DateInput id="invoice-delivery-date" value={field.value ?? ''} onValueChange={field.onChange} />} />
          </Field>
          <div className="space-y-2">
            <p className="text-sm font-medium">Type</p>
            <Controller
              control={control}
              name="typeCode"
              render={({ field }) => (
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={field.value}
                  onValueChange={(value) => value && field.onChange(value)}
                  aria-label="Type de document"
                >
                  <ToggleGroupItem value="380">Facture</ToggleGroupItem>
                  <ToggleGroupItem value="381">Avoir</ToggleGroupItem>
                  <ToggleGroupItem value="386">Acompte</ToggleGroupItem>
                </ToggleGroup>
              )}
            />
            {typeCode === '381' ? (
              <Field label="Facture rectifiée" htmlFor="invoice-credited" hint="Un avoir mentionne la facture qu’il modifie (CGI, art. 289, I, 5)." className="pt-2">
                <Controller
                  control={control}
                  name="creditedInvoiceId"
                  render={({ field }) => (
                    <Select value={field.value || NO_CREDITED} onValueChange={(value) => field.onChange(value === NO_CREDITED ? '' : value)} disabled={!tiersChoice}>
                      <SelectTrigger id="invoice-credited" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_CREDITED}>{tiersChoice ? 'Choisissez la facture' : 'Choisissez d’abord le tiers'}</SelectItem>
                        {(tiersChoice ? (creditable ?? []) : []).map((i) => (
                          <SelectItem key={i.id} value={i.id}>
                            N° {i.number} du {formatLawDay(i.issueDate)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
            ) : null}
            {typeCode === '386' ? (
              <p className="text-muted-foreground text-xs" data-testid="deposit-hint">
                {depositHint(sale, issueDateChoice)}
              </p>
            ) : null}
          </div>
          <Field label="Libellé" optional>
            <Input {...register('label')} placeholder="ex. Maintenance de septembre" />
          </Field>
          <Field
            label="N° de bon de commande"
            htmlFor="invoice-purchase-order"
            optional
            hint={sale ? 'Le numéro du bon de commande du client, s’il en a établi un (C. com., art. L441-9).' : 'Le numéro de votre bon de commande, si vous en avez établi un.'}
          >
            <Input id="invoice-purchase-order" {...register('purchaseOrderReference')} maxLength={100} />
          </Field>
          <Field
            label="N° de bon de livraison"
            htmlFor="invoice-delivery-note"
            optional
            hint="Le bon de livraison ou le procès-verbal de la prestation que la facture règle : il relie la facture à la livraison (piste d’audit, CGI, art. 289, VII)."
          >
            <Input id="invoice-delivery-note" {...register('deliveryNoteReference')} maxLength={100} />
          </Field>
          {sale ? (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Adresse de facturation</legend>
              <p className="text-muted-foreground text-xs">Seulement si elle diffère de l’adresse du client (C. com., art. L441-9).</p>
              <Input aria-label="Rue de l’adresse de facturation" placeholder="Rue" {...register('billingStreet')} maxLength={200} />
              <div className="grid grid-cols-[8rem_1fr] gap-2">
                <Input aria-label="Code postal de l’adresse de facturation" placeholder="Code postal" {...register('billingPostalCode')} maxLength={20} />
                <Input aria-label="Ville de l’adresse de facturation" placeholder="Ville" {...register('billingCity')} maxLength={100} />
              </div>
            </fieldset>
          ) : null}
          {sale ? null : (
            <>
              <Field label="TVA d’un autre État membre" htmlFor="invoice-foreign-vat" className="sm:col-span-2" hint="Une facture d’un hôtel, d’un salon ou de carburant à l’étranger porte la TVA de cet État : elle ne se déduit pas en France, elle se demande à cet État (CGI, art. 289 D). Les lignes sont alors aux taux de cet État.">
                <Controller
                  control={control}
                  name="foreignVatCountry"
                  render={({ field }) => (
                    <Select value={field.value ?? NO_FOREIGN_VAT} onValueChange={field.onChange}>
                      <SelectTrigger id="invoice-foreign-vat" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_FOREIGN_VAT}>Non, TVA française ou sans TVA</SelectItem>
                        {FOREIGN_VAT_COUNTRIES.map((country) => (
                          <SelectItem key={country} value={country}>
                            {country}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
              {foreign ? null : (
              <Field label="TVA due par la société (autoliquidation)" htmlFor="invoice-reverse-charge" className="sm:col-span-2">
                <Controller
                  control={control}
                  name="reverseCharge"
                  render={({ field }) => (
                    <Select value={field.value ?? NO_REVERSE_CHARGE} onValueChange={field.onChange}>
                      <SelectTrigger id="invoice-reverse-charge" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_REVERSE_CHARGE}>Non, la TVA est sur la facture</SelectItem>
                        {REVERSE_CHARGE_KINDS.map((kind) => (
                          <SelectItem key={kind} value={kind}>
                            {REVERSE_CHARGE_LABELS[kind]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
              )}
              {!foreign && reverseChargeChoice && reverseChargeChoice !== NO_REVERSE_CHARGE ? (
                <Field label="Taux à autoliquider" htmlFor="invoice-reverse-charge-rate">
                  <Controller
                    control={control}
                    name="reverseChargeRateBp"
                    render={({ field }) => (
                      <Select value={field.value ?? String(reverseChargeDefaultRateBp(issueDateChoice) ?? '')} onValueChange={field.onChange}>
                        <SelectTrigger id="invoice-reverse-charge-rate" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {frenchVatRatesBp().filter((rate) => rate > 0).map((rate) => (
                            <SelectItem key={rate} value={String(rate)}>
                              {formatVatRate(rate)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  <p className="text-muted-foreground mt-1 text-sm">La facture est sans TVA&nbsp;: Kledg calcule la TVA due par la société sur le total hors taxe et la déduit dans la même écriture.</p>
                </Field>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5">
            Lignes
            <HelpTip term="Taux de TVA">
              Chaque ligne porte son taux. La TVA se calcule par taux, sur le total hors taxe des lignes de ce taux, arrondi au centime (CGI, annexe II, art. 242 nonies A).
            </HelpTip>
          </CardTitle>
          <CardDescription>Désignation, quantité, prix unitaire hors taxe et taux de TVA, comme sur la facture.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {fields.map((item, index) => {
            const errors = formState.errors.lines?.[index]
            return (
              <fieldset key={item.id} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2 lg:grid-cols-12" aria-label={`Ligne ${index + 1}`}>
                <Field label="Désignation" required error={errors?.label?.message} className="sm:col-span-2 lg:col-span-4">
                  <Input {...register(`lines.${index}.label`)} placeholder="ex. Abonnement logiciel" />
                </Field>
                <Field label="Quantité" required error={errors?.quantity?.message} className="lg:col-span-1">
                  <Input {...register(`lines.${index}.quantity`)} inputMode="decimal" autoComplete="off" className="text-right" />
                </Field>
                <Field label="Prix unitaire HT" htmlFor={`line-${index}-price`} required error={errors?.unitPriceCents?.message} className="lg:col-span-2">
                  <Controller
                    control={control}
                    name={`lines.${index}.unitPriceCents`}
                    render={({ field }) => <AmountInput id={`line-${index}-price`} value={field.value} onValueChange={field.onChange} placeholder="0,00" />}
                  />
                </Field>
                <Field label="TVA" htmlFor={`line-${index}-rate`} className="lg:col-span-1">
                  <Controller
                    control={control}
                    name={`lines.${index}.vatRateBp`}
                    render={({ field }) =>
                      foreign ? (
                        // Another member state's rate, typed in percent (19, 5,5)
                        <Input
                          id={`line-${index}-rate`}
                          inputMode="decimal"
                          aria-describedby={`line-${index}-rate-unit`}
                          defaultValue={bpToPercentText(field.value)}
                          onChange={(event) => field.onChange(percentTextToBp(event.target.value))}
                        />
                      ) : (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger id={`line-${index}-rate`} className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {frenchVatRatesBp().map((rate) => (
                            <SelectItem key={rate} value={String(rate)}>
                              {formatVatRate(rate)}
                            </SelectItem>
                          ))}
                          {sale ? <SelectItem value={EXEMPT_TRAINING}>Exonérée, formation (art. 261, 4, 4° a)</SelectItem> : null}
                        </SelectContent>
                      </Select>
                      )
                    }
                  />
                  {foreign ? (
                    <span id={`line-${index}-rate-unit`} className="text-muted-foreground text-xs">
                      en %, taux de {foreignCountryChoice}
                    </span>
                  ) : null}
                </Field>
                <Field label="Compte" optional className="lg:col-span-2" hint={sale ? 'Vide\u00a0: 706 ou 707' : undefined}>
                  <Input {...register(`lines.${index}.accountCode`)} placeholder={sale ? 'ex. 706' : 'ex. 6064'} className="font-mono" autoComplete="off" />
                </Field>
                <Field label="Nature" htmlFor={`line-${index}-nature`} className="lg:col-span-2">
                  <Controller
                    control={control}
                    name={`lines.${index}.nature`}
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger id={`line-${index}-nature`} className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="SERVICES">Prestation</SelectItem>
                          <SelectItem value="GOODS">Bien</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </Field>
                <div className="flex items-end justify-between gap-3 sm:col-span-2 lg:col-span-12">
                  {!sale ? (
                    <Controller
                      control={control}
                      name={`lines.${index}.fixedAsset`}
                      render={({ field }) => (
                        <label className="flex items-center gap-2 text-sm">
                          <Checkbox checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} />
                          Immobilisation (TVA au {FIXED_ASSET_VAT})
                        </label>
                      )}
                    />
                  ) : (
                    <span />
                  )}
                  <Button type="button" variant="ghost" size="sm" onClick={() => remove(index)} disabled={fields.length === 1}>
                    <Trash2 aria-hidden />
                    Retirer la ligne
                  </Button>
                </div>
              </fieldset>
            )
          })}
          <Button type="button" variant="outline" size="sm" onClick={() => append(emptyLine(form.getValues('issueDate'), tiersById.get(form.getValues('tiersId'))))}>
            <Plus aria-hidden />
            Ajouter une ligne
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Totaux</CardTitle>
        </CardHeader>
        <CardContent className="max-w-md">
          <InvoiceTotals lines={amountLines} />
        </CardContent>
      </Card>

      {formError ? (
        <p role="alert" className="text-destructive text-sm">
          {formError}
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Annuler
        </Button>
        <Button type="submit" loading={submitting}>
          {invoiceId
            ? 'Enregistrer les modifications'
            : sale && choice === 'qonto'
              ? qontoStatus === 'draft'
                ? 'Créer le brouillon dans Qonto'
                : 'Créer la facture dans Qonto'
              : 'Enregistrer la facture'}
        </Button>
      </div>
    </form>
  )
}
