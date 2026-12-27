/**
 * Official sources of the coefficient de déduction (docs/organisme-de-formation.md).
 * Every rule of lib/vat-deduction names one of these; the page and the MCP
 * tool list them, the articles @kledg/law holds through their module, in the
 * version in force on the last day of the year (lawText). The rest verified
 * on 5 October 2026 against BOFiP and the 2026 VAT return notices. Pure data, usable on both sides.
 */

import * as Ca3_cadre_a from '@kledg/law/Ca3_cadre_a'
import * as Ca12_cadre_i from '@kledg/law/Ca12_cadre_i'
import * as Cgi_261 from '@kledg/law/Cgi_261'
import * as Cgi_293_e from '@kledg/law/Cgi_293_e'
import * as Cgian2_205 from '@kledg/law/Cgian2_205'
import * as Cgian2_206 from '@kledg/law/Cgian2_206'
import * as Cgian2_207 from '@kledg/law/Cgian2_207'
import * as Cibs_l223_25 from '@kledg/law/Cibs_l223_25'
import { lawText, type Citation, type TextSource } from '@/lib/law/text-source'

/** The forms cited, of the millésime of each (`formulaires` of the form-level modules). */
const ca3Formulaire = Ca3_cadre_a.formulaires[2026]
const ca12Formulaire = Ca12_cadre_i.formulaires[2026]

export type VatDeductionSource = TextSource

const BOFIP = 'https://bofip.impots.gouv.fr/bofip/'

export const VAT_DEDUCTION_SOURCES = {
  ann2art205: lawText('CGI, annexe II, art. 205 (TVA déductible à proportion du coefficient de déduction)', Cgian2_205),
  ann2art206: lawText('CGI, annexe II, art. 206 (coefficients d’assujettissement, de taxation et d’admission ; arrondis par excès à la deuxième décimale ; arrêtés avant le 25 avril de l’année suivante)', Cgian2_206),
  ann2art207: lawText('CGI, annexe II, art. 207 (régularisations, immobilisations)', Cgian2_207),
  cibsL223_25: lawText('CIBS, art. L223-24 à L223-26 et L231-31 (biens d’investissement à compter de 2027 : période de déduction de cinq ou vingt années, 20 % ou 5 % par an, écart de 10 %)', Cibs_l223_25),
  ann2art209: { label: 'CGI, annexe II, art. 209 et BOI-TVA-DED-20-20 (secteurs distincts d’activité)', url: `${BOFIP}1404-PGP.html` },
  cgi261: lawText('CGI, art. 261, 4, 4° a (formation professionnelle continue exonérée, attestation)', Cgi_261),
  cgi293E: lawText('CGI, art. 293 E (franchise en base : pas de déduction ; CIBS, art. L233-21 à partir de 2027)', Cgi_293_e),
  bofipDed10: { label: 'BOI-TVA-DED-20-10 (coefficient de déduction)', url: `${BOFIP}1637-PGP.html` },
  bofipTaxation: { label: 'BOI-TVA-DED-20-10-20 (coefficient de taxation : numérateur, dénominateur, exclusions)', url: `${BOFIP}1665-PGP.html` },
  bofipRounding: { label: 'BOI-TVA-DED-20-10-40 (arrondi par excès, coefficient provisoire de l’année précédente, régularisation avant le 25 avril)', url: `${BOFIP}1674-PGP.html` },
  bofipRegularisation: { label: 'BOI-TVA-DED-60-10 (régularisation sur la déclaration déposée au plus tard le 25 avril)', url: `${BOFIP}1678-PGP.html` },
  bofipTraining: { label: 'BOI-TVA-CHAMP-30-10-20-50 (formation professionnelle continue : exonération sans option)', url: `${BOFIP}943-PGP.html` },
  ca3Notice: { label: 'Notice 3310-NOT-CA3-SD 2026 (lignes 15, 21 et 22A)', url: ca3Formulaire.noticeUrl },
  ca12Notice: { label: 'Notice 3517-S-NOT-SD 2026 (lignes 18, 25 et 25A)', url: ca12Formulaire.noticeUrl },
} as const satisfies Record<string, Citation>
