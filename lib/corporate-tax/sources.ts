/**
 * Official sources of the impôt sur les sociétés worksheet
 * (docs/impot-societes.md). Every rule of lib/corporate-tax names one of
 * these; the page, the exports and the MCP tool list the ones that apply.
 * Pure data, usable on both sides.
 */

export interface CorporateTaxSource {
  label: string
  url: string
}

export const CORPORATE_TAX_SOURCES = {
  cgi39: { label: 'CGI, art. 39 (charges déductibles ; 2 : sanctions et pénalités ; 4 : dépenses somptuaires)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542680' },
  cgi145: { label: 'CGI, art. 145 (régime des sociétés mères : seuil de détention, titres nominatifs, durée de conservation)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000051203497' },
  cgi209: { label: 'CGI, art. 209, I (report en avant des déficits : limite d’imputation, relevée des abandons de créances reçus en conciliation ou en procédure collective)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048847486' },
  cgi213: { label: 'CGI, art. 213 (l’impôt sur les sociétés et les taxes sur les véhicules ne sont pas déductibles)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054373444' },
  cgi216: { label: 'CGI, art. 216, I (quote-part de frais et charges)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000048831340' },
  cgi219: { label: 'CGI, art. 219, I (taux normal, taux réduit des PME et son plafond de bénéfice)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542939' },
  cgi219LongTerm: {
    label: 'CGI, art. 219, I, a à a sexies (plus-values à long terme : taux et quote-part de frais et charges des titres de participation, taux des autres plus-values)',
    url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542939',
  },
  cgi220quinquies: { label: 'CGI, art. 220 quinquies (report en arrière du déficit sur le bénéfice de l’exercice précédent, dans une limite)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053560738' },
  cgi238bis: { label: 'CGI, art. 238 bis (réduction d’impôt mécénat : taux et plafond des dons)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054402913' },
  cgi235terZC: { label: 'CGI, art. 235 ter ZC (contribution sociale sur l’impôt sur les sociétés)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031011715' },
  cgi235terC: {
    label: 'CGI, art. 235 ter C (taxe sur les actifs non professionnels des sociétés holding ; non déductible)',
    url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000053542687',
  },
  cgi1668: { label: 'CGI, art. 1668 (acomptes et solde)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000033836779' },
  cgi1668D: { label: 'CGI, art. 1668 D (versements anticipés de la contribution sociale)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000022178453' },
  cgiAnn3Art359: { label: 'CGI, annexe III, art. 359 (chaque acompte : le quart de l’impôt du bénéfice de référence rapporté à douze mois)', url: 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000006299811' },
  bofipLiqRate: { label: 'BOI-IS-LIQ-20-10 (taux réduit des PME)', url: 'https://bofip.impots.gouv.fr/bofip/2062-PGP.html/identifiant=BOI-IS-LIQ-20-10-20230621' },
  bofipDeficits: { label: 'BOI-IS-DEF-10-30 (imputation des déficits)', url: 'https://bofip.impots.gouv.fr/bofip/2103-PGP.html/identifiant=BOI-IS-DEF-10-30-20130410' },
  bofipParent: { label: 'BOI-IS-BASE-10-10 (régime des sociétés mères et filiales)', url: 'https://bofip.impots.gouv.fr/bofip/4516-PGP.html/identifiant=BOI-IS-BASE-10-10-20200415' },
  bofipAcomptes: { label: 'BOI-IS-DECLA-20-10 (acomptes et solde, § 60 à 130 et 360 à 370)', url: 'https://bofip.impots.gouv.fr/bofip/3558-PGP.html' },
  bofipNewCompanies: { label: 'BOI-IS-DECLA-20-30 (cas particuliers de paiement : sociétés nouvelles)', url: 'https://bofip.impots.gouv.fr/bofip/3564-PGP.html/identifiant=BOI-IS-DECLA-20-30-20200610' },
  bofipSocial: { label: 'BOI-IS-AUT-10-30 (contribution sociale, paiement)', url: 'https://bofip.impots.gouv.fr/bofip/3493-PGP.html/identifiant=BOI-IS-AUT-10-30-20130318' },
  form2033: { label: 'Liasse 2033-SD 2026, tableau 2033-B-SD (résultat fiscal)', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2033-sd/2026/2033-sd_5394.pdf' },
  notice2033: { label: 'Notice n° 2033-NOT-SD 2026 (arrondis : chaque ligne à l’euro le plus proche)', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2033-sd/2026/2033-sd_5395.pdf' },
  notice2032: { label: 'Notice n° 2032-NOT-SD 2026 (tableau 2058-A-SD : sous-totaux XE, XW et K7, ligne XA nette de la quote-part 2A, arrondis)', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2032-not-sd/2026/2032-not-sd_5323.pdf' },
  form2050: { label: 'Liasse 2050 2026, tableau 2058-A-SD (détermination du résultat fiscal)', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2050-liasse/2026/2050-liasse_5320.pdf' },
  form2065: { label: 'Formulaire 2065-SD (déclaration de résultat)', url: 'https://www.impots.gouv.fr/formulaire/2065-sd/impot-sur-les-societes' },
  form2571: { label: 'Formulaire 2571-SD 2026 (relevé d’acompte, cerfa n° 12403*24)', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2571-sd/2026/2571-sd_5288.pdf' },
  notice2571: { label: 'Notice 2571-NOT-SD 2026 (n° 51016#24)', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2571-sd/2026/2571-sd_5289.pdf' },
  form2572: { label: 'Formulaire 2572-SD 2026 (relevé de solde, cerfa n° 12404*23)', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2572-sd/2026/2572-sd_5285.pdf' },
  notice2572: { label: 'Notice 2572-NOT-SD 2026 (n° 51017#23)', url: 'https://www.impots.gouv.fr/sites/default/files/formulaires/2572-sd/2026/2572-sd_5286.pdf' },
} as const satisfies Record<string, CorporateTaxSource>

export type CorporateTaxSourceKey = keyof typeof CORPORATE_TAX_SOURCES
