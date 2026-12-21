# Mentions légales de la société

Cette page décrit le fonctionnement technique : code, API, règles,
droits et limites d'implémentation. Le guide d'utilisation est sur le site.

Toute société immatriculée indique son identité sur ses factures, bons de
commande, tarifs, documents publicitaires, correspondances et reçus, et
sur son site internet. Kledg tient **une seule source** de ces mentions,
calculée depuis la fiche de la société, l'applique aux documents qu'il
produit pour des tiers et donne sur une page le texte à reporter ailleurs.

Page : Société, Mentions légales (`/<société>/mentions-legales`). Code :
`lib/legal-mentions`.

## Règles

| Mention | Source | Donnée de Kledg |
| --- | --- | --- |
| Dénomination sociale | C. com. art. R123-238 | `Company.name` |
| Forme juridique, en toutes lettres ou en initiales (une SASU est une SAS, C. com. L227-1) | R123-238, 1° à 4° | `Company.legalType` |
| Capital social (SARL, sociétés par actions ; arrondi à l'euro inférieur permis pour les sociétés par actions, 4°, b) | R123-238, 3° et 4° | `Company.shareCapital` |
| Numéro SIREN (numéro unique d'identification, D123-235) | R123-237, 1° | `Company.siren` |
| « RCS » suivi de la ville du greffe | R123-237, 2° | `Company.rcsCity` (migration `20270122000002_invoices_e_invoicing`) |
| Siège social | R123-237, 3° | adresse du siège, à défaut l'adresse de la société |
| Numéro de TVA intracommunautaire (factures, sauf franchise en base) | CGI ann. II art. 242 nonies A, I, 2° | `Company.vatNumber` |

Le site internet porte « RCS » et la ville du greffe, le SIREN et le siège
(R123-237, avant-dernier alinéa) : un texte à copier à part
(`texts.website`), précédé de la dénomination. L'identification de
l'éditeur du site (loi n° 2004-575, LCEN, art. 1-1, depuis le 23 mai
2024) est un troisième texte (`texts.publisher`), dont la liste vient de
`websitePublisherNotice` de `@kledg/law` : dénomination, siège, téléphone
(`Company.phone`), SIREN et RCS, capital social, directeur de la
publication, nom, adresse et téléphone de l'hébergeur. Kledg remplit ce
qu'il tient ; le directeur de la publication et l'hébergeur restent entre
crochets, à compléter.

La société en liquidation (R123-237, 4°) le dit sur ses papiers à partir
du jour enregistré dans `Company.liquidationStartedOn` (carte « Liquidation »
de la page, administrateur seulement, `PATCH /api/companies/[id]`) :
« société en liquidation » s'ajoute à `legalInfo`, aux textes à copier et
donc aux factures, avoirs et relances (`inLiquidation` de
`businessPapersMentions`, `liquidationMention`). Le libellé exact reste
dans `lib/legal-mentions/law-missing.ts`.

Hors du cas simple, et donc non traités : la
société étrangère (5°), la location-gérance (6°), le contrat d'appui (7°),
l'EIRL et l'entrepreneur individuel (8°, 9°).

`legalMentions` (`lib/legal-mentions/mentions.ts`, pur) rend :
`legalInfo` (« SAS au capital de 1 000 €, 123 456 789 RCS Paris »), les
textes à copier (`texts.documents`, `texts.website`, `texts.invoices`) avec des champs
entre crochets là où une donnée manque, et `missing`, la liste de ce qui
manque avec l'article qui l'exige ; `warning` résume en français.

Les mentions viennent de `businessPapersMentions` de `@kledg/law`
(R123-237 depuis le 15 mai 2022, R123-238) : mentions des documents et du
site, mots ou initiales de la forme (« société par actions simplifiées »,
les mots de l'article), capital exigé et arrondi à l'euro inférieur
permis, mot « RCS ». Une SELARL ou une SELAS suit les règles de son modèle
commercial (SARL, SAS) avec son propre sigle, une SCI n'a pas de mention
de forme exigée. `lib/legal-mentions/law-missing.ts` ne garde que les
articles cités en plus (D123-235, 242 nonies A) : plus rien n'y est
provisoire.

## Où Kledg les applique

- **Factures, avoirs et factures d'acompte** que Kledg produit
  ([facturation électronique](facturation-electronique.md)) : `legalInfo`
  est le BT-33 du vendeur (CII et UBL) et la ligne sous le nom dans le PDF
  Factur-X, suivie du siège et du numéro de TVA. Les autres mentions de la
  facture (numérotation, taux, exonérations, conditions de paiement) sont
  celles de `lib/e-invoicing`, pas répétées ici. Une mention d'identité
  manquante (forme, capital, ville du greffe) donne l'avertissement
  `FR-MENTIONS-SOCIETE`, qui n'empêche pas l'export (le Code de commerce
  la sanctionne d'une contravention, les plateformes ne la contrôlent pas) ;
  la page Facturation électronique en fait un contrôle de préparation.
- **Comptes annuels** (bilan et compte de résultat en PDF) : la ligne
  `legalInfo` sous le nom.
- **Factures créées dans Qonto** : Qonto imprime l'identité saisie dans ses
  réglages de facturation, que Kledg ne modifie pas ; la page le rappelle
  quand la société a des factures Qonto.

Les documents de travail (déclarations préparées, registres, simulations)
ne sont pas destinés à des tiers et gardent leur en-tête.

## API et droits

| Route | Droit | Outil MCP |
| --- | --- | --- |
| `GET /api/companies/[id]/legal-mentions` | `settings:read` | `get_legal_mentions` |
| `PATCH /api/companies/[id]` avec `rcsCity` | `settings:update` | `update_company_settings` (section `company`) |
