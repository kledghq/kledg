/**
 * Official sources of the impôt sur les sociétés worksheet
 * (docs/impot-societes.md). Every rule of lib/corporate-tax names one of
 * these; the page, the exports and the MCP tool list the ones that apply.
 * An article @kledg/law holds is cited through its module (lawText), read
 * on the closing day by sourcesFor. Pure data, usable on both sides.
 */

import * as F2033_2033_b from '@kledg/law/F2033_2033_b'
import * as F2050_2058_a from '@kledg/law/F2050_2058_a'
import * as Acompte2571_releve from '@kledg/law/Acompte2571_releve'
import * as Solde2572_releve from '@kledg/law/Solde2572_releve'
import { lawText, type Citation, type TextSource } from '@/lib/law/text-source'
import { LEGIFRANCE } from '@/lib/law/unheld-texts'
import * as Cgi_145 from '@kledg/law/Cgi_145'
import * as Cgi_1668 from '@kledg/law/Cgi_1668'
import * as Cgi_1668_d from '@kledg/law/Cgi_1668_d'
import * as Cgi_209 from '@kledg/law/Cgi_209'
import * as Cgi_216 from '@kledg/law/Cgi_216'
import * as Cgi_219 from '@kledg/law/Cgi_219'
import * as Cgi_220_quinquies from '@kledg/law/Cgi_220_quinquies'
import * as Cgi_235_ter_c from '@kledg/law/Cgi_235_ter_c'
import * as Cgi_235_ter_zc from '@kledg/law/Cgi_235_ter_zc'
import * as Cgi_238_bis from '@kledg/law/Cgi_238_bis'
import * as Cgi_39 from '@kledg/law/Cgi_39'
import * as Cgian3_359 from '@kledg/law/Cgian3_359'

/** The forms cited, of the millésime of each (`formulaires` of the form-level modules). */
const form2033B = F2033_2033_b.formulaires[2026]
const form2058A = F2050_2058_a.formulaires[2026]
const form2571 = Acompte2571_releve.formulaires[2026]
const form2572 = Solde2572_releve.formulaires[2026]

export type CorporateTaxSource = TextSource

export const CORPORATE_TAX_SOURCES = {
  cgi39: lawText('CGI, art. 39 (charges déductibles ; 2 : sanctions et pénalités ; 4 : dépenses somptuaires)', Cgi_39),
  cgi145: lawText('CGI, art. 145 (régime des sociétés mères : seuil de détention, titres nominatifs, durée de conservation)', Cgi_145),
  cgi209: lawText('CGI, art. 209, I (report en avant des déficits : limite d’imputation, relevée des abandons de créances reçus en conciliation ou en procédure collective)', Cgi_209),
  cgi213: { label: 'CGI, art. 213 (l’impôt sur les sociétés et les taxes sur les véhicules ne sont pas déductibles)', url: LEGIFRANCE.cgi213 },
  cgi216: lawText('CGI, art. 216, I (quote-part de frais et charges)', Cgi_216),
  cgi219: lawText('CGI, art. 219, I (taux normal, taux réduit des PME et son plafond de bénéfice)', Cgi_219),
  cgi219LongTerm: lawText('CGI, art. 219, I, a à a sexies (plus-values à long terme : taux et quote-part de frais et charges des titres de participation, taux des autres plus-values)', Cgi_219),
  cgi220quinquies: lawText('CGI, art. 220 quinquies (report en arrière du déficit sur le bénéfice de l’exercice précédent, dans une limite)', Cgi_220_quinquies),
  cgi238bis: lawText('CGI, art. 238 bis (réduction d’impôt mécénat : taux et plafond des dons)', Cgi_238_bis),
  cgi235terZC: lawText('CGI, art. 235 ter ZC (contribution sociale sur l’impôt sur les sociétés)', Cgi_235_ter_zc),
  cgi235terC: lawText('CGI, art. 235 ter C (taxe sur les actifs non professionnels des sociétés holding ; non déductible)', Cgi_235_ter_c),
  cgi1668: lawText('CGI, art. 1668 (acomptes et solde)', Cgi_1668),
  cgi1668D: lawText('CGI, art. 1668 D (versements anticipés de la contribution sociale)', Cgi_1668_d),
  cgiAnn3Art359: lawText('CGI, annexe III, art. 359 (chaque acompte : le quart de l’impôt du bénéfice de référence rapporté à douze mois)', Cgian3_359),
  bofipLiqRate: { label: 'BOI-IS-LIQ-20-10 (taux réduit des PME)', url: 'https://bofip.impots.gouv.fr/bofip/2062-PGP.html/identifiant=BOI-IS-LIQ-20-10-20230621' },
  bofipDeficits: { label: 'BOI-IS-DEF-10-30 (imputation des déficits)', url: 'https://bofip.impots.gouv.fr/bofip/2103-PGP.html/identifiant=BOI-IS-DEF-10-30-20130410' },
  bofipParent: { label: 'BOI-IS-BASE-10-10 (régime des sociétés mères et filiales)', url: 'https://bofip.impots.gouv.fr/bofip/4516-PGP.html/identifiant=BOI-IS-BASE-10-10-20200415' },
  bofipAcomptes: { label: 'BOI-IS-DECLA-20-10 (acomptes et solde, § 60 à 130 et 360 à 370)', url: 'https://bofip.impots.gouv.fr/bofip/3558-PGP.html' },
  bofipNewCompanies: { label: 'BOI-IS-DECLA-20-30 (cas particuliers de paiement : sociétés nouvelles)', url: 'https://bofip.impots.gouv.fr/bofip/3564-PGP.html/identifiant=BOI-IS-DECLA-20-30-20200610' },
  bofipSocial: { label: 'BOI-IS-AUT-10-30 (contribution sociale, paiement)', url: 'https://bofip.impots.gouv.fr/bofip/3493-PGP.html/identifiant=BOI-IS-AUT-10-30-20130318' },
  form2033: { label: 'Liasse 2033-SD 2026, tableau 2033-B-SD (résultat fiscal)', url: form2033B.url },
  notice2033: { label: 'Notice n° 2033-NOT-SD 2026 (arrondis : chaque ligne à l’euro le plus proche)', url: form2033B.noticeUrl },
  notice2032: { label: 'Notice n° 2032-NOT-SD 2026 (tableau 2058-A-SD : sous-totaux XE, XW et K7, ligne XA nette de la quote-part 2A, arrondis)', url: form2058A.noticeUrl },
  form2050: { label: 'Liasse 2050 2026, tableau 2058-A-SD (détermination du résultat fiscal)', url: form2058A.url },
  form2065: { label: 'Formulaire 2065-SD (déclaration de résultat)', url: 'https://www.impots.gouv.fr/formulaire/2065-sd/impot-sur-les-societes' },
  form2571: { label: `Formulaire ${form2571.form} ${form2571.millesime} (relevé d’acompte, cerfa n° ${form2571.cerfa})`, url: form2571.url },
  notice2571: { label: `Notice 2571-NOT-SD ${form2571.millesime} (n° ${form2571.notice})`, url: form2571.noticeUrl },
  form2572: { label: `Formulaire ${form2572.form} ${form2572.millesime} (relevé de solde, cerfa n° ${form2572.cerfa})`, url: form2572.url },
  notice2572: { label: `Notice 2572-NOT-SD ${form2572.millesime} (n° ${form2572.notice})`, url: form2572.noticeUrl },
} as const satisfies Record<string, Citation>

export type CorporateTaxSourceKey = keyof typeof CORPORATE_TAX_SOURCES
