'use client'

import { useEffect, useId, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Field } from '@/components/shared'
import { BANK_TRADEMARKS_NOTICE, STRIPE_API_KEYS_URL } from '@/lib/banking/links'
import { docsUrl } from '@/lib/docs-links'
import { BankProviderLogo } from './bank-provider-logo'
import { responseError } from './types'
import * as Cgi278 from '@kledg/law/Cgi_278'
import * as CibsL213151 from '@kledg/law/Cibs_l213_151'
import { date, textInForce, UNIT } from '@kledg/law/valeurs'
import { compteDuPlan, compteDuRole, Role } from '@kledg/law/Pcg_1121_1'
import { accountNumberIn, listLabel as pcgListLabel } from '@/lib/accounting/pcg-labels'
import { formatBp, lawToday } from '@/lib/utils/law-format'

// LAW-MISSING: where a Stripe balance is booked (517 autres organismes financiers, cash, or 467 autres comptes débiteurs
// ou créditeurs, a receivable), a classification under the list of accounts of PCG art. 1121-1: no @kledg/law function
// gives it. The labels are those of the list (Pcg_1121_1.compteDuPlan).
type BalanceAccount = '517' | '467'

/** "517 Autres organismes financiers": the number and its label in the list of the PCG (Pcg_1121_1.compteDuPlan of @kledg/law). */
function listLabel(number: BalanceAccount): string {
  const account = compteDuPlan({ dateAppreciationIn: date(lawToday()), numeroIn: accountNumberIn(number) })
  const label = account.applicable && account.dansLaListe ? pcgListLabel(number) : null
  return label ? `${number} ${label}` : number
}

const BALANCE_ACCOUNTS: Array<{ value: BalanceAccount; label: string; description: string }> = [
  {
    value: '517',
    label: `${listLabel('517')} (recommandé)`,
    description: 'Le solde Stripe est de la trésorerie, comme un compte bancaire. Kledg crée le compte 517100 Stripe.',
  },
  {
    value: '467',
    label: listLabel('467'),
    description: 'Le solde Stripe est une créance sur Stripe, hors trésorerie. Kledg crée le compte 467100 Stripe.',
  },
]

/** The normal VAT rate of mainland France on `day`, basis points; null on a day no rule is held for. */
function normalRateBp(day: string): number | null {
  const d = date(day)
  // LAW-IN-KLEDG: the normal rate of mainland France, CIBS art. L213-151 from 2027, CGI art. 278 until 2026.
  const rate = textInForce(CibsL213151, d) ? CibsL213151.niveauxTaux({ dateAppreciationIn: d, territoireIn: CibsL213151.Territoire.Metropole(UNIT) }).normal : textInForce(Cgi278, d) ? Cgi278.taux({ dateAppreciationIn: d }).taux : null
  return rate === null ? null : Number((rate.num * BigInt(10000)) / rate.den)
}

/** The normal VAT rate of mainland France today (CGI art. 278; CIBS art. L213-151 from 2027), the rate of the Stripe payment rules. */
const normalRate = (() => {
  const bp = normalRateBp(lawToday())
  return bp === null ? null : formatBp(bp)
})()

/** The account of the list of PCG art. 1121-1 that records `role` today (Pcg_1121_1.compteDuRole of @kledg/law): the accounts of the Stripe rules (lib/rules-library/catalog/stripe.ts). */
function listedNumber(role: Role): string {
  const listed = compteDuRole({ dateAppreciationIn: date(lawToday()), roleIn: role })
  return listed.applicable ? String(listed.numero) : '?'
}
const SERVICES = listedNumber(Role.PrestationsDeServices(UNIT))
const SERVICE_FEES = listedNumber(Role.AutresFraisEtCommissionsSurPrestations(UNIT))
const INTERNAL_TRANSFERS = listedNumber(Role.VirementsInternes(UNIT))

type Granularity = 'payment' | 'payout'

const GRANULARITIES: Array<{ value: Granularity; label: string; description: string }> = [
  {
    value: 'payment',
    label: 'Par paiement (recommandé)',
    description: 'Chaque paiement, remboursement et frais est une opération, à son jour. Le détail le plus fidèle.',
  },
  {
    value: 'payout',
    label: 'Par virement',
    description:
      'Une opération par nature et par virement automatique : les paiements, les frais, le virement. Moins de lignes, le détail reste chez Stripe. Ne fonctionne pas avec les virements instantanés ou manuels.',
  },
]

/** Radio choices of the connection, set once: changing them later would book the lines twice. */
function ChoiceGroup<T extends string>({
  legend,
  name,
  value,
  onChange,
  options,
}: {
  legend: string
  name: string
  value: T
  onChange: (value: T) => void
  options: Array<{ value: T; label: string; description: string }>
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{legend}</legend>
      <RadioGroup value={value} onValueChange={(next) => onChange(next as T)} className="gap-2">
        {options.map((option) => (
          <div key={option.value} className="flex items-start gap-2 pointer-coarse:items-center">
            <RadioGroupItem value={option.value} id={`${name}-${option.value}`} className="mt-0.5 pointer-coarse:mt-0" />
            <Label htmlFor={`${name}-${option.value}`} className="flex-1 flex-col items-start gap-0.5 font-normal leading-snug">
              <span>{option.label}</span>
              <span className="text-muted-foreground text-xs">{option.description}</span>
            </Label>
          </div>
        ))}
      </RadioGroup>
    </fieldset>
  )
}

/** A restricted key: rk_live_ (or rk_test_ for a trial with test data). */
const RESTRICTED_KEY = /^rk_(live|test)_[A-Za-z0-9]{10,}$/

interface StripeConnectDialogProps {
  companyId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onConnected: () => void
  /** Integration of an existing Stripe connection: the dialog replaces its key instead of connecting. */
  integrationId?: string
}

interface SetupOutcome {
  ledgerAccountCode: string | null
  rules: { added: string[]; kept: Array<{ template: string; rule: string }> }
}

/**
 * Stripe connection through the instance's Stripe app when it has one
 * (#188, one click at Stripe), or with a restricted API key, read only: the balance is
 * an account of its own (517100 Stripe by default), its lines are the
 * balance transactions, booked by the Stripe rules Kledg adds. With
 * `integrationId`, replaces the key of the existing connection.
 */
export function StripeConnectDialog({ companyId, open, onOpenChange, onConnected, integrationId }: StripeConnectDialogProps) {
  const editing = Boolean(integrationId)
  const id = useId()
  const [secretKey, setSecretKey] = useState('')
  const [balanceAccount, setBalanceAccount] = useState<BalanceAccount>('517')
  const [granularity, setGranularity] = useState<Granularity>('payment')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [secretHint, setSecretHint] = useState<string | null>(null)
  // The instance's Stripe app (#188): connection in one click, the restricted key stays as the other way
  const [appAvailable, setAppAvailable] = useState(false)
  const [connectedByApp, setConnectedByApp] = useState(false)
  const [useKey, setUseKey] = useState(false)
  const appMode = appAvailable && !useKey && (!editing || connectedByApp)

  // Closing clears the form, so the next opening starts empty
  const changeOpen = (next: boolean) => {
    if (!next) {
      setSecretKey('')
      setError(null)
      setUseKey(false)
    }
    onOpenChange(next)
  }

  useEffect(() => {
    if (!open) return
    let cancelled = false
    void (async () => {
      const response = await fetch(`/api/banking/stripe/app?companyId=${encodeURIComponent(companyId)}`).catch(() => null)
      if (!response?.ok || cancelled) return
      const { available } = (await response.json()) as { available: boolean }
      setAppAvailable(available)
    })()
    return () => {
      cancelled = true
    }
  }, [open, companyId])

  useEffect(() => {
    if (!open || !integrationId) return
    let cancelled = false
    void (async () => {
      const response = await fetch(`/api/integrations/${integrationId}/credentials`).catch(() => null)
      if (!response?.ok || cancelled) return
      const { credentials, stripeApp } = (await response.json()) as { credentials: { secretKeyMasked: string | null }; stripeApp?: boolean }
      setSecretHint(credentials.secretKeyMasked)
      setConnectedByApp(Boolean(stripeApp))
    })()
    return () => {
      cancelled = true
    }
  }, [open, integrationId])

  const syncAfter = async (integration: string, success: string, failure: string) => {
    const sync = await fetch(`/api/integrations/${integration}/sync`, { method: 'POST' })
    if (sync.ok) toast.success(success)
    else toast.warning(failure)
  }

  /** To the app's install page at Stripe; the callback brings the user back to the Banque page. */
  const connectWithApp = async () => {
    setError(null)
    setSubmitting(true)
    try {
      const response = await fetch('/api/banking/stripe/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, ...(integrationId ? { integrationId } : {}), balanceAccount, granularity }),
      })
      if (!response.ok) {
        setError(await responseError(response, "La connexion à Stripe n'a pas pu commencer. Réessayez."))
        setSubmitting(false)
        return
      }
      const { url } = (await response.json()) as { url: string }
      window.location.assign(url)
    } catch {
      setError("La connexion à Stripe n'a pas pu commencer. Réessayez.")
      setSubmitting(false)
    }
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (appMode) {
      await connectWithApp()
      return
    }
    const key = secretKey.trim()
    if (!RESTRICTED_KEY.test(key)) {
      setError('Collez une clé restreinte Stripe : elle commence par rk_live_ (pas sk_live_, la clé secrète du compte).')
      return
    }
    setError(null)
    setSubmitting(true)
    try {
      if (editing) {
        const response = await fetch(`/api/integrations/${integrationId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ credentials: { secretKey: key } }),
        })
        if (!response.ok) {
          setError(await responseError(response, "La clé n'a pas pu être enregistrée. Réessayez."))
          return
        }
        await syncAfter(integrationId!, 'Clé Stripe mise à jour : la synchronisation reprend.', 'Clé Stripe mise à jour. La synchronisation a échoué : relancez-la depuis la page des comptes.')
        setSecretKey('')
        onConnected()
        return
      }

      const credentials = { secretKey: key }
      const verify = await fetch('/api/integrations/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, provider: 'STRIPE', credentials }),
      })
      const verdict = verify.ok ? ((await verify.json()) as { valid: boolean; error?: string }) : null
      if (!verdict?.valid) {
        setError(verdict?.error ?? 'Stripe refuse cette clé : vérifiez-la dans le Dashboard Stripe.')
        return
      }
      const created = await fetch('/api/integrations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyId,
          provider: 'STRIPE',
          type: 'BANKING',
          name: 'Stripe',
          credentials,
          features: ['BANKING_ACCOUNTS', 'BANKING_TRANSACTIONS'],
          config: { balanceAccount, granularity },
        }),
      })
      if (!created.ok) {
        toast.error(await responseError(created, "La connexion n'a pas pu être enregistrée. Réessayez."))
        return
      }
      const { integration, stripe } = (await created.json()) as { integration: { id: string }; stripe?: SetupOutcome }
      for (const kept of stripe?.rules.kept ?? []) {
        if (kept.template.startsWith('Virements Stripe reçus')) {
          toast.warning(
            `Votre règle « ${kept.rule} » passe déjà les virements de Stripe reçus en banque : avec le compte Stripe connecté, ils vont en ${INTERNAL_TRANSFERS} « Virements internes ». Changez son compte, sinon chaque virement est passé deux fois, en ${INTERNAL_TRANSFERS} côté Stripe et en 467 côté banque.`,
          )
        }
      }
      await syncAfter(integration.id, 'Stripe connecté : vos paiements, frais et virements arrivent.', 'Stripe connecté. La première synchronisation a échoué : relancez-la depuis la page des comptes.')
      setSecretKey('')
      onConnected()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {editing ? (appMode ? 'Reconnecter' : 'Mettre à jour la clé') : 'Connecter'} <BankProviderLogo provider="STRIPE" withLabel />
          </DialogTitle>
          <DialogDescription>
            {appMode
              ? editing
                ? 'Stripe est connecté par l’application Kledg. Si Stripe refuse l’accès (application désinstallée, un an sans synchronisation), reconnectez-vous : vos comptes et vos opérations restent.'
                : 'Kledg lit le solde Stripe et son historique par son application Stripe, en lecture seule : sur la page de Stripe, choisissez votre compte et acceptez les accès en lecture. Aucune clé à copier.'
              : editing
              ? "Collez la nouvelle clé restreinte, par exemple après l'avoir renouvelée. Kledg la vérifie auprès de Stripe avant de l'enregistrer."
              : 'Kledg lit le solde Stripe et son historique avec une clé restreinte en lecture seule : dans le Dashboard Stripe, Développeurs, Clés API, créez une clé limitée avec l’accès en lecture au solde (Balance).'}{' '}
            {appMode ? null : (
              <>
                <a href={STRIPE_API_KEYS_URL} target="_blank" rel="noreferrer" className="text-link inline-flex items-center gap-1 underline-offset-4 hover:underline">
                  Clés API Stripe
                  <ExternalLink aria-hidden className="size-3.5" />
                </a>{' '}
              </>
            )}
            <a href={docsUrl('stripe')} target="_blank" rel="noreferrer" className="text-link inline-flex items-center gap-1 underline-offset-4 hover:underline">
              Guide pas à pas
              <ExternalLink aria-hidden className="size-3.5" />
            </a>
          </DialogDescription>
        </DialogHeader>
        <form id="stripe-connect-form" onSubmit={submit} className="space-y-4" noValidate>
          {appMode ? (
            error ? (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            ) : null
          ) : (
            <Field
              label="Clé restreinte"
              required
              error={error ?? undefined}
              hint={
                editing && secretHint
                  ? `Clé actuelle : ${secretHint}. Chiffrée sur votre instance, elle n'est jamais réaffichée.`
                  : "Commence par rk_live_. Chiffrée sur votre instance, elle n'est jamais réaffichée."
              }
            >
              <Input type="password" autoComplete="off" placeholder="rk_live_…" value={secretKey} onChange={(e) => setSecretKey(e.target.value)} />
            </Field>
          )}
          {appAvailable && (!editing || connectedByApp) ? (
            <Button
              type="button"
              variant="link"
              size="xs"
              onClick={() => {
                setUseKey(!useKey)
                setError(null)
              }}
            >
              {useKey ? 'Se connecter avec Stripe, sans clé' : 'Utiliser plutôt une clé restreinte'}
            </Button>
          ) : null}
          {editing ? null : (
            <>
              <ChoiceGroup legend="Compte du solde Stripe" name={`${id}-account`} value={balanceAccount} onChange={setBalanceAccount} options={BALANCE_ACCOUNTS} />
              <ChoiceGroup legend="Détail des opérations" name={`${id}-granularity`} value={granularity} onChange={setGranularity} options={GRANULARITIES} />
            </>
          )}
          {editing ? null : (
            <p className="text-muted-foreground text-xs">
              {/* The accounts of the Stripe rules from Pcg_1121_1.compteDuRole (PCG art. 1121-1), the rate from vatRates */}
              Kledg ajoute aussi les règles Stripe&nbsp;: paiements en ventes ({SERVICES}
              {normalRate ? `, TVA ${normalRate}` : ''}), commissions ({SERVICE_FEES}), frais des logiciels Stripe ({SERVICE_FEES}, TVA autoliquidée), virements vers la banque ({INTERNAL_TRANSFERS}). Modifiez-les dans
              Règles.
            </p>
          )}
        </form>
        <p className="text-muted-foreground text-xs">{BANK_TRADEMARKS_NOTICE}</p>
        <DialogFooter>
          <Button variant="outline" onClick={() => changeOpen(false)} disabled={submitting}>
            Annuler
          </Button>
          <Button type="submit" form="stripe-connect-form" loading={submitting}>
            {appMode ? (editing ? 'Reconnecter avec Stripe' : 'Continuer avec Stripe') : editing ? 'Enregistrer la clé' : 'Connecter Stripe'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
