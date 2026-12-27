'use client'

import * as React from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowRight, CalendarClock, Download, FilePlus2, FileText, Info, Plus, Scale, Trash2 } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DateInput } from '@/components/ui/date-input'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Amount, ConfirmDialog, DateDisplay, EmptyState, Field, PageHeader, StatCard, StatusBadge, formatDisplayDate, type StatusTone } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import { docsUrl } from '@/lib/docs-links'
import type { CorporateTaxView, DraftEntryState } from '@/lib/corporate-tax/load-corporate-tax.service'
import type { WorksheetLine } from '@/lib/corporate-tax/compute'
import type { CheckSeverity } from '@/lib/corporate-tax/checks'
import type { ManualLine, ManualKind } from '@/lib/corporate-tax/adjustments'
import type { AcomptePaid } from '@/lib/corporate-tax/acomptes'
import { releveRows } from '@/lib/corporate-tax/releve-rows'
import type { CorporateTaxEntryResult } from '@/lib/corporate-tax/prepare-corporate-tax-entries.service'
import { formatBp, formatEuros as formatLawEuros, formatLawDay, formatPercent } from '@/lib/utils/law-format'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import * as Cgi_234_quindecies from '@kledg/law/Cgi_234_quindecies'
import { date, money, percentOf } from '@kledg/law/valeurs'
import { article39WaiverWindow, corporateTaxRates, deficitFigures, previousDeficitsBox, naturalPersonsShareBp, INSTALMENT_CREDIT_KINDS, instalmentCreditLabel, isInstalmentCreditKind, type InstalmentCreditKind, formatPrecisePercent, instalmentFigures, instalmentFormFigures, socialContributionFigures, socialContributionInstalmentFigures, partnerLimitRateFigures } from './is-law-figures'
import { formHeading } from '@/lib/forms/millesime'
import { InternationalCard } from './international-card'
import { CreditsCard, ResearchFormCard } from './credits-card'
import { FactsCard } from './facts-card'
import { NonProfessionalAssetsCard } from './non-professional-assets-card'

const SEVERITY: Record<CheckSeverity, { tone: StatusTone; label: string }> = {
  blocking: { tone: 'danger', label: 'À corriger' },
  warning: { tone: 'warning', label: 'À vérifier' },
  info: { tone: 'info', label: 'Information' },
  ok: { tone: 'success', label: 'OK' },
}

const ORIGIN: Record<WorksheetLine['origin'], { tone: StatusTone; label: string }> = {
  books: { tone: 'success', label: 'Comptes' },
  group: { tone: 'info', label: 'Filiales' },
  manual: { tone: 'warning', label: 'Saisi' },
  total: { tone: 'neutral', label: 'Total' },
}

const KIND_LABELS: Record<Exclude<ManualKind, InstalmentCreditKind>, string> = {
  reintegration: 'Réintégration',
  deduction: 'Déduction',
  sumptuary: 'Dépense somptuaire ou charge de l’article 39, 4 (chasse, pêche, yacht, résidence de plaisance)',
  credit: 'Crédit d’impôt',
  'debt-waiver': 'Abandon de créance reçu en conciliation ou procédure collective (relève le plafond des déficits)',
  'debt-waiver-39-1-9': 'Abandon de créance de l’article 39, 1, 9°',
  'transferred-deficits': 'Déficits transférés (fusion, 2058-B K4 bis)',
  'carry-back': 'Report en arrière du déficit (montant demandé)',
  'carry-back-distributed': 'Report en arrière : part distribuée du bénéfice précédent',
  'carry-back-excluded': 'Report en arrière : bénéfice précédent dont l’impôt a été payé par des crédits d’impôt',
  'carry-back-distributed-reduced': 'Report en arrière : dont part distribuée du bénéfice imposé au taux réduit (2039-SD ligne 3, colonne 15 %)',
  'carry-back-excluded-reduced': 'Report en arrière : dont bénéfice imposé au taux réduit payé par des crédits d’impôt (2039-SD ligne 5, colonne 15 %)',
  'participation-gain': 'Plus-value brute sur titres de participation (long terme)',
  'participation-loss': 'Moins-value sur titres de participation (long terme)',
  patronage: 'Dons ouvrant droit à la réduction mécénat',
  'rental-income': 'Loyers soumis à la contribution sur les revenus locatifs',
  'rental-contribution-paid': 'Contribution sur les revenus locatifs déjà versée pour l’exercice (acompte, relevé de solde ligne IV-A03)',
  'social-contribution-foreign-credit': 'Crédits d’impôt étrangers imputés sur la contribution sociale (relevé de solde ligne III-A02)',
  'research-depreciation': 'Crédit d’impôt recherche : dotations aux amortissements des biens affectés à la recherche',
  'research-staff': 'Crédit d’impôt recherche : dépenses de personnel des chercheurs et techniciens',
  'research-entrusted': 'Crédit d’impôt recherche : opérations confiées à des organismes agréés non liés',
  'research-grants': 'Crédit d’impôt recherche : subventions publiques reçues pour la recherche',
  innovation: 'Crédit d’impôt innovation : dépenses d’innovation (petites et moyennes entreprises)',
  'family-childcare': 'Crédit d’impôt famille : dépenses de crèche ou de garde des enfants de moins de trois ans des salariés',
  'family-personal-services': 'Crédit d’impôt famille : aides versées aux salariés pour des services à la personne',
  'family-training-leave': 'Crédit d’impôt famille : formation des salariés en congé parental, rémunération des congés familiaux, frais exceptionnels de garde',
  'family-childcare-grants': 'Crédit d’impôt famille : subventions publiques reçues pour la garde des enfants',
  'family-personal-services-grants': 'Crédit d’impôt famille : subventions publiques reçues pour les services à la personne',
  'family-training-leave-grants': 'Crédit d’impôt famille : subventions publiques reçues pour la formation et les congés',
  'family-credit': 'Crédit d’impôt famille saisi en montant (ancienne saisie, non compté)',
  'exceptional-advance-paid': 'Versement anticipé de la contribution exceptionnelle des grandes entreprises (relevé de solde ligne V-A07)',
}

/** The label of a manual line kind: an instalment credit names its line of the relevé 2571-SD of `millesime`. */
function kindLabel(kind: ManualKind, millesime: number): string {
  if (isInstalmentCreditKind(kind)) return instalmentCreditLabel(kind, millesime)
  if (kind === 'debt-waiver-39-1-9') return `${KIND_LABELS[kind]} (${article39WaiverText()})`
  return KIND_LABELS[kind]
}

/** The closing days on which the waivers of art. 39, 1, 9° raise the deficit cap, from deficitCarryForward (CGI art. 209, I, al. 3). */
function article39WaiverText(): string {
  const window = article39WaiverWindow()
  if (!window) return `relève du plafond des déficits (CGI, art. 209, I) : ${LAW_NOT_HELD}`
  return `exercices clos du ${formatLawDay(window.firstClosing)} au ${formatLawDay(window.lastClosing)}, relève le plafond des déficits`
}

/** The IS charge and the State account it is credited to (PCG art. 1214-44), through @kledg/law. */
const IS_RULE = Pcg_1214_44.impotSurLesBenefices({})
const IS_ACCOUNTS = { state: String(IS_RULE.compteDeLEtat), charge: String(IS_RULE.compteDeCharge) }

const LAW_NOT_HELD = 'règle non disponible pour cette date dans @kledg/law'

/** Figures of CGI art. 219, I for an exercice closed on `asOf`, written for copy, or null. */
function rateLabels(asOf: string) {
  const rates = corporateTaxRates(asOf)
  return rates ? { reduced: formatBp(rates.reducedBp), normal: formatBp(rates.normalBp), ceiling: formatLawEuros(rates.reducedCeilingCents), turnoverMax: rates.reducedTurnoverMaxCents === null ? null : formatLawEuros(rates.reducedTurnoverMaxCents) } : null
}

const LOAD_ERROR = 'L’impôt sur les sociétés ne s’est pas chargé. Réessayez dans un instant.'
const SAVE_ERROR = 'Les informations n’ont pas été enregistrées. Réessayez dans un instant.'

type Answer = 'yes' | 'no' | 'unknown'
const toAnswer = (value: boolean | null): Answer => (value === null ? 'unknown' : value ? 'yes' : 'no')
const fromAnswer = (value: Answer): boolean | null => (value === 'unknown' ? null : value === 'yes')

function useSave(companyId: string, fiscalYearId: string, onSaved: () => void) {
  const [saving, setSaving] = React.useState(false)
  const save = async (fields: Record<string, unknown>, success: string) => {
    setSaving(true)
    try {
      await sendJson(`/api/companies/${encodeURIComponent(companyId)}/corporate-tax/inputs`, 'PUT', { fiscalYearId, ...fields }, SAVE_ERROR)
      toast.success(success)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  return { saving, save }
}

function WorksheetTable({ lines }: { lines: WorksheetLine[] }) {
  return (
    <>
      <div className="hidden lg:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-16">Ligne</TableHead>
              <TableHead>Libellé</TableHead>
              <TableHead className="w-28">Origine</TableHead>
              <TableHead numeric className="w-40">
                Montant
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line) => (
              <TableRow key={line.id} className={line.kind === 'total' || line.kind === 'subtotal' ? 'font-medium' : undefined}>
                <TableCell className="font-mono text-xs">{line.formLine ?? ''}</TableCell>
                <TableCell className="whitespace-normal">
                  <span className="block">
                    {line.kind === 'reintegration' ? 'Plus : ' : line.kind === 'deduction' || line.kind === 'deficits' ? 'Moins : ' : ''}
                    {line.label}
                  </span>
                  <span className="text-muted-foreground block text-xs">{line.hint}</span>
                  {line.memo ? (
                    <span className="text-muted-foreground block text-xs">
                      Case <span className="font-mono">{line.memo.formLine}</span> ({line.memo.label})&nbsp;: <Amount value={line.memo.euros} />
                    </span>
                  ) : null}
                </TableCell>
                <TableCell>
                  <StatusBadge tone={ORIGIN[line.origin].tone}>{ORIGIN[line.origin].label}</StatusBadge>
                </TableCell>
                <TableCell numeric>
                  <Amount value={euros(line.amountCents)} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="divide-y lg:hidden" aria-label="Lignes du résultat fiscal">
        {lines.map((line) => (
          <li key={line.id} className="space-y-1 py-3">
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm">
                {line.formLine ? <span className="font-mono text-xs">{line.formLine} </span> : null}
                {line.label}
              </p>
              <span className="num shrink-0 text-sm">
                <Amount value={euros(line.amountCents)} />
              </span>
            </div>
            <p className="text-muted-foreground text-xs">{line.hint}</p>
            {line.memo ? (
              <p className="text-muted-foreground text-xs">
                Case <span className="font-mono">{line.memo.formLine}</span> ({line.memo.label})&nbsp;: <Amount value={line.memo.euros} />
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  )
}

function DraftLink({ companyId, state }: { companyId: string; state: DraftEntryState }) {
  if (state.status === 'none' || !state.entryId) return <span className="text-muted-foreground text-sm">Pas encore préparée.</span>
  return (
    <span className="text-sm">
      {state.status === 'validated' ? 'Validée' : 'Brouillon'}{' '}
      <Link href={`/${companyId}/entries/${state.entryId}`} className="text-link font-mono underline-offset-4 hover:underline">
        {state.entryNumber}
      </Link>
    </span>
  )
}

function usePrepare(companyId: string, onDone: () => void) {
  const [busy, setBusy] = React.useState<string | null>(null)
  const prepare = async (key: string, body: Record<string, unknown>) => {
    setBusy(key)
    try {
      const result = await sendJson<CorporateTaxEntryResult>(
        `/api/companies/${encodeURIComponent(companyId)}/corporate-tax/entries`,
        'POST',
        body,
        'L’écriture n’a pas été préparée. Réessayez dans un instant.',
      )
      if (result) toast.success(result.message)
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  return { busy, prepare }
}

function QuestionsCard({ companyId, view, canWrite, onSaved }: { companyId: string; view: CorporateTaxView; canWrite: boolean; onSaved: () => void }) {
  const fy = view.fiscalYear
  const c = view.computation
  const [capital, setCapital] = React.useState<Answer>(toAnswer(view.answers.capitalPaidUp.value))
  const [persons, setPersons] = React.useState<Answer>(toAnswer(view.answers.naturalPersons75.value))
  const [deficits, setDeficits] = React.useState<number | null>(view.deficits.openingTypedCents)
  const { saving, save } = useSave(companyId, fy?.id ?? '', onSaved)
  if (!fy || !c) return null
  const turnoverOk = c.eligibility.turnoverOk
  const rates = rateLabels(fy.endDate)
  const personsBp = naturalPersonsShareBp(fy.endDate)
  const personsShare = personsBp === null ? null : formatBp(personsBp)
  // The total box of the deficits table of the previous return (casesDesDeficits of the 2033-D and 2058-B modules)
  const previousBox = view.regime ? previousDeficitsBox(view.regime, fy.startDate) : null
  const sources = {
    capital: view.answers.capitalPaidUp.from === 'books' ? 'Déduit des comptes : capital souscrit non appelé ou appelé non versé.' : null,
    persons:
      view.answers.naturalPersons75.from === 'shareholders'
        ? `D’après les associés enregistrés : ${(view.answers.shareholders.naturalBp / 100).toLocaleString('fr-FR')} % détenus par des personnes physiques.`
        : view.answers.shareholders.complete
          ? null
          : 'Les associés enregistrés ne totalisent pas 100 % du capital : répondez à la question.',
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    void save({ capitalPaidUp: fromAnswer(capital), naturalPersons75: fromAnswer(persons), deficitsOpeningCents: deficits }, 'Informations enregistrées')
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Taux réduit et déficits</h2>
        </CardTitle>
        <CardDescription>
          {rates
            ? `Le taux de ${rates.reduced} s’applique jusqu’à ${rates.ceiling} de bénéfice par période de douze mois si le chiffre d’affaires ne dépasse pas ${rates.turnoverMax ?? 'le seuil légal'}, le capital est entièrement libéré et détenu ${personsShare ? `à ${personsShare} au moins` : 'pour la part légale'} par des personnes physiques (CGI, art. 219, I, b).`
            : `Taux réduit de l’impôt sur les sociétés (CGI, art. 219, I, b) : ${LAW_NOT_HELD}.`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className="mb-4 text-sm">
          Chiffre d’affaires de l’exercice, ramené à douze mois&nbsp;: <Amount value={euros(c.eligibility.turnoverAnnualCents)} />{' '}
          <StatusBadge tone={turnoverOk ? 'success' : 'neutral'}>{turnoverOk ? 'Sous le seuil' : 'Au-dessus du seuil'}</StatusBadge>
        </p>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <Field label="Capital entièrement libéré" htmlFor="is-capital" hint={sources.capital ?? undefined}>
            <Select value={capital} onValueChange={(v) => setCapital(v as Answer)} disabled={!canWrite}>
              <SelectTrigger id="is-capital" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="yes">Oui</SelectItem>
                <SelectItem value="no">Non</SelectItem>
                <SelectItem value="unknown">Non renseigné</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label={personsShare ? `Capital détenu à ${personsShare} par des personnes physiques` : 'Capital détenu par des personnes physiques (part légale non disponible dans @kledg/law)'} htmlFor="is-persons" hint={sources.persons ?? 'Directement, ou par des sociétés qui remplissent elles-mêmes ces conditions.'}>
            <Select value={persons} onValueChange={(v) => setPersons(v as Answer)} disabled={!canWrite}>
              <SelectTrigger id="is-persons" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="yes">Oui</SelectItem>
                <SelectItem value="no">Non</SelectItem>
                <SelectItem value="unknown">Non renseigné</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field
            label="Déficits reportables au début de l’exercice"
            htmlFor="is-deficits"
            hint={
              view.deficits.openingTypedCents === null && c.deficits.known
                ? `Repris des exercices précédents : ${formatEuros(c.deficits.openingCents)}. Laissez vide pour garder ce report.`
                : previousBox
                  ? `D’après la dernière déclaration (tableau ${previousBox.form}, case ${previousBox.box}). 0 s’il n’y en a pas.`
                  : 'D’après la dernière déclaration (tableau de suivi des déficits). 0 s’il n’y en a pas.'
            }
          >
            <AmountInput id="is-deficits" value={deficits} onValueChange={setDeficits} disabled={!canWrite} />
          </Field>
          {canWrite ? (
            <div className="flex items-end">
              <Button type="submit" loading={saving}>
                Enregistrer
              </Button>
            </div>
          ) : null}
        </form>
      </CardContent>
    </Card>
  )
}

const formatEuros = (cents: number) => `${(cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`

function ManualLinesCard({ companyId, view, canWrite, onSaved }: { companyId: string; view: CorporateTaxView; canWrite: boolean; onSaved: () => void }) {
  const fy = view.fiscalYear
  const [kind, setKind] = React.useState<ManualKind>('reintegration')
  const [label, setLabel] = React.useState('')
  const [amount, setAmount] = React.useState<number | null>(null)
  const { saving, save } = useSave(companyId, fy?.id ?? '', onSaved)
  if (!fy) return null
  const lines = view.manualLines
  // The relevé 2571-SD of the instalments paid in the exercice: its closing year
  const millesime = Number(fy.endDate.slice(0, 4))

  const add = (event: React.FormEvent) => {
    event.preventDefault()
    if (!label.trim() || amount === null || amount <= 0) {
      toast.error('Indiquez un libellé et un montant positif.')
      return
    }
    const line: ManualLine = { id: `l${Date.now().toString(36)}`, kind, label: label.trim(), amountCents: amount }
    void save({ manualLines: [...lines, line] }, 'Ligne ajoutée').then(() => {
      setLabel('')
      setAmount(null)
    })
  }
  const remove = (id: string) => void save({ manualLines: lines.filter((l) => l.id !== id) }, 'Ligne retirée')

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Lignes ajoutées à la main</h2>
        </CardTitle>
        <CardDescription>Ce que les comptes ne disent pas&nbsp;: dépenses somptuaires, amortissements excédentaires, provisions non déductibles, crédits d’impôt...</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {lines.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucune ligne ajoutée.</p>
        ) : (
          <ul className="divide-y">
            {lines.map((line) => (
              <li key={line.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm">{line.label}</p>
                  <p className="text-muted-foreground text-xs">{kindLabel(line.kind, millesime)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="num text-sm">
                    <Amount value={euros(line.amountCents)} />
                  </span>
                  {canWrite ? (
                    <Button variant="ghost" size="icon-sm" aria-label={`Retirer ${line.label}`} title="Retirer" onClick={() => remove(line.id)} disabled={saving}>
                      <Trash2 aria-hidden />
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        {canWrite ? (
          <form onSubmit={add} className="grid gap-3 sm:grid-cols-[14rem_1fr_10rem_auto] sm:items-end">
            <Field label="Nature" htmlFor="is-line-kind">
              <Select value={kind} onValueChange={(v) => setKind(v as ManualKind)}>
                <SelectTrigger id="is-line-kind" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[...(Object.keys(KIND_LABELS) as ManualKind[]).filter((k) => k !== 'family-credit'), ...INSTALMENT_CREDIT_KINDS].map((k) => (
                    <SelectItem key={k} value={k}>
                      {kindLabel(k, millesime)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Libellé" htmlFor="is-line-label">
              <Input id="is-line-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="ex. Dépenses de chasse (art. 39, 4)" maxLength={200} />
            </Field>
            <Field label="Montant" htmlFor="is-line-amount">
              <AmountInput id="is-line-amount" value={amount} onValueChange={setAmount} />
            </Field>
            <Button type="submit" variant="outline" loading={saving}>
              <Plus aria-hidden />
              Ajouter
            </Button>
          </form>
        ) : null}
      </CardContent>
    </Card>
  )
}

const formatRate = (bp: number) => (bp / 100).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** "4,77" as 477 hundredths of a percent; null when empty, NaN when not a rate. */
function parseRate(text: string): number | null {
  const trimmed = text.trim().replace('%', '').trim()
  if (!trimmed) return null
  if (!/^\d{1,3}([.,]\d{1,2})?$/.test(trimmed)) return Number.NaN
  return Math.round(Number(trimmed.replace(',', '.')) * 100)
}

function PartnerInterestCard({ companyId, view, canWrite, onSaved }: { companyId: string; view: CorporateTaxView; canWrite: boolean; onSaved: () => void }) {
  const fy = view.fiscalYear
  const interest = view.partnerInterest
  // Only a typed average is an input: the one read from the 455 balances is shown, never saved as typed
  const [loans, setLoans] = React.useState<number | null>(interest?.averageFrom === 'typed' ? interest.averageLoansCents : null)
  const [rate, setRate] = React.useState(interest?.rateBp == null ? '' : formatRate(interest.rateBp))
  const { saving, save } = useSave(companyId, fy?.id ?? '', onSaved)
  if (!fy || !interest || (interest.interestPaidCents <= 0 && interest.averageLoansCents === null && interest.rateFrom !== 'typed')) return null
  // The limit rate of the exercice from @kledg/law; the user types one only when the law covers none of it
  const lawRate = partnerLimitRateFigures(`${fy.startDate}|${fy.endDate}`)
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const rateBp = lawRate ? (interest.rateFrom === 'typed' ? interest.rateBp : null) : parseRate(rate)
    if (rateBp !== null && (Number.isNaN(rateBp) || rateBp > 10_000)) {
      toast.error('Indiquez le taux limite en pourcentage, par exemple 4,77.')
      return
    }
    void save({ partnerLoansAverageCents: loans, partnerRateBp: rateBp }, 'Informations enregistrées')
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Intérêts des comptes courants d’associés</h2>
        </CardTitle>
        <CardDescription>
          Les intérêts versés aux associés ne sont déductibles que dans la limite du taux moyen des prêts à taux variable aux entreprises de plus de deux ans, publié chaque trimestre au Journal officiel, et si le capital est entièrement libéré (CGI, art.&nbsp;39,&nbsp;1,&nbsp;3°).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* LAW-MISSING: the account of the interest on current accounts (6615), PCG list art. 1121-1: no article assigns it */}
        <p className="text-sm">
          Intérêts comptabilisés au compte 6615&nbsp;: <Amount value={euros(interest.interestPaidCents)} />
        </p>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field
            label="Sommes moyennes laissées par les associés"
            htmlFor="is-partner-loans"
            hint={
              interest.averageFrom === 'books' && interest.averageLoansCents !== null
                ? `D’après les comptes courants (455), jour par jour : ${formatLawEuros(interest.averageLoansCents)}. Laissez vide pour retenir ce montant.`
                : 'Moyenne des comptes courants sur l’exercice, hors capital. Vide : Kledg la calcule d’après les comptes 455.'
            }
          >
            <AmountInput id="is-partner-loans" value={loans} onValueChange={setLoans} disabled={!canWrite} />
          </Field>
          {lawRate ? (
            <div className="space-y-1 text-sm">
              <p className="font-medium">Taux limite de l’exercice&nbsp;: {formatRate(lawRate.rateBp)}&nbsp;%</p>
              <p className="text-muted-foreground text-xs">
                Moyenne des taux effectifs moyens publiés au Journal officiel, pondérée par les mois de l’exercice&nbsp;:{' '}
                {lawRate.quarters.map((q) => `${q.quarter.replace('-Q', ', T')} ${formatRate(q.rateBp)} % (${q.months} mois)`).join(' ; ')}.
              </p>
            </div>
          ) : (
            <Field label="Taux limite de l’exercice (%)" htmlFor="is-partner-rate" hint="Kledg ne connaît pas les taux publiés pour cet exercice : indiquez le taux de la date de clôture, par exemple 4,77.">
              <Input id="is-partner-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} disabled={!canWrite} placeholder="4,77" />
            </Field>
          )}
          {canWrite ? (
            <Button type="submit" loading={saving}>
              Enregistrer
            </Button>
          ) : null}
        </form>
        {interest.result ? (
          <p className="text-sm">
            Intérêts au taux limite&nbsp;: <Amount value={euros(interest.result.interestAtLimitRateCents)} />&nbsp;; déductibles&nbsp;: <Amount value={euros(interest.result.deductibleCents)} />&nbsp;; réintégrés&nbsp;: <Amount value={euros(interest.result.nonDeductibleCents)} />.
            {interest.result.capitalAssumedPaidUp ? ' Calcul fait comme si le capital était entièrement libéré : répondez à la question ci-dessus.' : ''}
          </p>
        ) : (
          <p className="text-muted-foreground text-sm">Renseignez les sommes moyennes laissées par les associés pour que Kledg calcule la part à réintégrer. Les intérêts versés à une entreprise liée ou associée suivent en plus l’article 212, I du CGI&nbsp;: indiquez le lien du prêteur dans le registre des emprunts.</p>
        )}
      </CardContent>
    </Card>
  )
}

/** CGI art. 212, I: the loans of related and associée enterprises of the register, with the interest the law admits (interestDeductionLimits). */
function RelatedInterestCard({ companyId, view }: { companyId: string; view: CorporateTaxView }) {
  const limits = view.partnerInterest?.limits
  if (!limits || (limits.relatedLoans.length === 0 && limits.unansweredLenders.length === 0)) return null
  // The line of the add-back, as the F2033_<millésime>_2033_b and F2050_<millésime>_2058_a modules of @kledg/law give it (the adjustment of the worksheet)
  const adjustment = view.partnerInterest?.adjustments.find((a) => a.id === 'related-interest')
  const line = adjustment ? (view.regime === 'simplified' ? `2033-B-SD, ligne ${adjustment.form.simplified}${adjustment.memo?.simplified ? `, dont case ${adjustment.memo.simplified}` : ''}` : `2058-A-SD, ligne ${adjustment.form.normal}`) : null
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Intérêts versés aux entreprises liées ou associées</h2>
        </CardTitle>
        <CardDescription>
          Les intérêts des sommes laissées ou prêtées par une entreprise liée, ou associée depuis le 21 février 2026, ne sont déductibles qu’au taux de l’article 39, 1, 3° ou, s’il est plus élevé, au taux du marché que la société justifie (CGI, art.&nbsp;212, I). Les prêts viennent du registre des emprunts.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {limits.relatedLoans.length > 0 ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Prêteur</TableHead>
                <TableHead numeric>Sommes moyennes</TableHead>
                <TableHead numeric>Intérêts</TableHead>
                <TableHead numeric>Taux admis</TableHead>
                <TableHead numeric>Déductibles</TableHead>
                <TableHead numeric>Réintégrés</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {limits.relatedLoans.map((l) => (
                <TableRow key={l.loanId}>
                  <TableCell>
                    {l.lenderName}
                    <span className="text-muted-foreground block text-xs">
                      {l.lender === 'related' ? 'Entreprise liée' : 'Entreprise associée'}
                      {l.sumsFrom === 'books' ? ', solde du compte jour par jour' : ', d’après le registre'}
                      {l.covered ? '' : ', hors article 212, I à cette date'}
                    </span>
                  </TableCell>
                  <TableCell numeric>
                    <Amount value={euros(l.averageSumsCents)} />
                  </TableCell>
                  <TableCell numeric>
                    <Amount value={euros(l.interestPaidCents)} />
                  </TableCell>
                  <TableCell numeric>{l.covered ? `${formatRate(l.appliedRateBp)} %` : '-'}</TableCell>
                  <TableCell numeric>
                    <Amount value={euros(l.deductibleCents)} />
                  </TableCell>
                  <TableCell numeric>
                    <Amount value={euros(l.nonDeductibleCents)} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
        {limits.relatedLoans.length > 0 ? (
          <p className="text-sm">
            Part non déductible réintégrée&nbsp;: <Amount value={euros(limits.relatedNonDeductibleCents)} />
            {line ? ` (${line})` : ''}.
            {limits.thinlyCapitalised ? ' Les sommes des entreprises liées dépassent une fois et demie les capitaux propres : la société est sous-capitalisée (CGI, art. 212 bis, VII).' : ''}
          </p>
        ) : null}
        {limits.unansweredLenders.length > 0 ? (
          <p className="text-muted-foreground text-sm">Lien avec la société non renseigné pour {limits.unansweredLenders.map((l) => l.lenderName).join(', ')}&nbsp;: indiquez-le dans le registre des emprunts.</p>
        ) : null}
        <Button asChild variant="outline" size="sm">
          <Link href={`/${companyId}/emprunts`}>
            Registre des emprunts
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      </CardContent>
    </Card>
  )
}

function VehiclesCard({ companyId, view }: { companyId: string; view: CorporateTaxView }) {
  const vehicles = view.vehicles
  if (!vehicles) return null
  const rows = vehicles.depreciation.rows
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Véhicules de tourisme</h2>
        </CardTitle>
        <CardDescription>
          L’amortissement d’un véhicule de tourisme n’est pas déductible pour la part de son prix qui dépasse un plafond fixé selon ses émissions de CO2 (CGI, art.&nbsp;39,&nbsp;4). Les taxes annuelles sur les émissions de CO2 et de polluants se calculent dans le registre.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {vehicles.count === 0 ? 'Aucun véhicule au registre.' : 'Aucun amortissement de véhicule à plafonner sur cet exercice.'}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Véhicule</TableHead>
                <TableHead numeric>Prix</TableHead>
                <TableHead numeric>Plafond</TableHead>
                <TableHead numeric>Amortissement</TableHead>
                <TableHead numeric>Réintégré</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.registration}>
                  <TableCell>{row.label ? `${row.label} (${row.registration})` : row.registration}</TableCell>
                  {[row.priceCents, row.capCents, row.depreciationCents, row.nonDeductibleCents].map((v, i) => (
                    <TableCell key={i} numeric>
                      <Amount value={euros(v)} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Button asChild variant="outline" size="sm">
          <Link href={`/${companyId}/impot-societes/vehicules`}>
            Registre des véhicules
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      </CardContent>
    </Card>
  )
}

function CarryBackCard({ view }: { view: CorporateTaxView }) {
  const form = view.carryBackForm
  if (!form) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Report en arrière du déficit ({form.millesime ? formHeading('2039-SD', form.millesime, 'formulaire') : 'formulaire 2039-SD'})</h2>
        </CardTitle>
        <CardDescription>
          Montants à reporter sur le formulaire 2039-SD, à joindre à la déclaration de résultat (CGI, art.&nbsp;220&nbsp;quinquies). Les numéros de ligne sont ceux du formulaire.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {form.notice && (
          <Alert variant="destructive">
            <AlertDescription>{form.notice}</AlertDescription>
          </Alert>
        )}
        <Table>
          <TableBody>
            {form.lines.map((line) => (
              <TableRow key={line.id}>
                <TableCell>{line.label}</TableCell>
                <TableCell numeric>
                  <Amount value={line.euros} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {form.columns.length > 0 && form.rates ? (
          <details className="text-sm">
            <summary className="cursor-pointer">Cases du formulaire, colonne par colonne</summary>
            <Table aria-label="Cases du formulaire 2039-SD">
              <TableHeader>
                <TableRow>
                  <TableHead>Ligne</TableHead>
                  <TableHead>Libellé</TableHead>
                  <TableHead className="text-right">Taux de {formatBp(form.rates.normalBp)}</TableHead>
                  <TableHead className="text-right">Taux de {formatBp(form.rates.reducedBp)}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {form.columns.map((line) => (
                  <TableRow key={line.line}>
                    <TableCell className="font-mono text-xs">{line.line}</TableCell>
                    <TableCell>{line.label}</TableCell>
                    <TableCell numeric>
                      <Amount value={line.normal} />
                    </TableCell>
                    <TableCell numeric>
                      <Amount value={line.reduced} />
                    </TableCell>
                  </TableRow>
                ))}
                {form.boxes.map((box) => (
                  <TableRow key={box.line}>
                    <TableCell className="font-mono text-xs">{box.line}</TableCell>
                    <TableCell colSpan={2}>{box.label}</TableCell>
                    <TableCell numeric>
                      <Amount value={box.euros} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {form.split === 'prorata' ? (
              <p className="text-muted-foreground mt-2 text-xs">La part distribuée et le bénéfice payé par des crédits d’impôt sont répartis entre les colonnes au prorata de leur bénéfice&nbsp;: saisissez la part de la colonne à {formatBp(form.rates.reducedBp)} si elle diffère.</p>
            ) : null}
          </details>
        ) : null}
        <p className="text-muted-foreground text-xs">
          La créance sert à payer l’impôt sur les sociétés des exercices clos du <DateDisplay value={form.useFrom} format="long" /> au <DateDisplay value={form.refundAfter} format="long" />&nbsp;; la part non utilisée est remboursée ensuite. La part distribuée du bénéfice précédent et celle dont l’impôt a été payé par des crédits d’impôt se saisissent dans les lignes ajoutées à la main.
        </p>
      </CardContent>
    </Card>
  )
}

/** Why a rent let is outside the contribution sur les revenus locatifs (CGI art. 234 nonies, II; `rentalIncomeScope`). */
const RENTAL_EXEMPTION_LABELS: Record<string, string> = {
  'rent-at-most-threshold': 'loyer annuel de 1\u00a0830\u00a0€ au plus',
  'subject-to-vat': 'location soumise à la TVA',
  'lease-to-state': 'location à l’État ou à une collectivité',
  'social-aid': 'location à un organisme d’aide sociale',
  'life-or-unlimited-lease': 'bail à vie ou à durée illimitée',
  'public-or-hlm-building': 'immeuble public ou HLM',
  'agricultural-or-buyback': 'bail rural ou location-accession',
  'mixed-economy-or-mines': 'société d’économie mixte ou mines',
  'holiday-village': 'village de vacances',
  'non-profit': 'organisme sans but lucratif',
  'anah-rehabilitation': 'réhabilitation ANAH',
  'vacancy-and-agreement': 'logement vacant remis en location sous convention',
}

function BalanceCard({ companyId, view, canWrite, onSaved }: { companyId: string; view: CorporateTaxView; canWrite: boolean; onSaved: () => void }) {
  const fy = view.fiscalYear
  const balance = view.balance
  const [number, setNumber] = React.useState('1')
  const [paidOn, setPaidOn] = React.useState(view.today)
  const [amount, setAmount] = React.useState<number | null>(null)
  const [socialPart, setSocialPart] = React.useState<number | null>(null)
  const [rentalPart, setRentalPart] = React.useState<number | null>(null)
  const { saving, save } = useSave(companyId, fy?.id ?? '', onSaved)
  if (!fy || !balance) return null
  const paid = balance.acomptesPaid
  const contributions = balance.contributionsPaid
  const rentalIncome = view.rentalIncome

  const add = (event: React.FormEvent) => {
    event.preventDefault()
    if (amount === null || amount < 0) {
      toast.error('Indiquez le montant versé.')
      return
    }
    if ((socialPart ?? 0) + (rentalPart ?? 0) > amount) {
      toast.error('Les contributions dépassent le montant versé.')
      return
    }
    const entry: AcomptePaid = {
      number: Number(number),
      paidOn,
      amountCents: amount,
      ...(socialPart !== null ? { socialContributionCents: socialPart } : {}),
      ...(rentalPart !== null ? { rentalContributionCents: rentalPart } : {}),
    }
    void save({ acomptesPaid: [...paid.filter((p) => p.number !== entry.number), entry] }, 'Acompte enregistré').then(() => {
      setAmount(null)
      setSocialPart(null)
      setRentalPart(null)
    })
  }
  const remove = (n: number) => void save({ acomptesPaid: paid.filter((p) => p.number !== n) }, 'Acompte retiré')

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Relevé de solde (2572-SD)</h2>
        </CardTitle>
        <CardDescription>
          L’impôt de l’exercice, moins les acomptes versés pour lui, se paie avec le relevé de solde
          {balance.deadline ? (
            <>
              {' '}au plus tard le <DateDisplay value={balance.deadline.date} format="long" />
            </>
          ) : null}
          .{balance.paidOnline ? ' Le paiement se fait par télérèglement, depuis l’espace professionnel (CGI, art.\u00a01681\u00a0septies, 4).' : null}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid gap-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-muted-foreground text-xs">{balance.paidFrom === 'books' ? `Acomptes versés, d’après le compte ${IS_ACCOUNTS.state}` : 'Acomptes versés'}</dt>
            <dd className="num">
              <Amount value={euros(balance.paidCents)} />
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground text-xs">Acomptes d’après le compte {IS_ACCOUNTS.state}</dt>
            <dd className="num">
              <Amount value={euros(balance.acomptesBookedCents)} />
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground text-xs">{balance.balanceCents >= 0 ? 'Solde à payer' : 'Excédent à demander en remboursement'}</dt>
            <dd className="num font-medium">
              <Amount value={euros(Math.abs(balance.balanceCents))} />
            </dd>
          </div>
        </dl>
        {contributions.socialCents > 0 || contributions.rentalCents > 0 ? (
          <p className="text-muted-foreground text-xs">
            Dont {contributions.socialCents > 0 ? <>versements de contribution sociale <Amount value={euros(contributions.socialCents)} /> (ligne III-A04)</> : null}
            {contributions.socialCents > 0 && contributions.rentalCents > 0 ? ' et ' : null}
            {contributions.rentalCents > 0 ? <>contribution sur les revenus locatifs <Amount value={euros(contributions.rentalCents)} /> (ligne IV-A03)</> : null}
            {contributions.from === 'recorded' ? ', comme indiqué avec chaque acompte.' : ', d’après les relevés 2571-SD dus pour l’exercice (lignes B05 et B01)\u00a0; indiquez-les avec chaque acompte s’ils diffèrent.'}
          </p>
        ) : null}
        {rentalIncome?.premises ? (
          <div className="space-y-1 rounded-md border p-3 text-sm" aria-label="Locaux donnés en location">
            <p className="font-medium">Contribution sur les revenus locatifs (CGI, art.&nbsp;234&nbsp;nonies)</p>
            <ul className="divide-y">
              {rentalIncome.premises.lines.map((line) => (
                <li key={line.premisesId} className="flex items-center justify-between gap-3 py-1">
                  <span>
                    {line.label}
                    <span className="text-muted-foreground text-xs">
                      {' '}
                      {line.scope === null
                        ? '(loyer inconnu\u00a0: indiquez le loyer annuel du local, son compte de produits est partagé ou absent)'
                        : line.scope.liable
                          ? '(soumis)'
                          : `(non soumis\u00a0: ${RENTAL_EXEMPTION_LABELS[line.scope.exemption ?? ''] ?? (line.scope.buildingOfFifteenYears ? 'exonéré' : 'immeuble achevé depuis moins de quinze ans')})`}
                    </span>
                  </span>
                  {line.rentCents !== null ? <Amount value={euros(line.rentCents)} /> : null}
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground text-xs">
              {rentalIncome.from === 'typed'
                ? 'Les loyers saisis sur cette page remplacent ceux des locaux.'
                : 'Loyers soumis, reportés au cadre E de la 2065-SD, à la ligne IV-A01 du relevé de solde et à l’acompte B01 de l’exercice suivant.'}
            </p>
          </div>
        ) : null}
        {balance.form ? (
          <details className="text-sm">
            <summary className="cursor-pointer">Lignes du {formHeading('2572-SD', balance.form, 'relevé')}</summary>
            <ul className="mt-2 divide-y" aria-label="Lignes du relevé de solde">
              {balance.form.lines
                .filter((line) => line.euros !== 0 || line.code === '11')
                .map((line) => (
                  <li key={line.code} className="flex items-center justify-between gap-3 py-1.5">
                    <span>
                      <span className="font-mono text-xs">{line.code}</span> {line.label}
                    </span>
                    <span className="num">
                      <Amount value={line.euros} />
                    </span>
                  </li>
                ))}
            </ul>
            <p className="text-muted-foreground mt-2 text-xs">Chaque ligne est arrondie à l’euro&nbsp;; les créances s’imputent dans l’ordre du formulaire, dans la limite de l’impôt dû. Les crédits d’impôt saisis sont pris comme restituables&nbsp;; la part qui dépasse l’impôt se demande sur le formulaire 2573-SD.</p>
          </details>
        ) : null}
        {view.refundClaims.length > 0 ? (
          <div className="space-y-2 rounded-md border p-3 text-sm" aria-label="Créances à demander en remboursement">
            <p className="font-medium">Créances à demander en remboursement (2572-SD, case 14, et 2573-SD)</p>
            {view.refundClaims.map((claim) => (
              <div key={claim.id} className="space-y-0.5">
                <p className="flex items-center justify-between gap-3">
                  <span>{claim.label}</span>
                  <Amount value={euros(claim.claimCents)} />
                </p>
                <p className="text-muted-foreground text-xs">{claim.note}</p>
                {claim.form ? (
                  <p className="text-muted-foreground text-xs">
                    {formHeading('2573-SD', claim.form)}&nbsp;: {CLAIM_CASE[claim.form.case]}, remboursement demandé {formatLawEuros(claim.form.refund * 100)}
                    {claim.form.legalInterest > 0 ? `, intérêt légal ${formatLawEuros(claim.form.legalInterest * 100)}` : ''}.
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
        {paid.length > 0 ? (
          <ul className="divide-y">
            {paid.map((p) => (
              <li key={p.number} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span>
                  Acompte n°&nbsp;{p.number}, payé le <DateDisplay value={p.paidOn} />
                </span>
                <span className="flex items-center gap-2">
                  <Amount value={euros(p.amountCents)} />
                  {canWrite ? (
                    <Button variant="ghost" size="icon-sm" aria-label={`Retirer l’acompte n° ${p.number}`} title="Retirer" onClick={() => remove(p.number)} disabled={saving}>
                      <Trash2 aria-hidden />
                    </Button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {canWrite ? (
          <form onSubmit={add} className="grid gap-3 sm:grid-cols-[8rem_1fr_1fr_1fr_1fr_auto] sm:items-end">
            <Field label="Acompte" htmlFor="is-paid-number">
              <Select value={number} onValueChange={setNumber}>
                <SelectTrigger id="is-paid-number" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[1, 2, 3, 4].map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      N° {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Payé le" htmlFor="is-paid-on">
              <DateInput id="is-paid-on" value={paidOn} onValueChange={setPaidOn} />
            </Field>
            <Field label="Montant versé" htmlFor="is-paid-amount">
              <AmountInput id="is-paid-amount" value={amount} onValueChange={setAmount} />
            </Field>
            <Field label="Dont contribution sociale (B05)" htmlFor="is-paid-social" optional>
              <AmountInput id="is-paid-social" value={socialPart} onValueChange={setSocialPart} />
            </Field>
            <Field label="Dont revenus locatifs (B01)" htmlFor="is-paid-rental" optional>
              <AmountInput id="is-paid-rental" value={rentalPart} onValueChange={setRentalPart} />
            </Field>
            <Button type="submit" variant="outline" loading={saving}>
              Enregistrer l’acompte
            </Button>
          </form>
        ) : null}
      </CardContent>
    </Card>
  )
}

function AcomptesCard({ companyId, view, canWrite, onDone }: { companyId: string; view: CorporateTaxView; canWrite: boolean; onDone: () => void }) {
  const { busy, prepare } = usePrepare(companyId, onDone)
  const schedule = view.acomptes
  const fy = view.fiscalYear
  if (!schedule || !fy) return null
  const dueOn = schedule.items[0]?.date ?? fy.endDate
  const instalments = instalmentFigures(dueOn)
  const form = instalmentFormFigures(dueOn.slice(0, 4))
  const contribution = socialContributionInstalmentFigures(dueOn)
  const rental = schedule.rentalContribution ? Cgi_234_quindecies.contribution({ dateAppreciationIn: date(dueOn), baseIn: money(schedule.rentalContribution.rentsCents) }) : null
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Acomptes de l’exercice {schedule.exercice.year} (2571-SD)</h2>
        </CardTitle>
        <CardDescription>
          Calculés sur l’impôt de cet exercice ramené à douze mois (<Amount value={euros(schedule.referenceTaxCents)} />)&nbsp;:{' '}
          {instalments
            ? `${formatBp(instalments.shareBp)} à chaque échéance, aucun acompte si cet impôt ne dépasse pas ${instalments.exemptUpToCents === null ? 'le seuil légal' : formatLawEuros(instalments.exemptUpToCents)} (CGI, art. 1668).`
            : `${LAW_NOT_HELD} (CGI, art. 1668).`}
          {schedule.paidOnline ? ' Chaque acompte se paie par télérèglement, depuis l’espace professionnel (CGI, art.\u00a01681\u00a0septies, 4).' : null}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {schedule.items.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucune échéance d’acompte pour cet exercice.</p>
        ) : (
          <ul className="divide-y">
            {schedule.items.map((item, index) => (
              <li key={item.number} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-medium">
                    Acompte n°&nbsp;{item.number}, le <DateDisplay value={item.date} format="long" />
                  </p>
                  <p className="text-muted-foreground text-xs">{item.note}</p>
                  {item.creditsCents > 0 && item.payableCents !== null ? (
                    <p className="text-xs">
                      Imputations (ligne A17, {item.credits.map((credit) => credit.line).join(', ')})&nbsp;: <Amount value={euros(item.creditsCents)} />&nbsp;; à payer (ligne A18)&nbsp;: <Amount value={euros(item.payableCents)} />
                    </p>
                  ) : null}
                  {item.releve ? (
                    <details className="text-xs">
                      <summary className="cursor-pointer">Relevé 2571-SD de cet acompte</summary>
                      <ul className="mt-1 divide-y" aria-label={`Lignes du relevé de l’acompte n° ${item.number}`}>
                        {releveRows(item.releve).map((line) => (
                          <li key={line.code} className="flex items-center justify-between gap-3 py-1">
                            <span>
                              <span className="font-mono">{line.code}</span> {line.label}
                            </span>
                            <span className="num">
                              <Amount value={euros(line.cents)} />
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                  <p className="text-xs">
                    Écriture de paiement&nbsp;: <DraftLink companyId={companyId} state={schedule.drafts[index]} />
                  </p>
                </div>
                <div className="flex items-center gap-2 sm:flex-col sm:items-end">
                  <span className="num text-sm font-medium">{item.amountCents === null ? 'À calculer' : <Amount value={euros(item.amountCents)} />}</span>
                  {canWrite && schedule.exercice.exists && (item.amountCents ?? 0) > 0 && schedule.drafts[index]?.status !== 'validated' ? (
                    <Button size="xs" variant="outline" loading={busy === `acompte-${item.number}`} onClick={() => prepare(`acompte-${item.number}`, { kind: 'acompte', fiscalYearId: fy.id, number: item.number })}>
                      <FilePlus2 aria-hidden />
                      Préparer le paiement
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        {!schedule.exempt ? (
          <p className="text-muted-foreground mt-2 text-xs">
            Relevé 2571, aide au calcul&nbsp;: ligne A01, <Amount value={euros(schedule.form.normalBaseCents)} /> à {form ? formatBp(form.a01Bp) : 'taux non disponible'} = <Amount value={euros(schedule.form.a01Cents)} />&nbsp;; ligne A02, <Amount value={euros(schedule.form.reducedBaseCents)} /> à {form ? formatBp(form.a02Bp) : 'taux non disponible'} = <Amount value={euros(schedule.form.a02Cents)} />&nbsp;; ligne A04, <Amount value={euros(schedule.form.a04Cents)} />. Chaque ligne est arrondie à l’euro.
            {form ? null : ` Taux du relevé ${dueOn.slice(0, 4)} : ${LAW_NOT_HELD}.`}
          </p>
        ) : null}
        {!schedule.socialContribution.exempt ? (
          <p className="text-muted-foreground mt-2 text-xs">
            Contribution sociale (ligne B03)&nbsp;: à chaque échéance,{' '}
            {contribution ? `${formatPrecisePercent(contribution.instalmentPercent)} de l’impôt de référence au-delà de ${formatLawEuros(contribution.allowanceCents)}` : `l’impôt de référence au-delà de l’abattement (${LAW_NOT_HELD})`} (<Amount value={euros(schedule.socialContribution.baseCents)} />), soit <Amount value={euros(schedule.socialContribution.instalmentCents)} /> (CGI, art.&nbsp;1668&nbsp;D).
          </p>
        ) : null}
        {schedule.rentalContribution ? (
          <p className="text-muted-foreground mt-2 text-xs">
            {/* The rate from Cgi_234_quindecies.contribution (CGI art. 234 quindecies) on the rents; the 100 € threshold from the 2571-SD notice (isInstalment2571Rates: CGI art. 1681 quater A is not in @kledg/law) */}
            Contribution sur les revenus locatifs (ligne B01)&nbsp;: {rental?.applicable ? formatPercent(percentOf(rental.taux)) : form ? formatBp(form.b01Bp) : '?'} de <Amount value={euros(schedule.rentalContribution.rentsCents)} /> de loyers, soit <Amount value={euros(schedule.rentalContribution.grossCents)} />
            {schedule.rentalContribution.payableCents > 0 ? <>, un acompte unique à verser avec le dernier acompte.</> : <>&nbsp;: pas d’acompte, le montant ne dépasse pas {form?.b01FreeUpToCents != null ? formatLawEuros(form.b01FreeUpToCents) : 'le seuil du relevé'}.</>}
          </p>
        ) : null}
        {!schedule.exercice.exists ? <p className="text-muted-foreground mt-2 text-xs">Créez l’exercice {schedule.exercice.year} pour préparer les écritures de paiement.</p> : null}
      </CardContent>
    </Card>
  )
}

function ChargeCard({ companyId, view, canWrite, onDone }: { companyId: string; view: CorporateTaxView; canWrite: boolean; onDone: () => void }) {
  const { busy, prepare } = usePrepare(companyId, onDone)
  const fy = view.fiscalYear
  const c = view.computation
  if (!fy || !c) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Charge d’impôt de l’exercice</h2>
        </CardTitle>
        <CardDescription>
          Au dernier jour de l’exercice, l’impôt et la contribution sociale (<Amount value={euros(c.corporateTaxCents + c.socialContribution.cents)} />) au débit du {IS_ACCOUNTS.charge} et au crédit du {IS_ACCOUNTS.state}. Kledg la prépare en brouillon&nbsp;; les crédits d’impôt se comptabilisent à part.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3">
        <DraftLink companyId={companyId} state={view.charge} />
        {canWrite && view.charge.status !== 'validated' && !fy.isClosed ? (
          <Button size="sm" variant="outline" loading={busy === 'charge'} onClick={() => prepare('charge', { kind: 'charge', fiscalYearId: fy.id })}>
            <FilePlus2 aria-hidden />
            {view.charge.status === 'draft' ? 'Mettre à jour le brouillon' : 'Préparer l’écriture'}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  )
}

function FilingCard({ companyId, view, canWrite, onSaved }: { companyId: string; view: CorporateTaxView; canWrite: boolean; onSaved: () => void }) {
  const c = view.computation
  const fy = view.fiscalYear
  const filedRates = fy ? rateLabels(fy.endDate) : null
  const [filedOn, setFiledOn] = React.useState(view.today)
  const [result, setResult] = React.useState<number | null>(c?.resultBeforeDeficitsCents ?? 0)
  const [imputed, setImputed] = React.useState<number | null>(c?.deficits.imputedCents ?? 0)
  const [tax, setTax] = React.useState<number | null>(c?.corporateTaxCents ?? 0)
  const [reduced, setReduced] = React.useState<Answer>(c?.reducedRate.applied ? 'yes' : 'no')
  const [saving, setSaving] = React.useState(false)
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  if (!fy || !c) return null
  const url = `/api/companies/${encodeURIComponent(companyId)}/corporate-tax/filing`

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      await sendJson(
        url,
        'PUT',
        { fiscalYearId: fy.id, filedOn, resultBeforeDeficitsCents: result ?? 0, deficitsImputedCents: imputed ?? 0, corporateTaxCents: tax ?? 0, reducedRate: reduced === 'yes' },
        'Le dépôt n’a pas été enregistré. Réessayez dans un instant.',
      )
      toast.success('Dépôt enregistré')
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }
  const remove = async () => {
    setSaving(true)
    try {
      await sendJson(`${url}?fiscalYearId=${encodeURIComponent(fy.id)}`, 'DELETE', undefined, 'Le dépôt n’a pas été retiré. Réessayez dans un instant.')
      toast.success('Dépôt retiré')
      setConfirmOpen(false)
      onSaved()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Dépôt sur impots.gouv.fr</h2>
        </CardTitle>
        <CardDescription>
          Kledg ne dépose pas la déclaration. Une fois la 2065-SD déposée, indiquez ce qui a été déclaré&nbsp;: l’exercice suivant en tire ses acomptes et ses déficits reportables.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {view.filing ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              Déposée le <DateDisplay value={view.filing.filedOn} format="long" />, résultat fiscal avant déficits <Amount value={euros(view.filing.resultBeforeDeficitsCents)} />, impôt{' '}
              <Amount value={euros(view.filing.corporateTaxCents)} />
              {view.filing.reducedRate ? ', taux réduit appliqué' : ''}.
            </p>
            {canWrite ? (
              <Button variant="outline" size="sm" onClick={() => setConfirmOpen(true)}>
                Retirer le dépôt
              </Button>
            ) : null}
          </div>
        ) : canWrite && fy.endDate < view.today ? (
          <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
            <Field label="Date de dépôt" htmlFor="is-filed-on" required>
              <DateInput id="is-filed-on" value={filedOn} onValueChange={setFiledOn} />
            </Field>
            <Field label="Résultat fiscal avant déficits" htmlFor="is-filed-result" hint="Négatif pour un déficit (2033-B 352 ou 354, 2058-A XI ou XJ)">
              <AmountInput id="is-filed-result" value={result} onValueChange={setResult} allowNegative />
            </Field>
            <Field label="Déficits imputés" htmlFor="is-filed-imputed" hint="2033-B 360, 2058-A XL">
              <AmountInput id="is-filed-imputed" value={imputed} onValueChange={setImputed} />
            </Field>
            <Field label="Impôt sur les sociétés" htmlFor="is-filed-tax" hint={filedRates ? `Aux taux de ${filedRates.reduced} et ${filedRates.normal}, avant crédits d’impôt` : 'Avant crédits d’impôt'}>
              <AmountInput id="is-filed-tax" value={tax} onValueChange={setTax} />
            </Field>
            <Field label="Taux réduit appliqué" htmlFor="is-filed-reduced">
              <Select value={reduced} onValueChange={(v) => setReduced(v as Answer)}>
                <SelectTrigger id="is-filed-reduced" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="yes">Oui</SelectItem>
                  <SelectItem value="no">Non</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <div className="flex items-end">
              <Button type="submit" loading={saving}>
                Enregistrer le dépôt
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-muted-foreground text-sm">
            {fy.endDate < view.today ? 'Pas encore de dépôt enregistré pour cet exercice.' : 'La déclaration se dépose après la clôture de l’exercice.'}
          </p>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Retirer le dépôt de l’exercice ${fy.year} ?`}
        description="Kledg oublie la date et les montants déclarés. La déclaration reste déposée sur impots.gouv.fr."
        confirmLabel="Retirer"
        loading={saving}
        onConfirm={remove}
      />
    </Card>
  )
}

function PageSkeleton() {
  return (
    <div className="space-y-6" aria-busy>
      <div className="grid gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-24 w-full rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-96 w-full rounded-lg" />
    </div>
  )
}

/**
 * Impôt sur les sociétés (docs/impot-societes.md): the tax result of a
 * fiscal year from its validated entries, the IS at 15 % and 25 %, the
 * deficits, the balance and the acomptes of the next year, the draft
 * entries and the record of the filing. Kledg prepares; the user files on
 * impots.gouv.fr.
 */

/** The case of a claim on the 2573-SD (@kledg/law Remb2573_2026_demande.demande, Remb2573_2026_demande.cession, Remb2573_2026_demande.transferts), in French. */
const CLAIM_CASE: Record<NonNullable<CorporateTaxView['refundClaims'][number]['form']>['case'], string> = {
  notRefundable: 'non remboursable à ce jour',
  nonReportableRefundable: 'créance non reportable, remboursable',
  periodExpired: 'période d’imputation échue, remboursable',
  immediateRefund: 'remboursement immédiat',
  immediateRefundInDifficulty: 'remboursement immédiat, entreprise en difficulté',
}
export function CorporateTaxPage({ companyId }: { companyId: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { can } = useCompanyAccess()
  const canWrite = can({ entries: ['create'] })
  const canExport = can({ reports: ['export'] })
  const fiscalYearId = searchParams?.get('exercice') ?? ''
  const deadline = searchParams?.get('echeance') ?? ''
  const query = new URLSearchParams(fiscalYearId ? { fiscalYearId } : deadline ? { deadline } : {})
  const base = `/api/companies/${encodeURIComponent(companyId)}/corporate-tax`
  const { data, error, loading, reload } = useJson<CorporateTaxView>(`${base}${query.size ? `?${query}` : ''}`, LOAD_ERROR)

  const chooseYear = (id: string) => {
    const params = new URLSearchParams(searchParams?.toString() ?? '')
    params.set('exercice', id)
    params.delete('echeance')
    router.replace(`${pathname}?${params.toString()}`)
  }

  const view = data && (!fiscalYearId || data.fiscalYear?.id === fiscalYearId) ? data : null
  const c = view?.computation
  const fy = view?.fiscalYear
  const rates = fy ? rateLabels(fy.endDate) : null
  const social = fy ? socialContributionFigures(fy.endDate) : null
  const deficitLimits = fy ? deficitFigures(fy.endDate) : null
  const exportUrl = (format: 'pdf' | 'csv') => `${base}/export?${new URLSearchParams({ ...(fy ? { fiscalYearId: fy.id } : {}), format })}`
  const key = `${fy?.id ?? ''}:${data ? JSON.stringify([data.answers, data.deficits.openingTypedCents, data.filing]) : ''}`

  return (
    <div className="space-y-6">
      <PageHeader
        title="Impôt sur les sociétés"
        description="Kledg prépare le résultat fiscal, l’impôt, les acomptes et le solde de chaque exercice à partir des écritures validées. Vous vérifiez, puis vous déclarez et payez sur impots.gouv.fr."
        docsHref={docsUrl('fiscalYear')}
        actions={
          canExport && view?.status === 'ready' ? (
            <>
              <Button asChild variant="outline">
                <a href={exportUrl('pdf')} download>
                  <Download aria-hidden />
                  PDF
                </a>
              </Button>
              <Button asChild variant="outline">
                <a href={exportUrl('csv')} download>
                  <Download aria-hidden />
                  CSV
                </a>
              </Button>
            </>
          ) : null
        }
      />

      {error ? (
        <EmptyState bordered title="L’impôt ne s’est pas chargé" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
      ) : !view || loading ? (
        <PageSkeleton />
      ) : view.status === 'no-fiscal-year' ? (
        <EmptyState
          bordered
          icon={CalendarClock}
          title="Aucun exercice"
          description="L’impôt sur les sociétés se calcule par exercice. Créez le premier exercice de la société pour le préparer."
          action={
            <Button asChild size="sm">
              <Link href={`/${companyId}/fiscal-years`}>Créer un exercice</Link>
            </Button>
          }
        />
      ) : view.status === 'not-subject' ? (
        <EmptyState
          bordered
          icon={Scale}
          title="Pas d’impôt sur les sociétés à calculer"
          description="La société relève de l’impôt sur le revenu (entreprise individuelle, SCI, SNC... sans option pour l’impôt sur les sociétés) : son bénéfice est imposé chez ses associés, il n’y a rien à calculer ici. Si elle a opté pour l’impôt sur les sociétés, indiquez son régime dans les informations de la société."
          action={
            <Button asChild size="sm" variant="outline">
              <Link href={`/${companyId}/informations#regimes-fiscaux`}>Voir les régimes fiscaux</Link>
            </Button>
          }
        />
      ) : view.status === 'missing-regime' ? (
        <EmptyState
          bordered
          icon={Info}
          title="Régime d’impôt sur les sociétés non renseigné"
          description="Kledg choisit les formulaires (2033 au régime simplifié, 2050 au réel normal) d’après le régime d’imposition des bénéfices. Renseignez-le pour préparer l’impôt."
          action={
            <Button asChild size="sm">
              <Link href={`/${companyId}/informations#regimes-fiscaux`}>Renseigner le régime</Link>
            </Button>
          }
        />
      ) : !fy || !c ? null : (
        <React.Fragment key={key}>
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full space-y-2 sm:w-72">
              <Label htmlFor="is-year">Exercice</Label>
              <Select value={fy.id} onValueChange={chooseYear}>
                <SelectTrigger id="is-year" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {view.fiscalYears.map((y) => (
                    <SelectItem key={y.id} value={y.id}>
                      Exercice {y.year}
                      {y.filed ? ', déposé' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-muted-foreground text-sm">
              Du {formatDisplayDate(fy.startDate)} au {formatDisplayDate(fy.endDate)}. {view.formTitle}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label={view.reliable && fy.endDate < view.today ? 'Impôt de l’exercice' : 'Impôt de l’exercice estimé'}
              value={<Amount value={euros(c.totalCents)} />}
              hint={
                !rates
                  ? LAW_NOT_HELD
                  : c.reducedRate.applied
                    ? `Taux réduit de ${rates.reduced} puis ${rates.normal}`
                    : c.ifEligibleCents !== null
                      ? `${formatEuros(c.ifEligibleCents)} avec le taux réduit, si ses conditions sont remplies`
                      : `Taux normal de ${rates.normal}`
              }
            />
            <StatCard
              label={view.balance && view.balance.balanceCents < 0 ? 'Excédent d’acomptes' : 'Solde à payer'}
              value={<Amount value={euros(Math.abs(view.balance?.balanceCents ?? 0))} />}
              hint={view.balance?.deadline ? `Au plus tard le ${formatDisplayDate(view.balance.deadline.date)}, relevé 2572-SD` : undefined}
            />
            <StatCard
              label="Préparation"
              value={<StatusBadge tone={view.reliable ? 'success' : 'danger'}>{view.reliable ? 'Chiffres complets' : 'À corriger'}</StatusBadge>}
              hint={view.liasse ? `Déclaration de résultat au plus tard le ${formatDisplayDate(view.liasse.date)}${view.filing ? ', déposée' : ''}` : undefined}
            />
          </div>

          <Alert role="note">
            <Info aria-hidden />
            <AlertTitle>Kledg prépare, vous déclarez</AlertTitle>
            <AlertDescription>
              <p>
                Kledg ne dépose rien et ne paie rien&nbsp;: reportez le résultat fiscal sur la 2065-SD et son tableau, puis payez les acomptes et le solde dans votre espace professionnel sur{' '}
                <a href="https://www.impots.gouv.fr/professionnel" target="_blank" rel="noreferrer" className="text-link underline-offset-4 hover:underline">
                  impots.gouv.fr
                </a>
                . Les montants des formulaires sont arrondis à l’euro.
              </p>
            </AlertDescription>
          </Alert>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Contrôles</h2>
              </CardTitle>
              <CardDescription>Ce qu’il faut corriger ou vérifier avant de déclarer.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y">
                {view.checks.map((check) => (
                  <li key={check.id} className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-start sm:gap-4">
                    <StatusBadge tone={SEVERITY[check.severity].tone} className="w-fit shrink-0">
                      {SEVERITY[check.severity].label}
                    </StatusBadge>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-sm font-medium">{check.title}</p>
                      <p className="text-muted-foreground text-sm">{check.detail}</p>
                      {check.items?.length ? (
                        <ul className="text-muted-foreground list-disc space-y-0.5 pl-5 text-xs">
                          {check.items.map((item) => (
                            <li key={item}>{item}</li>
                          ))}
                        </ul>
                      ) : null}
                      {check.link ? (
                        <Link href={`/${companyId}/${check.link.page}`} className="text-link inline-flex items-center gap-1 text-sm underline-offset-4 hover:underline">
                          {check.link.label}
                          <ArrowRight aria-hidden className="size-3.5" />
                        </Link>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Résultat fiscal</h2>
              </CardTitle>
              <CardDescription>
                Du résultat comptable au résultat fiscal, avec la ligne du tableau {view.regime === 'simplified' ? '2033-B-SD' : '2058-A-SD'}. Seules les réintégrations certaines sont lues dans les comptes&nbsp;; le reste s’ajoute à la main.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <WorksheetTable lines={c.lines} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Calcul de l’impôt</h2>
              </CardTitle>
              <CardDescription>
                {rates ? `Taux réduit de ${rates.reduced} jusqu’à ${formatEuros(c.reducedRate.ceilingCents)} pour cet exercice, taux normal de ${rates.normal} au-delà (CGI, art. 219, I).` : `Taux de l’impôt sur les sociétés (CGI, art. 219, I) : ${LAW_NOT_HELD}.`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableBody>
                  <TableRow>
                    <TableCell className="whitespace-normal">Taux réduit{rates ? ` de ${rates.reduced}` : ''} sur <Amount value={euros(c.reducedRate.baseCents)} /></TableCell>
                    <TableCell numeric>
                      <Amount value={euros(c.reducedRate.taxCents)} />
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="whitespace-normal">Taux normal{rates ? ` de ${rates.normal}` : ''} sur <Amount value={euros(c.normalRate.baseCents)} /></TableCell>
                    <TableCell numeric>
                      <Amount value={euros(c.normalRate.taxCents)} />
                    </TableCell>
                  </TableRow>
                  <TableRow className="font-medium">
                    <TableCell>Impôt sur les sociétés</TableCell>
                    <TableCell numeric>
                      <Amount value={euros(c.corporateTaxCents)} />
                    </TableCell>
                  </TableRow>
                  <TableRow>
                    <TableCell className="whitespace-normal">
                      {!social
                        ? `Contribution sociale (CGI, art. 235 ter ZC) : ${LAW_NOT_HELD}`
                        : c.socialContribution.exempt
                          ? `Contribution sociale de ${formatBp(social.rateBp)} : exonérée`
                          : `Contribution sociale de ${formatBp(social.rateBp)} sur l’impôt au-delà de ${formatLawEuros(social.allowanceCents)} (CGI, art. 235 ter ZC)`}
                    </TableCell>
                    <TableCell numeric>
                      <Amount value={euros(c.socialContribution.cents)} />
                    </TableCell>
                  </TableRow>
                  {c.exceptionalContribution?.liable ? (
                    <TableRow>
                      <TableCell className="whitespace-normal">Contribution exceptionnelle des grandes entreprises de {formatPercent(c.exceptionalContribution.ratePercent)} sur <Amount value={euros(c.exceptionalContribution.baseCents)} /> (loi n° 2025-127, art. 48)</TableCell>
                      <TableCell numeric>
                        <Amount value={euros(c.exceptionalContribution.contributionCents)} />
                      </TableCell>
                    </TableRow>
                  ) : null}
                  <TableRow>
                    <TableCell>Moins&nbsp;: crédits d’impôt</TableCell>
                    <TableCell numeric>
                      <Amount value={euros(c.creditsCents)} />
                    </TableCell>
                  </TableRow>
                  <TableRow className="font-medium">
                    <TableCell>Impôt de l’exercice</TableCell>
                    <TableCell numeric>
                      <Amount value={euros(c.totalCents)} />
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <QuestionsCard companyId={companyId} view={view} canWrite={canWrite} onSaved={reload} />

          {view.deficits.history.length > 1 || c.deficits.closingCents > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Historique des déficits</h2>
                </CardTitle>
                <CardDescription>
                  D’après les dépôts enregistrés et cet exercice.{' '}
                  {deficitLimits
                    ? `Imputation limitée à ${formatLawEuros(deficitLimits.limitCents)}, majorés de ${formatBp(deficitLimits.shareAboveBp)} du bénéfice au-delà (CGI, art. 209, I).`
                    : `Plafond d’imputation (CGI, art. 209, I) : ${LAW_NOT_HELD}.`}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Exercice</TableHead>
                      <TableHead numeric>Au début</TableHead>
                      <TableHead numeric>Imputés</TableHead>
                      <TableHead numeric>Créés</TableHead>
                      <TableHead numeric>À reporter</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {view.deficits.history.map((h) => (
                      <TableRow key={h.fiscalYearId}>
                        <TableCell>
                          {h.year}
                          {h.basis === 'unknown' ? <span className="text-muted-foreground text-xs"> (dépôt non enregistré)</span> : null}
                        </TableCell>
                        {[h.openingCents, h.imputedCents, h.createdCents, h.closingCents].map((v, i) => (
                          <TableCell key={i} numeric>
                            {v === null ? <span className="text-muted-foreground">?</span> : <Amount value={euros(v)} />}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          ) : null}

          <ManualLinesCard companyId={companyId} view={view} canWrite={canWrite} onSaved={reload} />

          <CarryBackCard view={view} />

          <FactsCard key={`${key}:facts`} companyId={companyId} view={view} canWrite={canWrite} onSaved={reload} />

          <CreditsCard view={view} />

          <ResearchFormCard view={view} />

          <NonProfessionalAssetsCard key={`${key}:tanp`} companyId={companyId} view={view} canWrite={canWrite} onSaved={reload} />

          {view.fiscalYear ? (
            <InternationalCard
              key={`${key}:international`}
              companyId={companyId}
              fiscalYearId={view.fiscalYear.id}
              facts={view.international ?? {}}
              turnoverCents={view.turnoverCents ?? 0}
              grossAssetsCents={view.grossAssetsCents ?? 0}
              canWrite={canWrite}
              onSaved={reload}
            />
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            <VehiclesCard companyId={companyId} view={view} />
            <PartnerInterestCard key={`${key}:${view.partnerInterest?.averageLoansCents ?? ''}:${view.partnerInterest?.rateBp ?? ''}`} companyId={companyId} view={view} canWrite={canWrite} onSaved={reload} />
            <RelatedInterestCard companyId={companyId} view={view} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <BalanceCard companyId={companyId} view={view} canWrite={canWrite} onSaved={reload} />
            <AcomptesCard companyId={companyId} view={view} canWrite={canWrite} onDone={reload} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChargeCard companyId={companyId} view={view} canWrite={canWrite} onDone={reload} />
            <FilingCard companyId={companyId} view={view} canWrite={canWrite} onSaved={reload} />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Ce que Kledg ne peut pas savoir</h2>
              </CardTitle>
              <CardDescription>À vérifier et, le cas échéant, à ajouter à la main.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {view.notFromTheBooks.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Sources</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-1 text-sm">
                {view.sources.map((source) => (
                  <li key={source.url}>
                    <a href={source.url} target="_blank" rel="noreferrer" className="text-link inline-flex items-center gap-1 underline-offset-4 hover:underline">
                      <FileText aria-hidden className="size-3.5" />
                      {source.label}
                    </a>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </React.Fragment>
      )}
    </div>
  )
}
