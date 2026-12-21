'use client'

import * as React from 'react'
import { toast } from 'sonner'
import { Save } from 'lucide-react'

import { AmountInput } from '@/components/ui/amount-input'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, Field } from '@/components/shared'
import { sendJson, useJson } from '@/components/features/year-end/shared'
import type { PayrollSettingsView } from '@/lib/payroll/payroll-settings.service'
import { LOAD_ERROR, parseRateBp, rateInput } from './payroll-format'
import { AgreementLink, AgreementSelect } from './payroll-agreement'

const orNull = (v: string) => (v.trim() === '' ? null : v.trim())

/** The establishment declared, the DSN contact, the organisms and the headcounts of the five previous years. */
export function PayrollSettingsCard({ companyId }: { companyId: string }) {
  const url = `/api/companies/${encodeURIComponent(companyId)}/payroll/settings`
  const { data, error, loading, reload } = useJson<PayrollSettingsView>(url, LOAD_ERROR)
  const [form, setForm] = React.useState<Record<'establishmentId' | 'contactName' | 'contactEmail' | 'contactPhone' | 'urssafId' | 'pensionId' | 'paymentIban' | 'accidentRiskCode' | 'establishmentInseeCode' | 'deathCoverContractRef' | 'deathCoverInsurerCode' | 'deathCoverDelegateCode' | 'headcounts' | 'accidentAccountOpenedOn' | 'notifiedAccidentRate' | 'notifiedAccidentRateFrom' | 'benefitRates' | 'idcc', string> | null>(null)
  const [cover, setCover] = React.useState<{ monthly: number | null; employer: number | null; act: string } | null>(null)
  const [saving, setSaving] = React.useState(false)

  if (error) return <EmptyState bordered title="Les réglages de la paie ne se sont pas chargés" description={error} action={<Button size="sm" onClick={reload}>Réessayer</Button>} />
  if (!data || loading) return <Skeleton aria-busy className="h-32 w-full" />
  const shown = form ?? {
    establishmentId: data.establishmentId ?? '',
    contactName: data.contactName ?? '',
    contactEmail: data.contactEmail ?? '',
    contactPhone: data.contactPhone ?? '',
    urssafId: data.urssafId ?? '',
    pensionId: data.pensionId ?? '',
    paymentIban: data.paymentIban ?? '',
    accidentRiskCode: data.accidentRiskCode ?? '',
    establishmentInseeCode: data.establishmentInseeCode ?? '',
    deathCoverContractRef: data.deathCoverContractRef ?? '',
    deathCoverInsurerCode: data.deathCoverInsurerCode ?? '',
    deathCoverDelegateCode: data.deathCoverDelegateCode ?? '',
    headcounts: data.previousHeadcounts.join(' ; '),
    accidentAccountOpenedOn: data.accidentAccountOpenedOn ?? '',
    notifiedAccidentRate: data.notifiedAccidentRateBp === null ? '' : rateInput(data.notifiedAccidentRateBp),
    notifiedAccidentRateFrom: data.notifiedAccidentRateFrom ?? '',
    benefitRates: data.benefitRevaluationRatesBp.map(rateInput).join(' ; '),
    idcc: data.idcc ?? '',
  }
  const set = (patch: Partial<typeof shown>) => setForm({ ...shown, ...patch })
  const shownCover = cover ?? { monthly: data.healthCoverMonthlyCents, employer: data.healthCoverEmployerCents, act: data.healthCoverAct ?? '' }
  const setHealth = (patch: Partial<typeof shownCover>) => setCover({ ...shownCover, ...patch })

  const save = async () => {
    const headcounts = shown.headcounts
      .split(/[;,\s]+/)
      .filter(Boolean)
      .map(Number)
    if (headcounts.some((n) => !Number.isInteger(n) || n < 0)) return void toast.error('Les effectifs sont des nombres entiers, séparés par des points-virgules.')
    const notifiedAccidentRateBp = shown.notifiedAccidentRate.trim() ? parseRateBp(shown.notifiedAccidentRate) : null
    if (shown.notifiedAccidentRate.trim() && notifiedAccidentRateBp === null) return void toast.error('Indiquez le taux AT/MP notifié en pourcentage, 0,75 par exemple.')
    const benefitRevaluationRatesBp = shown.benefitRates
      .split(/[;\s]+/)
      .filter(Boolean)
      .map(parseRateBp)
    if (benefitRevaluationRatesBp.some((n) => n === null)) return void toast.error('Les taux de revalorisation sont des pourcentages séparés par des points-virgules, 1,3 ; 1,1 par exemple.')
    setSaving(true)
    try {
      await sendJson(
        url,
        'PUT',
        {
          establishmentId: orNull(shown.establishmentId),
          contactName: orNull(shown.contactName),
          contactEmail: orNull(shown.contactEmail),
          contactPhone: orNull(shown.contactPhone),
          urssafId: orNull(shown.urssafId),
          pensionId: orNull(shown.pensionId),
          paymentIban: orNull(shown.paymentIban.replace(/\s+/g, '')),
          accidentRiskCode: orNull(shown.accidentRiskCode),
          establishmentInseeCode: orNull(shown.establishmentInseeCode),
          deathCoverContractRef: orNull(shown.deathCoverContractRef),
          deathCoverInsurerCode: orNull(shown.deathCoverInsurerCode),
          deathCoverDelegateCode: orNull(shown.deathCoverDelegateCode),
          previousHeadcounts: headcounts,
          accidentAccountOpenedOn: orNull(shown.accidentAccountOpenedOn),
          notifiedAccidentRateBp,
          notifiedAccidentRateFrom: orNull(shown.notifiedAccidentRateFrom),
          benefitRevaluationRatesBp,
          healthCoverMonthlyCents: shownCover.monthly || null,
          healthCoverEmployerCents: shownCover.monthly ? (shownCover.employer ?? 0) : null,
          healthCoverAct: shownCover.monthly && shownCover.act ? shownCover.act : null,
          idcc: orNull(shown.idcc),
        },
        'Les réglages de la paie n’ont pas été enregistrés. Réessayez dans un instant.',
      )
      toast.success('Réglages de la paie enregistrés')
      setForm(null)
      setCover(null)
      reload()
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
          <h2>Réglages de la paie</h2>
        </CardTitle>
        <CardDescription>L’établissement employeur, le contact de la DSN et les organismes destinataires.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-3">
        <Field label="Convention collective de l’activité principale" htmlFor="pay-idcc" className="sm:col-span-2" hint="Elle s’applique aux contrats qui n’en nomment pas d’autre (C. trav., art. L2261-2). Kledg vérifie les salaires minima des conventions de la liste ; tenez-en un exemplaire à jour à la disposition du personnel (R2262-1).">
          <AgreementSelect id="pay-idcc" value={shown.idcc} onChange={(idcc) => set({ idcc })} />
        </Field>
        <div className="self-end pb-2 text-sm">{data.idcc ? <AgreementLink idcc={data.idcc} /> : <span className="text-muted-foreground">Non renseignée</span>}</div>
        <Field label="Établissement employeur" htmlFor="pay-establishment" hint="Par défaut, l’établissement principal.">
          <Select value={shown.establishmentId || 'main'} onValueChange={(v) => set({ establishmentId: v === 'main' ? '' : v })}>
            <SelectTrigger id="pay-establishment" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="main">Établissement principal</SelectItem>
              {data.establishments.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.name ?? 'Établissement'} ({e.siret})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Contact DSN" htmlFor="pay-contact-name">
          <Input id="pay-contact-name" value={shown.contactName} onChange={(e) => set({ contactName: e.target.value })} />
        </Field>
        <Field label="E-mail du contact" htmlFor="pay-contact-email">
          <Input id="pay-contact-email" type="email" value={shown.contactEmail} onChange={(e) => set({ contactEmail: e.target.value })} />
        </Field>
        <Field label="Téléphone du contact" htmlFor="pay-contact-phone">
          <Input id="pay-contact-phone" type="tel" value={shown.contactPhone} onChange={(e) => set({ contactPhone: e.target.value })} />
        </Field>
        <Field label="SIRET de l’URSSAF" htmlFor="pay-urssaf" hint="L’URSSAF de l’établissement, sur ses avis.">
          <Input id="pay-urssaf" inputMode="numeric" value={shown.urssafId} onChange={(e) => set({ urssafId: e.target.value })} />
        </Field>
        <Field label="SIRET du groupe de retraite complémentaire" htmlFor="pay-pension" hint="Le groupe de protection sociale AGIRC-ARRCO de l’entreprise, sur ses appels.">
          <Input id="pay-pension" inputMode="numeric" value={shown.pensionId} onChange={(e) => set({ pensionId: e.target.value })} />
        </Field>
        <Field label="IBAN prélevé" htmlFor="pay-iban" hint="Compte prélevé pour les paiements que la DSN ordonne (URSSAF, retraite, impôt).">
          <Input id="pay-iban" value={shown.paymentIban} onChange={(e) => set({ paymentIban: e.target.value })} />
        </Field>
        <Field label="Code risque accident du travail" htmlFor="pay-risk" hint="Sur la notification du taux AT/MP, 722ZE par exemple.">
          <Input id="pay-risk" value={shown.accidentRiskCode} onChange={(e) => set({ accidentRiskCode: e.target.value })} />
        </Field>
        <Field label="Compte AT/MP ouvert le" htmlFor="pay-at-account" hint="Le compte AT/MP de net-entreprises.fr, où le taux est notifié chaque année (CSS, art. D242-6-2).">
          <Input id="pay-at-account" type="date" value={shown.accidentAccountOpenedOn} onChange={(e) => set({ accidentAccountOpenedOn: e.target.value })} />
        </Field>
        <Field label="Taux AT/MP notifié (%)" htmlFor="pay-at-rate" hint="Le dernier taux du compte AT/MP : il devient le taux proposé des mois de paie.">
          <Input id="pay-at-rate" inputMode="decimal" value={shown.notifiedAccidentRate} onChange={(e) => set({ notifiedAccidentRate: e.target.value })} />
        </Field>
        <Field label="Taux applicable à partir du" htmlFor="pay-at-from" hint="La date d’effet de la notification, en général le 1er janvier.">
          <Input id="pay-at-from" type="date" value={shown.notifiedAccidentRateFrom} onChange={(e) => set({ notifiedAccidentRateFrom: e.target.value })} />
        </Field>
        <Field label="Code INSEE de la commune de l’établissement" htmlFor="pay-insee" hint="Pour le versement mobilité, 75056 pour Paris : ce n’est pas le code postal.">
          <Input id="pay-insee" value={shown.establishmentInseeCode} onChange={(e) => set({ establishmentInseeCode: e.target.value })} />
        </Field>
        <Field label="Contrat de prévoyance des cadres" htmlFor="pay-cover-ref" hint="La référence du contrat, sur le certificat d’adhésion.">
          <Input id="pay-cover-ref" value={shown.deathCoverContractRef} onChange={(e) => set({ deathCoverContractRef: e.target.value })} />
        </Field>
        <Field label="Code de l’organisme de prévoyance" htmlFor="pay-cover-insurer" hint="Code DSN de l’assureur, P0001 ou A12345 par exemple, donné par l’organisme.">
          <Input id="pay-cover-insurer" value={shown.deathCoverInsurerCode} onChange={(e) => set({ deathCoverInsurerCode: e.target.value })} />
        </Field>
        <Field label="Code délégataire de gestion" htmlFor="pay-cover-delegate" hint="Seulement si l’organisme vous l’a demandé.">
          <Input id="pay-cover-delegate" value={shown.deathCoverDelegateCode} onChange={(e) => set({ deathCoverDelegateCode: e.target.value })} />
        </Field>
        <Field label="Complémentaire santé, cotisation mensuelle" htmlFor="pay-health-monthly" hint="Par salarié, sur le contrat de l’organisme (CSS, art. L911-7). Vide sans couverture collective.">
          <AmountInput id="pay-health-monthly" value={shownCover.monthly} onValueChange={(monthly) => setHealth({ monthly })} />
        </Field>
        <Field label="Dont part patronale" htmlFor="pay-health-employer" hint="La moitié au moins de la cotisation.">
          <AmountInput id="pay-health-employer" value={shownCover.employer} onValueChange={(employer) => setHealth({ employer })} />
        </Field>
        <Field label="Mise en place par" htmlFor="pay-health-act" hint="L’acte qui ouvre les dispenses d’adhésion (CSS, art. L911-1 et R242-1-6).">
          <Select value={shownCover.act || 'none'} onValueChange={(v) => setHealth({ act: v === 'none' ? '' : v })}>
            <SelectTrigger id="pay-health-act" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Non indiqué</SelectItem>
              <SelectItem value="unilateral">Décision unilatérale de l’employeur</SelectItem>
              <SelectItem value="agreement">Accord collectif</SelectItem>
              <SelectItem value="referendum">Ratification par référendum</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Revalorisation des avantages en nature (%)" htmlFor="pay-benefit-rates" className="sm:col-span-3" hint="Un taux par année depuis 2026, séparés par des points-virgules : la prévision d’inflation hors tabac du rapport annexé au projet de loi de finances (arrêté du 25 février 2025, art. 8). Les montants qui en résultent sont publiés chaque année par l’URSSAF.">
          <Input id="pay-benefit-rates" value={shown.benefitRates} onChange={(e) => set({ benefitRates: e.target.value })} />
        </Field>
        <Field label="Effectifs des années précédentes" htmlFor="pay-headcounts" className="sm:col-span-3" hint="Effectif annuel moyen, de l’année la plus récente à la plus ancienne, séparés par des points-virgules : il décide du franchissement des seuils (CSS, art. L130-1).">
          <Input id="pay-headcounts" value={shown.headcounts} onChange={(e) => set({ headcounts: e.target.value })} />
        </Field>
        <div className="sm:col-span-3">
          <Button variant="outline" onClick={() => void save()} loading={saving}>
            <Save aria-hidden />
            Enregistrer les réglages
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
