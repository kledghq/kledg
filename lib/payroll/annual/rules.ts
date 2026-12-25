/**
 * The rules of the deadline calendar (lib/deadlines/rules.ts) of the yearly
 * and headcount-threshold payroll obligations (./obligations.ts). Their days
 * and rates come from the compiled modules of @kledg/law (Travail_l5212_2,
 * Travail_d5212_8, Travail_r4163_8, Construction_et_de_l_habitation_l313_1 and
 * l313_4), the headcount thresholds from the seuilEffectif of each article;
 * the sources quoted here
 * are the texts in force on a sample day. Pure.
 */

import * as Construction_et_de_l_habitation_l313_1 from '@kledg/law/Construction_et_de_l_habitation_l313_1'
import * as Construction_et_de_l_habitation_l313_4 from '@kledg/law/Construction_et_de_l_habitation_l313_4'
import * as Construction_et_de_l_habitation_l313_5 from '@kledg/law/Construction_et_de_l_habitation_l313_5'
import * as Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_d436_2 from '@kledg/law/Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_d436_2'
import * as Securite_sociale_l133_10 from '@kledg/law/Securite_sociale_l133_10'
import * as Travail_d4163_2 from '@kledg/law/Travail_d4163_2'
import * as Travail_d5212_2 from '@kledg/law/Travail_d5212_2'
import * as Travail_d5212_8 from '@kledg/law/Travail_d5212_8'
import * as Travail_d6224_1 from '@kledg/law/Travail_d6224_1'
import * as Travail_l3133_1 from '@kledg/law/Travail_l3133_1'
import * as Travail_l5212_1 from '@kledg/law/Travail_l5212_1'
import * as Travail_l5212_2 from '@kledg/law/Travail_l5212_2'
import * as Travail_l6242_1 from '@kledg/law/Travail_l6242_1'
import * as Travail_r4163_8 from '@kledg/law/Travail_r4163_8'
import { cents, date, int, integer, isoDate, money, textInForce, type Versioned } from '@kledg/law/valeurs'
import type { DeadlineRule } from '@/lib/deadlines/types'
import { bpOf, quantity } from '@/lib/law/numbers'
import { textSources, type TextSource } from '@/lib/law/text-source'
import { formatBp, formatLawDay } from '@/lib/utils/law-format'
import type { AnnualPayrollRuleId } from './obligations'

const SAMPLE_DAY = '2026-06-30'
const SAMPLE = date(SAMPLE_DAY)

/** `run` on a day `module` holds a version for; throws otherwise, as a calendar rule cannot be described without it. */
function held<T>(module: Versioned<string>, rule: string, day: string, run: () => T): T {
  if (!textInForce(module, day)) throw new Error(`${rule}: aucune règle de @kledg/law au ${day}`)
  return run()
}


const unique = (sources: readonly TextSource[]) => sources.filter((s, i, all) => all.findIndex((o) => o.url === s.url) === i)

const OETH_THRESHOLD = held(Travail_l5212_1, 'C. trav. art. L5212-1', SAMPLE_DAY, () => int(Travail_l5212_1.seuilEffectif({ dateAppreciationIn: SAMPLE }).seuil))
const OETH_RATE_BP = held(Travail_l5212_2, 'C. trav. art. L5212-2', SAMPLE_DAY, () => bpOf(Travail_l5212_2.taux({ dateAppreciationIn: SAMPLE }).taux))
const OETH_PERIOD = held(Travail_d5212_8, 'C. trav. art. D5212-8', '2027-01-01', () =>
  isoDate(Travail_d5212_8.periodeDeDeclaration({ dateAppreciationIn: date('2027-01-01'), anneeIn: integer(2026) }).periodeDEmploi).slice(0, 7),
)
const PEEC_THRESHOLD = held(Construction_et_de_l_habitation_l313_1, 'CCH art. L313-1', SAMPLE_DAY, () => int(Construction_et_de_l_habitation_l313_1.seuilEffectif({ dateAppreciationIn: SAMPLE }).seuil))
const C2P = held(Travail_r4163_8, 'C. trav. art. R4163-8', SAMPLE_DAY, () => {
  const r = Travail_r4163_8.declaration({ dateAppreciationIn: SAMPLE, anneeIn: integer(2026), contratEnCoursFinAnneeIn: true, finDuContratIn: date('2026-12-31'), dureeAuMoinsUnMoisIn: true, echeanceLe5In: true })
  return { latestPayPeriod: isoDate(r.paieAuPlusTard).slice(0, 7), correctionDeadline: isoDate(r.rectificationJusquAu) }
})
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
/** "d'avril", "de décembre": the month of a DSN period. */
const ofMonth = (period: string) => {
  const m = MONTHS[Number(period.slice(5, 7)) - 1]
  return /^[aeiou]/.test(m) ? `d'${m}` : `de ${m}`
}
const PEEC = held(Construction_et_de_l_habitation_l313_1, 'CCH art. L313-1', SAMPLE_DAY, () => {
  const r = Construction_et_de_l_habitation_l313_1.obligation({
    dateAppreciationIn: SAMPLE,
    effectifIn: quantity(0),
    seuilCinquanteFranchiIn: true,
    assujettiTaxeSurLesSalairesIn: true,
    employeurPublicAdministratifIn: false,
    regimeAgricoleIn: false,
    remunerationsIn: money(100_000_00),
    excedentReporteIn: money(0),
  })
  return { rateBp: bpOf(r.taux), minimum: r.montantMinimum }
})
const PEEC_CONTRIBUTION = held(Construction_et_de_l_habitation_l313_4, 'CCH art. L313-4', SAMPLE_DAY, () => {
  const r = Construction_et_de_l_habitation_l313_4.cotisation({ dateAppreciationIn: SAMPLE, remunerationsIn: money(100_000_00), obligationIn: PEEC.minimum, investiIn: money(0) })
  return { contributionCents: cents(r.cotisation), baseCents: cents(r.baseCotisation), investmentDeadline: isoDate(r.dateLimiteInvestissement), filingDeadline: isoDate(r.dateLimiteBordereau) }
})
/** "31 décembre", "30 avril": the day of a deadline without its year. */
const dayOf = (day: string) => formatLawDay(day).replace(/ \d{4}$/, '')
/** The 2 % of CCH art. L313-4 as @kledg/law computes it on the sample (contribution over base). */
const PEEC_CONTRIBUTION_BP = Math.round((PEEC_CONTRIBUTION.contributionCents * 10_000) / PEEC_CONTRIBUTION.baseCents)
const PEEC_SOURCES = textSources(SAMPLE_DAY, [
  ['CCH, art. L313-1', Construction_et_de_l_habitation_l313_1],
  ['CCH, art. L313-4', Construction_et_de_l_habitation_l313_4],
  ['CCH, art. L313-5', Construction_et_de_l_habitation_l313_5],
])

const rule = (id: AnnualPayrollRuleId, form: string, summary: string, sources: DeadlineRule['sources']) => ({ id, category: 'paie' as const, form, summary, sources })

export const ANNUAL_PAYROLL_RULES = {
  'paie-oeth': rule(
    'paie-oeth',
    'DSN (DOETH)',
    `L'employeur d'au moins ${OETH_THRESHOLD} salariés depuis cinq années civiles consécutives emploie des travailleurs handicapés à hauteur de ${formatBp(OETH_RATE_BP)} de son effectif ; il déclare chaque année l'obligation d'emploi et paie la contribution due pour les bénéficiaires manquants dans la DSN ${ofMonth(OETH_PERIOD)} de l'année suivante. Kledg calcule l'effectif, le nombre de bénéficiaires à employer et la contribution sur la page Paie ; il ne dépose rien.`,
    unique([
      ...textSources(SAMPLE_DAY, [
        ['Code du travail, art. L5212-1', Travail_l5212_1],
        ['Code du travail, art. L5212-2', Travail_l5212_2],
        ['Code du travail, art. D5212-2', Travail_d5212_2],
      ]),
      ...textSources('2027-01-01', [['Code du travail, art. D5212-8', Travail_d5212_8]]),
    ]),
  ),
  'paie-peec-investissement': rule(
    'paie-peec-investissement',
    'PEEC (Action Logement)',
    `L'employeur d'au moins ${PEEC_THRESHOLD} salariés redevable de la taxe sur les salaires investit ${formatBp(PEEC.rateBp)} des rémunérations de l'année dans le logement des salariés, au plus tard le ${dayOf(PEEC_CONTRIBUTION.investmentDeadline)} de l'année suivante. Kledg calcule le montant sur la page Paie ; il ne verse rien.`,
    PEEC_SOURCES,
  ),
  'paie-peec-2485': rule(
    'paie-peec-2485',
    '2485-SD',
    `Faute d'avoir investi à temps la participation à l'effort de construction, l'employeur paie une cotisation de ${formatBp(PEEC_CONTRIBUTION_BP)} des rémunérations, en proportion du montant non investi, et dépose le bordereau 2485-SD au plus tard le ${dayOf(PEEC_CONTRIBUTION.filingDeadline)} de la deuxième année qui suit celle des rémunérations. Kledg calcule la cotisation sur la page Paie ; il ne dépose rien.`,
    PEEC_SOURCES,
  ),
  'paie-csa': rule(
    'paie-csa',
    'DSN (CSA)',
    "L'entreprise d'au moins deux cent cinquante salariés qui compte moins de 5 % d'alternants paie la contribution supplémentaire à l'apprentissage sur les rémunérations de l'année, déclarée dans la DSN d'avril de l'année suivante. Kledg calcule le quota et la contribution sur la page Paie ; il ne dépose rien.",
    textSources(SAMPLE_DAY, [
      ['Code du travail, art. L6242-1', Travail_l6242_1],
      ['Code de la sécurité sociale, art. L133-10', Securite_sociale_l133_10],
    ]),
  ),
  'paie-taxe-etrangers': rule(
    'paie-taxe-etrangers',
    'Taxe travailleurs étrangers',
    "L'employeur qui embauche un travailleur étranger pour la première fois en France ou obtient pour lui une autorisation de travail paie une taxe, déclarée sur l'annexe de la déclaration de TVA de janvier ou du premier trimestre de l'année suivante (régime réel normal), sur la déclaration annuelle (régime simplifié) ou au plus tard le 25 février de l'année suivante. Kledg calcule la taxe des travailleurs saisis sur la page Paie ; il ne dépose ni ne paie rien.",
    textSources(SAMPLE_DAY, [['CESEDA, art. D436-2', Entree_et_du_sejour_des_etrangers_et_du_droit_d_asile_d436_2]]),
  ),
  'paie-c2p': rule(
    'paie-c2p',
    'DSN (C2P)',
    `L'employeur déclare au plus tard dans la DSN ${ofMonth(C2P.latestPayPeriod)}, ou dans celle de la dernière paie d'un contrat d'au moins un mois qui finit dans l'année, les salariés exposés au-delà des seuils aux facteurs de risques professionnels du compte professionnel de prévention (travail de nuit, équipes alternantes, travail répétitif, bruit, températures extrêmes, milieu hyperbare) ; il peut corriger la déclaration jusqu'au ${dayOf(C2P.correctionDeadline)} de l'année suivante (15 avril si sa DSN est due le 15). Kledg compare les expositions saisies aux seuils sur la page Paie ; il ne dépose rien.`,
    textSources(SAMPLE_DAY, [
      ['Code du travail, art. D4163-2', Travail_d4163_2],
      ['Code du travail, art. R4163-8', Travail_r4163_8],
    ]),
  ),
  'paie-contrat-apprentissage': rule(
    'paie-contrat-apprentissage',
    'Contrat d’apprentissage',
    "L'employeur transmet le contrat d'apprentissage, avec la convention de formation, à l'opérateur de compétences (OPCO) au plus tard dans les cinq jours ouvrables qui suivent son début. Kledg date la transmission de chaque contrat saisi sur la page Paie ; il ne transmet rien.",
    textSources(SAMPLE_DAY, [
      ['Code du travail, art. D6224-1', Travail_d6224_1],
      ['Code du travail, art. L3133-1', Travail_l3133_1],
    ]),
  ),
} as const satisfies Record<AnnualPayrollRuleId, DeadlineRule>
