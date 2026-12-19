# Locaux (DECLOYER)

Cette page décrit le fonctionnement technique : code, API, règles de calcul,
droits et limites d'implémentation. Le guide d'utilisation est sur le site.

La société qui loue des locaux professionnels au 1er janvier déclare, pour
chacun, son identifiant, son adresse, le mode d'occupation et le loyer
annuel hors charges et hors taxes (CGI, art. 1498 bis), chaque année même si
rien n'a changé. Kledg enregistre les locaux de la société, propose le loyer
comptabilisé l'année précédente sur 6132 et prépare une feuille de travail.
**Kledg ne dépose rien** : la DECLOYER se dépose en ligne uniquement.

Page : États, Locaux (`/<société>/locaux`), liée depuis la liasse fiscale
(tableau `DECLOYER`). Code : `lib/premises`. Échéance `decloyer` du
calendrier ([échéances](echeances.md)).

## Données

| Table | Contenu |
| --- | --- |
| `premises` | Local : nom, adresse, occupation (bail, sous-location, domiciliation, propriété, mise à disposition gratuite), bailleur, identifiant du local, surface, entrée et sortie, loyer annuel, compte de loyer |

RLS par société.

## Règles

| Règle | Kledg | Source |
| --- | --- | --- |
| Locaux déclarés | Loués (bail, sous-location) au 1er janvier de l'année de dépôt ; une domiciliation est à vérifier | CGI, art. 1498 bis |
| Loyer | Celui de l'année de dépôt, hors charges et hors taxes : saisi, sinon le loyer comptabilisé l'année précédente sur le compte du local (6132 par défaut) quand un seul local l'utilise, à confirmer | CGI, ann. IV art. 121 quinquies-0 DC |
| Rien n'a changé | Rappel : la déclaration reste due | BOI-BIC-DECLA-30-60-30-10, § 235 |
| Date | Avec la première déclaration de résultat de l'année, 15 jours de plus en ligne | CGI, art. 1498 bis ; BOI-BIC-DECLA-30-20-10, § 230 |

## LAW-MISSING

Valeurs provisoires de `lib/premises/law-missing.ts` (rien dans
`@kledg/law` 0.15.0) :

- occupations déclarées (`declaredOccupancy`, CGI art. 1498 bis) ;
- date et délai de 15 jours en ligne (`DECLOYER_FILING`,
  BOI-BIC-DECLA-30-20-10 § 230) ;
- dépôt chaque année (`DECLOYER_EVERY_YEAR`, BOI-BIC-DECLA-30-60-30-10 § 235) ;
- champs de la déclaration (`decloyerFields`) ;
- compte de loyer 6132 (`rentAccount`, PCG).

## API

| Route | Droit | Effet |
| --- | --- | --- |
| `GET /api/companies/[id]/premises?year=` | `reports:read` | Locaux, locaux déclarés et leur loyer, statut, échéance |
| `POST /api/companies/[id]/premises` | `entries:create` | Enregistrer un local |
| `PUT /api/companies/[id]/premises/[premisesId]` | `entries:create` | Remplacer un local |
| `DELETE /api/companies/[id]/premises/[premisesId]` | `entries:create` | Supprimer un local |
| `GET /api/companies/[id]/premises/export?year=` | `reports:export` | Feuille de travail PDF |

Outils MCP : `get_premises`, `save_premises`, `delete_premises`,
`export_report` (rapport `decloyer`), voir [MCP](mcp.md).

## Impôts immobiliers

`realEstateYear` (`lib/premises/rules.ts`) calcule, pour une année, les
impôts des locaux à partir des faits saisis avec chaque local (colonne
`realEstate`, schéma `RealEstateSchema`), chacun par sa fonction de
`@kledg/law` :

| Obligation | Fonction | Ce que Kledg montre |
| --- | --- | --- |
| Taxe foncière (CGI art. 1400, 1415) | `propertyTaxLiability` | local détenu au 1er janvier, comptes 63512 / 447 |
| Paiement des avis par rôle (CGI art. 1730) | `rollTaxLatePayment` | date limite d'après l'avis saisi (sinon estimée au 15 octobre ou au 15 décembre), majoration de 10 % |
| Taxe d'habitation, résidence secondaire (CGI art. 1407) | `secondHomeTaxScope` | logement meublé qui n'est la résidence principale de personne |
| Taxe sur les logements vacants (CGI art. 232) | `vacantDwellingTax` | 2023 à 2026 seulement ; avis visible au-delà |
| Déclaration d'occupation (CGI art. 1418, 1770 terdecies) | `housingOccupancyDeclaration`, `housingOccupancyFine` | échéance du 30 juin, amende par local |
| Travaux, 90 jours (CGI art. 1406, 1729 C) | `propertyChangeDeclaration`, `propertyDeclarationFine` | échéance, amende, report de l'exonération |
| Taxe sur les bureaux en Île-de-France (CGI art. 231 ter) | `idfOfficeTax` | à partir de 2025 ; tarifs non fixés à partir de 2027 : pas de montant |
| Taxe de 3 % et 2746 (CGI art. 990 D à 990 G) | `realEstateTax3Percent` | exonération, taxe sans 2746, échéance du 15 mai ; actif du dernier bilan clos |
| TASCOM (loi n° 72-657, art. 3 et 4 ; décret n° 95-85) | `tascom` | commerce de détail (`retail`) : surface de vente, chiffre d'affaires saisi, sinon 707 de l'année précédente si un seul commerce (estimé) ; 3350-SD avant le 15 juin |
| Taxe sur les friches commerciales (CGI art. 1530) | `commercialWastelandTax` | local détenu sans activité (`wasteland`) depuis deux ans, commune qui l'a instituée ; taux de l'année, montant sur la valeur locative ; payée sur avis (`taxe-friches`) |
| Taxe d'aménagement (CGI art. 1635 quater A à P, 235 ter ZG) | `developmentTax` | travaux sous permis (`changes[].permit`) : valeur au m², base, taux dans les limites, taxe d'archéologie préventive, déclaration dans les 90 jours de l'achèvement ; la taxe de chaque part, son total et les limites des taux (`developmentTaxAmount`, CGI art. 1635 quater L à N : 1 % pour la commune où elle est instituée de plein droit sans délibération, jusqu'à 20 % en secteur majoré) |

Les échéances vont au calendrier (catégorie Immobilier), les amendes et
majorations qui s'appliquent aux contrôles du tableau de bord
(`real-estate-penalty`). Hypothèses provisoires (`LAW-MISSING`) : date du
rôle avant l'avis (`provisionalRollDate`, friches comprises), redevable de la taxe sur les
bureaux (tout local détenu au 1er janvier), chiffre d'affaires de la TASCOM
lu sur 707 faute de saisie.

## Limites

- Feuille de travail seulement : la déclaration se saisit dans l'espace
  professionnel, qui reprend souvent les données de l'année précédente.
- Un loyer comptabilisé pour plusieurs locaux sur le même compte n'est pas
  réparti : le loyer de chacun se saisit.
- Locaux mis à disposition par une société liée, locaux d'habitation : non
  traités.

## Tests

- `lib/premises/__tests__/rules.test.ts` : locaux loués au 1er janvier,
  domiciliation, rien n'a changé, loyer.
- `lib/premises/__tests__/premises.db.test.ts` (PostgreSQL) : routes par
  rôle, loyer comptabilisé, PDF, échéance ; impôts immobiliers d'un local
  détenu (page, échéances, contrôles).
- `lib/premises/__tests__/real-estate.test.ts` : chaque impôt immobilier,
  années non couvertes.
