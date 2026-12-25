/**
 * Fixed asset form dialog component
 * 
 * This component handles creating and editing fixed assets
 */

'use client'

import React, { useEffect } from 'react'
import { isBusinessAccount } from '@/lib/registration-duties/rules'
import { BUSINESS_ZONES, BUSINESS_ZONE_LABELS, type BusinessRegistrationFacts } from '@/lib/registration-duties/schemas'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { DatePicker } from '@/components/ui/date-picker'
import { X } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { AccountCombobox } from '@/components/features/accounting/account-combobox'
import { formatAmount, formatPercent } from '@/components/shared'
import { buildDepreciationPlan, legalDecliningCoefficient } from '@/lib/fixed-assets/depreciation-plan'
import { ModeEntree, valeurEntree } from '@kledg/law/Pcg_213_1'
import { apportEnNature } from '@kledg/law/Pcg_213_2'
import { actifEchange } from '@kledg/law/Pcg_213_3'
import * as Cgi39a from '@kledg/law/Cgi_39_a'
import * as Cgian222 from '@kledg/law/Cgian2_22'
import { biensConcernes } from '@kledg/law/Loi_2008_1443_29'
import { date, decimal, decimalOf, money, textInForce, UNIT } from '@kledg/law/valeurs'
import { pcgCitation } from '@/lib/accounting/pcg-labels'
import { isIsoDate, todayUtc, toIsoDateUtc } from '@/lib/utils/date'

/** A coefficient of the declining method in French (1,25), or a dash when the text gives none. */
const fr = (coefficient: number | null) => (coefficient === null ? '-' : coefficient.toLocaleString('fr-FR', { minimumFractionDigits: 2 }))

const ENTRY_BASIS_LABELS: Record<string, string> = {
  CoutAcquisition: 'au coût d’acquisition',
  CoutProduction: 'au coût de production',
  ValeurVenale: 'à la valeur vénale',
  ValeursDuTraiteDApport: 'aux valeurs du traité d’apport',
  ValeurComptableDeLActifCede: 'à la valeur comptable du bien remis',
}

type AcquisitionMode = 'purchase' | 'production' | 'gift' | 'exchange' | 'contribution'
const ENTRY_MODES = {
  purchase: ModeEntree.AcquisTitreOnereux,
  production: ModeEntree.ProduitParLEntite,
  gift: ModeEntree.AcquisTitreGratuit,
  exchange: ModeEntree.AcquisParVoieDEchange,
} as const

/** The basis of an exchange in its general case (art. 213-3): commercial substance and a market value measured reliably. */
const exchangeBasis = () => actifEchange({ substanceCommercialeIn: true, valeurVenaleFiableIn: true, valeurVenaleIn: money(0), valeurComptableDeLActifCedeIn: money(0) }).base.tag

/**
 * "Évaluée au coût d'acquisition (PCG, art. 213-1)." from Pcg_213_1.valeurEntree, Pcg_213_2.apportEnNature and Pcg_213_3.actifEchange of @kledg/law.
 * LAW-IN-KLEDG: which article values the mode of entry (PCG art. 213-1 for a purchase, a production, a gift; art. 213-2 for a contribution, art. 213-3 for an exchange or isolated assets contributed).
 */
function entryValueHint(mode: AcquisitionMode, feminine: boolean): string {
  const valued = (): { basis: string; articles: string[] } => {
    if (mode === 'contribution') {
      const r = apportEnNature({ actifsIsolesIn: false })
      return r.evaluation.tag === 'ValeursDuTraiteDApport' ? { basis: r.evaluation.tag, articles: ['213-2'] } : { basis: exchangeBasis(), articles: ['213-2', '213-3'] }
    }
    const base = valeurEntree({ modeIn: ENTRY_MODES[mode](UNIT), constammentRenouveleeIn: false })
    return mode === 'exchange' && base.applicable ? { basis: exchangeBasis(), articles: ['213-1', '213-3'] } : { basis: base.base.tag, articles: ['213-1'] }
  }
  const rule = valued()
  const articles = rule.articles.map((article) => pcgCitation(article, 16).label).join(', ')
  let hint = `${feminine ? 'Évaluée' : 'Évalué'} ${ENTRY_BASIS_LABELS[rule.basis] ?? rule.basis}`
  if (mode === 'contribution' && apportEnNature({ actifsIsolesIn: true }).evaluation.tag !== apportEnNature({ actifsIsolesIn: false }).evaluation.tag) {
    hint += '\u00a0; un actif isolé apporté est évalué comme un échange'
  }
  return `${hint} (${articles}).`
}

/** Entry modes of an asset (PCG art. 213-1 to 213-3 through `entryValueHint`; values of lib/fixed-assets/inputs.ts, compared in the tests). */
export const ACQUISITION_TYPE_OPTIONS = [
  { value: 'purchase', label: 'Acquisition à titre onéreux', hint: entryValueHint('purchase', true) },
  { value: 'production', label: 'Production par la société', hint: entryValueHint('production', true) },
  { value: 'contribution', label: 'Apport en nature', hint: entryValueHint('contribution', false) },
  { value: 'exchange', label: 'Échange', hint: entryValueHint('exchange', false) },
  { value: 'gift', label: 'Acquisition à titre gratuit', hint: entryValueHint('gift', true) },
] as const

type AcquisitionTypeValue = (typeof ACQUISITION_TYPE_OPTIONS)[number]['value']

/** A stored entry mode as a form value; a purchase when absent or unknown. */
function acquisitionTypeValue(value: string | null | undefined): AcquisitionTypeValue {
  return ACQUISITION_TYPE_OPTIONS.find((option) => option.value === value)?.value ?? 'purchase'
}

const fixedAssetSchema = z.object({
  label: z.string().min(1, 'Le libellé est requis'),
  comment: z.string().optional().nullable(),
  acquisitionDate: z.string().min(1, 'La date d\'acquisition est requise'),
  acquisitionValue: z.number().min(0.01, 'La valeur d\'acquisition doit être supérieure à 0'),
  amortizableAmount: z.number().min(0).optional().nullable(),
  disposalDate: z.string().optional().nullable(),
  depreciationRate: z.number().min(0).max(100).optional().nullable(),
  depreciationDuration: z.number().min(1).optional().nullable(),
  depreciationMethod: z.enum(['linear', 'declining', 'none']),
  depreciationStartDate: z.string(),
  decliningCoefficient: z.number().min(0).optional().nullable(),
  assetAccountId: z.string().min(1, 'Le compte d\'immobilisation est requis'),
  depreciationAccountId: z.string(),
  expenseAccountId: z.string(),
  isFullyPaid: z.boolean(),
  // Amortissements comptabilisés avant le premier exercice suivi dans Kledg
  openingDepreciation: z.number().min(0, 'Montant invalide').optional().nullable(),
  openingDepreciationDate: z.string().optional().nullable(),
  // Bien déjà usagé à l'acquisition : pas d'amortissement dégressif (CGI, annexe II, art. 22)
  acquiredUsed: z.boolean().optional(),
  // TVA supportée à l'acquisition et coefficient de taxation de référence (CGI, annexe II, art. 207)
  initialVat: z.number().min(0, 'Montant invalide').optional().nullable(),
  vatTaxationPercent: z.number().int('Pourcentage entier').min(0, 'De 0 à 100').max(100, 'De 0 à 100').optional().nullable(),
  vatLiabilityPercent: z.number().int('Pourcentage entier').min(0, 'De 0 à 100').max(100, 'De 0 à 100').optional().nullable(),
  vatAdmissionPercent: z.number().int('Pourcentage entier').min(0, 'De 0 à 100').max(100, 'De 0 à 100').optional().nullable(),
  // Mode d'entrée dans le patrimoine (PCG, art. 213-1 à 213-3)
  acquisitionType: z.enum(['purchase', 'production', 'contribution', 'exchange', 'gift']).optional(),
  // Commune et zone d'un fonds commercial ou d'un droit au bail acheté (droits d'enregistrement, CGI, art. 719, 722 bis, 1584, 1595 bis)
  registrationFacts: z.object({ communeOver5000: z.boolean(), zone: z.enum(BUSINESS_ZONES).nullable(), fiveYearUndertaking: z.boolean(), deMinimisRespected: z.boolean() }).nullable().optional(),
  // Coûts d'emprunt (Art. 213-9)
  borrowingCostsMethod: z.enum(['capitalize', 'expense']).optional(),
  borrowingCostsDirectlyAttributable: z.number().min(0).optional(),
  borrowingCostsGeneral: z.number().min(0).optional(),
  borrowingCostsCapitalizationRate: z.number().min(0).max(100).optional().nullable(),
  borrowingCostsPeriodStart: z.string().optional().nullable(),
  borrowingCostsPeriodEnd: z.string().optional().nullable(),
  requiresLongPeriod: z.boolean().optional(),
}).superRefine((data, ctx) => {
  // Amortissement-related fields are only required when a depreciation
  // method is actually used. "none" = bien non amortissable.
  if (data.depreciationMethod === 'none') return

  const hasOpeningAmount = data.openingDepreciation != null && !Number.isNaN(data.openingDepreciation)
  if (hasOpeningAmount !== Boolean(data.openingDepreciationDate)) {
    ctx.addIssue({
      code: 'custom',
      path: [hasOpeningAmount ? 'openingDepreciationDate' : 'openingDepreciation'],
      message: 'Indiquez le montant et la date des amortissements déjà comptabilisés, ou aucun des deux',
    })
  }

  if (!data.depreciationStartDate) {
    ctx.addIssue({
      code: 'custom',
      path: ['depreciationStartDate'],
      message: "La date de début d'amortissement est requise",
    })
  }
  if (!data.depreciationAccountId) {
    ctx.addIssue({
      code: 'custom',
      path: ['depreciationAccountId'],
      message: "Le compte d'amortissement est requis",
    })
  }
  if (!data.expenseAccountId) {
    ctx.addIssue({
      code: 'custom',
      path: ['expenseAccountId'],
      message: 'Le compte de charge est requis',
    })
  }
})

export type FixedAssetFormData = z.infer<typeof fixedAssetSchema>

interface DepreciationScheduleItem {
  year: number
  month: number
  monthName: string
  amount: number
  cumulative: number
}

interface Account {
  id: string
  code: string
  label: string
}

interface FixedAssetFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  editingAsset: {
    id: string
    label: string
    comment?: string | null
    acquisitionDate: string
    acquisitionValue: number
    amortizableAmount?: number | null
    disposalDate?: string | null
    depreciationRate?: number | null
    depreciationDuration?: number | null
    depreciationMethod: string
    decliningCoefficient?: number | null
    depreciationStartDate: string
    assetAccountId: string
    depreciationAccountId: string
    expenseAccountId: string
    isFullyPaid: boolean
    openingDepreciation?: number | null
    openingDepreciationDate?: string | null
    acquiredUsed?: boolean
    initialVat?: number | null
    vatTaxationPercent?: number | null
    vatLiabilityPercent?: number | null
    vatAdmissionPercent?: number | null
    acquisitionType?: string | null
    registrationFacts?: BusinessRegistrationFacts | null
  } | null
  accounts: Account[]
  submitting: boolean
  error: string | null
  onSubmit: (data: FixedAssetFormData) => void
  onCancel: () => void
}

/**
 * The monthly plan of the books (buildDepreciationPlan of
 * lib/fixed-assets/depreciation-plan.ts, the same computation as the server:
 * PCG art. 214-12 prorata temporis in days for the linear method, the
 * declining rate of CGI art. 39 A, 1 for the declining one), so
 * the preview shows what will be booked.
 */
function bookPlan(input: {
  acquisitionValue: number | undefined
  amortizableAmount: number | null | undefined
  depreciationStartDate: string | undefined
  depreciationRate: number | null | undefined
  depreciationDuration: number | null | undefined
  depreciationMethod: string | undefined
  decliningCoefficient?: number | null
}): Array<{ year: number; month: number; amount: number }> {
  if (!input.depreciationMethod || input.depreciationMethod === 'none') return []
  if (!input.acquisitionValue || !input.depreciationStartDate || !isIsoDate(input.depreciationStartDate)) return []
  if (!input.depreciationRate && !input.depreciationDuration) return []
  const plan = buildDepreciationPlan({
    acquisitionValue: input.acquisitionValue,
    amortizableAmount: input.amortizableAmount ?? null,
    depreciationMethod: input.depreciationMethod,
    depreciationRate: input.depreciationRate ?? null,
    depreciationDuration: input.depreciationDuration ?? null,
    decliningCoefficient: input.decliningCoefficient ?? null,
    depreciationStartDate: new Date(`${input.depreciationStartDate}T00:00:00Z`),
  })
  return [...plan.byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, amount]) => ({ year: Number(key.slice(0, 4)), month: Number(key.slice(5, 7)) - 1, amount }))
}

/** Forecast of a linear plan, month by month, from the plan of the books. */
function calculateDepreciationSchedule(
  acquisitionValue: number | undefined,
  amortizableAmount: number | null | undefined,
  depreciationStartDate: string | undefined,
  depreciationRate: number | null | undefined,
  depreciationDuration: number | null | undefined,
  depreciationMethod: string | undefined
): DepreciationScheduleItem[] {
  if (depreciationMethod !== 'linear') return []
  let cumulativeCents = 0
  return bookPlan({ acquisitionValue, amortizableAmount, depreciationStartDate, depreciationRate, depreciationDuration, depreciationMethod }).map(({ year, month, amount }) => {
    cumulativeCents += Math.round(amount * 100)
    return {
      year,
      month,
      monthName: new Date(Date.UTC(year, month, 1)).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
      amount,
      cumulative: cumulativeCents / 100,
    }
  })
}

interface DecliningYearScheduleItem {
  year: number
  annualRate: number // taux de l'année (constant en dégressif, linéaire/restant après bascule)
  cumulativeRate: number // cumul / base initiale (%)
  base: number // valeur nette comptable en début d'année
  amount: number // amortissement de l'année
  cumulative: number
  mode: 'declining' | 'linear' // bascule en linéaire quand linéaire > dégressif
}

/**
 * Declining plan year by year (calendar years, as the plan of the books
 * without the company's fiscal years), from the monthly plan of the books:
 * the rate of the year is its allowance over the net book value at its
 * start; a year whose allowance is not the declining rate (of
 * art. 39 A, 1, or the coefficient typed) on that value is the switch
 * to linear.
 */
function calculateDecliningYearlySchedule(
  baseAmount: number | undefined,
  duration: number | null | undefined,
  coefficient: number | null | undefined,
  depreciationStartDate: string | undefined
): DecliningYearScheduleItem[] {
  if (!baseAmount || !duration || duration <= 0 || !depreciationStartDate) return []
  const months = bookPlan({
    acquisitionValue: baseAmount,
    amortizableAmount: null,
    depreciationStartDate,
    depreciationRate: null,
    depreciationDuration: duration,
    depreciationMethod: 'declining',
    decliningCoefficient: coefficient,
  })
  const coef = coefficient && coefficient > 0 ? Number(coefficient) : (legalDecliningCoefficient(Number(duration), depreciationStartDate) ?? 1)
  const decliningRate = coef / Number(duration)
  const byYear = new Map<number, { cents: number; months: number }>()
  for (const { year, amount } of months) {
    const entry = byYear.get(year) ?? { cents: 0, months: 0 }
    entry.cents += Math.round(amount * 100)
    entry.months += 1
    byYear.set(year, entry)
  }
  const totalCents = Math.round(baseAmount * 100)
  let bookCents = totalCents
  let cumulativeCents = 0
  let switched = false
  const schedule: DecliningYearScheduleItem[] = []
  for (const [year, { cents, months: count }] of [...byYear.entries()].sort(([a], [b]) => a - b)) {
    const declining = Math.round(bookCents * decliningRate * (count / 12))
    if (!switched && Math.abs(declining - cents) > 1) switched = true
    cumulativeCents += cents
    schedule.push({
      year,
      annualRate: bookCents > 0 ? (cents / bookCents) * 100 : 0,
      cumulativeRate: totalCents > 0 ? (cumulativeCents / totalCents) * 100 : 0,
      base: bookCents / 100,
      amount: cents / 100,
      cumulative: cumulativeCents / 100,
      mode: switched ? 'linear' : 'declining',
    })
    bookCents -= cents
  }
  return schedule
}

/** Durations grouped by the coefficient CGI art. 39 A, 1 gives them (Loi_2008_1443_29.biensConcernes, raised for the assets of that loi), and the shortest duration that has one. */
function decliningBands(asOf: string): { bands: Array<{ from: number; to: number | null; coefficient: number }>; minimum: number | null; source: string | null } {
  const bands: Array<{ from: number; to: number | null; coefficient: number }> = []
  let minimum: number | null = null
  let source: string | null = null
  if (!textInForce(Cgi39a, asOf)) return { bands, minimum, source }
  for (let years = 1; years <= 40; years++) {
    const rule = biensConcernes({ dateAppreciationIn: date(asOf), dateAcquisitionIn: date(asOf), dureeNormaleIn: decimal(years) })
    if (!rule.coefficientPrevu) continue
    const coefficient = decimalOf(rule.coefficient)
    // The raised coefficients: those of the loi, or of the version of art. 39 A of 2008-12-04
    const raised = rule.bienConcerne || textInForce(Cgi39a, asOf)?.version === 'Cgi39a2008_12_04'
    source ??= raised ? 'CGI, art. 39 A, 1, Loi n° 2008-1443 du 30 décembre 2008, art. 29, II' : 'CGI, art. 39 A, 1'
    minimum ??= years
    const last = bands[bands.length - 1]
    if (last && last.coefficient === coefficient) last.to = years
    else bands.push({ from: years, to: years, coefficient })
  }
  // The last band runs on past the durations probed
  if (bands.length > 0) bands[bands.length - 1].to = null
  return { bands, minimum, source }
}

/**
 * Fixed asset form dialog component
 */
export function FixedAssetFormDialog({
  open,
  onOpenChange,
  editingAsset,
  accounts,
  submitting,
  error,
  onSubmit,
  onCancel,
}: FixedAssetFormDialogProps) {
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<FixedAssetFormData>({
    resolver: zodResolver(fixedAssetSchema),
    defaultValues: {
      label: '',
      comment: '',
      acquisitionDate: '',
      acquisitionValue: 0,
      amortizableAmount: null,
      disposalDate: null,
      depreciationRate: null,
      depreciationDuration: null,
      depreciationMethod: 'linear',
      depreciationStartDate: '',
      decliningCoefficient: null,
      assetAccountId: '',
      depreciationAccountId: '',
      expenseAccountId: '',
      isFullyPaid: false,
      openingDepreciation: null,
      openingDepreciationDate: null,
      acquiredUsed: false,
      initialVat: null,
      vatTaxationPercent: null,
      vatLiabilityPercent: null,
      vatAdmissionPercent: null,
      acquisitionType: 'purchase',
      registrationFacts: null,
      borrowingCostsMethod: 'expense',
      borrowingCostsDirectlyAttributable: 0,
      borrowingCostsGeneral: 0,
      borrowingCostsCapitalizationRate: null,
      borrowingCostsPeriodStart: null,
      borrowingCostsPeriodEnd: null,
      requiresLongPeriod: false,
    },
  })

  // The coefficients of the declining method are those of the day of acquisition (CGI art. 39 A, 1)
  const coefficientDay = isIsoDate(watch('acquisitionDate')) ? watch('acquisitionDate') : toIsoDateUtc(todayUtc())

  useEffect(() => {
    if (open && editingAsset) {
      reset({
        label: editingAsset.label,
        comment: editingAsset.comment || '',
        acquisitionDate: editingAsset.acquisitionDate.split('T')[0],
        acquisitionValue: Number(editingAsset.acquisitionValue),
        amortizableAmount: editingAsset.amortizableAmount ? Number(editingAsset.amortizableAmount) : null,
        disposalDate: editingAsset.disposalDate ? editingAsset.disposalDate.split('T')[0] : null,
        depreciationRate: editingAsset.depreciationRate ? Number(editingAsset.depreciationRate) : null,
        depreciationDuration: editingAsset.depreciationDuration ? Number(editingAsset.depreciationDuration) : null,
        depreciationMethod: (editingAsset.depreciationMethod || 'linear') as 'linear' | 'declining',
        decliningCoefficient: editingAsset.decliningCoefficient ? Number(editingAsset.decliningCoefficient) : null,
        depreciationStartDate: editingAsset.depreciationStartDate.split('T')[0],
        assetAccountId: editingAsset.assetAccountId,
        depreciationAccountId: editingAsset.depreciationAccountId,
        expenseAccountId: editingAsset.expenseAccountId,
        isFullyPaid: editingAsset.isFullyPaid || false,
        openingDepreciation: editingAsset.openingDepreciation ?? null,
        openingDepreciationDate: editingAsset.openingDepreciationDate ? editingAsset.openingDepreciationDate.split('T')[0] : null,
        acquiredUsed: editingAsset.acquiredUsed ?? false,
        initialVat: editingAsset.initialVat ?? null,
        vatTaxationPercent: editingAsset.vatTaxationPercent ?? null,
        vatLiabilityPercent: editingAsset.vatLiabilityPercent ?? null,
        vatAdmissionPercent: editingAsset.vatAdmissionPercent ?? null,
        acquisitionType: acquisitionTypeValue(editingAsset.acquisitionType),
        registrationFacts: editingAsset.registrationFacts ?? null,
      })
    } else if (open && !editingAsset) {
      reset({
        label: '',
        comment: '',
        acquisitionDate: '',
        acquisitionValue: 0,
        amortizableAmount: null,
        disposalDate: null,
        depreciationRate: null,
        depreciationDuration: null,
        depreciationMethod: 'linear',
        depreciationStartDate: '',
        decliningCoefficient: null,
        assetAccountId: '',
        depreciationAccountId: '',
        expenseAccountId: '',
        isFullyPaid: false,
        openingDepreciation: null,
        openingDepreciationDate: null,
        acquiredUsed: false,
        initialVat: null,
        vatTaxationPercent: null,
        vatLiabilityPercent: null,
        vatAdmissionPercent: null,
        acquisitionType: 'purchase',
        registrationFacts: null,
      })
    }
  }, [open, editingAsset, reset])

  const depreciationSchedule = calculateDepreciationSchedule(
    watch('acquisitionValue'),
    watch('amortizableAmount'),
    watch('depreciationStartDate'),
    watch('depreciationRate'),
    watch('depreciationDuration'),
    watch('depreciationMethod')
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex flex-col !max-w-[90vw] !w-[90vw] sm:!max-w-[90vw]">
        <DialogHeader>
          <DialogTitle>
            {editingAsset ? 'Modifier l\'immobilisation' : 'Ajouter une immobilisation'}
          </DialogTitle>
          <DialogDescription>
            {editingAsset
              ? 'Modifiez les informations de l\'immobilisation'
              : 'Créez une nouvelle immobilisation'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col flex-1 min-h-0">
          <div className="space-y-4 py-4 flex-1 overflow-y-auto pr-2">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-2">
              <Label htmlFor="label">Nom de cette immobilisation *</Label>
              <Input
                id="label"
                {...register('label')}
                placeholder="Ex&nbsp;: Mac Studio"
              />
              {errors.label && (
                <p className="text-sm text-destructive">{errors.label.message}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="comment">Commentaire</Label>
              <Textarea
                id="comment"
                {...register('comment')}
                placeholder="Commentaire optionnel"
                rows={3}
              />
            </div>
            <div className="border-t pt-4"></div>
            <div className="space-y-2">
              <Label htmlFor="depreciationMethod">Type d'amortissement *</Label>
              <Select
                value={watch('depreciationMethod')}
                onValueChange={(value) => setValue('depreciationMethod', value as 'linear' | 'declining' | 'none')}
              >
                <SelectTrigger id="depreciationMethod">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="linear">Linéaire</SelectItem>
                  <SelectItem value="declining">Dégressif</SelectItem>
                  <SelectItem value="none">Non amortissable</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="acquisitionDate">Date d'acquisition *</Label>
                <DatePicker
                  id="acquisitionDate"
                  date={watch('acquisitionDate') ? new Date(watch('acquisitionDate') + 'T00:00:00') : undefined}
                  onDateChange={(date) => {
                    if (date) {
                      const year = date.getFullYear()
                      const month = String(date.getMonth() + 1).padStart(2, '0')
                      const day = String(date.getDate()).padStart(2, '0')
                      setValue('acquisitionDate', `${year}-${month}-${day}`)
                    } else {
                      setValue('acquisitionDate', '')
                    }
                  }}
                  placeholder="Date d'acquisition"
                />
                {errors.acquisitionDate && (
                  <p className="text-sm text-destructive">{errors.acquisitionDate.message}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="acquisitionValue">Montant d'achat (Hors Taxes) *</Label>
                <div className="relative">
                  <Input
                    id="acquisitionValue"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    {...register('acquisitionValue', { valueAsNumber: true })}
                    placeholder="0.00"
                    className="pr-8"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">€</span>
                </div>
                {errors.acquisitionValue && (
                  <p className="text-sm text-destructive">{errors.acquisitionValue.message}</p>
                )}
              </div>
              {watch('depreciationMethod') !== 'none' && (
                <div className="space-y-2">
                  <Label htmlFor="amortizableAmount">Montant amortissable</Label>
                  <div className="relative">
                    <Input
                      id="amortizableAmount"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      {...register('amortizableAmount', { valueAsNumber: true })}
                      placeholder="0.00"
                      className="pr-8"
                      aria-describedby="amortizableAmount-hint"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">€</span>
                  </div>
                  <p id="amortizableAmount-hint" className="text-muted-foreground text-xs">
                    Valeur brute moins la valeur résiduelle, si celle-ci est significative et mesurable (PCG, art. 214-4). Laissez vide pour amortir toute la valeur d&apos;acquisition.
                  </p>
                </div>
              )}
            </div>
            {watch('depreciationMethod') !== 'none' && (
              <div className="space-y-2">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="openingDepreciation">Amortissements déjà comptabilisés</Label>
                    <div className="relative">
                      <Input
                        id="openingDepreciation"
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        {...register('openingDepreciation', { setValueAs: (v) => (v === '' || v === null ? null : Number(v)) })}
                        placeholder="0.00"
                        className="pr-8"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">€</span>
                    </div>
                    {errors.openingDepreciation && <p className="text-sm text-destructive">{errors.openingDepreciation.message}</p>}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="openingDepreciationDate">Arrêtés au</Label>
                    <DatePicker
                      id="openingDepreciationDate"
                      date={watch('openingDepreciationDate') ? new Date(watch('openingDepreciationDate') + 'T00:00:00') : undefined}
                      onDateChange={(date) => {
                        if (date) {
                          const year = date.getFullYear()
                          const month = String(date.getMonth() + 1).padStart(2, '0')
                          const day = String(date.getDate()).padStart(2, '0')
                          setValue('openingDepreciationDate', `${year}-${month}-${day}`, { shouldDirty: true })
                        } else {
                          setValue('openingDepreciationDate', null, { shouldDirty: true })
                        }
                      }}
                      placeholder="jj/mm/aaaa"
                    />
                    {errors.openingDepreciationDate && <p className="text-sm text-destructive">{errors.openingDepreciationDate.message}</p>}
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Pour un bien acquis avant le premier exercice suivi dans Kledg&nbsp;: le cumul des amortissements des exercices précédents, au premier jour de ce premier exercice. Kledg répartit le reste sur la durée restante.
                </p>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="disposalDate">Date de cession</Label>
                <div className="flex items-center gap-2">
                  <div className="flex-1">
                    <DatePicker
                      id="disposalDate"
                      date={watch('disposalDate') ? new Date(watch('disposalDate') + 'T00:00:00') : undefined}
                      onDateChange={(date) => {
                        if (date) {
                          const year = date.getFullYear()
                          const month = String(date.getMonth() + 1).padStart(2, '0')
                          const day = String(date.getDate()).padStart(2, '0')
                          setValue('disposalDate', `${year}-${month}-${day}`)
                        } else {
                          setValue('disposalDate', null)
                        }
                      }}
                      placeholder="jj/mm/aaaa"
                    />
                  </div>
                  {watch('disposalDate') && (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={() => setValue('disposalDate', null, { shouldDirty: true })}
                      title="Supprimer la date de cession"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>
              <div className="space-y-2 flex items-end">
                <div className="flex items-center space-x-2">
                  <Switch
                    id="isFullyPaid"
                    checked={watch('isFullyPaid')}
                    onCheckedChange={(checked) => setValue('isFullyPaid', checked)}
                  />
                  <Label htmlFor="isFullyPaid" className="cursor-pointer">
                    Cette immobilisation est entièrement payée
                  </Label>
                </div>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="acquisitionType">Mode d&apos;entrée</Label>
              <Select value={watch('acquisitionType') ?? 'purchase'} onValueChange={(value) => setValue('acquisitionType', acquisitionTypeValue(value), { shouldDirty: true })}>
                <SelectTrigger id="acquisitionType" aria-describedby="acquisitionType-hint">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ACQUISITION_TYPE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p id="acquisitionType-hint" className="text-muted-foreground text-xs">
                {ACQUISITION_TYPE_OPTIONS.find((option) => option.value === (watch('acquisitionType') ?? 'purchase'))?.hint}
              </p>
            </div>
            {(watch('acquisitionType') ?? 'purchase') === 'purchase' && isBusinessAccount(accounts.find((a) => a.id === watch('assetAccountId'))?.code ?? '') ? (
              <BusinessRegistrationFields value={watch('registrationFacts') ?? null} onChange={(v) => setValue('registrationFacts', v, { shouldDirty: true })} />
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="initialVat">TVA supportée à l&apos;acquisition</Label>
                <div className="relative">
                  <Input
                    id="initialVat"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    {...register('initialVat', { setValueAs: (v) => (v === '' || v === null || v === undefined ? null : Number(v)) })}
                    placeholder="0.00"
                    className="pr-8"
                    aria-describedby="initialVat-hint"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none">€</span>
                </div>
                {errors.initialVat && <p className="text-sm text-destructive">{errors.initialVat.message}</p>}
                <p id="initialVat-hint" className="text-muted-foreground text-xs">
                  Facultatif. Sert au calcul des régularisations de TVA (par cinquièmes ou vingtièmes, et à la sortie du bien&nbsp;: CGI, annexe II, art. 207).
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="vatTaxationPercent">Coefficient de taxation de référence (%)</Label>
                <Input
                  id="vatTaxationPercent"
                  type="number"
                  inputMode="numeric"
                  step="1"
                  min="0"
                  max="100"
                  {...register('vatTaxationPercent', { setValueAs: (v) => (v === '' || v === null || v === undefined ? null : Number(v)) })}
                  placeholder="100"
                  aria-describedby="vatTaxationPercent-hint"
                />
                {errors.vatTaxationPercent && <p className="text-sm text-destructive">{errors.vatTaxationPercent.message}</p>}
                <p id="vatTaxationPercent-hint" className="text-muted-foreground text-xs">
                  Coefficient définitif de l&apos;année d&apos;acquisition. Laissez vide si la TVA a été déduite en totalité.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="vatLiabilityPercent">Coefficient d&apos;assujettissement de référence (%)</Label>
                <Input
                  id="vatLiabilityPercent"
                  type="number"
                  inputMode="numeric"
                  step="1"
                  min="0"
                  max="100"
                  {...register('vatLiabilityPercent', { setValueAs: (v) => (v === '' || v === null || v === undefined ? null : Number(v)) })}
                  placeholder="100"
                  aria-describedby="vatLiabilityPercent-hint"
                />
                {errors.vatLiabilityPercent && <p className="text-sm text-destructive">{errors.vatLiabilityPercent.message}</p>}
                <p id="vatLiabilityPercent-hint" className="text-muted-foreground text-xs">
                  Part d&apos;utilisation du bien pour des opérations imposables (CGI, annexe II, art. 206, II). Laissez vide pour 100&nbsp;%.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="vatAdmissionPercent">Coefficient d&apos;admission de référence (%)</Label>
                <Input
                  id="vatAdmissionPercent"
                  type="number"
                  inputMode="numeric"
                  step="1"
                  min="0"
                  max="100"
                  {...register('vatAdmissionPercent', { setValueAs: (v) => (v === '' || v === null || v === undefined ? null : Number(v)) })}
                  placeholder="100"
                  aria-describedby="vatAdmissionPercent-hint"
                />
                {errors.vatAdmissionPercent && <p className="text-sm text-destructive">{errors.vatAdmissionPercent.message}</p>}
                <p id="vatAdmissionPercent-hint" className="text-muted-foreground text-xs">
                  Part de la TVA que la réglementation laisse déduire (CGI, annexe II, art. 206, IV)&nbsp;: 0 pour un bien exclu du droit à déduction. Laissez vide pour 100&nbsp;%.
                </p>
              </div>
            </div>
            {watch('depreciationMethod') !== 'none' && (
            <>
            <div className="space-y-2">
              <Label htmlFor="depreciationStartDate">Date de début d'amortissement *</Label>
              <DatePicker
                id="depreciationStartDate"
                date={watch('depreciationStartDate') ? new Date(watch('depreciationStartDate') + 'T00:00:00') : undefined}
                onDateChange={(date) => {
                  if (date) {
                    const year = date.getFullYear()
                    const month = String(date.getMonth() + 1).padStart(2, '0')
                    const day = String(date.getDate()).padStart(2, '0')
                    setValue('depreciationStartDate', `${year}-${month}-${day}`)
                  } else {
                    setValue('depreciationStartDate', '')
                  }
                }}
                placeholder="Date de début d'amortissement"
              />
              {errors.depreciationStartDate && (
                <p className="text-sm text-destructive">{errors.depreciationStartDate.message}</p>
              )}
            </div>
            {watch('depreciationMethod') === 'declining' && (
              <div className="space-y-2">
                <Label htmlFor="decliningCoefficient">Coefficient dégressif</Label>
                <Input
                  id="decliningCoefficient"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  {...register('decliningCoefficient', { valueAsNumber: true })}
                  placeholder={String(legalDecliningCoefficient(Number(watch('depreciationDuration')) || 0, coefficientDay) ?? '').replace('.', ',')}
                  aria-describedby="decliningCoefficient-hint"
                />
                <p id="decliningCoefficient-hint" className="text-muted-foreground text-xs">
                  {(() => {
                    const { bands, minimum, source } = decliningBands(coefficientDay)
                    if (bands.length === 0) return "Kledg ne connaît pas les coefficients de l'amortissement dégressif à cette date (CGI, art. 39 A, 1)."
                    const parts = bands.map((band) =>
                      band.to === null ? `${fr(band.coefficient)} au-delà` : band.to === band.from ? `${fr(band.coefficient)} pour ${band.from} ans` : `${fr(band.coefficient)} de ${band.from} à ${band.to} ans`,
                    )
                    return `Laissez vide pour le coefficient légal de la durée\u00a0: ${parts.join(', ')} (${source}). Durée de ${minimum} ans au moins.`
                  })()}
                </p>
                <div className="flex items-center space-x-2">
                  <Switch
                    id="acquiredUsed"
                    checked={watch('acquiredUsed') ?? false}
                    onCheckedChange={(checked) => setValue('acquiredUsed', checked)}
                    aria-describedby="acquiredUsed-hint"
                  />
                  <Label htmlFor="acquiredUsed" className="cursor-pointer">
                    Bien déjà usagé à son acquisition (occasion)
                  </Label>
                </div>
                <p id="acquiredUsed-hint" className="text-muted-foreground text-xs">
                  {(() => {
                    if (!textInForce(Cgian222, coefficientDay)) return "Kledg ne connaît pas la règle des biens admis au dégressif à cette date (CGI, annexe II, art. 22)."
                    const rule = Cgian222.amortissementDegressifOuvert({ dateAppreciationIn: date(coefficientDay), categorieEnumereeIn: true, bienUsageALAcquisitionIn: true, dureeNormaleIn: decimal(Math.max(1, Number(watch('depreciationDuration')) || 1)) })
                    const source = 'CGI, annexe II, art. 22'
                    return rule.excluBienUsage
                      ? `Le dégressif est réservé aux biens d'équipement neufs de la liste de l'article (${source})\u00a0: un bien d'occasion s'amortit en linéaire.`
                      : `Un bien d'occasion reste admis au dégressif à cette date (${source}).`
                  })()}
                </p>
              </div>
            )}
            {watch('depreciationMethod') === 'linear' ? (
              <div className="space-y-2">
                <Label htmlFor="depreciationDuration">Nombre d'années d'amortissement *</Label>
                <Input
                  id="depreciationDuration"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  step="1"
                  {...register('depreciationDuration', { 
                    valueAsNumber: true,
                    onChange: (e) => {
                      const duration = parseFloat(e.target.value)
                      if (duration && duration > 0 && !isNaN(duration)) {
                        const rate = (100 / duration).toFixed(2)
                        setValue('depreciationRate', parseFloat(rate))
                      } else {
                        setValue('depreciationRate', null)
                      }
                    }
                  })}
                  placeholder="3"
                />
                {(() => {
                  const duration = watch('depreciationDuration')
                  const durationNum = Number(duration)
                  if (duration && durationNum > 0 && !isNaN(durationNum) && isFinite(durationNum)) {
                    const calculatedRate = (100 / durationNum).toFixed(2)
                    if (!isNaN(parseFloat(calculatedRate)) && isFinite(parseFloat(calculatedRate))) {
                      return (
                        <p className="text-xs text-muted-foreground">
                          Taux calculé automatiquement&nbsp;: {calculatedRate}% par an
                        </p>
                      )
                    }
                  }
                  return null
                })()}
                {errors.depreciationDuration && (
                  <p className="text-sm text-destructive">{errors.depreciationDuration.message}</p>
                )}
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="depreciationRate">Taux d'amortissement annuel (%)</Label>
                  <Input
                    id="depreciationRate"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    max="100"
                    {...register('depreciationRate', { valueAsNumber: true })}
                    placeholder="20"
                  />
                  {errors.depreciationRate && (
                    <p className="text-sm text-destructive">{errors.depreciationRate.message}</p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="depreciationDuration">Nombre d'années d'amortissement</Label>
                  <Input
                    id="depreciationDuration"
                    type="number"
                    inputMode="numeric"
                    min="1"
                    step="1"
                    {...register('depreciationDuration', { valueAsNumber: true })}
                    placeholder="3"
                  />
                  {errors.depreciationDuration && (
                    <p className="text-sm text-destructive">{errors.depreciationDuration.message}</p>
                  )}
                </div>
              </div>
            )}
            </>
            )}

            {/* Déclinaison annuelle des taux, uniquement pour l'amortissement dégressif */}
            {watch('depreciationMethod') === 'declining' &&
              (() => {
                const yearly = calculateDecliningYearlySchedule(
                  Number(watch('amortizableAmount') || watch('acquisitionValue') || 0),
                  watch('depreciationDuration'),
                  watch('decliningCoefficient'),
                  watch('depreciationStartDate') || undefined
                )
                if (yearly.length === 0) return null
                return (
                  <div className="border-t pt-4 space-y-4">
                    <div>
                      <h3 className="text-lg font-semibold mb-2">Taux annuels dégressifs</h3>
                      <p className="text-sm text-muted-foreground mb-4">
                        Taux appliqué année par année à la valeur nette comptable, avec bascule
                        automatique en linéaire lorsque le taux linéaire sur la valeur résiduelle
                        devient supérieur.
                      </p>
                    </div>
                    <div className="border rounded-lg overflow-hidden">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Année</TableHead>
                            <TableHead className="text-right">Valeur nette début</TableHead>
                            <TableHead className="text-right">Taux annuel</TableHead>
                            <TableHead className="text-right">Taux cumulé</TableHead>
                            <TableHead>Mode</TableHead>
                            <TableHead className="text-right">Amortissement</TableHead>
                            <TableHead className="text-right">Cumul</TableHead>
                            <TableHead className="text-right">VNC fin</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {yearly.map((row) => {
                            const baseTotal =
                              Number(watch('amortizableAmount') || watch('acquisitionValue') || 0)
                            const vncEnd = Math.max(0, baseTotal - row.cumulative)
                            return (
                              <TableRow key={row.year}>
                                <TableCell className="font-medium">{row.year}</TableCell>
                                <TableCell className="text-right font-mono">
                                  {formatAmount(row.base)}
                                </TableCell>
                                <TableCell className="text-right font-mono">
                                  {formatPercent(row.annualRate)}
                                </TableCell>
                                <TableCell className="text-right font-mono">
                                  {formatPercent(row.cumulativeRate)}
                                </TableCell>
                                <TableCell>
                                  <span
                                    className={
                                      row.mode === 'linear'
                                        ? 'text-xs text-muted-foreground'
                                        : 'text-xs'
                                    }
                                  >
                                    {row.mode === 'declining' ? 'Dégressif' : 'Linéaire (bascule)'}
                                  </span>
                                </TableCell>
                                <TableCell className="text-right font-mono">
                                  {formatAmount(row.amount)}
                                </TableCell>
                                <TableCell className="text-right font-mono">
                                  {formatAmount(row.cumulative)}
                                </TableCell>
                                <TableCell className="text-right font-mono">
                                  {formatAmount(vncEnd)}
                                </TableCell>
                              </TableRow>
                            )
                          })}
                          <TableRow className="font-semibold bg-muted/50">
                            <TableCell colSpan={5}>Total</TableCell>
                            <TableCell className="text-right font-mono">
                              {formatAmount(
                                yearly.reduce((s, r) => s + r.amount, 0)
                              )}
                            </TableCell>
                            <TableCell className="text-right font-mono">
                              {formatAmount(yearly[yearly.length - 1].cumulative)}
                            </TableCell>
                            <TableCell className="text-right font-mono">
                              {formatAmount(0)}
                            </TableCell>
                          </TableRow>
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                )
              })()}

            {/* Récapitulatif annuel (linéaire), agrégé depuis le schedule mensuel */}
            {watch('depreciationMethod') === 'linear' && depreciationSchedule.length > 0 &&
              (() => {
                const base = Number(watch('amortizableAmount') || watch('acquisitionValue') || 0)
                const byYear = new Map<number, { amount: number; cumulative: number }>()
                for (const item of depreciationSchedule) {
                  const entry = byYear.get(item.year) ?? { amount: 0, cumulative: 0 }
                  entry.amount += item.amount
                  entry.cumulative = item.cumulative
                  byYear.set(item.year, entry)
                }
                const rows = Array.from(byYear.entries())
                  .sort(([a], [b]) => a - b)
                  .map(([year, v]) => ({
                    year,
                    amount: v.amount,
                    cumulative: v.cumulative,
                    annualRate: base > 0 ? (v.amount / base) * 100 : 0,
                    cumulativeRate: base > 0 ? (v.cumulative / base) * 100 : 0,
                  }))
                return (
                  <div className="border-t pt-4 space-y-4">
                    <div>
                      <h3 className="text-lg font-semibold mb-2">Récapitulatif annuel</h3>
                      <p className="text-sm text-muted-foreground mb-4">
                        Amortissement annuel sur {rows.length} exercice{rows.length > 1 ? 's' : ''}
                        {' '}(base {formatAmount(base)}).
                      </p>
                    </div>
                    <div className="border rounded-lg overflow-hidden">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Année</TableHead>
                            <TableHead className="text-right">Taux annuel</TableHead>
                            <TableHead className="text-right">Taux cumulé</TableHead>
                            <TableHead className="text-right">Amortissement</TableHead>
                            <TableHead className="text-right">Cumul</TableHead>
                            <TableHead className="text-right">VNC fin</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {rows.map((row) => {
                            const vncEnd = Math.max(0, base - row.cumulative)
                            return (
                              <TableRow key={row.year}>
                                <TableCell className="font-medium">{row.year}</TableCell>
                                <TableCell className="text-right font-mono">
                                  {formatPercent(row.annualRate)}
                                </TableCell>
                                <TableCell className="text-right font-mono">
                                  {formatPercent(row.cumulativeRate)}
                                </TableCell>
                                <TableCell className="text-right font-mono">
                                  {formatAmount(row.amount)}
                                </TableCell>
                                <TableCell className="text-right font-mono">
                                  {formatAmount(row.cumulative)}
                                </TableCell>
                                <TableCell className="text-right font-mono">
                                  {formatAmount(vncEnd)}
                                </TableCell>
                              </TableRow>
                            )
                          })}
                          <TableRow className="font-semibold bg-muted/50">
                            <TableCell colSpan={3}>Total</TableCell>
                            <TableCell className="text-right font-mono">
                              {formatAmount(rows.reduce((s, r) => s + r.amount, 0))}
                            </TableCell>
                            <TableCell className="text-right font-mono">
                              {rows.length > 0
                                ? formatAmount(rows[rows.length - 1].cumulative)
                                : formatAmount(0)}
                            </TableCell>
                            <TableCell className="text-right font-mono">
                              {formatAmount(0)}
                            </TableCell>
                          </TableRow>
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                )
              })()}

            {/* Depreciation schedule preview */}
            {depreciationSchedule.length > 0 && (
              <div className="border-t pt-4 space-y-4">
                <div>
                  <h3 className="text-lg font-semibold mb-2">Tableau prévisionnel mensuel</h3>
                  <p className="text-sm text-muted-foreground mb-4">
                    Amortissements répartis sur l'année {depreciationSchedule[0].year}
                    {depreciationSchedule[depreciationSchedule.length - 1].year !== depreciationSchedule[0].year &&
                      ` à ${depreciationSchedule[depreciationSchedule.length - 1].year}`
                    }
                  </p>
                </div>
                <div className="border rounded-lg overflow-hidden">
                  <div className="max-h-96 overflow-y-auto">
                    <Table>
                      <TableHeader className="sticky top-0 bg-background z-10">
                        <TableRow>
                          <TableHead className="bg-background">Période</TableHead>
                          <TableHead className="text-right bg-background">Amortissement mensuel</TableHead>
                          <TableHead className="text-right bg-background">Cumul des amortissements</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {depreciationSchedule.map((item, index) => {
                          // Group by year for better readability
                          const isNewYear = index === 0 || depreciationSchedule[index - 1].year !== item.year
                          return (
                            <React.Fragment key={`${item.year}-${item.month}-${index}`}>
                              {isNewYear && (
                                <TableRow className="bg-muted/30">
                                  <TableCell colSpan={3} className="font-semibold text-center">
                                    Année {item.year}
                                  </TableCell>
                                </TableRow>
                              )}
                              <TableRow>
                                <TableCell className="font-medium">
                                  {item.monthName}
                                </TableCell>
                                <TableCell className="text-right">
                                  {formatAmount(item.amount)}
                                </TableCell>
                                <TableCell className="text-right">
                                  {formatAmount(item.cumulative)}
                                </TableCell>
                              </TableRow>
                            </React.Fragment>
                          )
                        })}
                        {depreciationSchedule.length > 0 && (
                          <TableRow className="font-semibold bg-muted/50">
                            <TableCell>Total prévisionnel</TableCell>
                            <TableCell className="text-right">
                              {formatAmount(
                                depreciationSchedule.reduce((sum, item) => sum + item.amount, 0)
                              )}
                            </TableCell>
                            <TableCell className="text-right">
                              {formatAmount(
                                depreciationSchedule[depreciationSchedule.length - 1]?.cumulative || 0
                              )}
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              </div>
            )}
            <div className="border-t pt-4 space-y-4">
              <h3 className="text-lg font-semibold">Comptes comptables</h3>
              <div
                className={
                  watch('depreciationMethod') === 'none'
                    ? 'grid grid-cols-1 gap-4'
                    : 'grid grid-cols-1 md:grid-cols-3 gap-4'
                }
              >
                <div className="space-y-2">
                  <Label htmlFor="assetAccountId">Compte d'actif *</Label>
                  <AccountCombobox
                    id="assetAccountId"
                    accounts={accounts}
                    value={watch('assetAccountId') || 'none'}
                    onValueChange={(value) => setValue('assetAccountId', value === 'none' ? '' : value)}
                    placeholder="Sélectionner un compte"
                    className="w-full"
                    codePrefix="2"
                  />
                  {errors.assetAccountId && (
                    <p className="text-sm text-destructive">{errors.assetAccountId.message}</p>
                  )}
                </div>
                {watch('depreciationMethod') !== 'none' && (
                <>
                <div className="space-y-2">
                  <Label htmlFor="depreciationAccountId">Compte d'amortissement *</Label>
                  <AccountCombobox
                    id="depreciationAccountId"
                    accounts={accounts}
                    value={watch('depreciationAccountId') || 'none'}
                    onValueChange={(value) => setValue('depreciationAccountId', value === 'none' ? '' : value)}
                    placeholder="Sélectionner un compte"
                    className="w-full"
                    codePrefix="28"
                  />
                  {errors.depreciationAccountId && (
                    <p className="text-sm text-destructive">{errors.depreciationAccountId.message}</p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="expenseAccountId">Compte de charge *</Label>
                  <AccountCombobox
                    id="expenseAccountId"
                    accounts={accounts}
                    value={watch('expenseAccountId') || 'none'}
                    onValueChange={(value) => setValue('expenseAccountId', value === 'none' ? '' : value)}
                    placeholder="Sélectionner un compte"
                    className="w-full"
                    codePrefix="68"
                  />
                  {errors.expenseAccountId && (
                    <p className="text-sm text-destructive">{errors.expenseAccountId.message}</p>
                  )}
                </div>
                </>
                )}
              </div>
            </div>

            {/* Section Coûts d'emprunt (Art. 213-9) */}
            <div className="space-y-4 border-t pt-4">
              <div className="space-y-2">
                <h3 className="text-sm font-semibold">Coûts d'emprunt (Art. 213-9)</h3>
                <p className="text-xs text-muted-foreground">
                  Les coûts d'emprunt pour financer l'acquisition ou la production d'un actif
                  éligible peuvent être inclus dans le coût de l'actif.
                </p>
              </div>
              
              <div className="space-y-2 flex items-center">
                <Switch
                  id="requiresLongPeriod"
                  checked={watch('requiresLongPeriod') || false}
                  onCheckedChange={(checked) => setValue('requiresLongPeriod', checked)}
                />
                <Label htmlFor="requiresLongPeriod" className="cursor-pointer">
                  Actif nécessitant une longue période de préparation/construction
                </Label>
              </div>
              
              {watch('requiresLongPeriod') && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="borrowingCostsMethod">Méthode de traitement</Label>
                    <Select
                      value={watch('borrowingCostsMethod') || 'expense'}
                      onValueChange={(value) => setValue('borrowingCostsMethod', value as 'capitalize' | 'expense')}
                    >
                      <SelectTrigger id="borrowingCostsMethod">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="expense">Comptabiliser en charges</SelectItem>
                        <SelectItem value="capitalize">Capitaliser dans le coût de l'actif</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  
                  {watch('borrowingCostsMethod') === 'capitalize' && (
                    <>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="borrowingCostsDirectlyAttributable">Coûts directement attribuables (€)</Label>
                          <Input
                            id="borrowingCostsDirectlyAttributable"
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            {...register('borrowingCostsDirectlyAttributable', { valueAsNumber: true })}
                            placeholder="0.00"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="borrowingCostsGeneral">Coûts d'emprunt généraux (€)</Label>
                          <Input
                            id="borrowingCostsGeneral"
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            {...register('borrowingCostsGeneral', { valueAsNumber: true })}
                            placeholder="0.00"
                          />
                        </div>
                      </div>
                      
                      {watch('borrowingCostsGeneral') && Number(watch('borrowingCostsGeneral')) > 0 && (
                        <div className="space-y-2">
                          <Label htmlFor="borrowingCostsCapitalizationRate">Taux de capitalisation (%)</Label>
                          <Input
                            id="borrowingCostsCapitalizationRate"
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0"
                            max="100"
                            {...register('borrowingCostsCapitalizationRate', { valueAsNumber: true })}
                            placeholder="0.00"
                          />
                        </div>
                      )}
                      
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="borrowingCostsPeriodStart">Début période de production</Label>
                          <DatePicker
                            id="borrowingCostsPeriodStart"
                            date={watch('borrowingCostsPeriodStart') ? new Date(watch('borrowingCostsPeriodStart') + 'T00:00:00') : undefined}
                            onDateChange={(date) => {
                              if (date) {
                                const year = date.getFullYear()
                                const month = String(date.getMonth() + 1).padStart(2, '0')
                                const day = String(date.getDate()).padStart(2, '0')
                                setValue('borrowingCostsPeriodStart', `${year}-${month}-${day}`)
                              } else {
                                setValue('borrowingCostsPeriodStart', null)
                              }
                            }}
                            placeholder="jj/mm/aaaa"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="borrowingCostsPeriodEnd">Fin période de production</Label>
                          <DatePicker
                            id="borrowingCostsPeriodEnd"
                            date={watch('borrowingCostsPeriodEnd') ? new Date(watch('borrowingCostsPeriodEnd') + 'T00:00:00') : undefined}
                            onDateChange={(date) => {
                              if (date) {
                                const year = date.getFullYear()
                                const month = String(date.getMonth() + 1).padStart(2, '0')
                                const day = String(date.getDate()).padStart(2, '0')
                                setValue('borrowingCostsPeriodEnd', `${year}-${month}-${day}`)
                              } else {
                                setValue('borrowingCostsPeriodEnd', null)
                              }
                            }}
                            placeholder="jj/mm/aaaa"
                          />
                        </div>
                      </div>
                      
                      {watch('borrowingCostsDirectlyAttributable') && watch('borrowingCostsGeneral') && (
                        <Alert>
                          <AlertDescription>
                            Coûts d'emprunt totaux&nbsp;:{' '}
                            {(Number(watch('borrowingCostsDirectlyAttributable')) || 0) +
                              (Number(watch('borrowingCostsGeneral')) || 0)}{' '}
                            €
                            {watch('borrowingCostsMethod') === 'capitalize' && (
                              <span className="block mt-1 text-xs">
                                Ces coûts seront inclus dans la valeur d'acquisition de l'actif.
                              </span>
                            )}
                          </AlertDescription>
                        </Alert>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onCancel}
              disabled={submitting}
            >
              Annuler
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Enregistrement...' : editingAsset ? 'Modifier' : 'Créer'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const DEFAULT_BUSINESS_FACTS: BusinessRegistrationFacts = { communeOver5000: true, zone: null, fiveYearUndertaking: false, deMinimisRespected: false }

/**
 * The facts of the registration duties of a fonds commercial or a droit au
 * bail bought (Cgi_722_bis.tauxReduit, Cgi_719.droitDeMutation, Cgi_1595.taxeAdditionnelle of @kledg/law): the commune (CGI art.
 * 1584, else 1595 bis) and the zone of art. 722 bis with its conditions.
 */
function BusinessRegistrationFields({ value, onChange }: { value: BusinessRegistrationFacts | null; onChange: (v: BusinessRegistrationFacts) => void }) {
  const facts = value ?? DEFAULT_BUSINESS_FACTS
  const set = (patch: Partial<BusinessRegistrationFacts>) => onChange({ ...facts, ...patch })
  return (
    <fieldset className="space-y-3 rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">Droits d&apos;enregistrement de l&apos;acquisition</legend>
      <div className="flex items-center gap-2">
        <Switch id="reg-commune" checked={facts.communeOver5000} onCheckedChange={(c) => set({ communeOver5000: c === true })} />
        <Label htmlFor="reg-commune" className="cursor-pointer font-normal">
          Fonds situé dans une commune de plus de 5 000 habitants ou une station classée
        </Label>
      </div>
      <div className="space-y-2">
        <Label htmlFor="reg-zone">Zone du fonds (taux réduit, CGI, art. 722 bis)</Label>
        <Select value={facts.zone ?? 'none'} onValueChange={(v) => set({ zone: v === 'none' ? null : (v as BusinessRegistrationFacts['zone']) })}>
          <SelectTrigger id="reg-zone">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Aucune</SelectItem>
            {BUSINESS_ZONES.map((z) => (
              <SelectItem key={z} value={z}>
                {BUSINESS_ZONE_LABELS[z]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {facts.zone ? (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Switch id="reg-undertaking" checked={facts.fiveYearUndertaking} onCheckedChange={(c) => set({ fiveYearUndertaking: c === true })} />
            <Label htmlFor="reg-undertaking" className="cursor-pointer font-normal">
              L&apos;acquéreur s&apos;engage à maintenir l&apos;exploitation cinq ans
            </Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="reg-de-minimis" checked={facts.deMinimisRespected} onCheckedChange={(c) => set({ deMinimisRespected: c === true })} />
            <Label htmlFor="reg-de-minimis" className="cursor-pointer font-normal">
              Le plafond des aides de minimis est respecté
            </Label>
          </div>
        </div>
      ) : null}
    </fieldset>
  )
}
