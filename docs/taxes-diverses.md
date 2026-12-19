# Taxes diverses

Page `/[companyId]/taxes-diverses`, API `GET` et `PUT
/api/companies/[id]/other-taxes?year=`, outils MCP `get_other_taxes` et
`save_other_tax_facts`. Kledg prépare : il ne déclare ni ne paie.

`otherTaxesYear` (`lib/other-taxes/rules.ts`) calcule, pour une année
civile, chaque taxe par sa fonction de `@kledg/law`, et ne montre une
taxe que si sa condition est remplie. `loadOtherTaxes`
(`lib/other-taxes/load-other-taxes.service.ts`) lit ce que Kledg tient.

| Taxe | Fonction | Ce que Kledg lit | Échéance |
| --- | --- | --- | --- |
| C3S (CSS art. L137-30 à L137-35) | `c3sContribution` | comptes 70 de l'année précédente, forme juridique | `c3s`, 15 mai |
| Taxe sur les imprimés publicitaires (CIBS art. L454-36, L454-37) | `printedAdvertisingTax`, `annex3310A` (ligne 47) | compte 6236 de l'année précédente, chiffre d'affaires | portée par Kledg sur la ligne 47 de l'annexe de la déclaration de mars ou du 1er trimestre, ou sur la CA12 ([TVA](declarations-tva.md)) |
| Taxe sur les conventions d'assurances payée par l'assuré (CGI art. 1000, 1001 ; ann. III art. 390) | `insurancePremiumTax` | compte 616 d'un fournisseur dont l'adresse ou le numéro de TVA est hors de France | `tsca-2787`, le 15 du mois suivant |
| Taxe incitative à l'acquisition de véhicules à faibles émissions (CIBS art. L421-94, L421-132-2 à L421-132-6) | `fleetIncentiveTaxLiability`, `fleetIncentiveTax` | registre des véhicules (`CompanyVehicle`) | avec les taxes sur les véhicules (3310-A de janvier) |
| Comptes d'actifs numériques à l'étranger (CGI art. 1649 bis C, 1736, X) | `cryptoAssetAccountsDeclaration`, `cryptoAssetAccountsFine` | réponse par exercice | `3916-bis`, avec la déclaration de résultat |

TASCOM, taxe sur les friches commerciales et taxe d'aménagement sont des
impôts des locaux : voir [Locaux](locaux-decloyer.md#impôts-immobiliers).

## Faits saisis

Colonne `companies.otherTaxFacts` (`OtherTaxFactsSchema`) :

- `crypto` : par exercice (`exerciceEnd`), nombre de comptes à l'étranger,
  omissions, valeur la plus haute, déclarés ou non ;
- `insurers` : par fournisseur établi à l'étranger (`tiersId`), nature du
  contrat (taux de l'article 1001), situation du risque (France, étranger,
  incertaine) et qui verse la taxe (assureur ou représentant fiscal,
  intermédiaire) ; un fournisseur du compte 616 sans adresse ni numéro de
  TVA est listé à part et ne compte qu'une fois dit établi hors de France
  (`establishedAbroad`) ;
- `fleetVehicles` : par véhicule de tourisme du registre, faible empreinte
  carbone et location de moins d'un an (CIBS art. L421-132-5 et
  L421-132-6), que le registre ne tient pas ;
- `fleetVans` : les camionnettes de la flotte, absentes du registre
  (immatriculation, jours d'utilisation, qualification, location de moins
  d'un an). La taxe des flottes compte l'écart sur les véhicules entrés
  depuis la troisième année précédente (art. L421-132-4) et le taux de
  renouvellement sur toute la flotte.

Une liste envoyée remplace la liste enregistrée, une liste absente est
gardée. Un fournisseur doit appartenir à la société. Journal d'audit
`SAVE_OTHER_TAX_FACTS`. Droits : lecture `reports:read`, saisie
`entries:create` (`lib/other-taxes/permissions.ts`).

## Hypothèses provisoires (`LAW-MISSING`)

- Comptes lus : 70 (C3S), 6236 (imprimés), 616 (primes), faute de schéma
  d'écritures dans `@kledg/law`.
- Les véhicules de tourisme à usage spécial ne sont pas distingués dans la
  taxe des flottes.

Viennent de `@kledg/law` : la forme de la C3S (`c3sLiableForm`, CSS art.
L137-30 : une SCS est une société en commandite, redevable), la
déclaration qui porte la taxe sur les imprimés et sa date limite
(`printedAdvertisingReturn`, CIBS art. L454-34, D454-9, D161-27, A161-28 ;
CGI art. 302 bis MA, V jusqu'aux dépenses de 2024), sa ligne 47, code 4213,
de la 3310-A et de la CA12 (`printedAdvertisingTaxLine`), et le véhicule à
faibles émissions (`lowEmissionVehicle`, C. env. art. L224-6-2 : électrique
ou à hydrogène, ou WLTP sous le plafond de CO2 avec des polluants dans la
limite, que la société confirme véhicule par véhicule).

## Tests

- `lib/other-taxes/__tests__/rules.test.ts` : chaque taxe contre le
  résultat de sa fonction de `@kledg/law`, rien quand la condition manque.
- `lib/other-taxes/__tests__/other-taxes.db.test.ts` (PostgreSQL) : routes
  par rôle, C3S et 2787 lues dans les livres, faits enregistrés,
  échéances du calendrier.
- `components/features/other-taxes/__tests__/other-taxes-page.test.tsx`.
