/**
 * The updated statuts (statuts mis à jour) filed with a change of the
 * company (C. com. R123-105, A123-45: "un exemplaire des statuts mis à
 * jour, certifié conforme par le représentant légal"; filing-documents.ts
 * changeFilingDocuments): the text of the statuts the company keeps in
 * Kledg (CompanyStatutes), with the articles that carry the name, the
 * purpose, the seat, the capital, the contributions and the président
 * rewritten for every change decided after the version of the text. The
 * other amendments (kind statutes) are listed for the user to rewrite:
 * Kledg does not write their text. Pure and client-safe.
 */

import { z } from 'zod'
import { eur } from '@/lib/approval/documents/model'
import { formatIsoDateFr } from '@/lib/utils/date'
import { CHANGE_LABELS } from './kinds'
import { addressLine, type StoredChange } from './rules'

export const STATUTES_CLAUSES = ['form', 'name', 'purpose', 'seat', 'contributions', 'capital', 'president'] as const
export type StatutesClause = (typeof STATUTES_CLAUSES)[number]

export const CLAUSE_LABELS: Record<StatutesClause, string> = {
  form: 'Forme',
  name: 'Dénomination',
  purpose: 'Objet',
  seat: 'Siège social',
  contributions: 'Apports',
  capital: 'Capital social',
  president: 'Président',
}

export const StatutesArticleSchema = z.object({
  number: z.string({ error: 'Indiquez le numéro de l’article' }).trim().min(1, 'Indiquez le numéro de l’article').max(20, '20 caractères au plus'),
  title: z.string().trim().max(200, '200 caractères au plus').default(''),
  text: z.string({ error: 'Indiquez le texte de l’article' }).trim().min(1, 'Indiquez le texte de l’article').max(20_000, '20 000 caractères au plus'),
  /** What the article fixes, for the articles Kledg rewrites after a change; null for the others. */
  clause: z.enum(STATUTES_CLAUSES).nullable().default(null),
})
export type StatutesArticle = z.infer<typeof StatutesArticleSchema>

export const StatutesBodySchema = z
  .object({
    /** Day of the version of the text (the incorporation, or the last update filed). */
    asOf: z.string({ error: 'Date de la version invalide' }).regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de la version invalide : utilisez le format AAAA-MM-JJ'),
    articles: z.array(StatutesArticleSchema).min(1, 'Indiquez au moins un article').max(200, '200 articles au plus'),
  })
  .refine((b) => new Set(b.articles.map((a) => a.number)).size === b.articles.length, { message: 'Deux articles portent le même numéro', path: ['articles'] })
  .refine((b) => STATUTES_CLAUSES.every((c) => b.articles.filter((a) => a.clause === c).length <= 1), { message: 'Une même clause est rattachée à deux articles', path: ['articles'] })
export type StatutesBody = z.infer<typeof StatutesBodySchema>

export interface UpdatedArticle extends StatutesArticle {
  /** The changes that rewrote the article, their French titles with the day of the decision. */
  changedBy: string[]
}

export interface UpdatedStatutes {
  /** Day of the version on file. */
  baseAsOf: string
  /** Day the updated text takes effect: the latest change applied, else the version on file. */
  asOf: string
  articles: UpdatedArticle[]
  /** The changes taken into account, oldest first. */
  changes: Array<{ id: string; title: string; decidedOn: string; effectiveOn: string; articles: string[] }>
  /** What the user still has to write or tag before the text is certified. */
  gaps: string[]
  /** The mentions after the changes, for the heading of the text; absent when no change sets them. */
  after: { name?: string; address?: string; capitalCents?: number; president?: string }
}

const decisionOn = (c: Pick<StoredChange, 'decidedOn'>, sole: boolean) => `${sole ? 'décision de l’associé unique' : 'décision des associés'} du ${formatIsoDateFr(c.decidedOn)}`
const shareWord = (n: number) => (n > 1 ? 'actions' : 'action')

/** Replace `before` by `after` in `text` when it is there, else the full text by `fallback`. */
function substitute(text: string, before: string | null | undefined, after: string, fallback: string): string {
  if (before && before.length > 0 && text.includes(before)) return text.split(before).join(after)
  return fallback
}

/**
 * The statuts with the changes decided after `statutes.asOf` (effective
 * after that day), applied in the order they take effect.
 */
export function updatedStatutes(statutes: { asOf: string; articles: readonly StatutesArticle[] }, changes: readonly StoredChange[], options: { soleAssociate: boolean }): UpdatedStatutes {
  const articles: UpdatedArticle[] = statutes.articles.map((a) => ({ ...a, changedBy: [] }))
  const byClause = (clause: StatutesClause) => articles.find((a) => a.clause === clause)
  const gaps: string[] = []
  const applied: UpdatedStatutes['changes'] = []
  const pending = changes.filter((c) => c.effectiveOn > statutes.asOf).sort((a, b) => a.effectiveOn.localeCompare(b.effectiveOn) || a.decidedOn.localeCompare(b.decidedOn))
  // Capital and shares as the changes go, from the mentions each change replaced
  let capitalCents: number | null = null
  let shares: number | null = null
  const after: UpdatedStatutes['after'] = {}
  // Without an article of contributions, the history of the capital follows the capital article, each change after the former
  const capitalHistory: string[] = []
  for (const change of pending) {
    const d = change.details
    const label = `${CHANGE_LABELS[change.kind]} (${decisionOn(change, options.soleAssociate)})`
    const touched: string[] = []
    const rewrite = (clause: StatutesClause, next: (article: UpdatedArticle) => string) => {
      const article = byClause(clause)
      if (!article) {
        gaps.push(`${CHANGE_LABELS[change.kind]} du ${formatIsoDateFr(change.decidedOn)} : indiquez l’article des statuts qui fixe la clause « ${CLAUSE_LABELS[clause]} ».`)
        return
      }
      article.text = next(article)
      article.changedBy.push(label)
      touched.push(article.number)
    }
    switch (d.kind) {
      case 'name':
        after.name = d.newName
        rewrite('name', (a) => substitute(a.text, change.previous.name, d.newName, `La société a pour dénomination : ${d.newName}.`))
        break
      case 'purpose':
        rewrite('purpose', (a) => substitute(a.text, d.previousPurpose ?? change.previous.purpose, d.newPurpose, d.newPurpose))
        break
      case 'seat': {
        const address = addressLine(d.address) as string
        after.address = address
        rewrite('seat', (a) => substitute(a.text, change.previous.address, address, `Le siège social est fixé : ${address}.`))
        break
      }
      case 'president': {
        const name = [d.firstName, d.name].filter(Boolean).join(' ')
        after.president = name
        // Statuts that name the président (often the first one, in a closing article): the new one replaces the former
        const article = byClause('president')
        if (article) {
          const before = d.previousPresident ?? change.previous.president
          rewrite('president', (a) =>
            substitute(a.text, before, name, `${name} est nommé(e) président de la société par ${decisionOn(change, options.soleAssociate)}, à compter du ${formatIsoDateFr(change.effectiveOn)}${d.term ? `, ${d.term}` : ''}.`),
          )
        }
        break
      }
      case 'capital-increase':
      case 'capital-reduction': {
        const nominal = change.previous.nominalCents ?? null
        const beforeCapital: number | null = capitalCents ?? change.previous.capitalCents ?? null
        const beforeShares: number | null = shares ?? change.previous.shares ?? null
        if (nominal === null || beforeCapital === null || beforeShares === null) {
          gaps.push(`${CHANGE_LABELS[change.kind]} du ${formatIsoDateFr(change.decidedOn)} : le capital, le nombre d’actions ou la valeur nominale avant la décision sont inconnus ; complétez l’article du capital.`)
          break
        }
        const increase = d.kind === 'capital-increase'
        const count = increase ? d.newShares : d.cancelledShares
        const amount = count * nominal
        const now: { capital: number; shares: number } = { capital: beforeCapital + (increase ? amount : -amount), shares: beforeShares + (increase ? count : -count) }
        capitalCents = now.capital
        shares = now.shares
        after.capitalCents = now.capital
        const history = increase
          ? `Aux termes d’une ${decisionOn(change, options.soleAssociate)}, le capital social a été augmenté d’une somme de ${eur(amount)}, pour être porté de ${eur(beforeCapital)} à ${eur(now.capital)}, par la création de ${count} ${shareWord(count)} nouvelle${count > 1 ? 's' : ''} de ${eur(nominal)} de valeur nominale${d.premiumCents > 0 ? `, émise${count > 1 ? 's' : ''} avec une prime d’émission de ${eur(d.premiumCents)} au total` : ''}, souscrite${count > 1 ? 's' : ''} en numéraire.`
          : `Aux termes d’une ${decisionOn(change, options.soleAssociate)}, le capital social a été réduit d’une somme de ${eur(amount)}, pour être ramené de ${eur(beforeCapital)} à ${eur(now.capital)}, par l’annulation de ${count} ${shareWord(count)}, ${d.reason === 'losses' ? 'pour cause de pertes' : 'par remboursement aux associés'}.`
        const capitalText = `Le capital social est fixé à la somme de ${eur(now.capital)}. Il est divisé en ${now.shares} ${shareWord(now.shares)} de ${eur(nominal)} de valeur nominale chacune${increase && d.paidPerShareCents !== null && d.paidPerShareCents < nominal ? ', les actions nouvelles étant libérées de ' + eur(d.paidPerShareCents) + ' chacune à la souscription' : ''}.`
        if (byClause('contributions')) {
          rewrite('contributions', (a) => `${a.text}\n\n${history}`)
          rewrite('capital', () => capitalText)
        } else {
          capitalHistory.push(history)
          rewrite('capital', () => [capitalText, ...capitalHistory].join('\n\n'))
        }
        break
      }
      case 'statutes': {
        // Kledg does not write the text of another amendment: the articles named are listed for the user
        const numbers = d.articles
          .split(/[,;]|\set\s/)
          .map((s) => s.replace(/articles?/i, '').trim())
          .filter(Boolean)
        const found = articles.filter((a) => numbers.includes(a.number))
        for (const a of found) {
          a.changedBy.push(label)
          touched.push(a.number)
        }
        gaps.push(`${CHANGE_LABELS[change.kind]} du ${formatIsoDateFr(change.decidedOn)} (${d.articles}) : reprenez le texte adopté dans ${found.length > 0 ? `l’article ${found.map((a) => a.number).join(', ')}` : 'les articles concernés'} (« ${d.description} »).`)
        break
      }
    }
    applied.push({ id: change.id, title: CHANGE_LABELS[change.kind], decidedOn: change.decidedOn, effectiveOn: change.effectiveOn, articles: touched })
  }
  const asOf = pending.length > 0 ? pending[pending.length - 1].effectiveOn : statutes.asOf
  return { baseAsOf: statutes.asOf, asOf, articles, changes: applied, gaps, after }
}
