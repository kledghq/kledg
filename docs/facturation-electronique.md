# Facturation électronique (réforme de 2026)

Cette page décrit le fonctionnement technique : code, API, règles de calcul,
droits et limites d'implémentation. Le guide d'utilisation est sur le site.

Kledg prépare ce que la réforme de la facturation électronique demande à
une société assujettie établie en France (une SASU à l'IS par exemple) :
la facture électronique de chaque vente (Factur-X, CII, UBL), la lecture
des factures reçues, les statuts du cycle de vie, les données
d'e-reporting et le calendrier des obligations. **Kledg n'est pas une
plateforme agréée et ne transmet rien** : ni facture, ni statut, ni donnée
d'e-reporting n'est envoyé à une plateforme ou à l'administration. La
société choisit une plateforme agréée (liste de la DGFiP sur
impots.gouv.fr), y dépose les fichiers que Kledg produit, et reporte dans
Kledg les statuts que la plateforme lui donne. Ce choix, et le contrat avec
la plateforme, sont ceux de l'utilisateur.

Page : États, Facturation électronique (`/<société>/facturation-electronique`).
Code : `lib/e-invoicing`. Les échéances sont celles du calendrier
([échéances](echeances.md)), catégorie « Facturation électronique ».

Textes : CGI art. 289 bis, 290, 290 A et 290 B ; CGI ann. II art.
242 nonies A (mentions), 242 nonies E, J, M, O et P (décret n° 2022-1299
modifié) ; décret n° 2022-1299 art. 3 (dates) ; loi n° 2022-1157 art. 26
(catégories d'entreprises) ; arrêté du 7 octobre 2022 modifié (formats,
statuts).

## Données

| Table ou colonne | Contenu |
| --- | --- |
| `companies.eInvoicingSettings` (JSON) | Effectif moyen (`headcount`), catégorie choisie (`category` : micro, pme, eti, ge, ou rien pour la calculer), membre d'un assujetti unique (`singleTaxableMember`), nom de la plateforme agréée choisie (`platformName`) |
| `invoices.deliveryAddress` (JSON) | Adresse de livraison d'une vente quand elle diffère de l'adresse du client (rue, complément, code postal, ville, pays ; contrainte : objet, vente seulement) |
| `e_invoice_status_events` | Un statut du cycle de vie d'une facture : statut, date, source (`user` saisi, `platform` reçu par le connecteur), motif, montant (« encaissée »), référence de plateforme (unique par société) |

RLS par société comme les autres tables ; un statut est lié à une facture
de la même société (clé étrangère composite). Contraintes : statut et
source dans leur liste, montant positif.

## Règles

Les valeurs légales viennent de `@kledg/law` par import nommé : mentions
d'exonération (`vatExemption`), pénalités de retard et indemnité de
recouvrement (`latePaymentMentions`), lieu des prestations
(`servicePlace`), franchise (`franchiseOperationExemption`), comptes de
TVA (`vatAccountsFor`), et, appelées dans `lib/e-invoicing/law-missing.ts`
(0.24.0) : la catégorie (`eInvoicingCategory`) et son exercice de
référence (`eInvoicingReferenceFiscalYear`), les dates de réception,
d'émission et d'e-reporting (`eInvoicingCalendar`), les mentions de la
réforme (`reformMentions`), la catégorie de l'opération et les données de
la facture (`eInvoiceOperationCategory`, `eInvoiceData`), les formats
(`eInvoiceFormats`), les statuts obligatoires (`eInvoiceStatuses`), les
catégories et données des transactions (`eReportingTransactionData`), la
périodicité des transmissions (`eReportingSchedule`) et leurs délais
(`eReportingDueDates`). Ce qu'aucun texte ne donne reste dans ce fichier,
avec sa provenance : les termes métier EN 16931, les codes du cadre de
facturation, les codes des statuts et des catégories de transaction
viennent des spécifications externes de la DGFiP (liste en bas de page).

### Catégorie et calendrier

| Catégorie | Seuils (décret n° 2008-1354 art. 3, `eInvoicingCategory`) | Émission et e-reporting |
| --- | --- | --- |
| Microentreprise | Moins de 10 personnes, chiffre d'affaires ou total de bilan de 2 M€ au plus | 1er septembre 2027 |
| PME | Moins de 250 personnes, chiffre d'affaires de 50 M€ au plus ou total de bilan de 43 M€ au plus | 1er septembre 2027 |
| ETI | Ni PME ni GE | 1er septembre 2026 |
| Grande entreprise | 5 000 personnes ou plus, ou chiffre d'affaires de plus de 1 500 M€ et total de bilan de plus de 2 000 M€ | 1er septembre 2026 |

La **réception** s'applique à toutes le 1er septembre 2026 (loi
n° 2022-1157 art. 26, III, A). Un membre d'un assujetti unique suit la
date la plus proche. La catégorie se lit sur l'**exercice de référence**
(`eInvoicingReferenceFiscalYear`) : parmi les exercices terminés, le
dernier clos avant le 1er janvier 2025, sinon le premier clos à partir de
cette date. Son chiffre d'affaires (comptes 70, ramené à douze mois) et
son total de bilan viennent des comptes ; l'effectif est saisi. Sans
effectif, Kledg compte la société comme une grande entreprise (dates les
plus proches, avec un avertissement) : c'est une lecture prudente de
Kledg, pas du texte ; sans exercice de référence, PME. La catégorie
saisie remplace la catégorie calculée (une société d'un groupe se classe
sur les chiffres du groupe, que Kledg ne connaît pas).

Le calendrier des échéances ajoute la réception, l'émission et, à partir
de la date d'e-reporting, chaque période de transmission des données de
transaction (si la société a des ventes à des particuliers ou à
l'étranger) et de paiement (si elle a des prestations de services, sans
option pour les débits ni franchise).

### Émission

`GET /api/invoices/[id]/e-invoice?format=factur-x|cii|ubl` (droit
`reports:export`, limite `export`) et outil `export_report`
(`e_invoice`). Code : `build-document.ts` (facture Kledg vers le modèle
sémantique EN 16931), `cii.ts` (CII D16B), `ubl.ts` (UBL 2.1 Invoice ou
CreditNote), `facturx-pdf.ts` (PDF/A-3b avec le XML CII joint),
`validate.ts`, `export-e-invoice.service.ts`.

- **Profil** : EN 16931 (`urn:cen.eu:en16931:2017`), Factur-X 1.0 profil
  EN 16931 : XML `factur-x.xml` joint avec la relation `Data`, schéma
  d'extension XMP `fx`, polices incorporées (Liberation Sans), PDF 1.7.
- **Mentions de la réforme** : SIREN du vendeur et du client (BT-30,
  BT-47, schéma 0002, adresse électronique schéma 0225), adresse de
  livraison si elle diffère (BG-15, saisie sur la facture), nature de
  l'opération par le cadre de facturation (BT-23 : B1 biens, S1
  prestations, M1 mixte, B4, S4, M4 pour un acompte), option pour les
  débits (note TXD dans les mots de l'article, donnés par `reformMentions`
  à la date de la facture, et code de date d'exigibilité ; avant la
  première version de l'article connue de `@kledg/law`, le 1er janvier
  2025, pas de libellé et le contrôle `FR-DEBITS` le signale).
- **Mentions habituelles** : pénalités de retard, indemnité forfaitaire,
  escompte (notes PMT, PMD, AAB), mention d'exonération, de franchise,
  d'autoliquidation (AE), de livraison intracommunautaire (K),
  d'exportation (G), de prestation hors de France (O), identité du
  vendeur (forme juridique, capital, SIREN, RCS et ville du greffe, en
  BT-33, depuis [mentions légales](mentions-legales.md) ; avertissement
  `FR-MENTIONS-SOCIETE` quand l'une manque).
- **Catégorie de TVA d'une ligne** : taux positif S ; exonération E avec
  sa mention ; franchise E ; prestation à un assujetti étranger AE ; bien
  à un client de l'Union avec un numéro de TVA K ; bien hors de l'Union G ;
  prestation hors de France O ; à défaut E sans motif (bloquant).
- Les montants de TVA sont ceux du détail par taux enregistré, jamais
  recalculés.

**Contrôles** (`validate.ts`) : les règles EN 16931 qui se vérifient sans
le schematron officiel (BR-01 à BR-27, BR-CO-04 à BR-CO-26, règles des
catégories BR-S, BR-E, BR-AE, BR-IC, BR-G, BR-O), et les règles françaises
de Kledg : `FR-SIREN-VENDEUR`, `FR-SIREN-CLIENT` (client français assujetti
sans SIREN), `FR-CADRE`, `FR-DEBITS`, `FR-AVOIR`. Une erreur bloque l'export
(400, règles citées dans `issues`) ; un avertissement ne bloque pas.
Une facture d'achat est refusée. Les fichiers produits se relisent par
l'import (test de bout en bout).

### Réception

Import d'un fichier Factur-X, CII ou UBL reçu ([factures et
tiers](factures-et-tiers.md#import-dune-facture-électronique)), inchangé.
La réception depuis une plateforme passe par le connecteur
(`syncPlatform`), qui n'a qu'une implémentation de test.

### Cycle de vie

`GET`, `POST /api/invoices/[id]/e-invoice/statuses` (droits
`entries:read`, `entries:update`), `DELETE
.../statuses/[eventId]` (`entries:update`), outils `get_e_invoice` et
`record_e_invoice_status`. Code : `lifecycle.ts`, `lifecycle.service.ts`.

Statuts (provisoires, codes 200 à 213) : déposée, émise, reçue, mise à
disposition, prise en charge, approuvée, approuvée partiellement, en
litige, suspendue, complétée, refusée, paiement transmis, encaissée,
rejetée. Obligatoires : déposée, rejetée, refusée, encaissée. Un refus, un
rejet, un litige ou une suspension demande un motif ; « encaissée » demande
un montant et n'existe que pour une vente ; pas de date future ; un statut
reçu de la plateforme ne se supprime pas.

**Encaissée déduite des comptes** : pour une vente de prestations sans
option pour les débits (CGI art. 290 A), chaque règlement rapproché donne
un statut « encaissée » à sa date, pour la part TTC des prestations
(répartie par taux au prorata, `allocateCents`), sauf si un statut
« encaissée » est déjà saisi ce jour-là.

### E-reporting

`GET /api/companies/[id]/e-invoicing/e-reporting?from&to` (`reports:read`,
un an au plus), `GET .../e-reporting/export?from&to&format=json|csv`
(`reports:export`, limite `export`), outils `get_e_invoicing` (avec `from`
et `to`) et `export_report` (`e_reporting`). Code : `e-reporting.ts`,
`e-reporting.service.ts`.

- **Opérations visées** : ventes à un client sans SIREN ni numéro de TVA
  français (particulier, en France ou ailleurs) et ventes à un client
  étranger assujetti ; les ventes à un assujetti français passent par la
  facture électronique ; une vente à un particulier entièrement exonérée
  n'est pas transmise.
- **Données de transaction** : par jour, catégorie de 242 nonies M, I, 4°
  (`eReportingTransactionData` ; codes TLB1 biens, TPS1 prestations, TNT1
  non située en France, provisoires) et taux, base, TVA et nombre
  d'opérations, un avoir en négatif ; facture par facture pour
  l'international.
- **Données de paiement** : les encaissements des prestations, par jour et
  par taux (déduits comme plus haut).
- **Option pour les débits** : l'export la mentionne (`debitsOption`,
  242 nonies M, I) et donne le libellé de chaque catégorie.
- **Avant les textes** : une période finissant avant le 29 juillet 2026
  est refusée (400), 242 nonies M à P n'existant pas.
- **Périodes** (`eReportingSchedule`, CGI ann. II art. 242 nonies O et P ;
  délais provisoires) : réel
  normal mensuel, décades (transaction) et mois (paiement), transmis
  10 jours après la période ; réel normal trimestriel, mois et mois ; réel
  simplifié, mois et mois, 30 jours après ; franchise, bimestres, 30 jours
  après. La fréquence CA3 « automatique » est traitée comme mensuelle.
- **Format** : JSON `kledg-e-reporting/1` aux blocs du flux 10 des
  spécifications externes de la DGFiP (10.1 transactions, 10.2 paiements,
  10.3 transactions agrégées, 10.4 paiements agrégés), ou CSV (séparateur
  point-virgule, décimales à virgule, BOM). **Hypothèse** : la plateforme
  agréée reçoit ces données dans son propre format d'import ; le fichier de
  Kledg en donne les valeurs, que la plateforme convertit ou que
  l'utilisateur saisit. Ce n'est pas le flux XML de la DGFiP.

### Préparation

`GET`, `PUT /api/companies/[id]/e-invoicing` (droits `reports:read`,
`settings:update`), outils `get_e_invoicing` et
`save_e_invoicing_settings`. Code : `readiness.ts`,
`load-e-invoicing.service.ts`. La page montre la catégorie et sa source,
les quatre obligations (réception, émission, transactions, paiements) avec
leur date et si elles s'appliquent, et les contrôles : SIREN, numéro de
TVA, adresse, clients français sans SIREN, lignes à 0 % sans motif,
catégorie, effectif, plateforme choisie.

### Connecteur de plateforme

`lib/e-invoicing/platform/connector.ts` définit l'interface
`PlatformConnector` (déposer une facture, envoyer un statut, déposer des
données d'e-reporting, lister les factures reçues et les statuts).
`platformConnector()` renvoie `null` : **aucune plateforme réelle n'est
branchée**, et aucune route ne dépose. `test-double.ts` est une plateforme
en mémoire, pour les tests seulement. `sync.service.ts` (`depositSale`,
`syncPlatform`) enregistre les dépôts et les statuts reçus (une fois
chacun, par référence de plateforme) et importe les factures reçues ; il ne
touche pas `invoices.externalId` (identifiant Qonto). Brancher une
plateforme demande un contrat avec elle, ses accès, et une
implémentation de l'interface.

## Droits

| Action | Droit |
| --- | --- |
| Voir la page, les données d'e-reporting | `reports:read` |
| Télécharger une facture électronique ou l'e-reporting | `reports:export` |
| Saisir les réglages | `settings:update` |
| Voir les statuts d'une facture | `entries:read` |
| Saisir ou supprimer un statut | `entries:update` |

## Valeurs hors des textes et provisoires

Hors des textes (CGI ann. IV art. 41 septies C, H et J renvoient à la
norme EN 16931 et aux spécifications externes de la DGFiP), gardées dans
`lib/e-invoicing/law-missing.ts` :

| Valeur | Provenance |
| --- | --- |
| Termes métier des mentions de la réforme (BT-47, BG-15, BT-23, BT-8) | Norme EN 16931 ; spécifications externes |
| Codes du cadre de facturation (B1, S1, M1, B4, S4, M4) | Spécifications externes |
| Identifiant de spécification `urn:cen.eu:en16931:2017` | Norme EN 16931 |
| Statuts facultatifs et codes 200 à 213 | Spécifications externes |
| Codes des catégories de transaction (TLB1, TPS1, TNT1, TMA1) | Spécifications externes |

Provisoires (LAW-MISSING) :

| Valeur | Texte |
| --- | --- |
| Libellé du taux des pénalités de retard | C. com. L441-10, II |
| Libellé de l'escompte | C. com. L441-9, I |
| Mentions de livraison intracommunautaire, d'exportation, de prestation hors de France | CGI ann. II art. 242 nonies A, I, 12° ; CGI art. 262 ter, I, 262, I et 259 (`vatExemption` ne les couvre pas) |

## Limites

- Kledg ne transmet rien et n'est pas une plateforme agréée ; le dépôt et
  les statuts sont à faire sur la plateforme choisie.
- La conformité PDF/A-3 du Factur-X n'est vérifiée que par ses marqueurs
  (pas de validateur veraPDF), et le XML par les règles locales, pas par
  le schematron officiel EN 16931 ni par les règles de la plateforme.
- Le régime de la marge (TMA1) n'est pas modélisé ; une facture en devise,
  une remise de pied de facture et une retenue de garantie non plus.
- La catégorie d'une société d'un groupe se saisit (chiffres du groupe
  inconnus de Kledg).
- Les données d'e-reporting ne sont pas au format XML du flux 10 de la
  DGFiP (voir l'hypothèse plus haut).
