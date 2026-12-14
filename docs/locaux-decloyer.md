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
  rôle, loyer comptabilisé, PDF, échéance.
