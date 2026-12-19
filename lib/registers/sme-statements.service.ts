/**
 * The états individuels IR-PME of a company (sme-statement.ts; CGI ann. III
 * art. 46 AI bis): the cash subscriptions of natural persons inscribed in
 * the share register, the same the deadline calendar reminds
 * (lib/deadlines/load-deadlines.service.ts: the subscriptions, and the
 * opening of the register on the creation day), with their payments from
 * the cash capital records (lib/company-changes) and the conditions
 * pre-filled; and the état of one subscription as a PDF once every
 * condition is answered. Every query is scoped by the company. Kledg
 * prepares the état; the company signs it and hands it to the subscriber.
 */

import { prisma } from '@/lib/prisma'
import { NotFoundError, ValidationError } from '@/lib/accounting/errors'
import { todayParis } from '@/lib/accounting/entry-date'
import { PDF_CONTENT_TYPE, type GeneratedFile } from '@/lib/api/download'
import { renderDocumentPdf } from '@/lib/approval/documents/render'
import { calendarDayOf } from '@/lib/utils/date'
import { parseCents } from '@/lib/utils/money'
import { addressText, loadRegisterData, type MovementRow } from './register-data'
import type { SmeStatementQuery } from './schemas'
import { holdingsAt } from './share-ledger'
import { answeredConditions, prefilledConditions, smeConditionsRule, smeStatementDeliverBy, smeStatementDocument, smeStatementRule, smeWarnings, subscriberPayments, type SmeCapitalRecord, type SmeCompany, type SmeOrigin, type SmeStatementView } from './sme-statement'

const ADDRESS = { street: true, street2: true, postalCode: true, city: true, country: true } as const
const day = (value: Date) => calendarDayOf(value) as string
const cents = (v: { toString(): string } | null) => (v === null ? null : parseCents(v.toString()))

export interface SmeStatementsView {
  today: string
  company: SmeCompany
  statements: SmeStatementView[]
  sources: Array<{ label: string; url: string }>
}

async function companyPurpose(companyId: string): Promise<string | null> {
  const [change, statutes] = await Promise.all([
    prisma.companyChange.findFirst({ where: { companyId, kind: 'purpose', appliedOn: { not: null } }, orderBy: { effectiveOn: 'desc' }, select: { details: true } }),
    prisma.companyStatutes.findUnique({ where: { companyId }, select: { articles: true } }),
  ])
  const details = change?.details as { newPurpose?: unknown } | undefined
  if (typeof details?.newPurpose === 'string' && details.newPurpose.trim()) return details.newPurpose.trim()
  const articles = Array.isArray(statutes?.articles) ? (statutes.articles as Array<{ clause?: unknown; text?: unknown }>) : []
  const article = articles.find((a) => a.clause === 'purpose' && typeof a.text === 'string' && a.text.trim())
  return article ? (article.text as string).trim() : null
}

export async function loadSmeStatements(companyId: string, options: { now?: Date } = {}): Promise<SmeStatementsView> {
  const today = todayParis(options.now)
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { name: true, siren: true, legalType: true, corporateTaxRegime: true, foundationDate: true, shareCapital: true, shareNominalValue: true, address: { select: ADDRESS }, headquartersAddress: { select: ADDRESS } },
  })
  if (!company) throw new NotFoundError('Société non trouvée')
  const [data, purpose] = await Promise.all([loadRegisterData(prisma, companyId, today), companyPurpose(companyId)])
  const foundation = company.foundationDate ? day(company.foundationDate) : null
  const holders = new Map(data.holders.map((h) => [h.id, h]))
  const natural = (m: MovementRow) => (m.toId ? holders.get(m.toId)?.kind === 'natural' : false)
  // The same subscriptions as the deadline calendar: a subscription, or the opening on the creation day, of a natural person
  const eligible = data.movements.filter((m) => natural(m) && (m.kind === 'subscription' || (m.kind === 'opening' && foundation !== null && m.date === foundation)))
  const decisionIds = [...new Set(eligible.flatMap((m) => (m.kind === 'subscription' && m.decisionId ? [m.decisionId] : [])))]
  const calls = { select: { amount: true, paidOn: true } } as const
  const [increases, incorporation] = await Promise.all([
    decisionIds.length
      ? prisma.companyChange.findMany({ where: { companyId, kind: 'capital-increase', decisionId: { in: decisionIds } }, take: decisionIds.length, select: { decisionId: true, subscription: { select: { startsOn: true, nominal: true, paidAtSubscription: true, calls } } } })
      : [],
    eligible.some((m) => m.kind === 'opening') ? prisma.capitalSubscription.findFirst({ where: { companyId, origin: 'incorporation' }, orderBy: { startsOn: 'asc' }, select: { startsOn: true, nominal: true, paidAtSubscription: true, calls } }) : null,
  ])
  const recordOf = (r: { startsOn: Date; nominal: { toString(): string }; paidAtSubscription: { toString(): string }; calls: Array<{ amount: { toString(): string }; paidOn: Date | null }> } | null | undefined): SmeCapitalRecord | null =>
    r
      ? {
          startsOn: day(r.startsOn),
          nominalCents: cents(r.nominal) ?? 0,
          paidAtSubscriptionCents: cents(r.paidAtSubscription) ?? 0,
          calls: r.calls.map((c) => ({ amountCents: cents(c.amount) ?? 0, paidOn: c.paidOn ? day(c.paidOn) : null })),
        }
      : null
  const byDecision = new Map(increases.map((c) => [c.decisionId as string, recordOf(c.subscription)]))
  const nominalCents = cents(company.shareNominalValue)
  const corporateTax = company.corporateTaxRegime === 'normal' || company.corporateTaxRegime === 'simplified'

  const statements = eligible.map((m): SmeStatementView => {
    const origin: SmeOrigin = m.kind === 'opening' ? 'incorporation' : 'increase'
    const peers = data.movements.filter((p) => p.kind === m.kind && (origin === 'incorporation' ? p.kind === 'opening' : m.decisionId !== null && p.decisionId === m.decisionId))
    const record = origin === 'incorporation' ? recordOf(incorporation) : m.decisionId ? (byDecision.get(m.decisionId) ?? null) : null
    const amountCents = m.amountCents ?? (nominalCents !== null ? nominalCents * m.shares : null)
    const { payments, unpaidCents } = subscriberPayments({ amountCents, date: m.date, record, share: { shares: m.shares, total: peers.reduce((s, p) => s + p.shares, 0) || m.shares } })
    const holder = holders.get(m.toId as string)
    const sharesHeldBefore = holdingsAt(data.movements.filter((p) => p.number < m.number)).get(m.toId as string)?.shares ?? 0
    const paidOn = payments[0]?.date ?? m.date
    const subscriber = {
      shareholderId: m.toId as string,
      name: holder?.name ?? 'Associé',
      address: holder?.person?.address ?? null,
      birthDate: holder?.person?.birthDate ?? null,
      birthPlace: holder?.person?.birthCity ?? null,
    }
    const view: SmeStatementView = {
      movementId: m.id,
      number: m.number,
      date: m.date,
      origin,
      subscriber,
      shares: m.shares,
      amountCents,
      payments,
      unpaidCents,
      sharesHeldBefore,
      conditions: prefilledConditions({ origin, sharesHeldBefore, legalType: company.legalType, corporateTax, paidOn }),
      ...smeStatementDeliverBy(paidOn),
      warnings: [],
    }
    const unknownLaw = smeStatementRule(paidOn) ? [] : [`Kledg ne connaît pas l’article 46 AI bis de l’annexe III au CGI en vigueur le ${paidOn} : vérifiez le contenu de l’état pour ce versement.`]
    return { ...view, warnings: [...unknownLaw, ...smeWarnings(view)] }
  })

  const president = data.boInput.representatives.filter((r) => r.from <= today && (r.to === null || r.to >= today)).at(-1)
  return {
    today,
    company: {
      name: company.name,
      legalType: company.legalType,
      siren: company.siren,
      address: addressText(company.headquartersAddress ?? company.address),
      shareCapitalCents: cents(company.shareCapital),
      purpose,
      president: president?.person.name ?? null,
    },
    statements,
    sources: [...(smeStatementRule(today)?.sources ?? []), ...(smeConditionsRule(today)?.sources ?? [])].filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i).map((s) => ({ label: s.label, url: s.url })),
  }
}

/** The état individuel of one subscription as a PDF: every condition answered yes or no, else a 400 naming the missing ones. */
export async function exportSmeStatement(companyId: string, movementId: string, query: SmeStatementQuery, options: { now?: Date } = {}): Promise<GeneratedFile> {
  const loaded = await loadSmeStatements(companyId, options)
  const view = loaded.statements.find((s) => s.movementId === movementId)
  if (!view) throw new NotFoundError('Souscription introuvable : l’état IR-PME concerne la souscription en numéraire d’une personne physique inscrite au registre des mouvements de titres.')
  if (view.conditions.length === 0) throw new ValidationError(`Kledg ne connaît pas les conditions de l’article 199 terdecies-0 A du CGI en vigueur le ${view.payments[0]?.date ?? view.date} : l’état de ce versement ne peut pas être préparé.`)
  const { answered, missing, unknown } = answeredConditions(view.conditions, query)
  if (unknown.length > 0) throw new ValidationError(`Condition inconnue : ${unknown.join(', ')}.`)
  if (missing.length > 0) throw new ValidationError(`Indiquez pour chaque condition si elle est satisfaite (oui ou non) : ${missing.join(', ')}.`).withDetails({ missing })
  const doc = smeStatementDocument(loaded.company, view, answered, loaded.today)
  return { content: await renderDocumentPdf(doc), fileName: `${doc.fileName}.pdf`, contentType: PDF_CONTENT_TYPE }
}
