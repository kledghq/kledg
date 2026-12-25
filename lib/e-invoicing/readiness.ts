/**
 * Which obligations of the reform apply to the company, from when, and what
 * in Kledg is not ready for them. Pure: load-e-invoicing.service.ts reads the
 * books and the records.
 */

import { eInvoicingCalendar, eInvoicingCategory, referenceFiscalYear, SOURCES, type CategoryFigures, type EInvoicingCalendar, type EInvoicingCategory } from './law-missing'
import { calendarDayOf } from '@/lib/utils/date'
import type { TextSource } from '@/lib/law/text-source'

const day = (d: Date) => calendarDayOf(d) as string

/**
 * The reference fiscal year of the category (referenceFiscalYear, from
 * Loi_2022_1157_26.exerciceDeReference of @kledg/law): among the fiscal years
 * ended before the day, the last closed before 1 January 2025, else the
 * first closed from it.
 */
export function pickReferenceYear<T extends { endDate: Date }>(years: T[], today: string): T | null {
  const ended = years.filter((y) => day(y.endDate) < today)
  const { referenceClosing } = referenceFiscalYear({ asOf: today, closingDates: ended.map((y) => day(y.endDate)) })
  return referenceClosing === null ? null : (ended.find((y) => day(y.endDate) === referenceClosing) ?? null)
}

export type ObligationId = 'reception' | 'issuance' | 'e-reporting-transactions' | 'e-reporting-payments'

export interface Obligation {
  id: ObligationId
  label: string
  from: string
  /** In force on the day asked. */
  inForce: boolean
  /** The company has nothing to transmit under it (no such operation, option for debits). */
  applies: boolean
  why: string
  sources: TextSource[]
}

export interface ReadinessCheck {
  id: string
  ok: boolean
  label: string
  /** What to do, when not ok. */
  action: string | null
}

export interface ReadinessFacts {
  today: string
  /** Figures of the reference fiscal year, null when no such year is in Kledg. */
  figures: CategoryFigures | null
  referenceYear: { start: string; end: string } | null
  chosenCategory: EInvoicingCategory | null
  singleTaxableMember: boolean
  franchise: boolean
  debitsOption: boolean
  company: { siren: string | null; vatNumber: string | null; hasAddress: boolean
    /** Identity mentions of C. com. R123-237 and R123-238 not given (form, capital, RCS city), in French (lib/legal-mentions). */
    identityMissing: string[] }
  /** Sales to French businesses whose customer has no SIREN in Kledg. */
  domesticCustomersWithoutSiren: number
  /** Sales whose 0 % lines have no recorded reason (exemption, export...). */
  zeroRateLinesWithoutReason: number
  hasConsumerOrForeignSales: boolean
  hasServiceSales: boolean
  platformName: string | null
}

export interface Readiness {
  category: EInvoicingCategory
  categorySource: 'user' | 'books' | 'default'
  calendar: EInvoicingCalendar
  obligations: Obligation[]
  checks: ReadinessCheck[]
}

/**
 * The category: the user's when chosen; else computed on the reference
 * year's figures; else (no closed fiscal year in Kledg) PME, the category
 * of the later dates most small companies fall in, flagged by the
 * "category" check so the user confirms it.
 */
export function readiness(facts: ReadinessFacts): Readiness {
  let category: EInvoicingCategory
  let categorySource: Readiness['categorySource']
  if (facts.chosenCategory) {
    category = facts.chosenCategory
    categorySource = 'user'
  } else if (facts.figures) {
    // Assessed on the figures of the reference fiscal year, on its closing day
    category = eInvoicingCategory(facts.figures, facts.referenceYear?.end ?? facts.today).category
    categorySource = 'books'
  } else {
    category = 'pme'
    categorySource = 'default'
  }
  const calendar = eInvoicingCalendar({ asOf: facts.today, category, singleTaxableMember: facts.singleTaxableMember })
  const obligations: Obligation[] = [
    {
      id: 'reception',
      label: 'Recevoir les factures électroniques de ses fournisseurs',
      from: calendar.receptionFrom,
      inForce: calendar.receptionApplies,
      applies: true,
      why: 'Toute entreprise assujettie à la TVA établie en France reçoit ses factures d’achat par une plateforme agréée.',
      sources: [SOURCES.cgi289bis, ...calendar.sources.filter((s) => s.label.startsWith('Loi n° 2022-1157'))],
    },
    {
      id: 'issuance',
      label: 'Émettre ses factures de vente en facture électronique',
      from: calendar.issuanceFrom,
      inForce: calendar.issuanceApplies,
      applies: true,
      why: 'Factures entre assujettis établis en France, déposées sur une plateforme agréée.',
      sources: [SOURCES.cgi289bis, SOURCES.decree2022Dates],
    },
    {
      id: 'e-reporting-transactions',
      label: 'Transmettre les données des ventes aux particuliers et des opérations internationales',
      from: calendar.eReportingFrom,
      inForce: calendar.eReportingApplies,
      applies: facts.hasConsumerOrForeignSales,
      why: facts.hasConsumerOrForeignSales ? 'Kledg trouve des ventes à des particuliers ou à des clients étrangers.' : 'Aucune vente à un particulier ni à l’étranger dans Kledg pour l’instant.',
      sources: [SOURCES.cgi290, SOURCES.transactionData, SOURCES.transactionPeriods],
    },
    {
      id: 'e-reporting-payments',
      label: 'Transmettre les données d’encaissement des prestations de services',
      from: calendar.eReportingFrom,
      inForce: calendar.eReportingApplies,
      applies: facts.hasServiceSales && !facts.debitsOption && !facts.franchise,
      why: facts.debitsOption
        ? 'Option pour les débits : la TVA des services est exigible à la facturation, pas d’encaissement à transmettre.'
        : facts.franchise
          ? 'Franchise en base : aucune TVA exigible, rien à transmettre.'
          : facts.hasServiceSales
            ? 'TVA exigible à l’encaissement sur les prestations de services : chaque encaissement est transmis.'
            : 'Aucune prestation de services vendue dans Kledg pour l’instant.',
      sources: [SOURCES.cgi290A, SOURCES.paymentData],
    },
  ]

  const checks: ReadinessCheck[] = [
    { id: 'siren', ok: !!facts.company.siren, label: 'SIREN de l’entreprise renseigné', action: facts.company.siren ? null : 'Renseignez le SIREN dans les paramètres de l’entreprise.' },
    { id: 'vat-number', ok: facts.franchise || !!facts.company.vatNumber, label: 'Numéro de TVA intracommunautaire renseigné', action: facts.franchise || facts.company.vatNumber ? null : 'Renseignez le numéro de TVA dans les paramètres de l’entreprise.' },
    { id: 'address', ok: facts.company.hasAddress, label: 'Adresse du siège renseignée', action: facts.company.hasAddress ? null : 'Renseignez l’adresse du siège.' },
    {
      id: 'legal-mentions',
      ok: facts.company.identityMissing.length === 0,
      label: 'Forme juridique, capital et RCS de la société renseignés (C. com. art. R123-237 et R123-238)',
      action: facts.company.identityMissing.length === 0 ? null : `Renseignez ${facts.company.identityMissing.join(', ')} dans Mentions légales.`,
    },
    {
      id: 'customer-siren',
      ok: facts.domesticCustomersWithoutSiren === 0,
      label: 'SIREN de chaque client professionnel établi en France',
      action: facts.domesticCustomersWithoutSiren === 0 ? null : `${facts.domesticCustomersWithoutSiren} client(s) professionnel(s) sans SIREN : complétez leur fiche.`,
    },
    {
      id: 'zero-rate',
      ok: facts.zeroRateLinesWithoutReason === 0,
      label: 'Motif de chaque ligne de vente à 0 %',
      action: facts.zeroRateLinesWithoutReason === 0 ? null : `${facts.zeroRateLinesWithoutReason} ligne(s) à 0 % sans motif d’exonération : précisez-le sur la facture.`,
    },
    {
      id: 'category',
      ok: categorySource !== 'default',
      label: 'Catégorie d’entreprise établie',
      action: categorySource === 'default' ? 'Aucun exercice de référence clos dans Kledg : choisissez la catégorie de l’entreprise.' : null,
    },
    {
      id: 'headcount',
      ok: categorySource === 'user' || facts.figures?.employees !== null,
      label: 'Effectif moyen de l’exercice de référence',
      action: categorySource === 'user' || facts.figures?.employees !== null ? null : 'Indiquez l’effectif moyen : sans lui, Kledg retient la catégorie la plus exigeante.',
    },
    {
      id: 'platform',
      ok: !!facts.platformName,
      label: 'Plateforme agréée choisie',
      action: facts.platformName ? null : 'Choisissez et contractez avec une plateforme agréée : Kledg prépare les fichiers, il ne les transmet pas.',
    },
  ]
  return { category, categorySource, calendar, obligations, checks }
}
