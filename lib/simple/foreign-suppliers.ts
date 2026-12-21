/**
 * Suppliers established outside France that bill French businesses without
 * French VAT, as simple mode recognises them: the templates of the rules
 * library whose VAT treatment is "self-assessed" (lib/rules-library/catalog:
 * Microsoft, Adobe, Notion, GitHub, OpenAI, Anthropic, Canva, Google Ads,
 * Meta, LinkedIn). One source for both: the template's label condition
 * recognises the supplier, and simple mode books the same entry as the
 * template (lib/simple/posting.ts, rule "self-assessed").
 *
 * A service bought by a business established in France from a supplier
 * established elsewhere is taxed in France (CGI art. 259, 1°; CIBS art.
 * L211-92 from 2027-01-01) and the VAT is due by the customer (CGI art.
 * 283, 2; CIBS art. L215-5 from 2027-01-01): the price paid holds no French VAT,
 * the company self-assesses it and deducts it (BOI-TVA-DECLA-10-10-20).
 *
 * The same payment may bear the withholding at source of CGI art. 182 B
 * (foreignSupplierWithholding): a software licence is a royalty (I, b), an
 * advertising service is a service used in France (I, c), paid to a
 * supplier with no establishment in France. Most of these suppliers are in
 * a State whose tax treaty with France sets it aside (rate 0); @kledg/law
 * leaves the treaty to the caller, so simple mode warns and books nothing.
 * Pure.
 */

import { nonResidentFeeWithholding } from '@kledg/law'
import { RULE_TEMPLATES } from '@/lib/rules-library/catalog'
import { feeKindOfLine } from '@/lib/invoices/non-resident-withholding'
import { formatCentsFr } from '@/lib/utils/money'
import { formatIsoDateFr } from '@/lib/utils/date'
import { sampleTransaction, sideOf } from '@/lib/rules-library/duplicates'
import { templateAsRule } from '@/lib/rules-library/suggestions'
import { findMatchingRules } from '@/lib/transactions/rule-matcher'

export interface ForeignSupplier {
  templateId: string
  name: string
  /** The expense account the template books (6511 licences, 6231 or 626 services). */
  accountCode: string
  /** Established in another member state (self-assessed as intra-Community), else outside the Union. */
  inEu: boolean
}

const SELF_ASSESSED = RULE_TEMPLATES.filter((t) => t.vat.treatment === 'self-assessed').map((t) => ({ template: t, rule: templateAsRule(t), side: sideOf(t) }))

// The rule itself (taxed in France, VAT due by the customer) is read from @kledg/law by selfAssessedLine (lib/rules-library/template.ts: servicePlace, vatLiablePerson)
/** The supplier of a bank line when the rules library knows it bills without French VAT, null otherwise. */
export function foreignSupplierOf(tx: { label: string | null; counterpartyName: string | null }): ForeignSupplier | null {
  const text = [tx.counterpartyName, tx.label].filter(Boolean).join(' ').trim()
  if (!text) return null
  for (const { template, rule, side } of SELF_ASSESSED) {
    // Matched on the template's side: a refund (money in) of the same supplier reverses the same entry
    if (findMatchingRules([rule], { ...sampleTransaction(text, side), counterpartyName: tx.counterpartyName }).length > 0) {
      const line = template.lines[0]
      return { templateId: template.id, name: template.name, accountCode: line?.accountCode ?? '', inEu: line?.vatType === 'intracom' }
    }
  }
  return null
}

/** The answer to the supplier question (SUPPLIER_VAT) the bank line gives: "foreign" for a supplier the rules library knows, "french" otherwise. */
export function supplierVatAnswerOf(tx: { label: string | null; counterpartyName?: string | null }): 'foreign' | 'french' {
  return foreignSupplierOf({ label: tx.label, counterpartyName: tx.counterpartyName ?? null }) ? 'foreign' : 'french'
}

const KIND_WORDING = { royalties: 'redevances de logiciel', services: 'prestations utilisées en France' } as const

/**
 * The warning on a payment of `amountCents` on `day` to a foreign supplier
 * simple mode knows: the withholding of CGI art. 182 B it would bear
 * without a treaty (nonResidentFeeWithholding of @kledg/law: kind, base,
 * rate, amount, 2494-SD due date), with the treaty caveat. Null for
 * another payee, money in, a payment whose withholding does not exceed the
 * monthly threshold of CGI art. 1671 A (nothing is withheld), or a day
 * @kledg/law holds no rule for.
 */
export function foreignSupplierWithholding(tx: { label: string | null; counterpartyName?: string | null; side: 'debit' | 'credit'; day: string; amountCents: number }): string | null {
  if (tx.side !== 'debit' || tx.amountCents <= 0) return null
  const supplier = foreignSupplierOf({ label: tx.label, counterpartyName: tx.counterpartyName ?? null })
  if (!supplier) return null
  const kind = feeKindOfLine({ accountCode: supplier.accountCode, nature: 'SERVICES' })
  if (kind !== 'royalties' && kind !== 'services') return null
  // A company of the Union: 10 % off the base (CGI art. 182 B, I bis)
  const law = nonResidentFeeWithholding({ asOf: tx.day, kind, grossCents: tx.amountCents, euEeaCompany: supplier.inEu })
  if (!law.applicable || !law.inScope || !law.withheld) return null
  const rate = `${law.ratePercent.toLocaleString('fr-FR', { maximumFractionDigits: 2 })}\u00a0%`
  const base = law.basisCents < tx.amountCents ? ` (base ${formatCentsFr(law.basisCents)} après l’abattement de 10\u00a0%)` : ''
  const due = law.dueDate ? `, à verser avec la déclaration 2494-SD au plus tard le ${formatIsoDateFr(law.dueDate)}` : ''
  return (
    `${supplier.name} n’a pas d’établissement en France\u00a0: sans convention fiscale, la société retiendrait ${rate} de ${formatCentsFr(tx.amountCents)} de ${KIND_WORDING[kind]}${base}, soit ${formatCentsFr(law.withholdingCents)} (CGI, art. 182 B)${due}.` +
    ' La convention fiscale du pays de ce fournisseur supprime en général cette retenue (taux de 0\u00a0%)\u00a0: vérifiez-la avant de payer.'
  )
}
