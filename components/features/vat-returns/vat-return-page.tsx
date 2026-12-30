'use client'

import * as React from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { ArrowRight, CalendarClock, ChevronLeft, ChevronRight, Download, FilePlus2, FileText, Info, Landmark } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { DateInput } from '@/components/ui/date-input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ProposeWithAiButton } from '@/components/features/ai-assist/propose-with-ai-button'
import { Amount, ConfirmDialog, DateDisplay, EmptyState, Field, PageHeader, StatCard, StatusBadge, formatDisplayDate, type StatusTone } from '@/components/shared'
import { useCompanyAccess } from '@/components/features/companies/company-access'
import { euros, sendJson, useJson } from '@/components/features/year-end/shared'
import { isPlural, plural } from '@/lib/utils/plural'
import { docsUrl } from '@/lib/docs-links'
import type { VatReturnView } from '@/lib/vat-returns/load-vat-return.service'
import type { VatReturnLine } from '@/lib/vat-returns/compute'
import type { CheckSeverity } from '@/lib/vat-returns/checks'
import type { VatSettlementResult } from '@/lib/vat-returns/prepare-vat-settlement.service'
import type { VatFilingSaved } from '@/lib/vat-returns/record-vat-filing.service'
import { CA12_LINES, CA3_LINES, TYPED_BASE_LINES, VAT_RETURN_LINES } from '@/lib/vat-returns/forms'
import { Instalment3514List, Refund3519Card, VehicleTaxAnnexCard } from './vat-return-annexes'
import { VatInstalmentsCard } from './vat-instalments-card'
import { EuStatementsCard } from './eu-statements-card'
import { EuVatRefundCard } from './eu-vat-refund-card'
import { StockRegularisationsCard } from './stock-regularisations-card'
import { EuGoodsRegisterCard } from './eu-goods-register-card'
import type { OssReturn } from '@/lib/vat-returns/oss-return.service'
import { formatVatRate } from '@/lib/invoices/amounts'
import { formatCentsFr } from '@/lib/utils/money'
import { OSS_VAT_ACCOUNT } from '@/lib/invoices/oss'
import { formatEuros, formatLawDay, lawToday } from '@/lib/utils/law-format'
import * as Cgi_298_sexdecies_g from '@kledg/law/Cgi_298_sexdecies_g'
import * as Cgian2_242_septies_a from '@kledg/law/Cgian2_242_septies_a'
import * as Loi_2025_127_38 from '@kledg/law/Loi_2025_127_38'
import * as Pcg_1214_44 from '@kledg/law/Pcg_1214_44'
import { date, isoDate, optional, textInForce, UNIT } from '@kledg/law/valeurs'

const SEVERITY: Record<CheckSeverity, { tone: StatusTone; label: string }> = {
  blocking: { tone: 'danger', label: 'À corriger' },
  warning: { tone: 'warning', label: 'À vérifier' },
  info: { tone: 'info', label: 'Information' },
  ok: { tone: 'success', label: 'OK' },
}

const ORIGIN: Record<VatReturnLine['status'], { tone: StatusTone; label: string }> = {
  computed: { tone: 'success', label: 'Calculé' },
  entered: { tone: 'info', label: 'Saisi' },
  manual: { tone: 'warning', label: 'À remplir' },
  total: { tone: 'neutral', label: 'Total' },
}

const LOAD_ERROR = 'La déclaration de TVA ne s’est pas chargée. Réessayez dans un instant.'

/** Where a return of the millésime Kledg prepares puts the refund request, the credit carried and the base of the next year's acomptes (forms.ts, `ouSeDeclarent` of the forms). */
const CA3_RETURN_LINES = VAT_RETURN_LINES.CA3
const CA12_RETURN_LINES = VAT_RETURN_LINES.CA12
/** CA12: the line of the base of the next year's acomptes (57). */
const NEXT_BASE_LINE = CA12_RETURN_LINES.instalmentBaseLine ?? CA12_LINES.L57.code

/** The hint of the refund requested on a return: its line, where it is made (form 3519, cadre VII), the unit and the credit it may not exceed. */
function refundHint(form: 'CA3' | 'CA12'): string {
  const { refund } = form === 'CA3' ? CA3_RETURN_LINES : CA12_RETURN_LINES
  const where = refund.cadre ? ` (cadre ${refund.cadre})` : ''
  const unit = refund.unit === 'euro' ? ', en euros entiers' : ''
  const credit = form === 'CA3' ? 'le crédit' : 'le solde excédentaire'
  const request = refund.form ? ` Demande sur le formulaire ${refund.form}.` : ''
  return `Ligne ${refund.line} de la ${form}${where}${unit}, au plus ${credit} de la ligne ${refund.statementLine}.${request}`
}

/** The account of a VAT movement (PCG art. 1214-44): the subdivision the article or the list names, else the account. */
const vatAccount = (taxe: Pcg_1214_44.Taxe) => {
  const accounts = Pcg_1214_44.compteDeTaxe({ taxeIn: taxe })
  return String(optional(accounts.subdivision) ?? accounts.compte)
}

/** End of the simplified regime of VAT (loi n° 2025-127, art. 38, VI) read on `day`, null when @kledg/law holds no rule. */
function simplifiedRegimeEnd(day: string): { firstDayAfter: string; lastDay: string } | null {
  if (!textInForce(Loi_2025_127_38, day)) return null
  const end = Loi_2025_127_38.entreeEnVigueur({ dateAppreciationIn: date(day), exerciceDecaleAuRegimeSimplifieIn: false, finExerciceComprenant31Decembre2026In: date('2026-12-31') })
  return { firstDayAfter: isoDate(end.premierJour), lastDay: isoDate(end.dernierJourRegimeSimplifie) }
}

/** Copy of the last CA12: the end of the simplified regime, from @kledg/law. */
function regimeEndsText(periodEnd: string): string {
  const end = simplifiedRegimeEnd(periodEnd)
  if (!end) return 'Dernière CA12\u00a0: la fin du régime simplifié n’est pas connue de Kledg à cette date, vérifiez les acomptes à la main.'
  return `Dernière CA12\u00a0: le régime simplifié de TVA est supprimé au ${formatLawDay(end.firstDayAfter)} (loi n° 2025-127, art. 38). Aucun acompte n’est dû en ${end.firstDayAfter.slice(0, 4)}\u00a0; la TVA se déclare ensuite sur la CA3, chaque mois ou chaque trimestre.`
}

function regimeEndsHint(periodEnd: string): string {
  const end = simplifiedRegimeEnd(periodEnd)
  return end ? `Régime simplifié supprimé en ${end.firstDayAfter.slice(0, 4)}` : 'Fin du régime simplifié inconnue de Kledg'
}

/** No instalment next year: the base is under the threshold of CGI art. 287, 3 for the next exercice (`acomptes.exemptionThresholdEuros`). */
function noInstalmentHint(thresholdEuros: number | null): string {
  return thresholdEuros === null ? 'Pas d’acompte' : `Pas d’acompte\u00a0: base sous ${formatEuros(thresholdEuros * 100)}`
}

/**
 * Copy for a simplified-regime company whose exercice is not the calendar
 * year and that no exercice covers: the due date of its annual return
 * (CGI ann. II art. 242 septies A, declarationExercice, shown on an exercice
 * closed on 30 June) and the end of the regime (loi n° 2025-127, art. 38,
 * VI), both read today.
 */
function notCoveredDescription(today: string): string {
  const exampleEnd = `${today.slice(0, 4)}-06-30`
  const dueDay = textInForce(Cgian2_242_septies_a, today) ? optional(Cgian2_242_septies_a.declarationExercice({ dateAppreciationIn: date(today), clotureExerciceIn: date(exampleEnd) }).dateLimite) : null
  const due = { dueDate: dueDay === null ? null : isoDate(dueDay) }
  const dueText = due.dueDate ? `se dépose après la clôture (pour un exercice clos le ${formatLawDay(exampleEnd)}, au plus tard le ${formatLawDay(due.dueDate)})` : 'se dépose après la clôture'
  const end = simplifiedRegimeEnd(today)
  const endText = end ? ` Le régime simplifié s’arrête à la fin de l’exercice qui comprend le ${formatLawDay(end.lastDay)} (loi n° 2025-127, art. 38)\u00a0: les déclarations CA3 suivantes sont préparées ici.` : ''
  return `La société est au régime simplifié avec un exercice qui ne finit pas le 31 décembre\u00a0: sa déclaration annuelle porte sur l’exercice et ${dueText}. Kledg la prépare pour chaque exercice ouvert dans les exercices comptables\u00a0: aucun ne couvre encore la période en cours.${endText}`
}

/**
 * "dans les 3 ans qui suivent la date limite de sa déclaration": the period of
 * CGI art. 298 sexdecies G, VI (modificationDeclaration of @kledg/law), read on
 * a return due today.
 */
function ossCorrectionPeriod(): string {
  const today = lawToday()
  // A due day in mid-year, so a period ending the day before its anniversary still counts in whole years
  const dueDay = `${today.slice(0, 4)}-07-15`
  if (!textInForce(Cgi_298_sexdecies_g, today)) return 'dans le délai que prévoit la loi'
  const lastDay = isoDate(Cgi_298_sexdecies_g.modificationDeclaration({ dateAppreciationIn: date(today), dateLimiteInitialeIn: date(dueDay) }).dateLimiteModification)
  const years = Number(lastDay.slice(0, 4)) - Number(dueDay.slice(0, 4))
  return `dans les ${years}\u00a0ans qui suivent la date limite de sa déclaration`
}

/** Whole euros as the form wants them ("1 234 €"), empty for a column the line does not have. */
function FormEuros({ value }: { value: number | null }) {
  if (value === null) return null
  return <Amount value={value} decimals={0} />
}

/** The amount of the books under the figure to type, when they differ (rounding to the euro). */
function BooksAmount({ cents, formEuros }: { cents: number | null; formEuros: number | null }) {
  if (cents === null || formEuros === null || cents === formEuros * 100) return null
  return (
    <span className="text-muted-foreground block text-xs">
      comptes&nbsp;: <Amount value={euros(cents)} />
    </span>
  )
}

function LinesTable({ lines }: { lines: VatReturnLine[] }) {
  return (
    <>
      <div className="hidden lg:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-14">Ligne</TableHead>
              <TableHead className="w-16">Case</TableHead>
              <TableHead>Libellé</TableHead>
              <TableHead numeric className="w-36">
                Base hors taxe
              </TableHead>
              <TableHead numeric className="w-36">
                Taxe ou montant
              </TableHead>
              <TableHead className="w-28">Origine</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line) => (
              <TableRow key={`${line.code}-${line.box}`} className={line.status === 'total' ? 'font-medium' : undefined}>
                <TableCell className="font-mono text-xs">{line.code}</TableCell>
                <TableCell className="text-muted-foreground font-mono text-xs">{line.box ?? ''}</TableCell>
                <TableCell className="whitespace-normal">
                  <span className="block">{line.label}</span>
                  <span className="text-muted-foreground block text-xs">{line.hint}</span>
                </TableCell>
                <TableCell numeric>
                  <FormEuros value={line.base} />
                  <BooksAmount cents={line.baseCents} formEuros={line.base} />
                </TableCell>
                <TableCell numeric>
                  <FormEuros value={line.amount} />
                  <BooksAmount cents={line.amountCents} formEuros={line.amount} />
                </TableCell>
                <TableCell>
                  <StatusBadge tone={ORIGIN[line.status].tone}>{ORIGIN[line.status].label}</StatusBadge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="divide-y lg:hidden" aria-label="Lignes de la déclaration">
        {lines.map((line) => (
          <li key={`${line.code}-${line.box}`} className="space-y-1 py-3">
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm">
                <span className="font-mono text-xs">{line.code}</span> {line.label}
              </p>
              <StatusBadge tone={ORIGIN[line.status].tone} className="shrink-0">
                {ORIGIN[line.status].label}
              </StatusBadge>
            </div>
            <dl className="text-sm">
              {line.base !== null ? (
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Base</dt>
                  <dd className="num">
                    <FormEuros value={line.base} />
                  </dd>
                </div>
              ) : null}
              {line.amount !== null ? (
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">{line.columns === 'base-tax' ? 'Taxe' : 'Montant'}</dt>
                  <dd className="num">
                    <FormEuros value={line.amount} />
                  </dd>
                </div>
              ) : null}
            </dl>
            <p className="text-muted-foreground text-xs">
              {line.box ? `Case ${line.box}. ` : ''}
              {line.hint}
            </p>
          </li>
        ))}
      </ul>
    </>
  )
}

function FilingCard({ companyId, view, canWrite, onSaved }: { companyId: string; view: VatReturnView; canWrite: boolean; onSaved: () => void }) {
  const result = view.computation?.result
  const [filedOn, setFiledOn] = React.useState(view.today)
  const [due, setDue] = React.useState<number | null>((result?.dueEuros ?? 0) * 100)
  const [credit, setCredit] = React.useState<number | null>((result?.creditEuros ?? 0) * 100)
  const [refund, setRefund] = React.useState<number | null>((result?.refundEuros ?? 0) * 100)
  const [saving, setSaving] = React.useState(false)
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const period = view.period
  if (!period) return null
  const url = `/api/companies/${encodeURIComponent(companyId)}/vat-returns/filing`
  // CA3: credit = refund on form 3519 + credit carried; CA12: excess balance = refund of cadre VII + credit carried
  const periodCreditCents = (result?.refundableEuros ?? 0) * 100
  const canRefund = periodCreditCents > 0
  // The minimum of a request, read from the law by the computation (Cgian2_242_0_c.montantMinimal of @kledg/law, CGI ann. II
  // art. 242-0 C, by kind of return). Shown, not enforced.
  const minimumEuros = result?.refundMinimumEuros ?? null
  const refundMinimum = minimumEuros === null ? '' : ` La demande porte sur au moins ${minimumEuros}\u00a0€ (CGI, annexe II, art. 242-0 C)\u00a0: en dessous, Kledg l’enregistre et vous prévient.`
  const changeRefund = (value: number | null) => {
    setRefund(value)
    setCredit(Math.max(periodCreditCents - (value ?? 0), 0))
  }

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      const saved = await sendJson<VatFilingSaved>(url, 'PUT', { period: period.id, filedOn, amountDueCents: due ?? 0, creditCents: credit ?? 0, refundCents: canRefund ? (refund ?? 0) : 0 }, 'Le dépôt n’a pas été enregistré. Réessayez dans un instant.')
      toast.success('Dépôt enregistré')
      for (const warning of saved?.warnings ?? []) toast.warning(warning, { duration: 20_000 })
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
      await sendJson(`${url}?period=${encodeURIComponent(period.id)}`, 'DELETE', undefined, 'Le dépôt n’a pas été retiré. Réessayez dans un instant.')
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
          Kledg ne dépose pas la déclaration. Une fois déposée dans votre espace professionnel, indiquez-le ici&nbsp;: la période suivante vérifiera le paiement et le crédit reporté.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {view.filing ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              Déposée le <DateDisplay value={view.filing.filedOn} format="long" />
              {view.filing.amountDueCents > 0 ? (
                <>
                  , <Amount value={euros(view.filing.amountDueCents)} /> payés
                </>
              ) : view.filing.creditCents > 0 ? (
                <>
                  , crédit de <Amount value={euros(view.filing.creditCents)} /> reporté
                </>
              ) : null}
              {view.filing.refundCents > 0 ? (
                <>
                  , remboursement de <Amount value={euros(view.filing.refundCents)} /> demandé
                </>
              ) : null}
              .
            </p>
            {canWrite ? (
              <Button variant="outline" size="sm" onClick={() => setConfirmOpen(true)}>
                Retirer le dépôt
              </Button>
            ) : null}
          </div>
        ) : canWrite ? (
          <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
            <Field label="Date de dépôt" htmlFor="vat-filed-on" required>
              <DateInput id="vat-filed-on" value={filedOn} onValueChange={setFiledOn} />
            </Field>
            <Field label="Montant payé" htmlFor="vat-filed-due" hint={`Ligne ${CA3_LINES.L28.code} de la CA3, ligne ${CA12_LINES.L33.code} de la CA12`}>
              <AmountInput id="vat-filed-due" value={due} onValueChange={setDue} />
            </Field>
            <Field label="Crédit reporté" htmlFor="vat-filed-credit" hint={`Ligne ${CA3_RETURN_LINES.refund.carriedLine} de la CA3, ligne ${CA12_RETURN_LINES.refund.carriedLine} de la CA12`}>
              <AmountInput id="vat-filed-credit" value={credit} onValueChange={setCredit} />
            </Field>
            {canRefund ? (
              <Field
                label="Remboursement demandé"
                htmlFor="vat-filed-refund"
hint={`${refundHint(period.form)} Porté au compte ${vatAccount(Pcg_1214_44.Taxe.RemboursementDemande(UNIT))}.${refundMinimum}`}
              >
                <AmountInput id="vat-filed-refund" value={refund} onValueChange={changeRefund} />
              </Field>
            ) : null}
            <div className="sm:col-span-2">
              <Button type="submit" loading={saving}>
                Enregistrer le dépôt
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-muted-foreground text-sm">Pas encore de dépôt enregistré pour cette période.</p>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Retirer le dépôt de ${period.label} ?`}
        description="Kledg oublie la date et les montants déposés. La déclaration reste déposée sur impots.gouv.fr."
        confirmLabel="Retirer"
        loading={saving}
        onConfirm={remove}
      />
    </Card>
  )
}

/**
 * What the return asks and the books do not hold (lib/vat-returns/adjustments.ts): the energy excise, the taxes
 * assimilées, the payment group of a CA3 and the bases of the lines the books cannot tell. An empty field is not
 * answered: its line stays to fill by hand.
 */
// LABELS: the input lines X4 and Z4 of the energy excise and the annex 3310 A behind line 29 (3310-CA3-SD and 3517-S-SD 2026): Ca3_2026_cadre_b.decompteTva, Ca12_2026_cadre_vi.recapitulation and A3310_2026_taxes.totalDeLAnnexe take them as inputs and name only the lines they compute
function AdjustmentsCard({ companyId, view, canWrite, onSaved }: { companyId: string; view: VatReturnView; canWrite: boolean; onSaved: () => void }) {
  const stored = view.adjustments ?? null
  const [exciseCredit, setExciseCredit] = React.useState<number | null>(stored?.exciseCreditCents ?? null)
  const [exciseDue, setExciseDue] = React.useState<number | null>(stored?.exciseDueCents ?? null)
  const [taxes, setTaxes] = React.useState<number | null>(stored?.assimilatedTaxesCents ?? null)
  const [groupMember, setGroupMember] = React.useState(stored?.groupMember ?? false)
  const [baseLines, setBaseLines] = React.useState<Record<string, number | null>>(stored?.baseLines ?? {})
  const [saving, setSaving] = React.useState(false)
  const period = view.period
  if (!period) return null
  const ca3 = period.form === 'CA3'
  // Excise and taxes assimilées lines of the form (forms.ts, `ouSeDeclarent` of the forms)
  const formLines = ca3 ? CA3_RETURN_LINES : CA12_RETURN_LINES
  const lines = TYPED_BASE_LINES[period.form]
  const typedCount = stored ? [stored.exciseCreditCents, stored.exciseDueCents, stored.assimilatedTaxesCents].filter((v) => v !== null).length + Object.keys(stored.baseLines).length + (stored.groupMember ? 1 : 0) : 0

  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      const typed = Object.fromEntries(Object.entries(baseLines).filter((entry): entry is [string, number] => entry[1] !== null))
      await sendJson(
        `/api/companies/${encodeURIComponent(companyId)}/vat-returns/adjustments`,
        'PUT',
        { period: period.id, exciseCreditCents: exciseCredit, exciseDueCents: exciseDue, assimilatedTaxesCents: taxes, groupMember: ca3 && groupMember, baseLines: typed },
        'Les montants n’ont pas été enregistrés. Réessayez dans un instant.',
      )
      toast.success('Montants enregistrés')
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
          <h2>Montants hors comptabilité</h2>
        </CardTitle>
        <CardDescription>
          Ce que la déclaration demande et que ni les comptes ni les factures ne distinguent. Kledg les reporte sur leurs lignes et les compte dans les totaux. Un champ vide laisse sa ligne à remplir à la main&nbsp;; saisissez 0 pour indiquer qu’il n’y a rien.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {canWrite ? (
          <form onSubmit={save} className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Crédit d’accise sur les énergies" htmlFor="vat-adj-excise-credit" hint={`Ligne ${formLines.excise.creditTotalLine}. Imputé ligne ${formLines.excise.imputedLine}, ${ca3 ? `dans la limite de la TVA due (ligne ${CA3_LINES.TD.code})` : `dans la limite de la ligne ${CA12_LINES.L33.code}`}.`}>
                <AmountInput id="vat-adj-excise-credit" value={exciseCredit} onValueChange={setExciseCredit} />
              </Field>
              <Field label="Accise sur les énergies due" htmlFor="vat-adj-excise-due" hint={`Ligne ${formLines.excise.dueTotalLine}, reportée ligne ${formLines.excise.dueLine} et ajoutée à la ligne ${ca3 ? CA3_LINES.L32.code : CA12_LINES.L56.code}.`}>
                <AmountInput id="vat-adj-excise-due" value={exciseDue} onValueChange={setExciseDue} />
              </Field>
              <Field
                label={view.computation?.annex ? 'Autres taxes assimilées' : 'Taxes assimilées'}
                htmlFor="vat-adj-taxes"
                hint={
                  view.computation?.annex
                    ? `Hors ${[view.computation.annex.year !== null ? 'taxes sur les véhicules du registre' : null, view.computation.annex.printedAdvertisingYear !== null ? 'taxe sur les imprimés publicitaires' : null].filter((t) => t !== null).join(' et ')}, que Kledg calcule\u00a0: elles s’y ajoutent ligne ${formLines.assimilatedTaxes.line}.`
                    : formLines.assimilatedTaxes.annex
                      ? `Ligne ${formLines.assimilatedTaxes.line}\u00a0: total de l’annexe ${formLines.assimilatedTaxes.annex}.`
                      : `Ligne ${formLines.assimilatedTaxes.line}\u00a0: total des taxes assimilées.`
                }
              >
                <AmountInput id="vat-adj-taxes" value={taxes} onValueChange={setTaxes} />
              </Field>
            </div>
            {ca3 ? (
              <div className="flex items-start gap-2">
                <Checkbox id="vat-adj-group" checked={groupMember} onCheckedChange={(value) => setGroupMember(value === true)} />
                <div className="space-y-1">
                  <Label htmlFor="vat-adj-group">Membre d’un groupe en paiement consolidé (CGI, art. 1693 ter)</Label>
                  <p className="text-muted-foreground text-sm">Le crédit de la ligne {CA3_RETURN_LINES.refund.statementLine} est transféré à la société tête de groupe (ligne {CA3_LINES.AA.code}) et le total à payer est acquitté par elle (ligne {CA3_LINES.AB.code}).</p>
                </div>
              </div>
            ) : null}
            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">Opérations que la comptabilité ne distingue pas (bases hors taxes)</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                {lines.map((line) => (
                  <Field key={line.code} label={`Ligne ${line.code}`} htmlFor={`vat-adj-line-${line.code}`} hint={line.label}>
                    <AmountInput id={`vat-adj-line-${line.code}`} value={baseLines[line.code] ?? null} onValueChange={(value) => setBaseLines((current) => ({ ...current, [line.code]: value }))} />
                  </Field>
                ))}
              </div>
            </fieldset>
            <Button type="submit" loading={saving}>
              Enregistrer les montants
            </Button>
          </form>
        ) : (
          <p className="text-muted-foreground text-sm">
            {typedCount > 0
              ? `${plural(typedCount, 'montant saisi', 'montants saisis')} pour cette période : ${isPlural(typedCount) ? 'ils figurent sur leurs lignes' : 'il figure sur sa ligne'} avec l’origine « Saisi ».`
              : 'Aucun montant saisi pour cette période.'}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

function SettlementCard({ companyId, view, canWrite, onDone }: { companyId: string; view: VatReturnView; canWrite: boolean; onDone: () => void }) {
  const [preparing, setPreparing] = React.useState(false)
  const period = view.period
  if (!period) return null
  const settlement = view.settlement

  const prepare = async () => {
    setPreparing(true)
    try {
      const result = await sendJson<VatSettlementResult>(
        `/api/companies/${encodeURIComponent(companyId)}/vat-returns/settlement`,
        'POST',
        { period: period.id },
        'L’écriture de liquidation n’a pas été préparée. Réessayez dans un instant.',
      )
      if (result) toast.success(result.message)
      onDone()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setPreparing(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Écriture de liquidation</h2>
        </CardTitle>
        <CardDescription>
          Elle solde les comptes de TVA de la période et constate la TVA à décaisser ({vatAccount(Pcg_1214_44.Taxe.ADecaisser(UNIT))}) ou le crédit à reporter ({vatAccount(Pcg_1214_44.Taxe.CreditAReporter(UNIT))}). Un remboursement demandé, enregistré avec le dépôt, va au compte {vatAccount(Pcg_1214_44.Taxe.RemboursementDemande(UNIT))}. Kledg la prépare en brouillon&nbsp;: vous la validez une fois la déclaration déposée.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3">
        {settlement.status === 'none' ? (
          <p className="text-muted-foreground text-sm">Pas encore préparée.</p>
        ) : (
          <p className="text-sm">
            {settlement.status === 'validated' ? 'Validée' : 'Brouillon'}{' '}
            <Link href={`/${companyId}/entries/${settlement.entryId}`} className="text-link font-mono underline-offset-4 hover:underline">
              {settlement.entryNumber}
            </Link>
            , référence <span className="font-mono text-xs">{settlement.reference}</span>.
          </p>
        )}
        {settlement.status === 'draft' && (view.filing?.refundCents ?? 0) > 0 ? (
          <p className="text-muted-foreground w-full text-sm">Remboursement demandé avec le dépôt&nbsp;: mettez à jour le brouillon s’il a été préparé avant, pour porter ce montant au compte {vatAccount(Pcg_1214_44.Taxe.RemboursementDemande(UNIT))}.</p>
        ) : null}
        {canWrite && settlement.status !== 'validated' ? (
          <Button size="sm" variant="outline" onClick={prepare} loading={preparing}>
            <FilePlus2 aria-hidden />
            {settlement.status === 'draft' ? 'Mettre à jour le brouillon' : 'Préparer l’écriture'}
          </Button>
        ) : null}
      </CardContent>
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
 * Déclarations de TVA (docs/declarations-tva.md): the CA3 or the CA12 of a
 * period computed from the validated entries, with the form line numbers,
 * the checks, the settlement draft and the record of the filing. Kledg
 * prepares; the user files on impots.gouv.fr.
 */
const COUNTRY_NAMES = new Intl.DisplayNames(['fr'], { type: 'region' })
const countryName = (code: string) => COUNTRY_NAMES.of(code) ?? code

/** The quarter before or after a key "2026-T3". */
function shiftQuarter(key: string, by: number): string {
  const index = Number(key.slice(0, 4)) * 4 + Number(key.slice(6)) - 1 + by
  return `${Math.floor(index / 4)}-T${(index % 4) + 1}`
}

/**
 * The OSS return of a quarter (guichet unique, #190): the sales taxed in
 * another member state, by state, rate and goods or services. Shown only
 * when the company has such sales.
 */
/** "2026-T1" as "1er trimestre 2026". */
function quarterLabel(period: string): string {
  const [year, quarter] = period.split('-T')
  return `${quarter === '1' ? '1er' : `${quarter}e`} trimestre ${year}`
}

/** Whether distance sales of a quarter go through the one-stop shop instead of the CA3 (CGI art. 298 sexdecies G), from regimeParticulier on its first day. */
function ossSchemeText(firstDay: string): string {
  if (!textInForce(Cgi_298_sexdecies_g, firstDay)) return 'Régime du guichet unique (CGI, art. 298 sexdecies G)\u00a0: règle non disponible dans @kledg/law à cette date.'
  const scheme = Cgi_298_sexdecies_g.regimeParticulier({
    dateAppreciationIn: date(firstDay),
    operationIn: Cgi_298_sexdecies_g.Operation.VenteADistanceIntracommunautaire(UNIT),
    etabliEnFranceIn: true,
    destinataireNonAssujettiIn: true,
    imposableDansUnAutreEtatMembreIn: true,
    etabliDansLEtatDeConsommationIn: false,
    serviceDeLArticle259DIn: false,
    departEtArriveeDansLeMemeEtatIn: false,
  })
  const source = 'CGI, art. 298 sexdecies G'
  return scheme.peutSePrevaloir
    ? `Cette TVA ne figure pas sur la CA3\u00a0: elle se déclare et se paie au guichet unique, pour le trimestre du ${formatDisplayDate(isoDate(scheme.debutPeriode))} au ${formatDisplayDate(isoDate(scheme.finPeriode))} (${source}).`
    : `Ces ventes ne relèvent pas du guichet unique à cette date (${source})\u00a0: vérifiez leur déclaration.`
}

function OssReturnCard({ companyId, canExport }: { companyId: string; canExport: boolean }) {
  const [quarter, setQuarter] = React.useState<string | null>(null)
  const base = `/api/companies/${encodeURIComponent(companyId)}/vat-returns/oss`
  const { data, error } = useJson<OssReturn>(quarter ? `${base}?quarter=${quarter}` : base, 'La déclaration OSS ne s’est pas chargée.')
  if (error) return null
  if (!data?.hasOssSales) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Guichet unique OSS, {data.quarter}e trimestre {data.year}</h2>
        </CardTitle>
        <CardDescription>
          Ventes à des particuliers taxées dans un autre État membre (TVA au compte {OSS_VAT_ACCOUNT}). {ossSchemeText(data.start)} {data.paymentDueDate === data.dueDate ? <>Déclaration et paiement sur impots.gouv.fr au plus tard le {formatDisplayDate(data.dueDate)}.</> : <>Déclaration sur impots.gouv.fr au plus tard le {formatDisplayDate(data.dueDate)}, paiement au plus tard le {formatDisplayDate(data.paymentDueDate)}.</>}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setQuarter(shiftQuarter(data.period, -1))}>
            <ChevronLeft aria-hidden />
            Trimestre précédent
          </Button>
          <Button size="sm" variant="outline" onClick={() => setQuarter(shiftQuarter(data.period, 1))}>
            Trimestre suivant
            <ChevronRight aria-hidden />
          </Button>
          {canExport ? (
            <Button asChild size="sm" variant="outline">
              <a href={`${base}/export?quarter=${data.period}`} download>
                <Download aria-hidden />
                CSV à saisir sur le guichet unique
              </a>
            </Button>
          ) : null}
        </div>
        {data.rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucune vente taxée dans un autre État membre sur ce trimestre.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>État membre</TableHead>
                <TableHead>Taux</TableHead>
                <TableHead>Nature</TableHead>
                <TableHead className="text-right">Base</TableHead>
                <TableHead className="text-right">TVA</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map((row) => (
                <TableRow key={`${row.country}-${row.rateBp}-${row.nature}`}>
                  <TableCell>{countryName(row.country)}</TableCell>
                  <TableCell>{formatVatRate(row.rateBp)}</TableCell>
                  <TableCell>{row.nature === 'GOODS' ? 'Biens' : 'Services'}</TableCell>
                  <TableCell className="text-right">
                    <Amount value={euros(row.baseCents)} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Amount value={euros(row.vatCents)} />
                  </TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell colSpan={3} className="font-medium">
                  Total
                </TableCell>
                <TableCell className="text-right font-medium">
                  <Amount value={euros(data.totalBaseCents)} />
                </TableCell>
                <TableCell className="text-right font-medium">
                  <Amount value={euros(data.totalVatCents)} />
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        )}
        {data.corrections.length > 0 ? (
          <div className="space-y-2">
            <h3 className="text-sm font-medium">Corrections des trimestres précédents</h3>
            <p className="text-muted-foreground text-sm">
              Avoirs et remboursements de ventes déclarées sur un trimestre précédent. Ils ne se retranchent pas des ventes de ce trimestre&nbsp;: saisissez-les dans la partie «&nbsp;Corrections&nbsp;» de cette déclaration, pour le trimestre d’origine, {ossCorrectionPeriod()} (CGI, art. 298 sexdecies G, VI).
            </p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>État membre</TableHead>
                  <TableHead>Trimestre corrigé</TableHead>
                  <TableHead className="text-right">Base</TableHead>
                  <TableHead className="text-right">TVA</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.corrections.map((c) => (
                  <TableRow key={`${c.country}-${c.period ?? 'inconnu'}`}>
                    <TableCell>{countryName(c.country)}</TableCell>
                    <TableCell>
                      {c.period ? quarterLabel(c.period) : 'À préciser (vente d’origine inconnue)'}
                      {c.byAmendment ? <span className="text-muted-foreground block text-xs">À corriger en modifiant la déclaration de ce trimestre, non dans celle-ci (règlement d’exécution (UE) n° 282/2011, art. 61)&nbsp;: hors du total.</span> : null}
                      {c.inTime === false && c.lastDay ? (
                        <span className="text-destructive block text-xs">Délai de correction expiré le {formatDisplayDate(c.lastDay, 'short')}&nbsp;: rapprochez-vous de l’État membre concerné.</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-right">
                      <Amount value={euros(c.baseCents)} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Amount value={euros(c.vatCents)} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="text-sm">
              À payer&nbsp;: <Amount value={euros(data.amountDueCents)} />
              {data.refundedCents > 0 ? (
                <>
                  . Les États dont le solde est négatif vous remboursent <Amount value={euros(data.refundedCents)} />, qui ne se déduisent pas de la TVA due aux autres.
                </>
              ) : null}
            </p>
          </div>
        ) : null}
        {data.waiting.length > 0 ? (
          <Alert>
            <Info aria-hidden />
            <AlertTitle>{plural(data.waiting.length, 'facture', 'factures')} pas encore comptée{data.waiting.length > 1 ? 's' : ''}</AlertTitle>
            <AlertDescription>
              {data.waiting.map((w) => `${w.number ?? 'sans numéro'} (${w.reason === 'draft' ? 'écriture en brouillon' : 'non comptabilisée'})`).join(', ')}. Validez leur écriture pour les déclarer.
            </AlertDescription>
          </Alert>
        ) : null}
        {data.ledgerVatCents !== data.totalVatCents + data.totalCorrectionVatCents + data.elsewhereVatCents ? (
          <Alert>
            <Info aria-hidden />
            <AlertTitle>Le compte {OSS_VAT_ACCOUNT} ne correspond pas aux factures</AlertTitle>
            <AlertDescription>
              Mouvements du trimestre au compte {OSS_VAT_ACCOUNT}&nbsp;: <Amount value={euros(data.ledgerVatCents)} />, factures et paiements&nbsp;: <Amount value={euros(data.totalVatCents + data.totalCorrectionVatCents + data.elsewhereVatCents)} />. Vérifiez les écritures saisies à la main sur ce compte.
            </AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
    </Card>
  )
}

export function VatReturnPage({ companyId }: { companyId: string }) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const { can } = useCompanyAccess()
  const canWrite = can({ entries: ['create'] })
  const canExport = can({ reports: ['export'] })
  const period = searchParams?.get('periode') ?? ''
  const query = new URLSearchParams(period ? { period } : {})
  const base = `/api/companies/${encodeURIComponent(companyId)}/vat-returns`
  const { data, error, loading, reload } = useJson<VatReturnView>(`${base}${period ? `?${query}` : ''}`, LOAD_ERROR)

  const choosePeriod = (key: string) => {
    const params = new URLSearchParams(searchParams?.toString() ?? '')
    params.set('periode', key)
    router.replace(`${pathname}?${params.toString()}`)
  }

  const view = data && (!period || data.period?.id === period || data.status !== 'ready') ? data : null
  const computation = view?.computation
  const result = computation?.result
  const exportUrl = (format: 'pdf' | 'csv') => `${base}/export?${new URLSearchParams({ ...(view?.period ? { period: view.period.id } : {}), format })}`

  return (
    <div className="space-y-6">
      <PageHeader
        title="Déclarations de TVA"
        description="Kledg prépare la déclaration de TVA de chaque période à partir des écritures validées, ligne par ligne. Vous la vérifiez, puis vous la déposez sur impots.gouv.fr."
        docsHref={docsUrl('vat')}
        actions={
          view?.status === 'ready' && view.period ? (
            <>
              <ProposeWithAiButton size="default" target={{ kind: 'vat_return', period: view.period.id, periodStart: view.period.start, periodEnd: view.period.end }} />
              {canExport ? (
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
              ) : null}
            </>
          ) : null
        }
      />

      {error ? (
        <EmptyState bordered title="La déclaration ne s’est pas chargée" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
      ) : !view || loading ? (
        <PageSkeleton />
      ) : view.status === 'exempt' ? (
        <div className="space-y-4">
          <FranchiseCeilingNotice companyId={companyId} check={view.franchiseCheck} />
          <EmptyState
            bordered
            icon={Landmark}
            title="Aucune déclaration de TVA à déposer"
            description="La société relève de la franchise en base de TVA (CGI, art. 293 B), ou elle est exonérée et n’a enregistré aucune opération taxable : elle n’a pas de déclaration de TVA à déposer. Si elle dépasse les plafonds de la franchise ou opte pour le paiement de la TVA, changez son régime dans les informations de la société. Une société exonérée qui réalise des opérations taxables les déclare."
            action={
              <Button asChild size="sm" variant="outline">
                <Link href={`/${companyId}/informations#regimes-fiscaux`}>Voir les régimes fiscaux</Link>
              </Button>
            }
          />
        </div>
      ) : view.status === 'not-covered' ? (
        <EmptyState
          bordered
          icon={Info}
          title="Aucun exercice pour la déclaration annuelle"
          description={notCoveredDescription(view.today)}
        />
      ) : view.status === 'missing-regime' ? (
        <EmptyState
          bordered
          icon={Info}
          title="Régime de TVA non renseigné"
          description="Kledg choisit la déclaration (CA3 mensuelle ou trimestrielle, CA12 annuelle) d’après le régime de TVA de la société. Renseignez-le pour préparer les déclarations."
          action={
            <Button asChild size="sm">
              <Link href={`/${companyId}/informations#regimes-fiscaux`}>Renseigner le régime</Link>
            </Button>
          }
        />
      ) : view.status === 'no-period' || !view.period || !computation || !result ? (
        <EmptyState
          bordered
          icon={CalendarClock}
          title="Aucune période à déclarer"
          description="Les déclarations se calculent à partir des exercices. Créez le premier exercice de la société pour les voir."
          action={
            <Button asChild size="sm">
              <Link href={`/${companyId}/fiscal-years`}>Créer un exercice</Link>
            </Button>
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full space-y-2 sm:w-72">
              <Label htmlFor="vat-period">Période</Label>
              <Select value={view.period.id} onValueChange={choosePeriod}>
                <SelectTrigger id="vat-period" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {view.periods.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.form} {p.label}
                      {p.filed ? ', déposée' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-muted-foreground text-sm">{view.formTitle}</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label={result.kind === 'credit' ? 'Crédit de TVA' : 'TVA à payer'}
              value={<Amount value={result.kind === 'credit' ? result.creditEuros + result.refundEuros : result.dueEuros} decimals={0} />}
              hint={view.reliable ? `Montant de la déclaration de ${view.period.label}` : 'Estimation : des contrôles sont à corriger'}
            />
            <StatCard
              label="À déposer et payer avant le"
              value={view.deadline ? <DateDisplay value={view.deadline.date} format="long" /> : 'Non calculée'}
              hint={view.deadline?.estimated ? 'Jour indicatif : indiquez votre jour dans les paramètres des échéances' : view.deadline ? `Date légale le ${formatDisplayDate(view.deadline.legalDate)}` : undefined}
            />
            <StatCard
              label="Préparation"
              value={<StatusBadge tone={view.reliable ? 'success' : 'danger'}>{view.reliable ? 'Chiffres complets' : 'À corriger'}</StatusBadge>}
              hint={`${plural(view.movements?.entries ?? 0, 'écriture validée lue', 'écritures validées lues')}${view.filing ? ', déclaration déposée' : ''}`}
            />
          </div>

          <Alert role="note">
            <Info aria-hidden />
            <AlertTitle>Kledg prépare, vous déclarez</AlertTitle>
            <AlertDescription>
              <p>
                Les montants à reporter sont arrondis à l’euro, comme le formulaire le demande. Kledg ne dépose rien&nbsp;: saisissez ces montants dans votre espace professionnel sur{' '}
                <a href="https://www.impots.gouv.fr/professionnel" target="_blank" rel="noreferrer" className="text-link underline-offset-4 hover:underline">
                  impots.gouv.fr
                </a>
                , en complétant les lignes marquées «&nbsp;À remplir&nbsp;».
              </p>
            </AlertDescription>
          </Alert>

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Contrôles</h2>
              </CardTitle>
              <CardDescription>Ce qu’il faut corriger ou vérifier dans les comptes avant de déclarer.</CardDescription>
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
                <h2>{view.period.form === 'CA3' ? 'Lignes de la CA3' : 'Lignes de la CA12'}</h2>
              </CardTitle>
              <CardDescription>
                Du {formatDisplayDate(view.period.start)} au {formatDisplayDate(view.period.end)}. Chaque ligne porte son numéro et sa case sur le formulaire&nbsp;; sous un montant arrondi, le montant exact des comptes.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <LinesTable lines={computation.lines} />
            </CardContent>
          </Card>

          {computation.annex ? <VehicleTaxAnnexCard companyId={companyId} annex={computation.annex} /> : null}
          {computation.refund3519 ? <Refund3519Card refund={computation.refund3519} /> : null}

          {view.deductionCoefficient ? (
            <Alert role="note">
              <Info aria-hidden />
              <AlertTitle>
                Coefficient de taxation {view.deductionCoefficient.year}&nbsp;: {view.deductionCoefficient.taxationPercent}&nbsp;% (ligne {view.deductionCoefficient.line})
              </AlertTitle>
              <AlertDescription>
                <p>
                  Coefficient provisoire{' '}
                  {view.deductionCoefficient.source === 'previous-year'
                    ? `d’après le chiffre d’affaires ${view.deductionCoefficient.year - 1}`
                    : view.deductionCoefficient.source === 'estimate'
                      ? 'estimé pour une première année'
                      : 'calculé sur les comptes de l’année à ce jour, faute d’estimation'}
                  &nbsp;; la TVA déduite dans les comptes suit un coefficient de déduction de {view.deductionCoefficient.deductionPercent}&nbsp;%.{' '}
                  {view.deductionCoefficient.taxationPercent === 100 ? 'À 100 %, la ligne reste vide. ' : ''}
                  <Link href={`/${companyId}/coefficient-tva?annee=${view.deductionCoefficient.year}`} className="text-link underline-offset-4 hover:underline">
                    Voir le coefficient de déduction
                  </Link>
                </p>
              </AlertDescription>
            </Alert>
          ) : null}

          {computation.acomptes ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Acomptes</h2>
                </CardTitle>
                <CardDescription>
                  {computation.acomptes.regimeEnds
                    ? regimeEndsText(view.period.end)
                    : `Au régime simplifié, la TVA de l’année suivante se paie par acomptes sur la base de la ligne ${NEXT_BASE_LINE}${computation.acomptes.nextInstalments.length > 0 ? ` : ${computation.acomptes.nextInstalments.map((i) => `${i.percent}\u00a0% en ${i.monthName}`).join(', ')}` : ''}.`}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                <StatCard label="Acomptes payés dans l’année" value={<Amount value={euros(computation.acomptes.paidCents)} />} hint={`Compte ${vatAccount(Pcg_1214_44.Taxe.AcomptesRegimeSimplifie(UNIT))}, ligne ${CA12_LINES.L30.code}`} />
                <StatCard label="Acompte de juillet" value={<Amount value={computation.acomptes.nextJulyEuros} decimals={0} />} hint={computation.acomptes.regimeEnds ? regimeEndsHint(view.period.end) : computation.acomptes.nextDue ? `${computation.acomptes.nextInstalments.find((i) => i.month === 7)?.percent ?? 0}\u00a0% de la ligne ${NEXT_BASE_LINE}` : computation.acomptes.ruleUnknown ? 'Règle des acomptes inconnue de Kledg' : noInstalmentHint(computation.acomptes.exemptionThresholdEuros)} />
                <StatCard label="Acompte de décembre" value={<Amount value={computation.acomptes.nextDecemberEuros} decimals={0} />} hint={computation.acomptes.regimeEnds ? regimeEndsHint(view.period.end) : computation.acomptes.nextDue ? `${computation.acomptes.nextInstalments.find((i) => i.month === 12)?.percent ?? 0}\u00a0% de la ligne ${NEXT_BASE_LINE}` : computation.acomptes.ruleUnknown ? 'Règle des acomptes inconnue de Kledg' : noInstalmentHint(computation.acomptes.exemptionThresholdEuros)} />
                </div>
                <Instalment3514List notices={computation.acomptes.notices3514} />
              </CardContent>
            </Card>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            <SettlementCard companyId={companyId} view={view} canWrite={canWrite} onDone={reload} />
            <FilingCard key={view.period.id} companyId={companyId} view={view} canWrite={canWrite} onSaved={reload} />
          </div>

          <AdjustmentsCard key={`adjustments-${view.period.id}`} companyId={companyId} view={view} canWrite={canWrite} onSaved={reload} />

          {computation.acomptes && /^\d{4}$/.test(view.period.id) ? (
            // The instalments the CA12 bases: those of the next year, or of its own year for the last CA12 (none follow it)
            <VatInstalmentsCard companyId={companyId} year={Number(view.period.id) + (computation.acomptes.regimeEnds ? 0 : 1)} canWrite={canWrite} onSaved={reload} />
          ) : null}

          <OssReturnCard companyId={companyId} canExport={canExport} />

          <EuStatementsCard companyId={companyId} />

          <EuVatRefundCard companyId={companyId} />

          <EuGoodsRegisterCard companyId={companyId} canWrite={canWrite} suggested={view.checks.some((check) => check.id === 'eu-registers')} />

          <StockRegularisationsCard companyId={companyId} canWrite={canWrite} onChanged={reload} />

          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Ce que Kledg ne peut pas savoir</h2>
              </CardTitle>
              <CardDescription>À saisir dans « Montants hors comptabilité » quand Kledg le propose, sinon à vérifier et compléter à la main sur la déclaration.</CardDescription>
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
        </>
      )}
    </div>
  )
}

/**
 * The check of the franchise ceilings (lib/vat-returns/franchise.ts): the
 * date VAT is due when one is exceeded, else the turnover against them.
 * A warning only: the regime is changed by the user.
 */
function FranchiseCeilingNotice({ companyId, check }: { companyId: string; check: VatReturnView['franchiseCheck'] }) {
  if (!check) return null
  if (check.message) {
    return (
      <Alert variant="destructive">
        <Info aria-hidden />
        <AlertTitle>Plafond de la franchise en base dépassé</AlertTitle>
        <AlertDescription className="space-y-2">
          <p>{check.message}</p>
          <p className="text-xs">{check.sources.map((s) => s.label).join(' ; ')}</p>
          <Button asChild size="sm" variant="outline">
            <Link href={`/${companyId}/informations#regimes-fiscaux`}>Changer le régime de TVA</Link>
          </Button>
        </AlertDescription>
      </Alert>
    )
  }
  const total = check.current.find((c) => c.kind === 'total')
  const services = check.current.find((c) => c.kind === 'services')
  return (
    <p className="text-muted-foreground text-sm" data-testid="franchise-ceilings">
      Franchise en base, plafonds {check.year} ({check.sources.map((s) => s.label).join(', ')})&nbsp;: chiffre d’affaires {formatCentsFr(total?.turnoverCents ?? 0)} sur{' '}
      {formatCentsFr(total?.ceilingCents ?? 0)}, dont prestations de services {formatCentsFr(services?.turnoverCents ?? 0)} sur {formatCentsFr(services?.ceilingCents ?? 0)}. Au-delà, la TVA est due dès le jour du dépassement.
    </p>
  )
}
