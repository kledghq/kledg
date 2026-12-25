'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Controller, useFieldArray, useForm, type FieldPath } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeft, ArrowRight, Check, ExternalLink, Plus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Amount, Field, HelpTip, formatAmount } from '@/components/shared'
import { CompanyNameWithForm } from '@/components/features/companies/legal-form-tag'
import { cn } from '@/lib/utils'
import { docsUrl } from '@/lib/docs-links'
import { formatIsoDateFr, localDateToIso } from '@/lib/utils/date'
import { formatEuros } from '@/lib/utils/law-format'
import { LEGAL_FORMS, isLegalType, legalFormName, type LegalType } from '@/lib/companies/legal-forms'
import { sirenChecksumValid, type SirenLookupResult } from '@/lib/companies/siren-lookup'
import {
  CreateCompanySchema,
  checkFirstFiscalYear,
  shareCapitalCents,
  suggestFirstFiscalYear,
  type CreateCompanyData,
  type CreateCompanyInput,
} from '@/lib/companies/company-wizard'
import { simplifiedVatRegimeAvailability } from '@/lib/companies/simplified-vat-regime'
import * as Ccom_l123_12 from '@kledg/law/Ccom_l123_12'
import { date, isoDate, textInForce, UNIT, cents, integer, money, optional, present } from '@kledg/law/valeurs'
import * as Cgi209 from '@kledg/law/Cgi_209'
import * as Cgian338 from '@kledg/law/Cgian3_38'
import * as Cgi287 from '@kledg/law/Cgi_287'
import * as Cgi293B from '@kledg/law/Cgi_293_b'
import * as Cgi302SeptiesA from '@kledg/law/Cgi_302_septies_a'
import * as CibsL1621 from '@kledg/law/Cibs_l162_1'
import * as CibsL1624 from '@kledg/law/Cibs_l162_4'
import * as CibsL1625 from '@kledg/law/Cibs_l162_5'
import * as CibsL2333 from '@kledg/law/Cibs_l233_3'
import * as Loi202512738 from '@kledg/law/Loi_2025_127_38'
import { plural } from '@/lib/utils/plural'
import { DisplayModeStep } from './display-mode-step'

const STEPS = ['Identité', 'Exercice et impôts', 'Capital et associés', 'Vérifier'] as const
/** Shown after the creation to a user who never chose a display mode (docs/mode-simple.md). */
const DISPLAY_MODE_STEP = 'Utilisation'

/** Forms taxed at the income tax of their partners by default (no corporate tax). */
const INCOME_TAX_FORMS: ReadonlySet<string> = new Set(['SCI', 'SNC', 'EI'])

const STEP_FIELDS: Array<Array<FieldPath<CreateCompanyInput>>> = [
  ['name', 'siren', 'legalType', 'activityCode', 'foundationDate', 'email', 'phone', 'headOffice'],
  ['firstFiscalYear', 'vatRegime', 'corporateTaxRegime', 'includeOptionalAccounts'],
  ['totalShares', 'shareNominalValueCents', 'shareholders'],
  [],
]

type VatOption = { value: 'simplified' | 'normal' | 'franchise'; label: string; help: string }

const VAT_LABELS: Record<VatOption['value'], string> = {
  simplified: 'Réel simplifié',
  normal: 'Réel normal',
  franchise: 'Franchise en base',
}

/**
 * The VAT regimes a new company can choose for its first fiscal year: the
 * réel simplifié only while it still exists for that exercice (loi n°
 * 2025-127, art. 38, VI), its returns (Cgi_287.declarationRegimeSimplifie,
 * CGI art. 287, 3), its acomptes, whether the réel normal can be chosen
 * instead (Cibs_l162_1.regime, CIBS art. L162-1) and the franchise text
 * from @kledg/law on the first day of the exercice.
 */
function vatOptions(input: { start: string; end: string; today: string }): { options: VatOption[]; simplifiedNote: string | null } {
  const day = input.today > input.start ? input.today : input.start
  const simplified = simplifiedVatRegimeAvailability({ start: input.start, asOf: input.today, exerciceEnd: input.end })
  const options: VatOption[] = []
  if (simplified.offered) {
    options.push({ value: 'simplified', label: VAT_LABELS.simplified, help: `${simplifiedReturnsText(day, input.end)} ${firstExerciceInstalmentsText(day, input.end)}. ${simplified.note ?? ''}`.trim() })
  }
  const ca3 = ca3PeriodicityText(day)
  const renunciationPossible = textInForce(CibsL1621, input.start) !== null && CibsL1621.regime({ dateAppreciationIn: date(input.start), conditionsRempliesIn: true, renonciationIn: false }).renonciationPossible
  const onOption = renunciationPossible ? ', possible sur option' : ''
  options.push({
    value: 'normal',
    label: VAT_LABELS.normal,
    help: simplified.offered ? `${ca3} Obligatoire ${simplifiedThresholdsText(day)}${onOption}.` : ca3,
  })
  // LAW-IN-KLEDG: the franchise text in force, CIBS art. L233-3, L233-9, L233-10 and L233-21 from 2027, CGI art. 293 B before.
  const article = CibsL2333.texteApplicable({ dateAppreciationIn: date(day) }).texte.tag !== 'AucunTexte'
    ? 'CIBS, art. L233-3, CIBS, art. L233-9, CIBS, art. L233-10, CIBS, art. L233-21'
    : Cgi293B.texteApplicable({ dateAppreciationIn: date(day) }).texte.tag !== 'AucunTexte'
      ? 'CGI, art. 293 B, I, I bis et II'
      : null
  options.push({
    value: 'franchise',
    label: VAT_LABELS.franchise,
    help: `Pas de TVA facturée ni récupérée, sous un plafond de chiffre d'affaires. ${
      article ? `Les factures portent la mention "TVA non applicable" suivie de l'article qui l'accorde (${article}).` : 'Kledg ne connaît pas la règle de la franchise à cette date.'
    }`,
  })
  return { options, simplifiedNote: simplified.offered ? null : simplified.note }
}

/**
 * Where the réel normal becomes compulsory: the thresholds of the réel simplifié of the year of `day`
 * (CGI art. 302 septies A while its thresholds are fixed, then CIBS art. L162-4 and L162-5), for both kinds of activity since the
 * wizard does not ask it. Without thresholds held for that day, the sentence names them only.
 */
function simplifiedThresholdsText(day: string): string {
  const d = date(day)
  // LAW-IN-KLEDG: the thresholds in force, CGI art. 302 septies A while it fixes them, CIBS art. L162-4 and L162-5 after.
  const threshold = (sales: boolean): { cents: number; article: string } | null => {
    if (textInForce(Cgi302SeptiesA, day)) {
      const r = Cgi302SeptiesA.seuils({ dateAppreciationIn: d, activiteIn: (sales ? Cgi302SeptiesA.Activite.VenteOuLogement : Cgi302SeptiesA.Activite.Autres)(UNIT) })
      if (r.fixes) return { cents: cents(r.seuil), article: 'CGI, art. 302 septies A, I et II' }
    }
    if (!textInForce(CibsL1624, day) || !textInForce(CibsL1625, day)) return null
    const at = { dateAppreciationIn: d, anneeIn: integer(Number(day.slice(0, 4))) }
    const previous = CibsL1624.conditionAnneePrecedente({ ...at, activiteIn: (sales ? CibsL1624.Activite.VenteRestaurationLogement : CibsL1624.Activite.Autres)(UNIT), montantOperationsAnneePrecedenteIn: money(0) })
    const current = CibsL1625.conditionAnneeEnCours({ ...at, activiteIn: (sales ? CibsL1625.Activite.VenteRestaurationLogement : CibsL1625.Activite.Autres)(UNIT), montantOperationsAnneeEnCoursIn: money(0) })
    return previous.seuilConnu && current.seuilConnu ? { cents: cents(previous.seuil), article: 'CIBS, art. L162-4, CIBS, art. L162-5' } : null
  }
  const sales = threshold(true)
  const other = threshold(false)
  if (!sales || !other) return 'au-delà des seuils du réel simplifié'
  const article = [...new Set([sales.article, other.article])].join(', ')
  return `au-delà de ${formatEuros(sales.cents)} de chiffre d'affaires l'année précédente pour la vente de biens ou l'hébergement, ${formatEuros(other.cents)} pour les autres activités (${article})`
}

/**
 * The returns of a new company under the réel simplifié (CGI art. 287, 3 to
 * 3 ter, Cgi_287.declarationRegimeSimplifie), asked with no VAT for a previous year.
 */
function simplifiedReturnsText(day: string, exerciceEnd: string): string {
  const at = { dateAppreciationIn: date(day), finExerciceTransitoireIn: present(date(exerciceEnd)) }
  if (Cgi287.texteApplicableRegimeSimplifie(at).texte.tag === 'AucunTexte') return 'Des déclarations (règle non connue de Kledg à cette date)'
  const filing = Cgi287.declarationRegimeSimplifie({ ...at, chiffreAffairesSousSeuilsIn: true, taxeExigibleAnneePrecedenteIn: money(0), acquisitionsOuImportationsIn: false, taxeExigibleAnnuelleIn: money(0) }).depot.tag
  if (filing === 'DepotAnnuel') return 'Une déclaration annuelle (CA12)'
  if (filing === 'DepotMensuel') return 'Une déclaration CA3 chaque mois'
  if (filing === 'DepotTrimestriel') return 'Une déclaration CA3 chaque trimestre'
  return 'Plus de déclaration au réel simplifié'
}

/**
 * The acomptes of the first exercice under the réel simplifié: CGI art. 287,
 * 3 bases them on the tax due for the previous exercice, which a new company
 * has not, so Cgi_287.acomptesRegimeSimplifie is asked with no tax (0 cents).
 */
function firstExerciceInstalmentsText(day: string, exerciceEnd: string): string {
  const at = { dateAppreciationIn: date(day), finExerciceTransitoireIn: present(date(exerciceEnd)) }
  if (Cgi287.texteApplicableRegimeSimplifie(at).texte.tag === 'AucunTexte') return 'sans acompte'
  const rule = Cgi287.acomptesRegimeSimplifie({ ...at, taxeDueExercicePrecedentIn: money(0) })
  if (!rule.acomptesPrevus) return 'sans acompte'
  const source = textInForce(Loi202512738, day) ? 'CGI, art. 287, Loi n° 2025-127 du 14 février 2025, art. 38, VI' : 'CGI, art. 287'
  if (rule.dispense) {
    const exemption = optional(rule.seuilDispense)
    const threshold = exemption !== null ? `, puis des acomptes les exercices suivants si la taxe de l'exercice précédent atteint ${formatEuros(cents(exemption))}` : ''
    return `sans acompte le premier exercice, faute de taxe due l'exercice précédent${threshold} (${source})`
  }
  const count = rule.acomptes.length
  return `et ${count === 2 ? 'deux' : count} acomptes dans l'année (${source})`
}

/** CA3 periodicity of a new company at the réel normal on `day` (CGI art. 287), from Cgi_287.periodiciteCA3 with no turnover nor VAT yet. */
function ca3PeriodicityText(day: string): string {
  const text = textInForce(Cgi287, day)
  if (!text) return 'Une déclaration CA3 par période. Kledg ne connaît pas la règle de périodicité de la CA3 à cette date.'
  const rule = Cgi287.periodiciteCA3({ dateAppreciationIn: date(day), chiffreAffairesAnneePrecedenteIn: money(0), chiffreAffairesAnneeEnCoursIn: money(0), taxeExigibleAnnuelleIn: money(0), optionMensuelleIn: false })
  const source = text.version === 'Cgi287_2027' ? 'CGI, art. 287, 3 et 3 bis' : 'CGI, art. 287, 2'
  const annualVat = optional(rule.seuilTaxeAnnuelle)
  const previousYear = optional(rule.seuilAnneePrecedente)
  const currentYear = optional(rule.seuilAnneeEnCours)
  if (annualVat !== null) return `Une déclaration CA3 chaque mois, ou chaque trimestre si la TVA de l'année est inférieure à ${formatEuros(cents(annualVat))} (${source}).`
  if (previousYear !== null && currentYear !== null) return `Une déclaration CA3 chaque trimestre tant que le chiffre d'affaires ne dépasse pas ${formatEuros(cents(previousYear))} l'année précédente et ${formatEuros(cents(currentYear))} l'année en cours, chaque mois au-delà ou sur option (${source}).`
  return `Une déclaration CA3 ${rule.periodicite.tag === 'Mensuelle' ? 'chaque mois' : 'chaque trimestre'} (${source}).`
}

/** End of the first IS period of a company created on `created` whose first exercice closes on `firstClosing` (CGI art. 209, I), in a sentence. */
function firstIsPeriodText(created: string | null, firstClosing: string): string {
  const fallback = "Pour une société à l'impôt sur les sociétés, la première période d'imposition (CGI, art. 209, I)"
  const isDay = (d: string | null): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d)
  if (!isDay(created) || !isDay(firstClosing) || firstClosing < created) return `${fallback} dépend des dates de création et de clôture du premier exercice.`
  const text = textInForce(Cgi209, firstClosing)
  if (!text) return `${fallback}\u00a0: Kledg ne connaît pas la règle à cette date.`
  const rule = Cgi209.premierePeriode({ dateAppreciationIn: date(firstClosing), dateCreationIn: date(created), bilanDressePremiereAnneeIn: false })
  const firstPeriodEnd = isoDate(rule.finPremierePeriode)
  const source = text.text?.to ? `CGI, art. 209, I, version du ${formatIsoDateFr(text.text.from ?? '')} au ${formatIsoDateFr(text.text.to)}` : 'CGI, art. 209, I'
  if (!rule.regleApplicable) return `Pour une société à l'impôt sur les sociétés, la première période d'imposition est le premier exercice (${source}).`
  return rule.deuxPeriodes
    ? `Pour une société à l'impôt sur les sociétés, la première période d'imposition se termine le ${formatIsoDateFr(firstPeriodEnd)}, avant la clôture choisie\u00a0: le premier exercice est imposé en deux périodes (${source}).`
    : `Pour une société à l'impôt sur les sociétés, la première période d'imposition se termine avec le premier exercice, au plus tard le ${formatIsoDateFr(firstPeriodEnd)} (${source}).`
}

// LAW-MISSING: the DGFiP tables carrying the documents of each regime (2033-A to 2033-G under the régime simplifié,
// 2050 to 2059-G under the réel normal): DGFiP practice, not in CGI ann. III art. 38 (Cgian3_38.documentsJoints lists the documents)
const LIASSE_TABLES = { simplified: '2033', normal: '2050 à 2059' } as const

/** The statements among the documents of the return (the rest are its annexed tables). */
const STATEMENTS: ReadonlySet<Cgian338.Document['tag']> = new Set(['Bilan', 'CompteDeResultat', 'BilanSimplifie', 'CompteDeResultatSimplifie'])

/**
 * The corporate tax regimes, with the documents each attaches to the return
 * of results (CGI ann. III, art. 38, II and III, `Cgian3_38.documentsJoints` of
 * @kledg/law) at the closing of the first fiscal year.
 */
function isOptions(input: { closing: string; legalPerson: boolean }): Array<{ value: 'simplified' | 'normal' | 'none'; label: string; help: string }> {
  const documents = (regime: 'simplified' | 'normal') => {
    if (textInForce(Cgian338, input.closing) === null) return 'documents à joindre non connus de Kledg à cette date'
    const r = Cgian338.documentsJoints({
      dateAppreciationIn: date(input.closing),
      regimeIn: regime === 'normal' ? Cgian338.Regime.ReelNormal(UNIT) : Cgian338.Regime.ReelSimplifie(UNIT),
      personneMoraleIn: input.legalPerson,
      valeurAjouteeADeclarerIn: false,
      ecartsDeReevaluationIn: false,
    })
    const annexes = r.documents.filter((d) => !STATEMENTS.has(d.tag)).length
    const statements = regime === 'simplified' ? 'bilan et compte de résultat simplifiés' : 'bilan et compte de résultat'
    return `${statements} et ${plural(annexes, 'tableau annexe', 'tableaux annexes')}`
  }
  return [
    {
      value: 'simplified',
      label: "Régime simplifié d'imposition",
      help: `Liasse simplifiée (${LIASSE_TABLES.simplified})\u00a0: ${documents('simplified')}, pour les sociétés sous les seuils du réel normal. Le cas le plus courant.`,
    },
    {
      value: 'normal',
      label: 'Régime réel normal',
      help: `Liasse complète (${LIASSE_TABLES.normal})\u00a0: ${documents('normal')}, au-delà des seuils ou sur option.`,
    },
    {
      value: 'none',
      label: "Pas d'impôt sur les sociétés",
      help: "Le résultat est imposé chez les associés à l'impôt sur le revenu\u00a0: cas habituel d'une SCI, d'une SNC ou d'un entrepreneur individuel.",
    },
  ]
}

type LookupState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'found'; company: SirenLookupResult }
  | { status: 'not_found' }
  | { status: 'unavailable'; message?: string }

/** The user's own calendar day (the browser's local date). */
function todayIso(): string {
  return localDateToIso(new Date())
}

function ChoiceCard({ value, label, help, id }: { value: string; label: string; help: string; id: string }) {
  return (
    <Label
      htmlFor={id}
      className="has-[[data-state=checked]]:border-foreground hover:bg-muted/40 flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal"
    >
      <RadioGroupItem value={value} id={id} className="mt-0.5" />
      <span className="space-y-1">
        <span className="block text-sm font-medium">{label}</span>
        <span className="text-muted-foreground block text-sm leading-snug">{help}</span>
      </span>
    </Label>
  )
}

function SummaryRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 py-2 sm:grid-cols-[12rem_1fr] sm:gap-4">
      <dt className="text-muted-foreground text-sm">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

/**
 * Company creation in four steps: identity (prefilled from the public
 * company directory by SIREN), first fiscal year and tax regimes, capital
 * and shareholders, then a summary. One schema validates every step here
 * and again on the server (lib/companies/company-wizard.ts); nothing is
 * written before the last step. With `askDisplayMode` (a user who never
 * chose a display mode), a fifth step follows the creation: "Comment
 * voulez-vous utiliser Kledg ?" (DisplayModeStep).
 */
export function CompanyWizard({ askDisplayMode = false }: { askDisplayMode?: boolean } = {}) {
  const router = useRouter()
  const [step, setStep] = useState(0)
  const [lookup, setLookup] = useState<LookupState>({ status: 'idle' })
  const [fiscalTouched, setFiscalTouched] = useState(false)
  const [taxTouched, setTaxTouched] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  /** Slug of the company once created, while the display mode step is shown. */
  const [created, setCreated] = useState<string | null>(null)
  const stepLabels: readonly string[] = askDisplayMode ? [...STEPS, DISPLAY_MODE_STEP] : STEPS
  const today = useMemo(todayIso, [])

  const form = useForm<CreateCompanyInput, unknown, CreateCompanyData>({
    resolver: zodResolver(CreateCompanySchema),
    defaultValues: {
      name: '',
      siren: '',
      legalType: null,
      activityCode: '',
      foundationDate: null,
      email: '',
      phone: '',
      headOffice: { siret: '', street: '', street2: '', postalCode: '', city: '' },
      firstFiscalYear: suggestFirstFiscalYear({ today }),
      includeOptionalAccounts: false,
      totalShares: null,
      shareNominalValueCents: null,
      shareholders: [],
    },
  })
  const { register, control, watch, setValue, getValues, trigger, formState } = form
  const { errors, isDirty } = formState
  const shareholders = useFieldArray({ control, name: 'shareholders' })

  // Never lose what was typed: warn before leaving with unsaved input.
  useEffect(() => {
    if (!isDirty || submitting || created) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [isDirty, submitting, created])

  const values = watch()
  const legalType = values.legalType ?? null
  const isIndividual = legalType === 'EI'
  const fiscalYear = values.firstFiscalYear
  const fiscalCheck = checkFirstFiscalYear({
    startDate: fiscalYear.startDate,
    endDate: fiscalYear.endDate,
    isFirst: fiscalYear.isFirst,
    subjectToCorporateTax: values.corporateTaxRegime !== null,
    foundationDate: values.foundationDate,
  })
  const vat = vatOptions({ start: fiscalYear.startDate || today, end: fiscalYear.endDate || fiscalYear.startDate || today, today })
  const corporateTaxOptions = isOptions({ closing: fiscalYear.endDate || fiscalYear.startDate || today, legalPerson: !isIndividual })
  const simplifiedOffered = vat.options.some((option) => option.value === 'simplified')
  // A first fiscal year moved past the end of the réel simplifié drops that choice
  useEffect(() => {
    if (!simplifiedOffered && getValues('vatRegime') === 'simplified') setValue('vatRegime', undefined as never, { shouldDirty: true })
  }, [simplifiedOffered, getValues, setValue])
  // L123-12 through @kledg/law: its article and the inventory day of an exercice longer than a year
  const lengthInForce = fiscalYear.startDate ? textInForce(Ccom_l123_12, fiscalYear.startDate) !== null : false
  const lengthRule = fiscalYear.startDate && lengthInForce
    ? Ccom_l123_12.dureeDeLExercice({ dateAppreciationIn: date(fiscalYear.startDate), premierJourIn: date(fiscalYear.startDate), dernierJourIn: date(`${Number(fiscalYear.startDate.slice(0, 4)) + 3}${fiscalYear.startDate.slice(4)}`) })
    : null
  const lengthSource = lengthRule ? 'Code de commerce, art. L123-12' : null
  const inventoryDueBy = lengthRule ? isoDate(lengthRule.dernierJourDInventaire) : null
  const capitalCents = shareCapitalCents(values.totalShares, values.shareNominalValueCents)
  const heldShares = (values.shareholders ?? []).reduce((sum, s) => sum + (Number(s.numberOfShares) || 0), 0)

  /** Proposes the first fiscal year again while the user has not chosen one. */
  const refreshFiscalSuggestion = (foundationDate: string | null | undefined) => {
    if (fiscalTouched) return
    setValue('firstFiscalYear', suggestFirstFiscalYear({ today, foundationDate }), { shouldDirty: true })
  }

  const setLegalType = (value: LegalType | null) => {
    setValue('legalType', value, { shouldDirty: true })
    // Usual tax regime of the form, until the user chooses one in step 2.
    if (!taxTouched) setValue('corporateTaxRegime', value && INCOME_TAX_FORMS.has(value) ? null : 'simplified')
  }

  const runLookup = async () => {
    const siren = getValues('siren').replace(/\s+/g, '')
    if (!/^\d{9}$/.test(siren)) {
      await trigger('siren')
      return
    }
    setLookup({ status: 'loading' })
    try {
      const response = await fetch(`/api/companies/lookup?siren=${siren}`)
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string }
        setLookup({ status: 'unavailable', message: body.error })
        return
      }
      const outcome = (await response.json()) as
        | { status: 'found'; company: SirenLookupResult }
        | { status: 'not_found' }
        | { status: 'unavailable' }
      if (outcome.status !== 'found') {
        setLookup(outcome)
        return
      }
      const company = outcome.company
      const dirty = { shouldDirty: true }
      setValue('name', company.name, dirty)
      if (company.legalType) setLegalType(company.legalType)
      setValue('activityCode', company.activityCode ?? '', dirty)
      if (company.creationDate) {
        setValue('foundationDate', company.creationDate, dirty)
        refreshFiscalSuggestion(company.creationDate)
      }
      if (company.headOffice) {
        setValue(
          'headOffice',
          {
            siret: company.headOffice.siret ?? '',
            street: company.headOffice.street ?? '',
            street2: company.headOffice.street2 ?? '',
            postalCode: company.headOffice.postalCode ?? '',
            city: company.headOffice.city ?? '',
          },
          dirty,
        )
      }
      setLookup({ status: 'found', company })
      void trigger(['name', 'siren'])
    } catch {
      setLookup({ status: 'unavailable' })
    }
  }

  const next = async () => {
    const fields = STEP_FIELDS[step]
    const ok = fields.length === 0 || (await trigger(fields, { shouldFocus: true }))
    if (!ok) return
    if (step === 1 && fiscalCheck.errors.length > 0) return
    setStep((s) => Math.min(s + 1, STEPS.length - 1))
    window.scrollTo({ top: 0 })
  }

  const back = () => {
    setStep((s) => Math.max(s - 1, 0))
    window.scrollTo({ top: 0 })
  }

  const submit = form.handleSubmit(
    async (data) => {
      setSubmitting(true)
      try {
        const response = await fetch('/api/companies', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(isIndividual ? { ...data, totalShares: null, shareNominalValueCents: null, shareholders: [] } : data),
        })
        const body = (await response.json().catch(() => ({}))) as { error?: string; slug?: string; name?: string }
        if (!response.ok || !body.slug) {
          toast.error(body.error || "La société n'a pas pu être créée. Réessayez.")
          setSubmitting(false)
          return
        }
        toast.success(`Société « ${body.name} » créée`)
        window.dispatchEvent(new Event('companies:refresh'))
        if (askDisplayMode) {
          // The company exists: the last step chooses how to use Kledg, then opens it
          setCreated(body.slug)
          setStep(STEPS.length)
          setSubmitting(false)
          window.scrollTo({ top: 0 })
          return
        }
        router.push(`/${body.slug}`)
        router.refresh()
      } catch {
        toast.error("La société n'a pas pu être créée. Vérifiez votre connexion et réessayez.")
        setSubmitting(false)
      }
    },
    () => {
      toast.error('Certaines informations sont à corriger\u00a0: revenez aux étapes signalées.')
      // Back to the first step with an error
      const failing = STEP_FIELDS.findIndex((fields) => fields.some((f) => f.split('.')[0] in errors))
      if (failing >= 0) setStep(failing)
    },
  )

  const sirenValue = (values.siren ?? '').replace(/\s+/g, '')

  const stepsNav = (
    <nav aria-label="Étapes de la création">
      <p className="text-muted-foreground mb-2 text-sm sm:hidden">
        Étape {step + 1} sur {stepLabels.length} : {stepLabels[step]}
      </p>
      <ol className="hidden gap-2 sm:flex">
        {stepLabels.map((label, index) => (
          <li
            key={label}
            aria-current={index === step ? 'step' : undefined}
            className={cn(
              'flex flex-1 items-center gap-2 border-t-2 pt-2 text-sm',
              index < step ? 'border-foreground text-foreground' : index === step ? 'border-foreground font-medium' : 'text-muted-foreground border-border',
            )}
          >
            <span
              aria-hidden
              className={cn(
                'flex size-5 shrink-0 items-center justify-center rounded-full border text-xs num',
                index <= step ? 'border-foreground' : 'border-border',
              )}
            >
              {index < step ? <Check className="size-3" /> : index + 1}
            </span>
            {label}
          </li>
        ))}
      </ol>
    </nav>
  )

  if (created) {
    return (
      <div className="max-w-3xl space-y-6">
        {stepsNav}
        <DisplayModeStep companySlug={created} />
      </div>
    )
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (step < STEPS.length - 1) void next()
        else void submit(event)
      }}
      className="max-w-3xl space-y-6"
    >
      {stepsNav}

      {step === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Identité de la société</CardTitle>
            <CardDescription>
              Saisissez le SIREN&nbsp;: Kledg retrouve le nom, l&apos;adresse et la forme juridique dans l&apos;annuaire public
              des entreprises. Tout reste modifiable, et vous pouvez aussi tout saisir vous-même.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <Field
              label="SIREN"
              htmlFor="siren"
              required
              error={errors.siren?.message}
              hint={
                sirenValue.length === 9 && !sirenChecksumValid(sirenValue)
                  ? 'Ce numéro ne passe pas le contrôle du SIREN\u00a0: vérifiez-le.'
                  : 'Les 9 chiffres du numéro d’immatriculation, sur le Kbis ou l’avis de situation Insee.'
              }
            >
              {/* Own id: Field would otherwise give the wrapper the id of the input it labels */}
              <div id="siren-row" className="flex gap-2">
                <Input
                  id="siren"
                  inputMode="numeric"
                  autoComplete="off"
                  enterKeyHint="search"
                  spellCheck={false}
                  placeholder="ex. 912 345 675"
                  className="max-w-56"
                  // Field describes its child, here the wrapper: wire the hint and the error to the input itself
                  aria-describedby={errors.siren ? 'siren-hint siren-error' : 'siren-hint'}
                  aria-invalid={errors.siren ? true : undefined}
                  {...register('siren')}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      void runLookup()
                    }
                  }}
                />
                <Button type="button" variant="outline" onClick={() => void runLookup()} loading={lookup.status === 'loading'}>
                  <Search aria-hidden />
                  Rechercher
                </Button>
              </div>
            </Field>

            <div aria-live="polite">
              {lookup.status === 'found' ? (
                <Alert>
                  <Check aria-hidden />
                  <AlertTitle className="line-clamp-none">Société trouvée dans l&apos;annuaire des entreprises</AlertTitle>
                  <AlertDescription>
                    <p>
                      Les informations ci-dessous sont préremplies&nbsp;: vérifiez-les.
                      {lookup.company.natureJuridique === '5710'
                        ? " L'Insee ne distingue pas SAS et SASU\u00a0: choisissez SASU si la société a un associé unique."
                        : null}
                      {lookup.company.natureJuridique === '5499'
                        ? " L'Insee ne distingue pas SARL et EURL\u00a0: choisissez EURL si la société a un associé unique."
                        : null}
                    </p>
                    {!lookup.company.active ? (
                      <p className="text-destructive">Attention&nbsp;: cette société est indiquée comme cessée.</p>
                    ) : null}
                    <a
                      href={`https://annuaire-entreprises.data.gouv.fr/entreprise/${lookup.company.siren}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-link inline-flex items-center gap-1 underline-offset-4 hover:underline"
                    >
                      Voir la fiche publique
                      <ExternalLink aria-hidden className="size-3.5" />
                    </a>
                  </AlertDescription>
                </Alert>
              ) : lookup.status === 'not_found' ? (
                <p className="text-muted-foreground text-sm">
                  Aucune société publique avec ce SIREN dans l&apos;annuaire (les sociétés non diffusibles n&apos;y figurent
                  pas). Saisissez les informations ci-dessous.
                </p>
              ) : lookup.status === 'unavailable' ? (
                <p className="text-muted-foreground text-sm">
                  {lookup.message ??
                    "L'annuaire des entreprises ne répond pas pour l'instant. Saisissez les informations ci-dessous, la création n'en dépend pas."}
                </p>
              ) : null}
            </div>

            <Field label="Nom de la société" required error={errors.name?.message} hint="La dénomination sociale, telle qu'elle figure sur le Kbis.">
              <Input id="name" placeholder="ex. Atelier Lumen" autoComplete="organization" {...register('name')} />
            </Field>

            <div className="grid gap-5 sm:grid-cols-2">
              <Field
                label="Forme juridique"
                htmlFor="legalType"
                optional
                help={
                  <HelpTip term="Forme juridique">
                    Le type de société (SAS, SARL, SCI...). Il détermine notamment la réserve légale et le régime
                    d&apos;imposition habituel.
                  </HelpTip>
                }
              >
                <Select value={legalType ?? ''} onValueChange={(value) => setLegalType(isLegalType(value) ? value : null)}>
                  <SelectTrigger id="legalType" className="w-full">
                    <SelectValue placeholder="Choisir une forme juridique" />
                  </SelectTrigger>
                  <SelectContent>
                    {LEGAL_FORMS.map((form) => (
                      <SelectItem key={form.value} value={form.value}>
                        {form.tag} ({form.name})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Controller
                control={control}
                name="foundationDate"
                render={({ field }) => (
                  <Field label="Date de création" optional error={errors.foundationDate?.message} hint="Date d'immatriculation.">
                    <DateInput
                      id="foundationDate"
                      value={field.value ?? ''}
                      onValueChange={(iso) => {
                        field.onChange(iso || null)
                        refreshFiscalSuggestion(iso || null)
                      }}
                    />
                  </Field>
                )}
              />
            </div>

            <Field
              label="Code NAF (APE)"
              optional
              error={errors.activityCode?.message}
              hint="L'activité principale selon l'Insee, ex. 62.01Z."
            >
              <Input id="activityCode" className="max-w-40 font-mono" placeholder="ex. 62.01Z" {...register('activityCode')} />
            </Field>

            <fieldset className="space-y-4 rounded-lg border p-4">
              <legend className="px-1 text-sm font-medium">Siège social</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="SIRET du siège" optional error={errors.headOffice?.siret?.message} hint="14 chiffres&nbsp;: le SIREN suivi de 5 chiffres.">
                  <Input id="headOffice.siret" inputMode="numeric" autoComplete="off" className="font-mono" {...register('headOffice.siret')} />
                </Field>
              </div>
              <Field label="Adresse" optional>
                <Input id="headOffice.street" placeholder="ex. 12 rue des Artisans" autoComplete="address-line1" {...register('headOffice.street')} />
              </Field>
              <Field label="Complément d'adresse" optional>
                <Input id="headOffice.street2" autoComplete="address-line2" {...register('headOffice.street2')} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
                <Field label="Code postal" optional>
                  <Input id="headOffice.postalCode" inputMode="numeric" autoComplete="postal-code" {...register('headOffice.postalCode')} />
                </Field>
                <Field label="Ville" optional>
                  <Input id="headOffice.city" autoComplete="address-level2" {...register('headOffice.city')} />
                </Field>
              </div>
            </fieldset>

            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Email de la société" optional error={errors.email?.message}>
                <Input id="email" type="email" autoComplete="email" spellCheck={false} placeholder="ex. contact@atelier-lumen.fr" {...register('email')} />
              </Field>
              <Field label="Téléphone" optional>
                <Input id="phone" type="tel" autoComplete="tel" placeholder="ex. 04 78 00 00 00" {...register('phone')} />
              </Field>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {step === 1 ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Premier exercice dans Kledg</CardTitle>
              <CardDescription>
                L&apos;exercice est la période couverte par les comptes annuels, en principe un an. Kledg ouvre cet
                exercice et y prépare le plan comptable.{' '}
                <a href={docsUrl('fiscalYear')} target="_blank" rel="noreferrer" className="text-link underline-offset-4 hover:underline">
                  Comprendre l&apos;exercice
                </a>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <Controller
                control={control}
                name="firstFiscalYear.isFirst"
                render={({ field }) => (
                  <RadioGroup
                    aria-label="Situation de la société"
                    value={field.value ? 'first' : 'existing'}
                    onValueChange={(value) => {
                      setFiscalTouched(true)
                      field.onChange(value === 'first')
                    }}
                    className="gap-2"
                  >
                    <ChoiceCard
                      id="fy-first"
                      value="first"
                      label="La société vient d'être créée"
                      help="C'est son premier exercice&nbsp;: il commence à la création et peut durer moins ou plus d&apos;un an."
                    />
                    <ChoiceCard
                      id="fy-existing"
                      value="existing"
                      label="La société existait déjà"
                      help="Kledg commence avec l'exercice en cours. Le guide Démarrer vous aidera ensuite à reprendre les soldes de l'exercice précédent."
                    />
                  </RadioGroup>
                )}
              />

              <div className="grid gap-5 sm:grid-cols-2">
                <Controller
                  control={control}
                  name="firstFiscalYear.startDate"
                  render={({ field }) => (
                    <Field label="Début de l'exercice" required error={errors.firstFiscalYear?.startDate?.message}>
                      <DateInput
                        id="fy-start"
                        value={field.value}
                        onValueChange={(iso) => {
                          setFiscalTouched(true)
                          field.onChange(iso)
                        }}
                      />
                    </Field>
                  )}
                />
                <Controller
                  control={control}
                  name="firstFiscalYear.endDate"
                  render={({ field }) => (
                    <Field
                      label="Date de clôture"
                      required
                      hint="Le dernier jour de l'exercice. Les exercices suivants clôtureront le même jour chaque année."
                    >
                      <DateInput
                        id="fy-end"
                        value={field.value}
                        onValueChange={(iso) => {
                          setFiscalTouched(true)
                          field.onChange(iso)
                        }}
                      />
                    </Field>
                  )}
                />
              </div>

              <div aria-live="polite" className="space-y-3">
                {fiscalCheck.errors.map((message) => (
                  <Alert key={message} variant="destructive">
                    <AlertDescription>{message}</AlertDescription>
                  </Alert>
                ))}
                {fiscalCheck.errors.length === 0 && fiscalCheck.months > 0 ? (
                  <p className="text-sm">
                    Exercice de <span className="num font-medium">{fiscalCheck.months} mois</span>, du{' '}
                    {formatIsoDateFr(fiscalYear.startDate)} au {formatIsoDateFr(fiscalYear.endDate)}.
                  </p>
                ) : null}
                {fiscalCheck.warnings.map((message) => (
                  <Alert key={message}>
                    <AlertDescription>{message}</AlertDescription>
                  </Alert>
                ))}
              </div>

              <details className="text-muted-foreground text-sm">
                <summary className="text-foreground cursor-pointer font-medium">Les règles de durée</summary>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  <li>
                    Un exercice dure en principe un an&nbsp;: les comptes sont arrêtés et l&apos;inventaire fait au moins une
                    fois tous les douze mois ({lengthSource ?? 'Code de commerce, art. L123-12'}).
                  </li>
                  <li>
                    Le premier exercice peut être plus court ou plus long&nbsp;: aucun texte ne fixe de durée minimale ni
                    maximale.{' '}
                    {inventoryDueBy
                      ? `S'il dépasse un an, un inventaire est à établir au plus tard le ${formatIsoDateFr(inventoryDueBy)}.`
                      : null}
                  </li>
                  <li>{firstIsPeriodText(values.foundationDate || fiscalYear.startDate || null, fiscalYear.endDate)}</li>
                </ul>
              </details>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>TVA</CardTitle>
              <CardDescription>
                Comment la société déclare la TVA. En cas de doute, reprenez le choix fait à la création (formulaire M0 ou
                guichet unique) ou demandez à votre expert-comptable.{' '}
                <a href={docsUrl('vat')} target="_blank" rel="noreferrer" className="text-link underline-offset-4 hover:underline">
                  La TVA expliquée
                </a>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <Controller
                control={control}
                name="vatRegime"
                render={({ field }) => (
                  <RadioGroup aria-label="Régime de TVA" value={field.value ?? ''} onValueChange={field.onChange} className="gap-2">
                    {vat.options.map((option) => (
                      <ChoiceCard key={option.value} id={`vat-${option.value}`} {...option} />
                    ))}
                  </RadioGroup>
                )}
              />
              {vat.simplifiedNote ? <p className="text-muted-foreground text-sm">{vat.simplifiedNote}</p> : null}
              {errors.vatRegime?.message ? <p className="text-destructive text-sm">{errors.vatRegime.message}</p> : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Impôt sur les sociétés</CardTitle>
              <CardDescription>
                Le régime d&apos;imposition du résultat. Il décide de la liasse fiscale à déposer chaque année.{' '}
                <a href={docsUrl('calendar')} target="_blank" rel="noreferrer" className="text-link underline-offset-4 hover:underline">
                  Le calendrier d&apos;une petite société
                </a>
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              <Controller
                control={control}
                name="corporateTaxRegime"
                render={({ field }) => (
                  <RadioGroup
                    aria-label="Régime d'impôt sur les sociétés"
                    value={field.value === null ? 'none' : (field.value ?? '')}
                    onValueChange={(value) => {
                      setTaxTouched(true)
                      field.onChange(value === 'none' ? null : value)
                    }}
                    className="gap-2"
                  >
                    {corporateTaxOptions.map((option) => (
                      <ChoiceCard key={option.value} id={`is-${option.value}`} {...option} />
                    ))}
                  </RadioGroup>
                )}
              />
              {errors.corporateTaxRegime?.message ? <p className="text-destructive text-sm">{errors.corporateTaxRegime.message}</p> : null}
            </CardContent>
          </Card>

          <Controller
            control={control}
            name="includeOptionalAccounts"
            render={({ field }) => (
              <div className="flex items-start gap-3">
                <Checkbox id="includeOptionalAccounts" checked={field.value === true} onCheckedChange={(checked) => field.onChange(checked === true)} />
                <div className="space-y-1">
                  <Label htmlFor="includeOptionalAccounts" className="font-normal">
                    Ajouter aussi les sous-comptes facultatifs du plan comptable
                  </Label>
                  <p className="text-muted-foreground text-sm">
                    Inutile pour commencer&nbsp;: le plan comptable général suffit, vous pourrez créer des comptes plus tard.
                  </p>
                </div>
              </div>
            )}
          />
        </>
      ) : null}

      {step === 2 ? (
        <Card>
          <CardHeader>
            <CardTitle>Capital et associés</CardTitle>
            <CardDescription>
              Le capital social et sa répartition, tels qu&apos;indiqués dans les statuts. Facultatif&nbsp;: vous pourrez les
              compléter plus tard dans Informations.{' '}
              <a href={docsUrl('equity')} target="_blank" rel="noreferrer" className="text-link underline-offset-4 hover:underline">
                Capitaux propres et compte courant
              </a>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {isIndividual ? (
              <p className="text-muted-foreground text-sm">
                Un entrepreneur individuel n&apos;a pas de capital social ni d&apos;associés&nbsp;: passez à l&apos;étape suivante.
              </p>
            ) : (
              <>
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label="Nombre de parts ou d'actions" optional error={errors.totalShares?.message}>
                    <Input
                      id="totalShares"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      placeholder="ex. 1000"
                      {...register('totalShares', { setValueAs: (v) => (v === '' || v === null ? null : Number(v)) })}
                    />
                  </Field>
                  <Controller
                    control={control}
                    name="shareNominalValueCents"
                    render={({ field }) => (
                      <Field label="Valeur nominale d'une part" optional error={errors.shareNominalValueCents?.message}>
                        <AmountInput id="shareNominalValueCents" value={field.value ?? null} onValueChange={field.onChange} placeholder="ex. 1,00" />
                      </Field>
                    )}
                  />
                  <div className="space-y-1 sm:col-span-2">
                    <p className="text-sm font-medium">Capital social</p>
                    <p className="text-sm">{capitalCents !== null ? <Amount value={capitalCents / 100} /> : <span className="text-muted-foreground">À calculer</span>}</p>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold">Associés</h3>
                      <p className="text-muted-foreground text-sm">
                        {legalType === 'SASU' || legalType === 'EURL'
                          ? 'Une SASU ou une EURL a un seul associé.'
                          : 'Les personnes ou sociétés qui détiennent le capital.'}
                        {values.totalShares ? (
                          <>
                            {' '}
                            <span className="num">{heldShares}</span> parts réparties sur <span className="num">{values.totalShares}</span>.
                          </>
                        ) : null}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => shareholders.append({ type: 'PHYSICAL', firstName: '', name: '', numberOfShares: Math.max(1, (values.totalShares ?? 0) - heldShares) })}
                    >
                      <Plus aria-hidden />
                      Ajouter un associé
                    </Button>
                  </div>
                  {errors.shareholders?.message || errors.shareholders?.root?.message ? (
                    <p className="text-destructive text-sm">{errors.shareholders?.message ?? errors.shareholders?.root?.message}</p>
                  ) : null}
                  {shareholders.fields.length === 0 ? (
                    <p className="text-muted-foreground text-sm">Aucun associé ajouté.</p>
                  ) : (
                    <ul className="divide-y rounded-lg border">
                      {shareholders.fields.map((item, index) => {
                        const type = values.shareholders?.[index]?.type ?? 'PHYSICAL'
                        const rowErrors = errors.shareholders?.[index]
                        return (
                          <li key={item.id} className="grid items-start gap-3 p-3 sm:grid-cols-2 lg:grid-cols-[9rem_1fr_1fr_6rem_auto]">
                            <Controller
                              control={control}
                              name={`shareholders.${index}.type`}
                              render={({ field }) => (
                                <Field label="Type" htmlFor={`shareholders-${index}-type`}>
                                  <Select value={field.value} onValueChange={field.onChange}>
                                    <SelectTrigger id={`shareholders-${index}-type`} className="w-full">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="PHYSICAL">Personne</SelectItem>
                                      <SelectItem value="LEGAL">Société</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </Field>
                              )}
                            />
                            {type === 'PHYSICAL' ? (
                              <Field label="Prénom" error={rowErrors?.firstName?.message}>
                                <Input id={`shareholders-${index}-firstName`} {...register(`shareholders.${index}.firstName`)} />
                              </Field>
                            ) : (
                              <div className="max-lg:hidden" />
                            )}
                            <Field label={type === 'PHYSICAL' ? 'Nom' : 'Dénomination'} error={rowErrors?.name?.message}>
                              <Input id={`shareholders-${index}-name`} {...register(`shareholders.${index}.name`)} />
                            </Field>
                            <Field label="Parts" error={rowErrors?.numberOfShares?.message}>
                              <Input
                                id={`shareholders-${index}-shares`}
                                type="number"
                                inputMode="numeric"
                                min={1}
                                {...register(`shareholders.${index}.numberOfShares`, { valueAsNumber: true })}
                              />
                            </Field>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              className="hover:text-destructive justify-self-end lg:mt-7"
                              aria-label={`Retirer l'associé ${index + 1}`}
                              title="Retirer"
                              onClick={() => shareholders.remove(index)}
                            >
                              <Trash2 aria-hidden />
                            </Button>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      ) : null}

      {step === 3 ? (
        <Card>
          <CardHeader>
            <CardTitle>Vérifier avant de créer</CardTitle>
            <CardDescription>
              Kledg crée la société, son premier exercice, le plan comptable général (PCG) et les journaux habituels (achats,
              ventes, banque, opérations diverses, à-nouveaux).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              <SummaryRow label="Société">
                <CompanyNameWithForm name={values.name || 'Sans nom'} legalType={legalType} nameClassName="font-medium" />
                {legalType ? <span className="text-muted-foreground block text-xs">{legalFormName(legalType)}</span> : null}
              </SummaryRow>
              <SummaryRow label="SIREN">
                <span className="num font-mono">{sirenValue.replace(/(\d{3})(?=\d)/g, '$1 ')}</span>
              </SummaryRow>
              {values.headOffice?.street || values.headOffice?.city ? (
                <SummaryRow label="Siège social">
                  {[values.headOffice?.street, values.headOffice?.street2, [values.headOffice?.postalCode, values.headOffice?.city].filter(Boolean).join(' ')]
                    .filter(Boolean)
                    .join(', ')}
                </SummaryRow>
              ) : null}
              <SummaryRow label="Premier exercice">
                Du {formatIsoDateFr(fiscalYear.startDate)} au {formatIsoDateFr(fiscalYear.endDate)} ({fiscalCheck.months} mois)
                {fiscalYear.isFirst ? ', premier exercice de la société' : ''}
              </SummaryRow>
              <SummaryRow label="TVA">{values.vatRegime ? VAT_LABELS[values.vatRegime as VatOption['value']] ?? values.vatRegime : 'À choisir'}</SummaryRow>
              <SummaryRow label="Impôt sur les sociétés">
                {values.corporateTaxRegime === null
                  ? "Pas d'impôt sur les sociétés"
                  : (corporateTaxOptions.find((o) => o.value === values.corporateTaxRegime)?.label ?? 'À choisir')}
              </SummaryRow>
              {!isIndividual && capitalCents !== null ? (
                <SummaryRow label="Capital">
                  {formatAmount(capitalCents / 100)} ({values.totalShares} parts de {formatAmount((values.shareNominalValueCents ?? 0) / 100)})
                </SummaryRow>
              ) : null}
              {!isIndividual && (values.shareholders?.length ?? 0) > 0 ? (
                <SummaryRow label="Associés">
                  <ul className="space-y-0.5">
                    {values.shareholders?.map((s, i) => (
                      <li key={i}>
                        {[s.firstName, s.name].filter(Boolean).join(' ')} : <span className="num">{s.numberOfShares}</span> parts
                      </li>
                    ))}
                  </ul>
                </SummaryRow>
              ) : null}
            </dl>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        {step === 0 ? (
          <Button asChild variant="outline">
            <Link href="/companies">Annuler</Link>
          </Button>
        ) : (
          <Button type="button" variant="outline" onClick={back} disabled={submitting}>
            <ArrowLeft aria-hidden />
            Retour
          </Button>
        )}
        {step < STEPS.length - 1 ? (
          <Button type="submit" disabled={step === 1 && fiscalCheck.errors.length > 0}>
            Continuer
            <ArrowRight aria-hidden />
          </Button>
        ) : (
          <Button type="submit" loading={submitting}>
            <Check aria-hidden />
            Créer la société
          </Button>
        )}
      </div>
    </form>
  )
}
