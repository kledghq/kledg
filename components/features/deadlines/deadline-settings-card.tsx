'use client'

import * as React from 'react'
import Link from 'next/link'
import { CalendarClock, Save } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DateInput } from '@/components/ui/date-input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Field } from '@/components/shared'
import {
  DEFAULT_DEADLINE_SETTINGS,
  VAT_FILING_DAY_MAX,
  VAT_FILING_DAY_MIN,
  defaultVatFilingDay,
  type DeadlineSettings,
  type VatCa3Frequency,
  type VatFranchiseActivity,
  type PeriodAutoLockMode,
  PERIOD_AUTO_LOCK_MAX_DELAY,
} from '@/lib/deadlines/settings'
import { feesReturnThreshold } from '@kledg/law'
import * as Cgi287 from '@kledg/law/Cgi_287'
import * as Cgi293B from '@kledg/law/Cgi_293_b'
import * as Cgian439 from '@kledg/law/Cgian4_39'
import * as CibsA16129 from '@kledg/law/Cibs_a161_29'
import * as CibsA16130 from '@kledg/law/Cibs_a161_30'
import * as CibsL2333 from '@kledg/law/Cibs_l233_3'
import { absent, cents, date, integer, money, optional, textInForce, UNIT, type Money, type Option, isoDate } from '@kledg/law/valeurs'
import { delaiDeCloture } from '@kledg/law/Pcg_1031_4'
import * as Ccom_l232_22 from '@kledg/law/Ccom_l232_22'
import * as Cgi1447 from '@kledg/law/Cgi_1447'
import * as Cgi1586ter from '@kledg/law/Cgi_1586_ter'
import * as Cgi1679quinquies from '@kledg/law/Cgi_1679_quinquies'
import { formatEuros, formatLawDay, lawToday } from '@/lib/utils/law-format'
import { instalmentFigures } from '@/components/features/corporate-tax/is-law-figures'
import { ImportVatConditionsFields } from './import-vat-conditions'

type BooleanSetting = 'vatSimplifiedAcomptes' | 'isAcomptes' | 'cfe' | 'cfeAcompte' | 'cfeChanges' | 'das2' | 'cvae' | 'cvaeDue' | 'cvaeAcomptes' | 'accountsFiledOnline' | 'partnersAllLimitedCompanies'

/** "15 juin" of a day (yyyy-mm-dd). */
const dayAndMonth = (day: string) => formatLawDay(day).replace(/\s\d{4}$/, '')

/** The last day of a month (1 to 12) of a year, as yyyy-mm-dd. */
function monthEnd(year: number, month: number): string {
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
}

/** Hint of the simplified-regime VAT instalments: the exemption threshold of CGI art. 287, 3 in force on `today`. */
function vatInstalmentsHint(today: string): string {
  const at = { dateAppreciationIn: date(today), finExerciceTransitoireIn: absent }
  if (Cgi287.texteApplicableRegimeSimplifie(at).texte.tag === 'AucunTexte') return 'Kledg ne connaît pas la règle des acomptes à cette date.'
  const threshold = optional(Cgi287.acomptesRegimeSimplifie({ ...at, taxeDueExercicePrecedentIn: money(0) }).seuilDispense)
  if (threshold === null) return 'Le régime simplifié de TVA ne prévoit plus d’acompte à cette date (loi n° 2025-127, art. 38).'
  return `Désactivez si la TVA de l'année précédente est inférieure à ${formatEuros(cents(threshold))}.`
}

/** Hint of the IS acomptes: the reference tax up to which none is due (CGI art. 1668, 1) on `today`. */
function isInstalmentsHint(today: string): string {
  const figures = instalmentFigures(today)
  if (!figures || figures.exemptUpToCents === null) return 'Désactivez si la société n’a pas d’acompte à payer (CGI, art. 1668)\u00a0: Kledg ne connaît pas le seuil à cette date.'
  return `Désactivez si l'impôt de l'exercice de référence ne dépasse pas ${formatEuros(figures.exemptUpToCents)}\u00a0: l'impôt se paie alors en une fois, au solde (CGI, art. 1668, 1).`
}

/** Hint of the DAS2 filed in `year`: the threshold per beneficiary on the sums paid the year before (BOI-BIC-DECLA-30-70-20, § 140), from feesReturnThreshold. */
function das2Hint(year: number): string {
  const rule = feesReturnThreshold({ paymentYear: year - 1, paidCents: 0 })
  const threshold = rule.applicable ? `plus de ${formatEuros(rule.thresholdCents)}` : 'plus que le seuil de la doctrine (non disponible dans @kledg/law pour cette année)'
  return `Si la société a versé ${threshold} d'honoraires, commissions, courtages, droits d'auteur ou autres rémunérations à un même bénéficiaire en ${year - 1}. Dépôt en ligne uniquement.`
}

/** Hint of the CFE: the receipts threshold of bare lettings (CGI art. 1447, I) of the year. */
function cfeHint(year: number): string {
  const asOf = `${year}-01-01`
  const rule = textInForce(Cgi1447, asOf) ? Cgi1447.locationImmeublesNus({ dateAppreciationIn: date(asOf), usageHabitationIn: false, recettesIn: money(0), dureeMoisIn: integer(12) }) : null
  const threshold = rule ? `pour moins de ${formatEuros(cents(rule.seuil))} de recettes par an` : 'sous le seuil de recettes de la loi'
  return `Désactivez si la société n'exerce pas d'activité professionnelle au sens de la CFE, par exemple une SCI qui loue des locaux nus à usage d'habitation, ou d'autres locaux nus ${threshold} (CGI, art. 1447, I).`
}

/** Label and hint of the CFE instalment (CGI art. 1679 quinquies) of the year. */
function cfeInstalmentCopy(year: number): { label: string; hint: string } {
  const asOf = `${year}-01-01`
  if (!textInForce(Cgi1679quinquies, asOf)) return { label: 'Acompte de CFE', hint: 'Kledg ne connaît pas la règle de l’acompte de CFE pour cette année.' }
  const rule = Cgi1679quinquies.acompteCfe({ dateAppreciationIn: date(asOf), cotisationAnneePrecedenteIn: money(0) })
  return {
    label: rule.dateLimiteConnue ? `Acompte de CFE au ${dayAndMonth(isoDate(rule.dateLimiteAcompte))}` : 'Acompte de CFE',
    hint: `Dû quand la CFE de l'année précédente atteignait ${formatEuros(cents(rule.seuil))}.`,
  }
}

/** Hint of the 1330-CVAE: the turnover threshold of the CVAE (CGI art. 1586 ter) of the year. */
function cvaeHint(year: number): string {
  const asOf = `${year}-01-01`
  const rule = textInForce(Cgi1586ter, asOf) ? Cgi1586ter.assujettissement({ dateAppreciationIn: date(asOf), chiffreAffairesIn: money(0) }) : null
  return rule ? `Obligatoire au-delà de ${formatEuros(cents(rule.seuil))} de chiffre d'affaires hors taxes.` : 'La CVAE n’est plus due pour cette année (loi n° 2025-127, art. 62).'
}

/** Hint of the online filing of the accounts: the deadlines of C. com. L232-22, on an approval on 30 June. */
function accountsFilingHint(year: number): string {
  const approval = `${year}-06-30`
  if (!textInForce(Ccom_l232_22, approval)) return "Le dépôt électronique laisse plus de temps après l'approbation."
  const deadline = (online: boolean) => isoDate(Ccom_l232_22.depotDesComptes({ dateAppreciationIn: date(approval), depotElectroniqueIn: online }).dateLimite)
  return `Le dépôt électronique laisse plus de temps après l'approbation\u00a0: pour des comptes approuvés le ${formatLawDay(approval)}, jusqu'au ${formatLawDay(deadline(true))} au lieu du ${formatLawDay(deadline(false))} (Code de commerce, art. L232-21 à L232-23).`
}

/** The CA3 periodicity of CGI art. 287 on `day`, with no turnover nor VAT; null when no version holds. */
function ca3PeriodicityOn(day: string) {
  const text = textInForce(Cgi287, day)
  if (!text) return null
  const r = Cgi287.periodiciteCA3({ dateAppreciationIn: date(day), chiffreAffairesAnneePrecedenteIn: money(0), chiffreAffairesAnneeEnCoursIn: money(0), taxeExigibleAnnuelleIn: money(0), optionMensuelleIn: false })
  const centsOf = (o: Option<Money>) => {
    const v = optional(o)
    return v === null ? null : cents(v)
  }
  const previousYearCents = centsOf(r.seuilAnneePrecedente)
  const currentYearCents = centsOf(r.seuilAnneeEnCours)
  return {
    version: text.version,
    periodicity: r.periodicite.tag === 'Mensuelle' ? 'monthly' : 'quarterly',
    annualVatThresholdCents: centsOf(r.seuilTaxeAnnuelle),
    turnoverThresholds: previousYearCents !== null && currentYearCents !== null ? { previousYearCents, currentYearCents } : null,
  }
}

/** The CA3 periodicity rule of the version in force on `day` (CGI art. 287), in a sentence. */
function ca3RuleText(rule: NonNullable<ReturnType<typeof ca3PeriodicityOn>>, year: number): string | null {
  if (rule.annualVatThresholdCents !== null) return `En ${year}, mensuelle par défaut au réel normal, trimestrielle si la TVA annuelle est inférieure à ${formatEuros(rule.annualVatThresholdCents)}.`
  if (rule.turnoverThresholds) return `En ${year}, la déclaration CA3 est trimestrielle quand le chiffre d’affaires ne dépasse pas ${formatEuros(rule.turnoverThresholds.previousYearCents)} l’année précédente et ${formatEuros(rule.turnoverThresholds.currentYearCents)} l’année en cours, mensuelle au-delà.`
  return null
}

/** CA3 frequency: the options and the hint, from ca3Periodicity this year and next year. */
function frequencyCopy(today: string): { options: Array<{ value: VatCa3Frequency; label: string }>; hint: string } {
  const year = Number(today.slice(0, 4))
  const now = ca3PeriodicityOn(today)
  const next = ca3PeriodicityOn(`${year + 1}-01-01`)
  const nowText = now ? ca3RuleText(now, year) : null
  const nextText = next ? ca3RuleText(next, year + 1) : null
  const versionChanges = next !== null && (now === null || now.version !== next.version)
  // The version of next year sets turnover thresholds: no turnover yet means quarterly returns by default
  const quarterlyByDefaultNext = versionChanges && next !== null && next.turnoverThresholds !== null && next.periodicity === 'quarterly'
  // LAW-MISSING: the minimum length of the monthly option (four quarters), CGI art. 287, 3 bis: Cgi_287.periodiciteCA3 does not give it.
  const option = "La déclaration mensuelle reste une option, pour quatre trimestres au moins, à exercer auprès du service des impôts (CGI, art. 287, 3 bis)\u00a0: choisissez Mensuelle si la société l’a demandée."
  return {
    options: [
      { value: 'auto', label: quarterlyByDefaultNext ? `Selon la loi (trimestrielle par défaut à partir de ${year + 1})` : 'Selon la loi' },
      { value: 'monthly', label: 'Mensuelle (option)' },
      {
        value: 'quarterly',
        label: now !== null && now.annualVatThresholdCents !== null ? `Trimestrielle (en ${year}\u00a0: TVA annuelle inférieure à ${formatEuros(now.annualVatThresholdCents)})` : 'Trimestrielle',
      },
    ],
    hint: [nowText ?? 'Kledg ne connaît pas la règle de périodicité de la CA3 à cette date.', versionChanges ? nextText?.replace(/^En \d{4}/, `À partir de ${year + 1}`) : null, option].filter(Boolean).join(' '),
  }
}

/** Franchise en base: the ceilings of each activity in force on `today` (CGI art. 293 B; CIBS art. L233-9 from 2027). */
function franchiseOptions(today: string): Array<{ value: VatFranchiseActivity; label: string }> {
  const ceilings = (activity: VatFranchiseActivity) => {
    const general = activity === 'general'
    const nothing = { toutesOperations: money(0), prestationsDeServices: money(0), operationsMetiers: money(0), autresOperations: money(0) }
    const at = { dateAppreciationIn: date(today), territoireIn: true, renonciationIn: false, chiffreAffairesAnneePrecedenteIn: nothing, chiffreAffairesAnneeEnCoursIn: nothing, debutActiviteIn: absent }
    // LAW-IN-KLEDG: the franchise text in force, CIBS art. L233-3 from 2027, CGI art. 293 B before.
    const r = textInForce(CibsL2333, today)
      ? CibsL2333.entrepriseFranchisee({ ...at, activiteIn: (general ? CibsL2333.Activite.Generale : CibsL2333.Activite.AvocatAuteurArtisteInterprete)(UNIT) })
      : textInForce(Cgi293B, today)
        ? Cgi293B.entrepriseFranchisee({ ...at, activiteIn: (general ? Cgi293B.Activite.Generale : Cgi293B.Activite.AvocatAuteurArtisteInterprete)(UNIT) })
        : null
    return r ? { main: formatEuros(cents(r.plafondPrincipal.anneeCivilePrecedente)), secondary: formatEuros(cents(r.plafondSecondaire.anneeCivilePrecedente)) } : null
  }
  const general = ceilings('general')
  const lawyer = ceilings('lawyer_author_performer')
  return [
    { value: 'general', label: general ? `Activité courante (${general.main} et ${general.secondary} pour les services)` : 'Activité courante' },
    { value: 'lawyer_author_performer', label: lawyer ? `Avocat, auteur ou artiste-interprète (${lawyer.main} et ${lawyer.secondary})` : 'Avocat, auteur ou artiste-interprète' },
  ]
}

/** The day of a CA3 with import VAT of a company outside Paris and its inner ring on `today`; null when no text holds. */
function importVatFilingDay(today: string): number | null {
  const d = date(today)
  // LAW-IN-KLEDG: the day of the CA3, CIBS art. A161-29 and A161-30 from 2025, CGI ann. IV art. 39 before.
  if (textInForce(CibsA16129, today)) {
    const base = CibsA16129.jourLimite({ dateAppreciationIn: d, lieuIn: CibsA16129.LieuDepot.AutresDepartements(UNIT), formeIn: CibsA16129.FormeJuridique.SocieteAutreQueSA(UNIT), nomDeAAHIn: false, sirenDeuxPremiersChiffresIn: integer(0) })
    return Number(CibsA16130.jour({ dateAppreciationIn: d, jourA161_29In: base.jourLimite, tvaImportationOuSortieDeSuspensionIn: true }).jourLimite)
  }
  const cgi = textInForce(Cgian439, today)
  if (!cgi || cgi.version === 'Cgian439_2025_01_01') return null
  const day = optional(Cgian439.jourLimite({ dateAppreciationIn: d, lieuIn: Cgian439.LieuImposition.AutresDepartements(UNIT), formeIn: Cgian439.FormeJuridique.SocieteAutreQueSA(UNIT), nomDeAAHIn: false, sirenDeuxPremiersChiffresIn: integer(0), declarationRecapitulativeGroupeIn: false, tvaProduitsPetroliersIn: false, importationsDeclareesIn: true }).jourLimite)
  return day === null ? null : Number(day)
}

/** Hint of the VAT filing day: the range of the grid and the day of a period with import VAT (CIBS art. A161-29), today. */
function vatDayHint(today: string): string {
  const importVatDay = importVatFilingDay(today)
  const importText = importVatDay === null ? '' : ` Une période avec de la TVA à l'importation se déclare le ${importVatDay}.`
  return `Entre le ${VAT_FILING_DAY_MIN} et le ${VAT_FILING_DAY_MAX} du mois suivant selon la forme juridique, le département et le SIREN (CIBS, art. A161-29). Votre jour figure dans votre espace professionnel sur impots.gouv.fr.${importText}`
}

/** Hint of the period lock: PCG art. 1031-4, with the last day to close January (Pcg_1031_4.delaiDeCloture). */
function periodLockHint(today: string): string {
  const year = Number(today.slice(0, 4))
  const january = delaiDeCloture({ finDeLaPeriodeSuivanteIn: date(monthEnd(year, 2)), dateDeClotureEffectiveIn: date(monthEnd(year, 1)) })
  return `Le plan comptable impose de clôturer chaque période au plus tard avant la fin de la suivante (PCG art. 1031-4)\u00a0: janvier ${year} au plus tard le ${formatLawDay(isoDate(january.dernierJourPourCloturer))}. Une période qui contient encore des brouillons n'est pas clôturée\u00a0: la raison est inscrite au journal d'audit. Une période clôturée ne se rouvre pas.`
}

/** The switches, their copy read from @kledg/law on `today`. */
function switchesOf(today: string): Array<{ key: BooleanSetting; label: string; hint: string; forms?: string[] }> {
  const year = Number(today.slice(0, 4))
  const cfeAcompte = cfeInstalmentCopy(year)
  return [
  {
    key: 'isAcomptes',
    label: "Acomptes d'impôt sur les sociétés",
    hint: isInstalmentsHint(today),
  },
  {
    key: 'vatSimplifiedAcomptes',
    label: 'Acomptes de TVA de juillet et décembre (réel simplifié)',
    hint: vatInstalmentsHint(today),
  },
  {
    key: 'cfe',
    label: 'Cotisation foncière des entreprises (CFE)',
    hint: cfeHint(year),
  },
  {
    key: 'cfeAcompte',
    label: cfeAcompte.label,
    hint: cfeAcompte.hint,
  },
  {
    key: 'das2',
    label: 'Déclaration des honoraires (DAS2)',
    hint: das2Hint(year),
  },
  {
    key: 'cvae',
    label: 'Déclaration de valeur ajoutée (1330-CVAE)',
    hint: cvaeHint(year),
  },
  {
    key: 'accountsFiledOnline',
    label: 'Dépôt des comptes au greffe en ligne',
    hint: accountsFilingHint(year),
  },
  {
    key: 'partnersAllLimitedCompanies',
    label: 'Tous les associés en nom sont des SARL ou des sociétés par actions',
    hint: 'La société dépose alors ses comptes au greffe après leur approbation (Code de commerce, art. L232-21). Pour une SCS : tous les commandités.',
    forms: ['SNC', 'SCS'],
  },
  ]
}

const AUTO_LOCK_MODES: Array<{ value: PeriodAutoLockMode; label: string }> = [
  { value: 'off', label: 'Non, je clôture mes périodes moi-même' },
  { value: 'after_vat_filing', label: 'Après chaque déclaration de TVA enregistrée' },
  { value: 'monthly', label: 'Chaque mois, après un délai' },
]

const same = (a: DeadlineSettings, b: DeadlineSettings) => (Object.keys(a) as Array<keyof DeadlineSettings>).every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]))

/**
 * "Échéances" card of the Informations page: what the deadline calendar
 * needs and Kledg cannot know (the CA3 day, the acomptes that depend on last
 * year's amounts...). Saved on its own (PUT /api/companies/[id]/deadline-settings),
 * never with the company form around it: it holds no text field, so Enter
 * cannot submit that form.
 */
export function DeadlineSettingsCard({ companyId, legalType, canEdit }: { companyId: string; legalType?: string | null; canEdit: boolean }) {
  const [saved, setSaved] = React.useState<DeadlineSettings | null>(null)
  const [draft, setDraft] = React.useState<DeadlineSettings>(DEFAULT_DEADLINE_SETTINGS)
  const [error, setError] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)
  /** The day the grid of CIBS art. A161-29 gives the company (null: not computable, the earliest day is shown). */
  const [legalDay, setLegalDay] = React.useState<number | null>(null)

  const [attempt, setAttempt] = React.useState(0)

  React.useEffect(() => {
    let cancelled = false
    const failed = "Les paramètres des échéances ne se sont pas chargés. Réessayez dans un instant."
    fetch(`/api/companies/${companyId}/deadline-settings`)
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { settings?: DeadlineSettings; legalVatFilingDay?: number | null; error?: string } | null
        if (!response.ok || !body?.settings) throw new Error(body?.error || failed)
        return { settings: body.settings, legalDay: body.legalVatFilingDay ?? null }
      })
      .then(
        ({ settings, legalDay }) => {
          if (cancelled) return
          setSaved(settings)
          setDraft(settings)
          setLegalDay(legalDay)
        },
        (e: unknown) => {
          if (!cancelled) setError(e instanceof Error && e.message !== 'Failed to fetch' ? e.message : failed)
        },
      )
    return () => {
      cancelled = true
    }
  }, [companyId, attempt])

  const retry = () => {
    setError(null)
    setAttempt((n) => n + 1)
  }

  const update = <K extends keyof DeadlineSettings>(key: K, value: DeadlineSettings[K]) => setDraft((current) => ({ ...current, [key]: value }))
  const dirty = saved !== null && !same(saved, draft)
  const defaultDay = defaultVatFilingDay(legalType)
  const copy = React.useMemo(() => {
    const today = lawToday()
    return { today, switches: switchesOf(today), frequency: frequencyCopy(today), franchise: franchiseOptions(today), vatDay: vatDayHint(today), periodLock: periodLockHint(today) }
  }, [])

  async function save() {
    setSaving(true)
    try {
      const response = await fetch(`/api/companies/${companyId}/deadline-settings`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(draft),
      })
      const body = (await response.json().catch(() => null)) as { settings?: DeadlineSettings; error?: string } | null
      if (!response.ok || !body?.settings) {
        toast.error(body?.error || "Les paramètres n'ont pas été enregistrés. Réessayez dans un instant.")
        return
      }
      setSaved(body.settings)
      setDraft(body.settings)
      toast.success('Paramètres des échéances enregistrés')
    } catch {
      toast.error("Les paramètres n'ont pas été enregistrés. Vérifiez votre connexion puis réessayez.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card id="echeances" className="scroll-mt-20">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarClock aria-hidden className="text-muted-foreground size-4" />
          Échéances
        </CardTitle>
        <CardDescription>
          Ce que le calendrier des{' '}
          <Link href={`/${companyId}/echeances`} className="text-link underline-offset-4 hover:underline">
            échéances
          </Link>{' '}
          ne peut pas deviner. Les régimes de TVA et d&apos;impôt sur les sociétés se règlent dans l&apos;historique des régimes fiscaux.
        </CardDescription>
      </CardHeader>
      <CardContent aria-busy={saved === null && !error ? true : undefined}>
        {error ? (
          <div className="flex flex-col items-start gap-2" role="alert">
            <p className="text-muted-foreground text-sm">{error}</p>
            <Button type="button" size="sm" variant="outline" onClick={retry}>
              Réessayer
            </Button>
          </div>
        ) : saved === null ? (
          <div className="space-y-4" aria-hidden>
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-6 w-2/3" />
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Jour de déclaration de TVA"
                htmlFor="deadline-vat-day"
                hint={copy.vatDay}
              >
                <Select
                  value={draft.vatFilingDay === null ? 'auto' : String(draft.vatFilingDay)}
                  onValueChange={(value) => update('vatFilingDay', value === 'auto' ? null : Number(value))}
                  disabled={!canEdit}
                >
                  <SelectTrigger id="deadline-vat-day" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">{legalDay === null ? `Non renseigné (le ${defaultDay}, au plus tôt)` : `Calculé (le ${legalDay})`}</SelectItem>
                    {Array.from({ length: VAT_FILING_DAY_MAX - VAT_FILING_DAY_MIN + 1 }, (_, i) => VAT_FILING_DAY_MIN + i).map((day) => (
                      <SelectItem key={day} value={String(day)}>
                        Le {day}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field
                label="Fréquence des déclarations CA3"
                htmlFor="deadline-vat-frequency"
                hint={copy.frequency.hint}
              >
                <Select value={draft.vatCa3Frequency} onValueChange={(value) => update('vatCa3Frequency', value as VatCa3Frequency)} disabled={!canEdit}>
                  <SelectTrigger id="deadline-vat-frequency" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {copy.frequency.options.map((f) => (
                      <SelectItem key={f.value} value={f.value}>
                        {f.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field
                label="Plafonds de la franchise en base"
                htmlFor="deadline-vat-franchise"
                hint="Pour une société en franchise en base : Kledg compare son chiffre d’affaires aux plafonds et signale le jour où la TVA devient due (CGI, art. 293 B ; CIBS, art. L233-9 et L233-10). Plafonds en vigueur aujourd’hui."
              >
                <Select value={draft.vatFranchiseActivity} onValueChange={(value) => update('vatFranchiseActivity', value as VatFranchiseActivity)} disabled={!canEdit}>
                  <SelectTrigger id="deadline-vat-franchise" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {copy.franchise.map((a) => (
                      <SelectItem key={a.value} value={a.value}>
                        {a.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field
                label="Autorisation d’autoliquider la TVA à l’importation (avant 2022)"
                htmlFor="deadline-import-vat-authorisation"
                hint="Date de la demande d’option ou de la décision d’autorisation (CGI, art. 1695, II, de 2015 à 2021). Laissez vide si la société n’en avait pas : avant 2022, la TVA à l’importation se payait alors en douane. Depuis 2022, elle s’autoliquide sur la déclaration sans option."
              >
                <DateInput
                  id="deadline-import-vat-authorisation"
                  value={draft.importVatAuthorisationOn ?? ''}
                  onValueChange={(day) => update('importVatAuthorisationOn', day === '' ? null : day)}
                  disabled={!canEdit}
                />
              </Field>
              {draft.importVatAuthorisationOn && draft.importVatAuthorisationOn < '2022-01-01' ? (
                <ImportVatConditionsFields
                  authorisationOn={draft.importVatAuthorisationOn}
                  value={draft.importVatAuthorisationConditions}
                  onChange={(value) => update('importVatAuthorisationConditions', value)}
                  disabled={!canEdit}
                />
              ) : null}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Clôture automatique des périodes"
                htmlFor="deadline-period-lock"
                hint={copy.periodLock}
              >
                <Select value={draft.periodAutoLock} onValueChange={(value) => update('periodAutoLock', value as PeriodAutoLockMode)} disabled={!canEdit}>
                  <SelectTrigger id="deadline-period-lock" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {AUTO_LOCK_MODES.map((m) => (
                      <SelectItem key={m.value} value={m.value}>
                        {m.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {draft.periodAutoLock === 'monthly' ? (
                <Field label="Délai après la fin du mois" htmlFor="deadline-period-lock-delay" hint={`Entre 1 et ${PERIOD_AUTO_LOCK_MAX_DELAY} jours, pour que le mois soit clôturé avant la fin du suivant.`}>
                  <Select value={String(draft.periodAutoLockDelayDays)} onValueChange={(value) => update('periodAutoLockDelayDays', Number(value))} disabled={!canEdit}>
                    <SelectTrigger id="deadline-period-lock-delay" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Array.from({ length: PERIOD_AUTO_LOCK_MAX_DELAY }, (_, i) => i + 1).map((days) => (
                        <SelectItem key={days} value={String(days)}>
                          {days} jour{days > 1 ? 's' : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              ) : null}
            </div>
            <ul className="divide-y">
              {copy.switches.filter((s) => !s.forms || (legalType && s.forms.includes(legalType))).map((s) => (
                <li key={s.key} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0 space-y-1">
                    <Label htmlFor={`deadline-${s.key}`}>{s.label}</Label>
                    <p id={`deadline-${s.key}-hint`} className="text-muted-foreground text-xs">
                      {s.hint}
                    </p>
                  </div>
                  <Switch
                    id={`deadline-${s.key}`}
                    aria-describedby={`deadline-${s.key}-hint`}
                    checked={draft[s.key]}
                    onCheckedChange={(checked) => update(s.key, checked)}
                    disabled={!canEdit}
                  />
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {dirty ? (
                <Button type="button" variant="outline" size="sm" onClick={() => setDraft(saved)} disabled={saving}>
                  Annuler les modifications
                </Button>
              ) : null}
              <Button type="button" size="sm" onClick={() => void save()} loading={saving} disabled={!dirty || !canEdit}>
                <Save aria-hidden />
                Enregistrer les paramètres
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
