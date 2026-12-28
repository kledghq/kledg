'use client'

import { useState, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { formatDisplayDate, useConfirm } from '@/components/shared'
import { calendarDayOf, isoDateToLocal, localDateToIso } from '@/lib/utils/date'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { DatePicker } from '@/components/ui/date-picker'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { toast } from 'sonner'
import { Plus, Trash2, Edit, Loader2 } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { AmountInput } from '@/components/ui/amount-input'
import * as Cgi_50_0 from '@kledg/law/Cgi_50_0'
import * as Cgi_261 from '@kledg/law/Cgi_261'
import * as Ordonnance_2025_1247_49 from '@kledg/law/Ordonnance_2025_1247_49'
import { date, textInForce, UNIT, type CDate } from '@kledg/law/valeurs'
import { lawToday } from '@/lib/utils/law-format'
import { simplifiedVatRegimeAvailability } from '@/lib/companies/simplified-vat-regime'

/** Main activity that sets the turnover ceilings of the regimes (CGI art. 302 septies A bis and 50-0). */
type MainActivity = 'sales_lodging' | 'other'
interface YearTurnover {
  salesCents: number
  touristLettingsCents?: number
  otherCents: number
}
/** Turnover by category of the two calendar years before the micro regime (CGI art. 50-0, 1). */
interface MicroTurnover {
  previousYear: YearTurnover
  yearBefore: YearTurnover
}
type YearTurnoverForm = { sales: number | null; touristLettings: number | null; other: number | null }
const EMPTY_YEAR: YearTurnoverForm = { sales: null, touristLettings: null, other: null }
const yearForm = (year: YearTurnover | undefined): YearTurnoverForm => (year ? { sales: year.salesCents, touristLettings: year.touristLettingsCents ?? null, other: year.otherCents } : EMPTY_YEAR)
const yearBody = (year: YearTurnoverForm): YearTurnover => ({ salesCents: year.sales ?? 0, ...(year.touristLettings ? { touristLettingsCents: year.touristLettings } : {}), otherCents: year.other ?? 0 })
const yearTyped = (year: YearTurnoverForm) => year.sales !== null || year.touristLettings !== null || year.other !== null

const mainActivities: Array<{ value: MainActivity; label: string }> = [
  { value: 'sales_lodging', label: 'Vente de marchandises, restauration, hébergement' },
  { value: 'other', label: 'Prestations de services et autres activités' },
]

const TURNOVER_FIELDS: Array<{ key: keyof YearTurnoverForm; label: string }> = [
  { key: 'sales', label: 'Ventes et hébergement' },
  { key: 'touristLettings', label: 'Meublés de tourisme non classés' },
  { key: 'other', label: 'Prestations de services' },
]

interface TaxRegimeHistoryItem {
  id: string
  regimeType: 'vat' | 'corporateTax'
  regime: string
  startDate: string
  endDate: string | null
  notes: string | null
  isVatExempt?: boolean
  vatExemptReason?: string | null
  establishmentId?: string | null
  mainActivity?: MainActivity | null
  microTurnover?: MicroTurnover | null
  establishment?: {
    id: string
    siret: string
    name: string | null
  } | null
}

interface TaxRegimeHistoryProps {
  companyId: string
}

/** VAT regimes of the picker; the réel simplifié is offered only while it exists on the start date (simplifiedVatRegimeAvailability). */
const vatRegimes = [
  { value: 'normal', label: 'Régime normal' },
  { value: 'simplified', label: 'Régime simplifié' },
  { value: 'mini_real', label: 'Régime mini-réel' },
  { value: 'franchise', label: 'Franchise en base' },
  { value: 'real', label: 'Régime réel' },
]

const corporateTaxRegimes = [
  { value: 'normal', label: 'Régime normal' },
  { value: 'simplified', label: 'Régime simplifié' },
  { value: 'micro', label: 'Micro-entreprise (EI, EURL d’un associé personne physique)' },
  // Bénéfice imposé à l'impôt sur le revenu (EURL d'une personne physique, SNC, SARL de famille...): lib/companies/profit-taxation.ts
  { value: 'income_tax', label: 'Impôt sur le revenu (pas d’IS)' },
]

/** Grounds of VAT exemption of the picker; the text is stored as the reason (the provisions are read from the law below). */
const vatExemptReasons = [
  // Enseignement et formation (art. 261 CGI, 4°-4°)
  { value: 'Enseignement scolaire, universitaire ou technique', label: 'Enseignement scolaire, universitaire ou technique' },
  { value: 'Formation professionnelle continue', label: 'Formation professionnelle continue' },
  { value: 'Organisme de formation (avec attestation)', label: 'Organisme de formation (avec attestation)' },
  { value: 'Enseignement à distance', label: 'Enseignement à distance' },
  { value: 'Cours ou leçons particuliers', label: 'Cours ou leçons particuliers' },
  { value: 'Formation agricole', label: 'Formation agricole' },
  // Activités médicales et de santé
  { value: 'Activités médicales et paramédicales', label: 'Activités médicales et paramédicales' },
  { value: 'Établissement de santé / Hospitalisation', label: 'Établissement de santé / Hospitalisation' },
  // Activités financières
  { value: 'Activités bancaires et financières', label: 'Activités bancaires et financières' },
  { value: 'Activités d\'assurance', label: 'Activités d\'assurance' },
  // Autres exonérations
  { value: 'Export / Opérations intracommunautaires', label: 'Export / Opérations intracommunautaires' },
  { value: 'Activités immobilières exonérées', label: 'Activités immobilières exonérées' },
  // PRODUCT: the non-profit ground (CGI art. 261, 7) is kept as a stored reason with no provision: a SASU, which shares its profits, cannot meet its conditions of disinterested management
  { value: 'Organisme à but non lucratif', label: 'Organisme à but non lucratif' },
  { value: 'Autre', label: 'Autre (à préciser)' },
]

type ExemptOperation = 'vocational_training' | 'credit' | 'money_transfer' | 'insurance' | 'insurance_intermediation' | 'bare_rental'
type ExemptGround = 'school_or_higher' | 'university' | 'distance' | 'agricultural' | 'private_lessons' | 'care' | 'hospital' | 'export' | 'intra_eu'

/** The operations and grounds a reason of the picker stands for (the reasons stay the stored text). */
const EXEMPT_OPERATIONS: Record<string, (ExemptOperation | ExemptGround)[]> = {
  'Enseignement scolaire, universitaire ou technique': ['school_or_higher', 'university'],
  'Formation professionnelle continue': ['vocational_training'],
  'Organisme de formation (avec attestation)': ['vocational_training'],
  'Enseignement à distance': ['distance'],
  'Cours ou leçons particuliers': ['private_lessons'],
  'Formation agricole': ['agricultural'],
  'Activités médicales et paramédicales': ['care'],
  'Établissement de santé / Hospitalisation': ['hospital'],
  'Activités bancaires et financières': ['credit', 'money_transfer'],
  "Activités d'assurance": ['insurance', 'insurance_intermediation'],
  'Activités immobilières exonérées': ['bare_rental'],
  'Export / Opérations intracommunautaires': ['export', 'intra_eu'],
}

/**
 * The provision that exempts an operation, CIBS from 2027 and CGI until
 * 2026, by the code of Ordonnance_2025_1247_49.exoneration (CGI art. 261,
 * 4, 4° a, 261 C and 261 D, 2°; CIBS art. L213-93, L213-129, L213-137,
 * L213-140, L231-28).
 */
const PROVISIONS: Record<ExemptOperation, { operation: Ordonnance_2025_1247_49.OperationExoneree; cibs: string; cgi: string }> = {
  vocational_training: { operation: Ordonnance_2025_1247_49.OperationExoneree.FormationProfessionnelleContinue(true), cibs: 'article L. 213-93 du CIBS', cgi: 'article 261, 4, 4° a du CGI' },
  credit: { operation: Ordonnance_2025_1247_49.OperationExoneree.Credit(UNIT), cibs: 'article L. 213-137, 1° du CIBS', cgi: 'article 261 C, 1°, a du CGI' },
  money_transfer: { operation: Ordonnance_2025_1247_49.OperationExoneree.TransfertDArgent(false), cibs: 'article L. 213-140 du CIBS', cgi: 'article 261 C, 1°, c du CGI' },
  insurance: { operation: Ordonnance_2025_1247_49.OperationExoneree.Assurance(UNIT), cibs: 'article L. 213-129, 1° du CIBS', cgi: 'article 261 C, 2° du CGI' },
  insurance_intermediation: { operation: Ordonnance_2025_1247_49.OperationExoneree.Assurance(UNIT), cibs: 'article L. 213-129, 2° du CIBS', cgi: 'article 261 C, 2° du CGI' },
  bare_rental: { operation: Ordonnance_2025_1247_49.OperationExoneree.LocationNue(UNIT), cibs: 'article L. 231-28 du CIBS', cgi: 'article 261 D, 2° du CGI' },
}

const M = Ordonnance_2025_1247_49.MotifDExoneration

/**
 * The ground of an exemption read by Ordonnance_2025_1247_49.exonerationDuMotif
 * (CGI art. 261, 4, 1°, 1° bis and 4°, 262, 262 ter until 2026; CIBS art.
 * L213-13, L213-14, L213-87, L213-88, L213-89, L213-91, L213-96, L213-98 from
 * 2027), and the provision of each code.
 * PRODUCT: picking a ground says the company meets its conditions (a
 * covered establishment, care with a therapeutic
 * aim by a regulated profession; for hospitalisation, a private health
 * establishment holding the authorisation that gives care with a therapeutic
 * aim); an export is the goods carried out of the
 * Union by the seller for a customer established abroad, an intra-EU supply
 * one to a customer identified in another member state who gave its number.
 * Private lessons are exempt only when a natural person gives them on their
 * own account (CGI 261, 4, 4° b; CIBS L213-91): a company never meets it, so
 * the law is asked with false and shows no provision.
 */
const GROUNDS: Record<ExemptGround, { motif: Ordonnance_2025_1247_49.MotifDExoneration; cibs: string; cgi: string }> = {
  school_or_higher: { motif: M.EnseignementScolaireOuSuperieur(true), cibs: 'article L. 213-87 du CIBS', cgi: 'article 261, 4, 4° a du CGI' },
  university: { motif: M.EnseignementUniversitaire(true), cibs: 'article L. 213-88 du CIBS', cgi: 'article 261, 4, 4° a du CGI' },
  distance: { motif: M.EnseignementADistance(true), cibs: 'article L. 213-87 du CIBS', cgi: 'article 261, 4, 4° a du CGI' },
  agricultural: { motif: M.EnseignementAgricole(true), cibs: 'article L. 213-89 du CIBS', cgi: 'article 261, 4, 4° a du CGI' },
  private_lessons: { motif: M.LeconsParticulieres(false), cibs: 'article L. 213-91 du CIBS', cgi: 'article 261, 4, 4° b du CGI' },
  care: { motif: M.SoinsAuxPersonnes({ praticien: Cgi_261.Praticien.ProfessionMedicaleOuParamedicale(UNIT), finaliteTherapeutique: true }), cibs: 'article L. 213-98 du CIBS', cgi: 'article 261, 4, 1° du CGI' },
  hospital: { motif: M.SoinsEnEtablissementDeSante({ etablissementPrive: true, titulaireDeLAutorisation: true, finaliteTherapeutique: true }), cibs: 'article L. 213-96, 1° du CIBS', cgi: 'article 261, 4, 1° bis du CGI' },
  export: { motif: M.LivraisonALExportation({ transportParLeFournisseur: true, destinataireEtabliEnFrance: false, moyenDeTransportAUsagePrive: false }), cibs: 'article L. 213-14 du CIBS', cgi: 'article 262, I du CGI' },
  intra_eu: {
    motif: M.LivraisonIntracommunautaire({
      transfert: false,
      destinataireAssujettiOuPersonneMorale: true,
      destinataireIdentifieDansUnAutreEtatMembre: true,
      numeroCommunique: true,
      declareAuGuichetUnique: false,
      etatRecapitulatifManquant: false,
      destinataireSansActiviteReelle: false,
      fournisseurEnFranchise: false,
      destinataireDuRegimeDerogatoire: false,
      produitSoumisAAcciseOuMoyenDeTransportNeuf: false,
      revendeurSousRegimeDeLaMarge: false,
    }),
    cibs: 'article L. 213-13 du CIBS',
    cgi: 'article 262 ter, I du CGI',
  },
}

const isOperation = (x: ExemptOperation | ExemptGround): x is ExemptOperation => x in PROVISIONS

/** The provision of an exempt operation or ground on `d`, null when no code holds it (or the ground does not exempt). */
function provisionOn(op: ExemptOperation | ExemptGround, d: CDate): string | null {
  if (isOperation(op)) {
    const p = PROVISIONS[op]
    const { code } = Ordonnance_2025_1247_49.exoneration({ dateAppreciationIn: d, operationIn: p.operation })
    return code.tag === 'AucunCode' ? null : code.tag === 'CodeDesImpositionsSurLesBiensEtServices' ? p.cibs : p.cgi
  }
  const g = GROUNDS[op]
  const { code, exoneree } = Ordonnance_2025_1247_49.exonerationDuMotif({ dateAppreciationIn: d, motifIn: g.motif })
  if (code.tag === 'AucunCode' || !exoneree) return null
  return code.tag === 'CodeDesImpositionsSurLesBiensEtServices' ? g.cibs : g.cgi
}

/** The provisions of a reason on `day` and the invoice mention (CGI ann. II art. 242 nonies A, I, 12°); null when the law holds none for that reason. */
function exemptionProvisions(reason: string, day: string): { provisions: string | null; mention: string } | null {
  const operations = EXEMPT_OPERATIONS[reason]
  if (!operations) return null
  const d = date(day)
  const held = operations.flatMap((op) => provisionOn(op, d) ?? [])
  if (held.length === 0) return { provisions: null, mention: '' }
  return { provisions: [...new Set(held)].join(', '), mention: `Exonération de TVA, ${held[0]}` }
}

/** A stored calendar day (midnight UTC), or "En cours" for an open period. */
function formatDate(dateString: string | null): string {
  if (!dateString) return 'En cours'
  return formatDisplayDate(dateString, 'long')
}

function getRegimeLabel(regimeType: string, regime: string): string {
  if (regimeType === 'vat') {
    return vatRegimes.find((r) => r.value === regime)?.label || regime
  }
  return corporateTaxRegimes.find((r) => r.value === regime)?.label || regime
}

export function TaxRegimeHistory({ companyId }: TaxRegimeHistoryProps) {
  const [vatHistory, setVatHistory] = useState<TaxRegimeHistoryItem[]>([])
  const [corporateTaxHistory, setCorporateTaxHistory] = useState<
    TaxRegimeHistoryItem[]
  >([])
  const [loading, setLoading] = useState(true)
  const { confirm, dialog: confirmDialog } = useConfirm()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingRegime, setEditingRegime] = useState<
    TaxRegimeHistoryItem | null
  >(null)
  const [formData, setFormData] = useState({
    regimeType: 'vat' as 'vat' | 'corporateTax',
    regime: '',
    startDate: undefined as Date | undefined,
    notes: '',
    isVatExempt: false,
    vatExemptReason: '',
    customVatExemptReason: '',
    establishmentId: undefined as string | undefined,
    mainActivity: '' as MainActivity | '',
    previousYear: EMPTY_YEAR,
    yearBefore: EMPTY_YEAR,
  })
  const [establishments, setEstablishments] = useState<Array<{ id: string; siret: string; name: string | null }>>([])
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    loadHistory()
    loadEstablishments()
  }, [companyId])

  async function loadEstablishments() {
    try {
      const response = await fetch(`/api/companies/${companyId}/establishments`)
      if (response.ok) {
        const data = await response.json()
        setEstablishments(data)
      }
    } catch (error) {
      // Silently fail, establishments are optional
    }
  }

  async function loadHistory() {
    try {
      setLoading(true)
      const [vatResponse, corporateTaxResponse] = await Promise.all([
        fetch(`/api/companies/${companyId}/tax-regimes?regimeType=vat`),
        fetch(
          `/api/companies/${companyId}/tax-regimes?regimeType=corporateTax`
        ),
      ])

      if (vatResponse.ok) {
        const vatData = await vatResponse.json()
        setVatHistory(vatData)
      }

      if (corporateTaxResponse.ok) {
        const corporateTaxData = await corporateTaxResponse.json()
        setCorporateTaxHistory(corporateTaxData)
      }
    } catch (error) {
      toast.error('Erreur lors du chargement de l\'historique')
    } finally {
      setLoading(false)
    }
  }

  function openAddDialog(regimeType: 'vat' | 'corporateTax') {
    setEditingRegime(null)
    setFormData({
      regimeType,
      regime: '',
      startDate: undefined,
      notes: '',
      isVatExempt: false,
      vatExemptReason: '',
      customVatExemptReason: '',
      establishmentId: undefined,
      mainActivity: '',
      previousYear: EMPTY_YEAR,
      yearBefore: EMPTY_YEAR,
    })
    setDialogOpen(true)
  }

  function openEditDialog(regime: TaxRegimeHistoryItem) {
    setEditingRegime(regime)
    const reason = regime.vatExemptReason || ''
    const isStandardReason = vatExemptReasons.some(r => r.value === reason)
    setFormData({
      regimeType: regime.regimeType,
      regime: regime.regime,
      // The picker works in local time: local midnight of the stored day.
      startDate: isoDateToLocal(calendarDayOf(regime.startDate) ?? ''),
      notes: regime.notes || '',
      isVatExempt: regime.isVatExempt || false,
      vatExemptReason: isStandardReason ? reason : 'Autre',
      customVatExemptReason: isStandardReason ? '' : reason,
      establishmentId: regime.establishmentId || undefined,
      mainActivity: regime.mainActivity ?? '',
      previousYear: yearForm(regime.microTurnover?.previousYear),
      yearBefore: yearForm(regime.microTurnover?.yearBefore),
    })
    setDialogOpen(true)
  }

  async function handleSubmit() {
    if (!formData.regime || !formData.startDate) {
      toast.error('Veuillez remplir tous les champs requis')
      return
    }

    if (formData.regimeType === 'vat' && formData.regime === 'simplified') {
      const simplified = simplifiedVatRegimeAvailability({ start: localDateToIso(formData.startDate) })
      if (!simplified.offered) {
        toast.error(simplified.note ?? 'Le réel simplifié de TVA ne s’applique plus à cette date.')
        return
      }
    }

    if (formData.isVatExempt && formData.regimeType === 'vat') {
      if (!formData.vatExemptReason) {
        toast.error('Veuillez sélectionner une raison d\'exonération')
        return
      }
      if (formData.vatExemptReason === 'Autre' && !formData.customVatExemptReason.trim()) {
        toast.error('Veuillez préciser la raison de l\'exonération')
        return
      }
    }

    // Corporate tax only: the main activity, and for the micro regime the turnover typed (null clears a stored one)
    const corporate = formData.regimeType === 'corporateTax'
    const microTyped = formData.regime === 'micro' && (yearTyped(formData.previousYear) || yearTyped(formData.yearBefore))
    const turnoverFields = corporate
      ? {
          mainActivity: formData.mainActivity || null,
          microTurnover: microTyped ? { previousYear: yearBody(formData.previousYear), yearBefore: yearBody(formData.yearBefore) } : null,
        }
      : {}

    setSubmitting(true)
    try {
      if (editingRegime) {
        // Mise à jour
        const response = await fetch(`/api/companies/${companyId}/tax-regimes`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: editingRegime.id,
            regime: formData.regime,
            startDate: localDateToIso(formData.startDate),
            notes: formData.notes || null,
            isVatExempt: formData.regimeType === 'vat' ? formData.isVatExempt : false,
            vatExemptReason: formData.regimeType === 'vat' && formData.isVatExempt 
              ? (formData.vatExemptReason === 'Autre' ? formData.customVatExemptReason : formData.vatExemptReason)
              : null,
            establishmentId: formData.regimeType === 'vat' && formData.isVatExempt ? formData.establishmentId || null : null,
            ...turnoverFields,
          }),
        })

        if (response.ok) {
          toast.success('Régime mis à jour avec succès')
          setDialogOpen(false)
          loadHistory()
        } else {
          const error = await response.json()
          toast.error(error.error || 'Erreur lors de la mise à jour')
        }
      } else {
        // Création
        const response = await fetch(
          `/api/companies/${companyId}/tax-regimes`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              regimeType: formData.regimeType,
              regime: formData.regime,
              startDate: localDateToIso(formData.startDate),
              notes: formData.notes || null,
              isVatExempt: formData.regimeType === 'vat' ? formData.isVatExempt : false,
              vatExemptReason: formData.regimeType === 'vat' && formData.isVatExempt 
                ? (formData.vatExemptReason === 'Autre' ? formData.customVatExemptReason : formData.vatExemptReason)
                : null,
              establishmentId: formData.regimeType === 'vat' && formData.isVatExempt ? formData.establishmentId || null : null,
              ...turnoverFields,
            }),
          }
        )

        if (response.ok) {
          toast.success('Régime ajouté avec succès')
          setDialogOpen(false)
          loadHistory()
        } else {
          const error = await response.json()
          toast.error(error.error || 'Erreur lors de l\'ajout')
        }
      }
    } catch (error) {
      toast.error('Erreur lors de l\'enregistrement')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDelete(id: string) {
    const ok = await confirm({
      title: 'Supprimer ce régime ?',
      description: "La période correspondante n'aura plus de régime enregistré dans l'historique.",
      confirmLabel: 'Supprimer',
    })
    if (!ok) return

    try {
      const response = await fetch(
        `/api/companies/${companyId}/tax-regimes?id=${id}`,
        {
          method: 'DELETE',
        }
      )

      if (response.ok) {
        toast.success('Régime supprimé avec succès')
        loadHistory()
      } else {
        const error = await response.json()
        toast.error(error.error || 'Erreur lors de la suppression')
      }
    } catch (error) {
      toast.error('Erreur lors de la suppression')
    }
  }

  // Loi n° 2025-127, art. 38, VI: no réel simplifié of VAT for a period starting after its end
  const simplifiedVat = formData.regimeType === 'vat' && formData.startDate ? simplifiedVatRegimeAvailability({ start: localDateToIso(formData.startDate) }) : null
  // CGI art. 50-0, 1: the 1° bis (unclassified tourist lettings) exists only in the versions whose ceilings carry it (Cgi_50_0.plafondsMicro)
  const microStart = formData.startDate ? localDateToIso(formData.startDate) : null
  const microDay = microStart ? `${microStart.slice(0, 4)}-12-31` : null
  const micro = microDay && textInForce(Cgi_50_0, microDay) ? Cgi_50_0.plafondsMicro({ dateAppreciationIn: date(microDay) }) : null
  const turnoverFields = micro && !micro.categorieMeublesDeTourisme ? TURNOVER_FIELDS.filter((f) => f.key !== 'touristLettings') : TURNOVER_FIELDS
  const currentRegimes =
    formData.regimeType === 'vat'
      ? vatRegimes.filter((r) => r.value !== 'simplified' || simplifiedVat === null || simplifiedVat.offered || formData.regime === 'simplified')
      : corporateTaxRegimes

  return (
    <div className="space-y-8">
      {/* Historique TVA */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 basis-64">
              <CardTitle>Historique des régimes de TVA</CardTitle>
              <CardDescription>
                Gérez l'historique des régimes de TVA de la société
              </CardDescription>
            </div>
            <Button
              size="sm"
              onClick={() => openAddDialog('vat')}
            >
              <Plus className="mr-2 h-4 w-4" />
              Ajouter un régime
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : vatHistory.length === 0 ? (
            <p className="text-muted-foreground text-center py-8">
              Aucun régime de TVA enregistré
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Régime</TableHead>
                  <TableHead>Date de début</TableHead>
                  <TableHead>Date de fin</TableHead>
                  <TableHead>Exonération TVA</TableHead>
                  <TableHead>Notes</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {vatHistory.map((regime) => (
                  <TableRow key={regime.id}>
                    <TableCell className="font-medium">
                      {getRegimeLabel('vat', regime.regime)}
                    </TableCell>
                    <TableCell>{formatDate(regime.startDate)}</TableCell>
                    <TableCell>{formatDate(regime.endDate)}</TableCell>
                    <TableCell>
                      {regime.isVatExempt ? (
                        <div className="space-y-1">
                          <div className="text-sm font-medium">Oui</div>
                          {regime.vatExemptReason && (
                            <div className="text-xs text-muted-foreground">{regime.vatExemptReason}</div>
                          )}
                          {regime.establishment && (
                            <div className="text-xs text-muted-foreground">
                              Établissement&nbsp;: {regime.establishment.name || regime.establishment.siret}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">Non</span>
                      )}
                    </TableCell>
                    <TableCell className="max-w-xs truncate">
                      {regime.notes || '-'}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => openEditDialog(regime)}
                          aria-label="Modifier"
                          title="Modifier"
                        >
                          <Edit aria-hidden />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleDelete(regime.id)}
                          aria-label="Supprimer"
                          title="Supprimer"
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Historique IS */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 basis-64">
              <CardTitle>Historique des régimes d'IS</CardTitle>
              <CardDescription>
                Gérez l'historique des régimes d'impôt sur les sociétés
              </CardDescription>
            </div>
            <Button
              size="sm"
              onClick={() => openAddDialog('corporateTax')}
            >
              <Plus className="mr-2 h-4 w-4" />
              Ajouter un régime
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : corporateTaxHistory.length === 0 ? (
            <p className="text-muted-foreground text-center py-8">
              Aucun régime d'IS enregistré
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Régime</TableHead>
                  <TableHead>Date de début</TableHead>
                  <TableHead>Date de fin</TableHead>
                  <TableHead>Notes</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {corporateTaxHistory.map((regime) => (
                  <TableRow key={regime.id}>
                    <TableCell className="font-medium">
                      {getRegimeLabel('corporateTax', regime.regime)}
                      {regime.mainActivity ? (
                        <span className="text-muted-foreground block text-xs font-normal">
                          {mainActivities.find((a) => a.value === regime.mainActivity)?.label}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell>{formatDate(regime.startDate)}</TableCell>
                    <TableCell>{formatDate(regime.endDate)}</TableCell>
                    <TableCell className="max-w-xs truncate">
                      {regime.notes || '-'}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => openEditDialog(regime)}
                          aria-label="Modifier"
                          title="Modifier"
                        >
                          <Edit aria-hidden />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => handleDelete(regime.id)}
                          aria-label="Supprimer"
                          title="Supprimer"
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Dialog pour ajouter/modifier */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingRegime ? 'Modifier le régime' : 'Ajouter un régime'}
            </DialogTitle>
            <DialogDescription>
              {editingRegime
                ? 'Modifiez les informations du régime'
                : 'Ajoutez un nouveau régime fiscal'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Type de régime</Label>
              <Select
                value={formData.regimeType}
                onValueChange={(value) =>
                  setFormData({
                    ...formData,
                    regimeType: value as 'vat' | 'corporateTax',
                    regime: '',
                  })
                }
                disabled={!!editingRegime}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="vat">TVA</SelectItem>
                  <SelectItem value="corporateTax">Impôt sur les sociétés</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Régime *</Label>
              <Select
                value={formData.regime}
                onValueChange={(value) =>
                  setFormData({ ...formData, regime: value })
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Sélectionner un régime" />
                </SelectTrigger>
                <SelectContent>
                  {currentRegimes.map((regime) => (
                    <SelectItem key={regime.value} value={regime.value}>
                      {regime.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Date de début *</Label>
              <DatePicker
                date={formData.startDate}
                onDateChange={(date) =>
                  setFormData({ ...formData, startDate: date })
                }
                placeholder="Sélectionner la date de début"
              />
              {simplifiedVat?.note && (formData.regime === 'simplified' || !simplifiedVat.offered) ? (
                <p className={simplifiedVat.offered ? 'text-muted-foreground text-sm' : 'text-destructive text-sm'}>{simplifiedVat.note}</p>
              ) : null}
            </div>

            {/* Exonération de TVA (uniquement pour les régimes TVA) */}
            {formData.regimeType === 'vat' && (
              <>
                <div className="space-y-2">
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="isVatExempt"
                      checked={formData.isVatExempt}
                      onCheckedChange={(checked) =>
                        setFormData({
                          ...formData,
                          isVatExempt: checked === true,
                          vatExemptReason: checked && !formData.vatExemptReason ? 'Organisme de formation (avec attestation)' : (checked ? formData.vatExemptReason : ''),
                          customVatExemptReason: checked ? formData.customVatExemptReason : '',
                          establishmentId: checked ? formData.establishmentId : undefined,
                        })
                      }
                    />
                    <Label htmlFor="isVatExempt" className="text-sm font-normal cursor-pointer">
                      Exonération de TVA
                    </Label>
                  </div>
                </div>

                {formData.isVatExempt && (
                  <div className="ml-6 space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="vatExemptReason">Raison de l'exonération *</Label>
                      <Select
                        value={formData.vatExemptReason}
                        onValueChange={(value) =>
                          setFormData({
                            ...formData,
                            vatExemptReason: value,
                            customVatExemptReason: value === 'Autre' ? formData.customVatExemptReason : '',
                          })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Sélectionner une raison" />
                        </SelectTrigger>
                        <SelectContent>
                          {vatExemptReasons.map((reason) => (
                            <SelectItem key={reason.value} value={reason.value}>
                              {reason.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {(() => {
                        const law = exemptionProvisions(formData.vatExemptReason, formData.startDate ? localDateToIso(formData.startDate) : lawToday())
                        if (!law) return null
                        return (
                          <p className="text-muted-foreground text-xs">
                            {law.provisions ? `Exonération prévue par ${law.provisions}.` : 'Article de l’exonération : non disponible dans @kledg/law à cette date.'}
                            {law.mention ? ` Mention sur les factures : « ${law.mention} ».` : ''}
                          </p>
                        )
                      })()}
                      {formData.vatExemptReason === 'Autre' && (
                        <Input
                          id="customVatExemptReason"
                          value={formData.customVatExemptReason}
                          onChange={(e) =>
                            setFormData({ ...formData, customVatExemptReason: e.target.value })
                          }
                          placeholder="Précisez la raison de l'exonération"
                        />
                      )}
                    </div>

                    {establishments.length > 0 && (
                      <div className="space-y-2">
                        <Label htmlFor="establishmentId">Établissement concerné</Label>
                        <Select
                          value={formData.establishmentId || 'all'}
                          onValueChange={(value) =>
                            setFormData({
                              ...formData,
                              establishmentId: value === 'all' ? undefined : value,
                            })
                          }
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Sélectionner un établissement" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="all">Tous les établissements</SelectItem>
                            {establishments.map((est) => (
                              <SelectItem key={est.id} value={est.id}>
                                {est.name || est.siret}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">
                          Si aucun établissement n'est sélectionné, l'exonération s'applique à tous les établissements.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {/* Main activity and micro turnover (corporate tax regimes only) */}
            {formData.regimeType === 'corporateTax' && (
              <div className="space-y-2">
                <Label htmlFor="regime-main-activity">Activité principale</Label>
                <Select
                  value={formData.mainActivity || 'unknown'}
                  onValueChange={(value) =>
                    setFormData({ ...formData, mainActivity: value === 'unknown' ? '' : (value as MainActivity) })
                  }
                >
                  <SelectTrigger id="regime-main-activity">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unknown">Non renseignée</SelectItem>
                    {mainActivities.map((activity) => (
                      <SelectItem key={activity.value} value={activity.value}>
                        {activity.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  Elle fixe le seuil de chiffre d&apos;affaires du régime simplifié (CGI, art. 302 septies A bis).
                </p>
              </div>
            )}
            {formData.regimeType === 'corporateTax' && formData.regime === 'micro' && (
              <fieldset className="space-y-3">
                <legend className="text-sm font-medium">Chiffre d&apos;affaires hors taxes par catégorie</legend>
                <p className="text-xs text-muted-foreground">
                  Le régime micro ne s&apos;applique que sous les seuils de l&apos;article 50-0 du CGI, l&apos;année précédente ou celle d&apos;avant. Ramenez à douze mois une année incomplète. Laissez vide pour ne pas contrôler.
                </p>
                {([
                  { key: 'previousYear', label: 'Année civile précédente' },
                  { key: 'yearBefore', label: 'Année civile d’avant' },
                ] as const).map((year) => (
                  <div key={year.key} className="space-y-1">
                    <p className="text-sm">{year.label}</p>
                    <div className="grid gap-2 sm:grid-cols-3">
                      {turnoverFields.map((field) => (
                        <div key={field.key} className="space-y-1">
                          <Label htmlFor={`regime-${year.key}-${field.key}`} className="text-xs font-normal">
                            {field.label}
                          </Label>
                          <AmountInput
                            id={`regime-${year.key}-${field.key}`}
                            aria-label={`${year.label}, ${field.label}`}
                            value={formData[year.key][field.key]}
                            onValueChange={(cents) =>
                              setFormData({ ...formData, [year.key]: { ...formData[year.key], [field.key]: cents } })
                            }
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </fieldset>
            )}

            <div className="space-y-2">
              <Label>Notes</Label>
              <Textarea
                value={formData.notes}
                onChange={(e) =>
                  setFormData({ ...formData, notes: e.target.value })
                }
                placeholder="Notes optionnelles..."
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDialogOpen(false)}
              disabled={submitting}
            >
              Annuler
            </Button>
            <Button onClick={handleSubmit} disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Enregistrement...
                </>
              ) : editingRegime ? (
                'Enregistrer'
              ) : (
                'Ajouter'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {confirmDialog}
    </div>
  )
}
