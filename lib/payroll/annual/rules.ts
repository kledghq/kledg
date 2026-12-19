/**
 * The rules of the deadline calendar (lib/deadlines/rules.ts) of the yearly
 * and headcount-threshold payroll obligations (./obligations.ts). Their days
 * come from @kledg/law (dsnDeadline, disabledEmploymentDeclarationPeriod,
 * riskExposureDeclaration, constructionEffortContribution,
 * foreignWorkerTaxFiling, apprenticeContractFilingDeadline), the headcount
 * thresholds from yearlyObligationThreshold; the sources
 * quoted here are those @kledg/law gives for a sample case. Pure.
 */

import {
  apprenticeContractFilingDeadline,
  apprenticeshipSurcharge,
  constructionEffort,
  constructionEffortContribution,
  disabledEmploymentDeclarationPeriod,
  disabledEmploymentObligation,
  foreignWorkerTaxFiling,
  riskExposure,
  riskExposureDeclaration,
  yearlyObligationThreshold,
  type LawSource,
} from '@kledg/law'
import type { DeadlineRule } from '@/lib/deadlines/types'
import { formatBp, formatLawDay, inForce } from '@/lib/utils/law-format'
import type { AnnualPayrollRuleId } from './obligations'

const SAMPLE_DAY = '2026-06-30'
const sourcesOf = (r: { applicable: false } | { applicable: true; sources: readonly LawSource[] }) => (r.applicable ? r.sources.map((s) => ({ label: s.label, url: s.url })) : [])

const OETH = inForce(disabledEmploymentObligation({ asOf: SAMPLE_DAY, headcount: 25, thresholdCrossed: true }), 'C. trav. art. L5212-2')
const OETH_THRESHOLD = inForce(yearlyObligationThreshold({ asOf: SAMPLE_DAY, obligation: 'disabled_employment' }), 'C. trav. art. L5212-1')
const OETH_PERIOD = inForce(disabledEmploymentDeclarationPeriod({ asOf: '2027-01-01', year: 2026 }), 'C. trav. art. D5212-8')
const PEEC_THRESHOLD = inForce(yearlyObligationThreshold({ asOf: SAMPLE_DAY, obligation: 'housing_contribution' }), 'CCH art. L313-1')
const C2P = inForce(riskExposureDeclaration({ asOf: SAMPLE_DAY, year: 2026, runningAtYearEnd: true, dsnDueOnThe5th: true }), 'C. trav. art. R4163-8')
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
/** "d'avril", "de décembre": the month of a DSN period. */
const ofMonth = (period: string) => {
  const m = MONTHS[Number(period.slice(5, 7)) - 1]
  return /^[aeiou]/.test(m) ? `d'${m}` : `de ${m}`
}
const PEEC = inForce(constructionEffort({ asOf: SAMPLE_DAY, thresholdCrossed: true, payrollTaxLiable: true, payCents: 100_000_00 }), 'CCH art. L313-1')
const PEEC_CONTRIBUTION = inForce(constructionEffortContribution({ asOf: SAMPLE_DAY, payCents: 100_000_00, obligationCents: PEEC.minimumCents, investedCents: 0 }), 'CCH art. L313-4')
/** "31 décembre", "30 avril": the day of a deadline without its year. */
const dayOf = (day: string) => formatLawDay(day).replace(/ \d{4}$/, '')
/** The 2 % of CCH art. L313-4 as @kledg/law computes it on the sample (contribution over base). */
const PEEC_CONTRIBUTION_BP = Math.round((PEEC_CONTRIBUTION.contributionCents * 10_000) / PEEC_CONTRIBUTION.baseCents)

const rule = (id: AnnualPayrollRuleId, form: string, summary: string, sources: DeadlineRule['sources']) => ({ id, category: 'paie' as const, form, summary, sources })

export const ANNUAL_PAYROLL_RULES = {
  'paie-oeth': rule(
    'paie-oeth',
    'DSN (DOETH)',
    `L'employeur d'au moins ${OETH_THRESHOLD.threshold} salariés depuis cinq années civiles consécutives emploie des travailleurs handicapés à hauteur de ${formatBp(OETH.rateBp)} de son effectif ; il déclare chaque année l'obligation d'emploi et paie la contribution due pour les bénéficiaires manquants dans la DSN ${ofMonth(OETH_PERIOD.period)} de l'année suivante. Kledg calcule l'effectif, le nombre de bénéficiaires à employer et la contribution sur la page Paie ; il ne dépose rien.`,
    [...OETH_THRESHOLD.sources, ...OETH.sources, ...OETH_PERIOD.sources].map((s) => ({ label: s.label, url: s.url })).filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i),
  ),
  'paie-peec-investissement': rule(
    'paie-peec-investissement',
    'PEEC (Action Logement)',
    `L'employeur d'au moins ${PEEC_THRESHOLD.threshold} salariés redevable de la taxe sur les salaires investit ${formatBp(PEEC.rateBp)} des rémunérations de l'année dans le logement des salariés, au plus tard le ${dayOf(PEEC_CONTRIBUTION.investmentDeadline)} de l'année suivante. Kledg calcule le montant sur la page Paie ; il ne verse rien.`,
    [...PEEC.sources, ...PEEC_CONTRIBUTION.sources].map((s) => ({ label: s.label, url: s.url })).filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i),
  ),
  'paie-peec-2485': rule(
    'paie-peec-2485',
    '2485-SD',
    `Faute d'avoir investi à temps la participation à l'effort de construction, l'employeur paie une cotisation de ${formatBp(PEEC_CONTRIBUTION_BP)} des rémunérations, en proportion du montant non investi, et dépose le bordereau 2485-SD au plus tard le ${dayOf(PEEC_CONTRIBUTION.filingDeadline)} de la deuxième année qui suit celle des rémunérations. Kledg calcule la cotisation sur la page Paie ; il ne dépose rien.`,
    [...PEEC.sources, ...PEEC_CONTRIBUTION.sources].map((s) => ({ label: s.label, url: s.url })).filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i),
  ),
  'paie-csa': rule(
    'paie-csa',
    'DSN (CSA)',
    "L'entreprise d'au moins deux cent cinquante salariés qui compte moins de 5 % d'alternants paie la contribution supplémentaire à l'apprentissage sur les rémunérations de l'année, déclarée dans la DSN d'avril de l'année suivante. Kledg calcule le quota et la contribution sur la page Paie ; il ne dépose rien.",
    sourcesOf(apprenticeshipSurcharge({ asOf: SAMPLE_DAY, atLeast250: true, above2000: false, headcount: 300, workStudyHeadcount: 3, previousWorkStudyHeadcount: 3, baseCents: 100_000_00 })),
  ),
  'paie-taxe-etrangers': rule(
    'paie-taxe-etrangers',
    'Taxe travailleurs étrangers',
    "L'employeur qui embauche un travailleur étranger pour la première fois en France ou obtient pour lui une autorisation de travail paie une taxe, déclarée sur l'annexe de la déclaration de TVA de janvier ou du premier trimestre de l'année suivante (régime réel normal), sur la déclaration annuelle (régime simplifié) ou au plus tard le 25 février de l'année suivante. Kledg calcule la taxe des travailleurs saisis sur la page Paie ; il ne dépose ni ne paie rien.",
    sourcesOf(foreignWorkerTaxFiling({ asOf: SAMPLE_DAY, vatRegime: 'normal' })),
  ),
  'paie-c2p': rule(
    'paie-c2p',
    'DSN (C2P)',
    `L'employeur déclare au plus tard dans la DSN ${ofMonth(C2P.latestPayPeriod)}, ou dans celle de la dernière paie d'un contrat d'au moins un mois qui finit dans l'année, les salariés exposés au-delà des seuils aux facteurs de risques professionnels du compte professionnel de prévention (travail de nuit, équipes alternantes, travail répétitif, bruit, températures extrêmes, milieu hyperbare) ; il peut corriger la déclaration jusqu'au ${dayOf(C2P.correctionDeadline)} de l'année suivante (15 avril si sa DSN est due le 15). Kledg compare les expositions saisies aux seuils sur la page Paie ; il ne dépose rien.`,
    [...sourcesOf(riskExposure({ asOf: SAMPLE_DAY, nightWorkNights: 120 })), ...C2P.sources.map((s) => ({ label: s.label, url: s.url }))],
  ),
  'paie-contrat-apprentissage': rule(
    'paie-contrat-apprentissage',
    'Contrat d’apprentissage',
    "L'employeur transmet le contrat d'apprentissage, avec la convention de formation, à l'opérateur de compétences (OPCO) au plus tard dans les cinq jours ouvrables qui suivent son début. Kledg date la transmission de chaque contrat saisi sur la page Paie ; il ne transmet rien.",
    sourcesOf(apprenticeContractFilingDeadline({ asOf: SAMPLE_DAY })),
  ),
} as const satisfies Record<AnnualPayrollRuleId, DeadlineRule>
