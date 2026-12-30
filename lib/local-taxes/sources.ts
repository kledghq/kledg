/**
 * Official sources of the local taxes page (docs/impots-locaux.md). Every
 * rule of lib/local-taxes names one of these; the page, the exports and the
 * MCP tool list them. Verified on 5 October 2026 against Legifrance, BOFiP
 * and impots.gouv.fr. An article @kledg/law holds is cited through its
 * module, in the version in force on the last day of the year shown
 * (lawText). Pure data, usable on both sides.
 */

import * as Cvae1330_declaration from '@kledg/law/Cvae1330_declaration'
import * as Cvae1329ac_releve from '@kledg/law/Cvae1329ac_releve'
import * as Cvae1329def_declaration from '@kledg/law/Cvae1329def_declaration'
import * as Cgi_1447 from '@kledg/law/Cgi_1447'
import * as Cgi_1467 from '@kledg/law/Cgi_1467'
import * as Cgi_1477 from '@kledg/law/Cgi_1477'
import * as Cgi_1478 from '@kledg/law/Cgi_1478'
import * as Cgi_1586_octies from '@kledg/law/Cgi_1586_octies'
import * as Cgi_1586_quater from '@kledg/law/Cgi_1586_quater'
import * as Cgi_1586_quinquies from '@kledg/law/Cgi_1586_quinquies'
import * as Cgi_1586_septies from '@kledg/law/Cgi_1586_septies'
import * as Cgi_1586_sexies from '@kledg/law/Cgi_1586_sexies'
import * as Cgi_1600 from '@kledg/law/Cgi_1600'
import * as Cgi_1647_b_sexies from '@kledg/law/Cgi_1647_b_sexies'
import * as Cgi_1647_d from '@kledg/law/Cgi_1647_d'
import * as Cgi_1679_quinquies from '@kledg/law/Cgi_1679_quinquies'
import * as Cgi_1679_septies from '@kledg/law/Cgi_1679_septies'
import { lawText, nearestTextSource, type Citation, type TextSource } from '@/lib/law/text-source'
import { LEGIFRANCE } from '@/lib/law/unheld-texts'

/** The forms cited, of the millésime of each (`formulaires` of the form-level modules). */
const form1330 = Cvae1330_declaration.formulaires[2026]
const form1329AC = Cvae1329ac_releve.formulaires[2026]
const form1329DEF = Cvae1329def_declaration.formulaires[2025]

export type LocalTaxSource = TextSource
const BOFIP = 'https://bofip.impots.gouv.fr/bofip/'

export const LOCAL_TAX_SOURCES = {
  cgi1447: lawText('CGI, art. 1447 (CFE due chaque année par les personnes qui exercent une activité professionnelle non salariée)', Cgi_1447),
  cgi1467: lawText('CGI, art. 1467 (base de la CFE\u00a0: valeur locative des biens passibles de taxe foncière utilisés pour l’activité)', Cgi_1467),
  cgi1477: lawText('CGI, art. 1477 (déclarations 1447-C-SD et 1447-M-SD)', Cgi_1477),
  cgi1478: lawText('CGI, art. 1478, II (pas de CFE l’année de création, base réduite de moitié l’année suivante)', Cgi_1478),
  cgi1647D: lawText('CGI, art. 1647 D, I, 1 (cotisation minimum ; barème de la base minimum par tranche de chiffre d’affaires ; exonération jusqu’à 5 000 € de chiffre d’affaires ramené à douze mois)', Cgi_1647_d),
  cgi1647Bsexies: lawText('CGI, art. 1647 B sexies (plafonnement de la CET en fonction de la valeur ajoutée)', Cgi_1647_b_sexies),
  cgi1679quinquies: lawText('CGI, art. 1679 quinquies (acompte de CFE exigible le 31 mai, à payer le 15 juin au plus tard ; solde exigible à partir du 1er décembre)', Cgi_1679_quinquies),
  cgi1586ter: { label: 'CGI, art. 1586 ter à 1586 nonies (CVAE)', url: LEGIFRANCE.cgiCvaeSection },
  cgi1586quater: lawText('CGI, art. 1586 quater (taux progressif, dégrèvement sous 2 000 000 €)', Cgi_1586_quater),
  cgi1586sexies: lawText('CGI, art. 1586 sexies, I, 7 (valeur ajoutée plafonnée à 80 % ou 85 % du chiffre d’affaires)', Cgi_1586_sexies),
  cgi1586quinquies: lawText('CGI, art. 1586 quinquies (période de référence ; chiffre d’affaires corrigé pour correspondre à une année pleine)', Cgi_1586_quinquies),
  cgi1586septies: lawText('CGI, art. 1586 septies (pas de CVAE quand son montant annuel n’excède pas 63 €)', Cgi_1586_septies),
  cgi1586septies2023: nearestTextSource('CGI, art. 1586 septies, version de 2023 (cotisation minimum de CVAE jusqu’en 2023 : 250 € jusqu’en 2020, 125 € en 2021 et 2022, 63 € en 2023)', Cgi_1586_septies, '2023-12-31'),
  cgi1586octies: lawText('CGI, art. 1586 octies (déclaration de la valeur ajoutée au-delà de 152 500 €)', Cgi_1586_octies),
  cgi1679septies: lawText('CGI, art. 1679 septies (acomptes 1329-AC et solde 1329-DEF de la CVAE)', Cgi_1679_septies),
  cgi1600: lawText('CGI, art. 1600, III (taxe additionnelle à la CVAE pour frais de chambres de commerce et d’industrie, 9,23 % en 2026 et 2027)', Cgi_1600),
  lf2025: { label: 'Loi n° 2025-127 du 14 février 2025 de finances pour 2025, art. 62 (taux de 2026 et 2027 à 0,28 %, contribution complémentaire de 2025, suppression en 2030)', url: LEGIFRANCE.lf2025Art62 },
  bofipCvaeRates: { label: 'BOI-CVAE-LIQ-10 (taux par année, arrondi au centième, dégrèvement)', url: `${BOFIP}839-PGP.html/identifiant=BOI-CVAE-LIQ-10-20251119` },
  bofipCvaeDecla: { label: 'BOI-CVAE-DECLA-10 (déclaration 1330-CVAE)', url: `${BOFIP}1091-PGP.html/identifiant=BOI-CVAE-DECLA-10-20240424` },
  bofipAdditionalTax: { label: 'BOI-IF-AUT-10, § 380 (taux de la taxe additionnelle à la CVAE par année)', url: `${BOFIP}1900-PGP.html/identifiant=BOI-IF-AUT-10-20260715` },
  bofipCfePayment: { label: 'BOI-IF-CFE-40-10, § 110 (date limite de paiement du solde de CFE fixée au 15 décembre)', url: `${BOFIP}291-PGP.html/identifiant=BOI-IF-CFE-40-10-20240925` },
  bofipCfeDecla: { label: 'BOI-IF-CFE-30 (obligations déclaratives de la CFE)', url: `${BOFIP}3957-PGP.html/identifiant=BOI-IF-CFE-30-20211201` },
  bofipCfeMinimum: { label: 'BOI-IF-CFE-20-20-40-10 (cotisation minimum)', url: `${BOFIP}9617-PGP.html/identifiant=BOI-IF-CFE-20-20-40-10-20230628` },
  bofipPlafonnement: { label: 'BOI-IF-CFE-40-30-20-30 (plafonnement en fonction de la valeur ajoutée, taux par année)', url: `${BOFIP}2594-PGP.html/identifiant=BOI-IF-CFE-40-30-20-30-20260429` },
  form1447C: { label: 'Formulaire 1447-C-SD (déclaration initiale de CFE)', url: 'https://www.impots.gouv.fr/formulaire/1447-c-sd/declaration-initiale-de-cotisation-fonciere-des-entreprises' },
  form1330: { label: `Formulaire ${form1330.form} ${form1330.millesime} et sa notice`, url: form1330.noticeUrl },
  form1329AC: { label: 'Formulaire 1329-AC-SD 2026 (relevé d’acompte de CVAE, taxe additionnelle, dispense de paiement jusqu’à 750 €)', url: form1329AC.noticeUrl },
  form1329DEF: { label: 'Formulaire 1329-DEF de la CVAE 2025 (liquidation, taxe additionnelle, contribution complémentaire)', url: form1329DEF.url },
  cetPage: { label: 'impots.gouv.fr\u00a0: CET, CFE et CVAE', url: 'https://www.impots.gouv.fr/professionnel/cet-cfe-et-cvae' },
} as const satisfies Record<string, Citation>

export type LocalTaxSourceKey = keyof typeof LOCAL_TAX_SOURCES
