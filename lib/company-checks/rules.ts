/**
 * Standing checks of a company shown on its dashboard and to assistants
 * (docs/controle-fiscal.md): duties the books can watch continuously rather
 * than once a year.
 *
 * - A commercial company holds a bank account (C. com. L123-24): warned
 *   when Kledg knows none (no bank account recorded, no 512 account used).
 * - The current account of an associé (455, currentAccountAccounts of
 *   @kledg/law, PCG art. 1214-45) in debit is money the company lends to
 *   its associé: presumed distributed income (CGI 111, a), whose
 *   beneficiary the company names within thirty days of a request at an
 *   audit or pays a fine of 100 % (CGI 117, 1759); and when the associé is
 *   the président, a natural person, a loan forbidden on pain of nullity
 *   (C. com. L227-12, L225-43; presidentLoanProhibited).
 *
 * Pure: facts in, checks out.
 */

import { currentAccountAccounts, type LawSource } from '@kledg/law'
import { presidentLoanProhibited } from '@/lib/registers/law-missing'
import { formatCentsFr } from '@/lib/utils/money'
import { bankAccountRequired, partnerAdvancePresumedDistributed } from '@/lib/tax-audit/law-missing'

export interface CurrentAccountBalance {
  code: string
  label: string
  /** Debit minus credit over the fiscal year, à-nouveaux included: above zero, the associé owes the company. */
  debitBalanceCents: number
}

export interface CompanyCheckFacts {
  /** Bank accounts recorded (connections, imported statements). */
  bankAccounts: number
  /** Ledger accounts of banks (512...) holding lines. */
  bankLedgerAccountsUsed: number
  /** The legal form is a commercial company (SAS, SASU, SARL...). */
  commercial: boolean
  /** The current président, when the registers know one. */
  president: { name: string; naturalPerson: boolean } | null
  currentAccounts: CurrentAccountBalance[]
  /** The fiscal year the balances are read on. */
  fiscalYear: { year: number } | null
}

export type CompanyCheckId = 'bank-account' | 'partner-current-account-debit'

export interface CompanyCheck {
  id: CompanyCheckId
  severity: 'warning' | 'danger'
  title: string
  message: string
  /** Path relative to the company ("banking/connect"). */
  action: { label: string; path: string } | null
  sources: LawSource[]
}

const euros = (cents: number) => formatCentsFr(cents)

export function companyChecks(facts: CompanyCheckFacts): CompanyCheck[] {
  const checks: CompanyCheck[] = []
  const bank = bankAccountRequired({ commercial: facts.commercial })
  if (bank.required && facts.bankAccounts === 0 && facts.bankLedgerAccountsUsed === 0) {
    checks.push({
      id: 'bank-account',
      severity: 'warning',
      title: 'Aucun compte bancaire enregistré',
      message:
        'Une société commerciale doit avoir un compte dans un établissement de crédit, à son nom. Kledg ne connaît aucun compte bancaire de la société : connectez sa banque ou importez un relevé, pour que ses opérations soient comptabilisées.',
      action: { label: 'Connecter une banque', path: 'banking/connect' },
      sources: bank.sources,
    })
  }

  const partners = currentAccountAccounts().partners.number
  for (const account of facts.currentAccounts) {
    if (!account.code.startsWith(partners) || account.debitBalanceCents <= 0) continue
    const presumption = partnerAdvancePresumedDistributed({ debitCents: account.debitBalanceCents })
    const forbidden = facts.president ? presidentLoanProhibited({ naturalPerson: facts.president.naturalPerson }) : null
    const sentences = [
      `Le compte courant ${account.code} (${account.label}) est débiteur de ${euros(account.debitBalanceCents)}${facts.fiscalYear ? ` sur l’exercice ${facts.fiscalYear.year}` : ''} : la société avance de l’argent à son associé.`,
      forbidden?.prohibited
        ? `Si cet associé est le président (${facts.president?.name}), personne physique, c’est un prêt interdit, nul (C. com., art. L227-12 et L225-43), et l’usage personnel des fonds de la société peut constituer un abus de biens sociaux.`
        : null,
      `Pour l’impôt, les sommes mises à la disposition d’un associé sont présumées distribuées (CGI, art. 111, a) : imposables comme des dividendes. En cas de contrôle, la société doit désigner le bénéficiaire dans les ${presumption.answerDays} jours de la demande, sous peine d’une amende égale à ${presumption.fineRateBp / 100} % des sommes (CGI, art. 117 et 1759).`,
      "Régularisez le solde (remboursement par l’associé, ou distribution décidée et déclarée).",
    ].filter((s): s is string => s !== null)
    checks.push({
      id: 'partner-current-account-debit',
      severity: 'danger',
      title: `Compte courant d’associé débiteur (${account.code})`,
      message: sentences.join(' '),
      action: { label: 'Voir le grand livre', path: 'reports/grand-livre' },
      sources: [...presumption.sources, ...(forbidden?.prohibited ? forbidden.sources : [])],
    })
  }
  return checks
}
