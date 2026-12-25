/**
 * Draft-level tool of simple mode (docs/categories-simples.md):
 * accept_expense_suggestion confirms a line of "Dépenses à vérifier" as a
 * DRAFT entry, reconciled with its transaction, through the service of the
 * page (confirmExpense, source mcp): the suggestion as proposed, or a
 * category of the catalogue with the answer to its question, or a matching
 * rule, or for money in the open sales invoice it pays (the payment is
 * recorded on the invoice when a person validates the entry). The rights are those of the page's route (banking:reconcile and
 * entries:create). Whatever the company setting, the entry is never
 * validated by the assistant: a person validates it in Kledg ("Saisies du
 * mode simple à valider"). It never creates a transaction rule from the
 * choice (learn off): rules come from people's repeated choices.
 */

import { z } from 'zod'
import { kledgPageUrl } from '@/lib/mcp/tool-meta'
import { CATEGORY_IDS } from '@/lib/simple/categories'
import { confirmExpense } from '@/lib/simple/confirm-expense.service'
import { fromCents } from '@/lib/utils/money'
import { draftTool, type RegisterDraftTool } from './define'
import { soldesBancaires } from '@kledg/law/Pcg_1215_51'
import * as Cgi298 from '@kledg/law/Cgi_298'
import * as Cgian2206 from '@kledg/law/Cgian2_206'
import * as Cgian42800A from '@kledg/law/Cgian4_28_00_a'
import * as CibsL22138 from '@kledg/law/Cibs_l221_38'
import { UNIT, cents, date, int, money, textInForce, type CDate, type Versioned, optional } from '@kledg/law/valeurs'
import { factureDeVente } from '@kledg/law/Pcg_1214_41'
import { compteDeTaxe, Taxe } from '@kledg/law/Pcg_1214_44'
import { vatDueText } from '@/lib/mcp/law-copy'
import { formatBp, formatEuros, lawToday } from '@/lib/utils/law-format'

/** Figures and accounts of the descriptions, from @kledg/law on the day the server starts. */
const LAW_DAY = lawToday()
/** The day as a Catala date when `module` holds a version on it, else an error naming the rule (copy never falls back to an old figure). */
function held<Tag extends string>(module: Versioned<Tag>, day: string, rule: string): CDate {
  if (!textInForce(module, day)) throw new Error(`${rule}: aucune règle de @kledg/law au ${day}`)
  return date(day)
}
/** The deductible VAT on 10 000 cents of VAT on diesel for an excluded car on `day`. */
function dieselDeductibleCents(day: string): number {
  // LAW-IN-KLEDG: VAT on fuel, CIBS art. L221-38 from 2027, CGI art. 298, 4, 1° before (whose last wording LEGI gives no end)
  if (textInForce(CibsL22138, day)) {
    return cents(CibsL22138.deductionCarburant({ dateAppreciationIn: date(day), categorieIn: CibsL22138.CategorieCarburant.Gazoles(UNIT), vehiculeExcluIn: true, exceptionL221_39In: false, taxeIn: money(10_000) }).taxeDeductible)
  }
  const asOf = held(Cgi298, day, 'CGI art. 298, 4')
  return cents(Cgi298.deductionCarburant({ dateAppreciationIn: asOf, carburantIn: Cgi298.Carburant.Gazole(UNIT), vehiculeExcluIn: true, horsLimitationIn: false, taxeIn: money(10_000) }).taxeDeductible)
}
const BANK_ACCOUNT = String(soldesBancaires({ soldesIn: [] }).compte)
const COLLECTED_VAT = compteDeTaxe({ taxeIn: Taxe.Collectee(UNIT) })
const CUSTOMER_ACCOUNT = String(factureDeVente({}).compteClient)
// The deductible share of 10 000 cents of VAT on diesel for an excluded car reads as basis points
/** The cases of CGI ann. II art. 206, IV, 2 excluding passenger transport, staff lodging and the services of passenger vehicles today (Cgian2_206.admissionNulle). */
const EXCLUDED_CASES = (
  [
    [Cgian2206.Depense.TransportDePersonnes(false), false],
    [Cgian2206.Depense.LogementGratuitDirigeantsOuPersonnel(false), false],
    [Cgian2206.Depense.VehiculeTransportDePersonnes(Cgian2206.ExceptionVehicule.AucuneException(UNIT)), true],
  ] as const
).map(([expense, relatedService]) => `${int(Cgian2206.admissionNulle({ dateAppreciationIn: held(Cgian2206, LAW_DAY, 'CGI ann. II art. 206'), depenseIn: expense, serviceAfferentIn: relatedService }).cas)}°`)
const FUEL_SHARE = formatBp(dieselDeductibleCents(LAW_DAY))
const GIFT_CEILING = formatEuros(cents(Cgian42800A.cadeauTresFaibleValeur({ dateAppreciationIn: held(Cgian42800A, LAW_DAY, 'CGI ann. IV art. 28-00 A'), valeurToutesTaxesComprisesIn: money(0) }).plafond))
const REVERSE_CHARGE_DUE = vatDueText('reverse_charged_services', LAW_DAY)

export function registerSimpleModeDraftTools(register: RegisterDraftTool): void {
  register(
    draftTool({
      name: 'accept_expense_suggestion',
      title: 'Classer une dépense ou une recette à vérifier',
      summary:
        // LAW-MISSING: the meal split accounts 6256 / 62568, BOI-BNC-BASE-40-60-60
        `Confirms one bank transaction of list_expenses_to_review as a DRAFT entry reconciled with it: the bank line on ${BANK_ACCOUNT}, the charge or product of the category and its VAT (recoverable VAT per the category rule: none on passenger transport, staff lodging and passenger vehicles, CGI ann. II art. 206, IV, 2, ${EXCLUDED_CASES.join(', ')}; ${FUEL_SHARE} on passenger car fuel, gifts up to ${GIFT_CEILING} TTC), in the BQ journal, on the accounts of the fiscal year of the transaction date. Money in (side credit) works the same way: an income category (sale with its collected VAT on ${optional(COLLECTED_VAT.subdivision) ?? COLLECTED_VAT.compte}, subsidy, interest...), a movement (loan received, partner current account, VAT refund) or the refund of an expense (the charge and its VAT reversed); or, with invoiceId (suggestion.invoice.invoiceId), the payment of an open sales invoice: bank line and customer line (${CUSTOMER_ACCOUNT} of the invoice, customer auxiliary account), the payment being recorded on the invoice and lettered by the invoices module once a person validates the entry. Without categoryId, ruleId nor invoiceId it confirms the suggestion as proposed; with categoryId, that category of the catalogue (answers: { questionId: answerId } when the category asks a question; for a company taxed at the impôt sur le revenu, the meal answer alone means the exploitant or an associé: the charge is split, only the frais supplémentaires on 6256, the rest on 62568 to add back, BOI-BNC-BASE-40-60-60, explained in mealNote; alone-employee keeps it whole); with ruleId, the entry that transaction rule produces. Returns the entry id and its lines. 409 when the transaction is already reconciled or the invoice already paid; 404 for an invoice of another company.`,
      never: 'validates the entry (it stays a draft whatever the company setting, a person validates it in Kledg), creates a transaction rule, or sends a receipt to the bank.',
      amounts: 'euros',
      units: 'Line amounts returned in euros.',
      input: {
        transactionId: z.string().min(1, 'La transaction est requise').max(64).describe('Transaction id, from list_expenses_to_review.'),
        categoryId: z.enum(CATEGORY_IDS as [string, ...string[]]).optional().describe('Category of the catalogue (ids from list_expenses_to_review); omit to confirm the suggestion.'),
        ruleId: z.string().min(1).max(64).optional().describe('Transaction rule to apply instead of a category (suggestion.ruleId).'),
        invoiceId: z.string().min(1).max(64).optional().describe('Open sales invoice a credit pays (suggestion.invoice.invoiceId), instead of a category.'),
        answers: z.record(z.string().max(40), z.string().max(40)).optional().describe('Answer to the category question, { questionId: answerId }, e.g. { "durable": "durable" }.'),
        note: z.string().max(1000).optional().describe('Note for the accountant (the guests of a business meal...).'),
        serviceDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format attendu\u00a0: AAAA-MM-JJ')
          .optional()
          .describe(
            `Day the service of a supplier established outside France was performed (self-assessed VAT, the supplier-vat answer foreign), when the user knows it: its VAT is due ${REVERSE_CHARGE_DUE}. In an earlier month than the payment, the VAT goes to a second draft entry dated that day (vatNote says so). Ignored for other categories.`,
          ),
      },
      permission: [{ banking: ['reconcile'] }, { entries: ['create'] }],
      destructive: false,
      idempotent: false,
      execute: async (args, { access }) => {
        const result = await confirmExpense(
          args.companyId,
          args.transactionId,
          { categoryId: args.categoryId, ruleId: args.ruleId, invoiceId: args.invoiceId, answers: args.answers, note: args.note, serviceDate: args.serviceDate ?? null, learn: false },
          { userId: access.user.id, canValidate: false, source: 'mcp' },
        )
        return {
          changes: { entryId: result.entryId, transactionId: result.transactionId, status: result.status },
          reviewUrl: kledgPageUrl(args.companyId, 'entries/simple-mode'),
          message: `Écriture créée en brouillon et rapprochée${result.needsReview ? ', à valider par le comptable' : ''}.`,
          entryId: result.entryId,
          entryNumber: result.entryNumber,
          status: result.status,
          categoryId: result.categoryId,
          ruleId: result.ruleId,
          lines: result.lines.map((l) => ({ accountCode: l.accountCode, debit: fromCents(l.debitCents), credit: fromCents(l.creditCents) })),
          vatNote: result.vatNote,
          mealNote: result.mealNote,
          invoice: result.invoice ? { invoiceId: result.invoice.id, number: result.invoice.number, customer: result.invoice.customerName, recorded: result.invoice.recorded } : null,
        }
      },
      audit: (args, result) => ({ transactionId: args.transactionId, entryId: result.entryId, categoryId: result.categoryId, ruleId: result.ruleId, invoiceId: result.invoice?.invoiceId ?? null }),
    }),
  )
}
