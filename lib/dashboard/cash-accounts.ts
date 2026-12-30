import * as Pcg_1121_1 from '@kledg/law/Pcg_1121_1'
import * as Pcg2019_932_1 from '@kledg/law/Pcg2019_932_1'
import { date, UNIT } from '@kledg/law/valeurs'
import { roleAccount } from '@/lib/accounting/pcg-labels'
import { BANK_ACCOUNT_ROOT } from '@/lib/banking/ledger-code'

/** The calendar day in France, the day the list of accounts is read on when no date is given. */
function parisToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

/**
 * The ledger accounts counted as cash in a fiscal year opened on `asOf`:
 * 512 "Banques" and the account of other financial bodies of the list of
 * accounts (517 "Autres organismes financiers", Pcg_1121_1.compteDuRole of
 * @kledg/law, PCG art. 1121-1, Pcg2019_932_1.compteDuRole before 2025: a payment provider
 * balance, such as Stripe's on 517100). Counting 517 as cash is Kledg's
 * choice; not 467, a receivable. Throws when Kledg holds no list of
 * accounts for that day (before 2019).
 */
export function cashAccountPrefixes(asOf: string = parisToday()): readonly string[] {
  const day = date(asOf)
  const otherFinancialBodies = roleAccount(Pcg_1121_1.compteDuRole({ dateAppreciationIn: day, roleIn: Pcg_1121_1.Role.AutresOrganismesFinanciers(UNIT) }), () =>
    Pcg2019_932_1.compteDuRole({ dateAppreciationIn: day, roleIn: Pcg2019_932_1.Role.AutresOrganismesFinanciers(UNIT) }),
  )
  if (!otherFinancialBodies) {
    throw new Error(`Kledg holds no list of accounts (PCG art. 1121-1, 932-1) on ${asOf}: cash accounts unknown`)
  }
  return [BANK_ACCOUNT_ROOT, otherFinancialBodies.number]
}

/** 512 or one of its subdivisions (Pcg_1215_51.soldesBancaires, PCG art. 1215-51), or a 517 balance, in the fiscal year opened on `asOf`. */
export function isCashAccount(code: string, asOf?: string): boolean {
  return cashAccountPrefixes(asOf).some((prefix) => code.startsWith(prefix))
}
