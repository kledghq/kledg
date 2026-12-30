/**
 * Standing checks of a company shown on its dashboard and to assistants
 * (docs/controle-fiscal.md): duties the books can watch continuously rather
 * than once a year.
 *
 * - A commercial company holds a bank account (C. com. L123-24): warned
 *   when Kledg knows none (no bank account recorded, no 512 account used).
 * - The current account of an associé (455, Pcg_1214_45.comptesCourants of
 *   @kledg/law, PCG art. 1214-45) in debit is money the company lends to
 *   its associé: presumed distributed income (CGI 111, a), whose
 *   beneficiary the company names within thirty days of a request at an
 *   audit or pays a fine of 100 % (CGI 117, 1759); and when the associé is
 *   the président, a natural person, a loan forbidden on pain of nullity
 *   (C. com. L227-12, L225-43; Ccom_l227_12.operationInterdite of @kledg/law, an
 *   overdraft of the président's current account).
 * - A fine or a surcharge of the real-estate taxes that applies
 *   (lib/premises/rules.ts realEstateYear, from @kledg/law): an avis by
 *   roll paid late (CGI art. 1730), the occupation of dwellings not
 *   declared (CGI art. 1770 terdecies), works declared late (CGI art.
 *   1729 C). The président answers for them.
 * - A SAS or SASU that must appoint a commissaire aux comptes at the
 *   closing of its last exercice ended (lib/approval/auditor.ts,
 *   Ccom_l227_9_1.designation, Ccom_l821_43.designationGroupe, Ccom_l823_2_2.designationGroupe of @kledg/law: thresholds, group, request of a third
 *   of the capital) and records none on its approval.
 *
 * The rules are read on `asOf`, the day of the check. Pure: facts in,
 * checks out.
 */

import * as Pcg_1214_45 from '@kledg/law/Pcg_1214_45'
import * as Ccom_l123_24 from '@kledg/law/Ccom_l123_24'
import * as Ccom_l225_43 from '@kledg/law/Ccom_l225_43'
import * as Ccom_l227_12 from '@kledg/law/Ccom_l227_12'
import { UNIT, date, textInForce } from '@kledg/law/valeurs'
import { formatCentsFr } from '@/lib/utils/money'
import { partnerAdvancePresumedDistributed } from '@/lib/tax-audit/law-missing'
import type { TextSource } from '@/lib/law/text-source'

export interface CurrentAccountBalance {
  code: string
  label: string
  /** Debit minus credit over the fiscal year, à-nouveaux included: above zero, the associé owes the company. */
  debitBalanceCents: number
}

export interface CompanyCheckFacts {
  /** The day of the check: the rules in force that day. */
  asOf: string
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
  /** Fines and surcharges of the real-estate taxes that apply (lib/premises). */
  realEstatePenalties?: Array<{ title: string; message: string; sources: TextSource[] }>
  /** The commissaire aux comptes of the last exercice ended (lib/approval/auditor.ts), when the form has the rule. */
  auditor?: { fiscalYearId: string; summary: string; warning: string | null; sources: TextSource[] } | null
}

export type CompanyCheckId = 'bank-account' | 'partner-current-account-debit' | 'real-estate-penalty' | 'auditor-required'

export interface CompanyCheck {
  id: CompanyCheckId
  severity: 'warning' | 'danger'
  title: string
  message: string
  /** Path relative to the company ("banking/connect"). */
  action: { label: string; path: string } | null
  sources: TextSource[]
}

const euros = (cents: number) => formatCentsFr(cents)
const notHeld = (what: string, asOf: string) => `Kledg ne connaît pas ${what} en vigueur le ${asOf} : @kledg/law n’en tient pas de version à cette date.`

/** Whether the SAS may let its président's current account go into debit (C. com. L227-12 with L225-43, `Ccom_l227_12.operationInterdite`). */
function presidentOverdraftForbidden(asOf: string, naturalPerson: boolean): { forbidden: boolean; sources: TextSource[] } {
  const l22712 = textInForce(Ccom_l227_12, asOf)
  if (!l22712) throw new Error(notHeld('l’article L227-12 du Code de commerce', asOf))
  const r = Ccom_l227_12.operationInterdite({ dateAppreciationIn: date(asOf), personneMoraleIn: !naturalPerson, lienIn: Ccom_l225_43.Lien.LuiMeme(UNIT), operationIn: Ccom_l225_43.Operation.Decouvert(UNIT), operationCouranteBancaireIn: false })
  const l22543 = textInForce(Ccom_l225_43, asOf)?.text?.url
  return {
    forbidden: r.interdite,
    sources: [...(l22712.text?.url ? [{ label: 'Code de commerce, art. L227-12', url: l22712.text.url }] : []), ...(l22543 ? [{ label: 'Code de commerce, art. L225-43', url: l22543 }] : [])],
  }
}

export function companyChecks(facts: CompanyCheckFacts): CompanyCheck[] {
  const checks: CompanyCheck[] = []
  const bankText = textInForce(Ccom_l123_24, facts.asOf)
  if (!bankText) throw new Error(notHeld('l’article L123-24 du Code de commerce', facts.asOf))
  const bank = {
    required: Ccom_l123_24.compteBancaire({ dateAppreciationIn: date(facts.asOf), commercantIn: facts.commercial }).compteObligatoire,
    sources: bankText.text?.url ? [{ label: 'Code de commerce, art. L123-24', url: bankText.text.url }] : [],
  }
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

  const partners = String(Pcg_1214_45.comptesCourants({}).compteDesAssocies)
  for (const account of facts.currentAccounts) {
    if (!account.code.startsWith(partners) || account.debitBalanceCents <= 0) continue
    const presumption = partnerAdvancePresumedDistributed({ asOf: facts.asOf, debitCents: account.debitBalanceCents })
    const forbidden = facts.president ? presidentOverdraftForbidden(facts.asOf, facts.president.naturalPerson) : null
    const sentences = [
      `Le compte courant ${account.code} (${account.label}) est débiteur de ${euros(account.debitBalanceCents)}${facts.fiscalYear ? ` sur l’exercice ${facts.fiscalYear.year}` : ''} : la société avance de l’argent à son associé.`,
      forbidden?.forbidden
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
      sources: [...presumption.sources, ...(forbidden?.forbidden ? forbidden.sources : [])],
    })
  }

  for (const penalty of facts.realEstatePenalties ?? []) {
    checks.push({
      id: 'real-estate-penalty',
      severity: 'danger',
      title: penalty.title,
      message: `${penalty.message}${facts.president ? ` Le président (${facts.president.name}) en répond.` : ''}`,
      action: { label: 'Voir les locaux', path: 'locaux' },
      sources: penalty.sources,
    })
  }
  if (facts.auditor?.warning) {
    checks.push({
      id: 'auditor-required',
      severity: 'danger',
      title: 'Commissaire aux comptes à désigner',
      message: `${facts.auditor.warning} ${facts.auditor.summary}`,
      action: { label: 'Voir l’approbation des comptes', path: 'approval' },
      sources: facts.auditor.sources,
    })
  }
  return checks
}
