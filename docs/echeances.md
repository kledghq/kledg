# Échéances et suivi des déclarations

Le guide d'utilisation (à quoi sert la fonctionnalité, étapes, règles
expliquées) est sur le site : [Suivre ses échéances fiscales et juridiques](https://www.kledg.com/fr/docs/declarations/les-echeances).
Cette page décrit le fonctionnement technique : code, API, règles de calcul,
droits et limites d'implémentation.

Le calendrier des échéances fiscales et juridiques d'une société, et le suivi
de ce qui a été déposé et payé. Page : États, Échéances
(`/<société>/echeances`), widget Échéances du tableau de bord
([tableau de bord](tableau-de-bord.md)), liste « À faire » de l'accueil du
mode simple ([mode simple](mode-simple.md)). Code : `lib/deadlines` (le
calendrier) et `lib/declarations` (le suivi).

## Le calendrier

`lib/deadlines/engine.ts` calcule, sans base de données ni horloge, les
échéances d'une période à partir des régimes de la société (et de leur
historique), de sa forme juridique, de ses exercices et des paramètres des
échéances (carte Échéances de la page Informations). Chaque échéance cite sa
règle et ses sources officielles (`lib/deadlines/rules.ts`) :

| Catégorie | Échéances | Sources |
| --- | --- | --- |
| TVA | CA3 mensuelle ou trimestrielle (à partir de 2027 : trimestrielle par défaut jusqu'à 1 000 000 € de chiffre d'affaires, mensuelle au-delà ou sur option), CA12 et ses acomptes (réel simplifié supprimé en 2027 ; pour un exercice décalé, CA12 dans les trois mois de la clôture et régime gardé jusqu'à la fin de l'exercice qui comprend le 31 décembre 2026), avertissements de 2026 sur la CA3 mensuelle d'office (TVA due supérieure à 15 000 €, acquisitions intracommunautaires), dépassement des plafonds de la franchise en base ; déclaration d'existence dans les quinze jours de la première opération imposable (`Company.vatActivityStartedOn`, à défaut la date de création ; note « faite » quand le numéro de TVA est enregistré ; aussi une étape de la liste Démarrer, `lib/onboarding/checklist.ts`) | CGI, art. 286, I, 1° et 2° (CIBS, art. L215-26 à partir de 2027 ; délai provisoire `vatExistenceDeadline`, `lib/vat-returns/law-missing.ts`) ; CGI, art. 287 (versions 2026 et 2027) ; CGI, ann. II, art. 242 septies A ; CIBS, art. A161-28, L233-3, L233-9 et L233-10 ; CIBS, art. A161-29 et A161-30 (jour de dépôt calculé d'après la forme juridique, le département et le SIREN ; le 24 pour une période avec de la TVA à l'importation) ; BOI-TVA-DECLA-20-20-10-10 et 20-30-10 |
| IS | Acomptes 2571 et solde 2572 ; pas d'acompte pendant le premier exercice d'une société nouvelle, ni pendant le premier exercice à l'IS d'une société qui était à l'impôt sur le revenu ou au régime micro (historique des régimes). Le solde rappelle la taxe sur les actifs non professionnels (exercices clos à compter du 31 décembre 2026). Réponse à chaque demande de désignation des bénéficiaires d'un excédent de distribution enregistrée sur la page Contrôle fiscal, dans les trente jours de sa réception, tant qu'elle n'est pas répondue ([contrôle fiscal](controle-fiscal.md)) | CGI, art. 1668, 1 ; art. 235 ter C ; BOI-IS-DECLA-20-10  ; CGI, art. 116, 117 et 1759 (`excessDistributionBeneficiaries`, `lib/tax-audit/law-missing.ts`) |
| Liasse | Déclaration de résultat 2065 et liasse, relevé des frais généraux 2067 quand il est dû ([frais généraux](frais-generaux.md)), DAS2 ([DAS2](das2.md), affichée aussi quand un fournisseur dépasse le seuil), 2062 des prêts de l'année quand le registre ou les écritures la rendent due ([emprunts](emprunts-2062.md)), DECLOYER des locaux loués au 1er janvier ([locaux](locaux-decloyer.md)) (avec la liasse pour une société à l'IS, le deuxième jour ouvré après le 1er mai sinon ; 15 jours de plus en ligne pour la liasse et la DECLOYER seulement : le 2067, la DAS2 et la 2062 n'en bénéficient pas, BOI-BIC-DECLA-30-20-10, § 230). Amendes de la DAS2 : 15 € par bénéficiaire en cas de dépôt sur papier, 50 % des sommes non déclarées sauf première infraction réparée | CGI, art. 223, 240, 241, 1736, I, 1 et 1738, 2 ; seuil de 2 400 € par bénéficiaire : BOI-BIC-DECLA-30-70-20, § 140 (les articles 240 et 241 ne fixent aucun montant) ; 2062 : CGI, art. 242 ter, 3, ann. III art. 49 B, ann. IV art. 23 L ; DECLOYER : CGI, art. 1498 bis |
| CFE | Acompte du 15 juin (d'après l'avis de l'année précédente quand il est saisi), solde du 15 décembre, déclaration initiale 1447-C-SD, déclaration modificative 1447-M-SD ; aucune quand le paramètre « Cotisation foncière des entreprises (CFE) » est désactivé, pour une société qui n'exerce pas d'activité professionnelle (location de locaux nus d'habitation, ou d'autres locaux nus pour moins de 100 000 € de recettes) | CGI, art. 1447, I, 1477, 1478 et 1679 quinquies |
| CVAE | Déclaration 1330-CVAE, acomptes 1329-AC, liquidation 1329-DEF ; plus rien pour les années 2030 et suivantes (CVAE supprimée) | CGI, art. 1586 ter à 1586 nonies et 1679 septies ; loi n° 2025-127, art. 62 |
| Paie | DSN mensuelle de chaque mois de paie calculé dans Kledg ou non calculé pendant lequel un contrat court, le 5 du mois suivant à partir de 50 salariés payés dans le mois, le 15 sinon, reportée au jour ouvré suivant ; estimée pour un mois non calculé ; l'export de la DSN est une étape, l'échéance n'est réglée qu'une fois le dépôt sur net-entreprises.fr marqué (statut déposée) : une DSN exportée mais non déposée passe en retard après son échéance ([paie](paie.md)) | CSS, art. L133-5-3, R133-14 et R243-6 |
| Taxe sur les salaires | Relevés 2501 mensuels ou trimestriels (d'après la taxe de l'année précédente), déclaration annuelle 2502 au 15 janvier (31 janvier admis ; soixante jours après une cession ou cessation, six mois après un décès, au plus tard le 15 janvier), pour les années où la taxe est due, d'après la page Taxe sur les salaires ; rien quand la taxe calculée est nulle (franchise, décote, abattement) | CGI, art. 231 ; CGI, ann. III, art. 369, 3 à 5 ; BOI-TPS-TS-40 ; notice 2501-SD |
| Formation | Bilan pédagogique et financier de chaque exercice d'un organisme de formation, avant le 30 avril de l'année qui suit sa clôture (prolongations annoncées : 31 mai 2026) | Code du travail, art. R6352-23 |
| Dividendes | Mise en paiement de chaque distribution enregistrée dans les neuf mois de la clôture (payée au dernier paiement), 2777-SD de chaque mois de paiement avec une retenue au 15 du mois suivant, IFU (2561) de chaque année de paiement avant le 16 février, d'après la page Dividendes ([dividendes](dividendes.md)) | C. com. L232-13 ; CGI, art. 1671 C ; CGI, art. 242 ter ; CGI, ann. III, art. 49 D |
| Facturation électronique | Réception des factures électroniques (1er septembre 2026), émission (1er septembre 2026 ou 2027 selon la catégorie), puis chaque période de transmission des données de transaction (ventes aux particuliers et à l'étranger) et de paiement (encaissements des prestations), d'après la page Facturation électronique ([facturation électronique](facturation-electronique.md)) ; dates et périodicités provisoires | CGI, art. 289 bis, 290 et 290 A ; décret n° 2022-1299, art. 3 ; CGI, ann. II, art. 242 nonies O et P |
| Juridique | Approbation des comptes, dépôt au greffe ; une SNC ou une SCS approuve ses comptes dans les six mois de la clôture et ne les dépose que si tous ses associés indéfiniment responsables sont des SARL ou des sociétés par actions (réglage `partnersAllLimitedCompanies` de la carte Échéances, faux par défaut) ; une EI ou une SCI n'a ni l'une ni l'autre ; après des comptes approuvés qui font apparaître des capitaux propres inférieurs à la moitié du capital social, décision sur la dissolution anticipée (quatre mois après l'approbation) et reconstitution des capitaux propres (clôture du deuxième exercice suivant celui de l'approbation, lue dans les exercices de la société, douze mois pour ceux qui n'existent pas encore) et, pour une approbation à partir du 11 mars 2023, réduction du capital au seuil légal deux exercices plus tard si les capitaux propres ne sont pas reconstitués ; le dépôt et la décision se comptent de quantième à quantième depuis l'approbation (30 juin : 30 juillet) ; mise à jour des bénéficiaires effectifs dans les 30 jours de chaque changement tiré des registres légaux ([registres](registres.md)) ; dépôt de chaque modification de la société sur le guichet unique dans le mois de la décision, et libération du capital souscrit en numéraire dans les cinq ans ([modifications](modifications-societe.md)) ; attestations de vigilance de chaque fournisseur au-delà de 5 000 € HT, à la signature puis tous les six mois ([vigilance](vigilance.md)) | Code de commerce, L225-3, L225-144, R123-66, R123-105, L223-26, L225-100, L227-9, L221-7, L222-2, L232-21, L232-22, L232-23, L223-42, L225-248, R223-37, R225-166-1 ; CMF, R561-55 ; Code du travail, art. L8222-1, R8222-1 et D8222-5 ; CGI, ann. III, art. 46 AI bis (`smeSubscriptionStatement`, `lib/registers/law-missing.ts`) |
| Comptabilité | Clôture de chaque mois d'un exercice ouvert au plus tard à la fin du mois suivant, tant que la période n'est pas clôturée (le dernier mois se clôture avec l'exercice) ; la note dit si la clôture automatique des périodes est activée (`periodAutoLock`, désactivée par défaut) | PCG, art. 1031-4 (`periodClosingDeadline` de @kledg/law) |

Les dates sont reportées au jour ouvrable suivant quand l'administration le
fait ; un jour que Kledg ne connaît pas (celui de la CA3) est indicatif. Le
détail des impôts locaux est dans [impôts locaux](impots-locaux.md).

## Le suivi : à faire, déposée, payée, en retard

Chaque échéance porte un **statut** (`lib/declarations/status.ts`), calculé
à chaque lecture :

| Statut | Quand |
| --- | --- |
| À faire | Rien d'enregistré, la date n'est pas passée |
| Déposée | La déclaration est déposée (une déclaration sans paiement est alors terminée ; une déclaration avec paiement attend le paiement) |
| Payée | Le paiement est fait (avec le dépôt quand l'échéance demande les deux) |
| En retard | Rien de terminé après la date, ou après le délai de télédéclaration quand il existe (liasse, 1330-CVAE : 15 jours de plus) |
| Non due | Une échéance conditionnelle qui ne s'applique pas cette fois (acompte sous son seuil), ou une CFE de zéro sur l'avis |

Ce qu'une échéance demande : un **dépôt** (liasse, DAS2, 1330-CVAE,
1447-C-SD, 1447-M-SD, approbation et dépôt des comptes), un **paiement**
(acomptes d'IS, de TVA, de CFE et de CVAE, solde d'IS, CFE) ou **les deux**
(CA3, CA12, 1329-DEF). Une déclaration déposée avec un montant de zéro (un
crédit de TVA) n'a rien à payer.

### Enregistrer un dépôt ou un paiement

« Enregistrer » (droit `entries:create`) : `filedOn`, `paidOn` (selon ce que
l'échéance demande), `amountCents`, `notDue`, pièce (`attachmentId`, une pièce
jointe existante de la société, ou `attachmentReference`, texte libre ; aucun
fichier stocké), `note`, et la façon de déposer (`filingMethod` : `online`,
`edi`, `other`) ou de payer (`paymentMethod` : `online`, `debit`, `other`). « Retirer l'enregistrement » supprime la ligne.

Règles (`lib/declarations/mark-declaration.service.ts`) :

- l'échéance doit être une échéance du calendrier de la société (404
  sinon) ;
- une déclaration ne se « paie » pas et un paiement ne se « dépose » pas ;
  aucune date dans le futur ; une échéance non due n'a ni dépôt ni
  paiement ;
- seuls les champs envoyés changent (une valeur vide efface le champ) ; un
  enregistrement vidé de tout est supprimé ;
- la pièce doit appartenir à la société ;
- deux enregistrements simultanés de la même échéance passent l'un après
  l'autre (verrou par société et échéance) ;
- chaque changement est inscrit au journal d'audit (`MARK_DECLARATION`,
  `CLEAR_DECLARATION`).

### Dépôt en ligne et télérèglement

Une société à l'IS dépose ses déclarations professionnelles en ligne et paie
ses impôts par télérèglement ou prélèvement. `electronicMeansOf`
(`lib/declarations/electronic-means.ts`) dit pour chaque échéance ce qui est
attendu, d'après l'article de `@kledg/law` qui l'impose le jour de
l'échéance : CGI art. 1649 quater B quater (IS et ses annexes, dont la 2067
et la DECLOYER, CVAE, taxe sur les salaires, 2777), la TVA par CGI art. 1649
quater B quater jusqu'en 2026 puis CIBS art. D161-10, la DAS2 (CGI art. 89
A), l'IFU (CGI art. 242 ter) ; pour le paiement, CGI art. 1681 septies (IS,
CVAE, CFE, taxe sur les salaires, prélèvements), 1681 sexies (CFE par
prélèvement) et la TVA par CGI art. 1695 quater puis CIBS art. D171-2. Aucun
texte n'impose le dépôt en ligne de la 2062. Un dépôt ou un paiement
enregistré « autre » affiche la majoration de 0,2 % des droits, 60 € au moins
(CGI art. 1738, 1 ; `Cgi_1738.majorationTeleprocedure`). Les échéances
déposées au greffe ne sont pas concernées.

### Jamais deux fois la même information

Ce qu'un autre module enregistre déjà alimente le même statut et ne se
saisit pas dans le suivi (`lib/declarations/sources.ts`) : le suivi refuse ce
champ (409) et indique la page où il s'enregistre.

| Échéance | Lu depuis | Champ verrouillé |
| --- | --- | --- |
| CA3, CA12 | Dépôt enregistré de la déclaration de TVA ([déclarations de TVA](declarations-tva.md)) : déposée à sa date, payée le même jour quand un montant est dû (la TVA se paie avec la déclaration, CGI art. 1692) | Dépôt et paiement |
| Liasse (2065) | Dépôt enregistré de l'impôt sur les sociétés ([impôt sur les sociétés](impot-societes.md)) | Dépôt |
| Acompte d'IS n | Acomptes versés de l'exercice sur la page Impôt sur les sociétés ; non dû quand le dépôt enregistré de l'exercice de référence montre un impôt, ramené à douze mois, inférieur ou égal à 3 000 € (CGI art. 1668, 1 ; `acomptesNotDue`, `lib/corporate-tax/acomptes.ts`) : l'exercice précédent, ou celui d'avant pour un premier acompte qui tombe avant que sa déclaration soit due. Un exercice que Kledg ne suit pas ne décide rien, et les acomptes du premier exercice suivi portent une note qui renvoie à « Non due » et au réglage `isAcomptes` | Paiement |
| Approbation, dépôt des comptes | Dates de l'approbation des comptes ([approbation](approbation-des-comptes.md)) | Dépôt |
| CFE, acompte de CFE | Avis de CFE de zéro saisi dans les impôts locaux : non due | Rien |

Une note reste possible sur ces échéances, et « Non due » sur un acompte d'IS
sous son seuil. Un exercice que Kledg prévoit sans qu'il existe encore ne
verrouille rien.

### Où le statut apparaît

- Page Échéances : un badge par échéance (« Payée », « Déposée », « Non
  due », « en retard de 3 jours »...), ce qui a été enregistré, un filtre par
  statut, le bouton « Enregistrer » ;
- widget Échéances du tableau de bord ;
- page Impôts locaux, pour les échéances de CFE et de CVAE ;
- accueil du mode simple, liste « À faire » : les échéances en retard ou des
  30 prochains jours qui ne sont pas terminées, au plus quatre, en mots
  simples (« Payer la CFE », « En retard depuis le 15 juin, 1 750,00 € »),
  avec le montant enregistré ou celui de l'avis de CFE ;
- outils MCP `list_declarations_status` et `mark_declaration`.

## API et MCP

| Route | Droit | Effet |
| --- | --- | --- |
| `GET /api/deadlines?companyId=&fiscalYearId=` | `reports:read` | Les échéances de l'exercice avec leur règle, leurs sources et leur statut |
| `PUT /api/companies/[id]/declarations/status { deadlineId, filedOn?, paidOn?, amountCents?, notDue?, attachmentId?, attachmentReference?, note? }` | `entries:create` | Enregistre un dépôt, un paiement ou « non due » ; renvoie l'échéance et son statut |
| `DELETE /api/companies/[id]/declarations/status?deadlineId=` | `entries:create` | Retire l'enregistrement |

Les identifiants d'échéance sont ceux du calendrier : `cfe:2026`,
`cfe-acompte:2026`, `cvae-acompte:2026:1`, `is-solde:2026-12-31`,
`tva-ca3:2026-09`...

Outils MCP ([mcp.md](mcp.md)) : `list_tax_deadlines` (dates et règles),
`list_declarations_status` (statuts, filtres par catégorie et par statut,
comptes par statut) et, avec l'accès brouillons, `mark_declaration`
(enregistre ou retire ; refuse ce qu'un autre module enregistre). Aucun ne
dépose ni ne paie. Un enregistrement retire le rappel de l'échéance : sans
le contrôle total, `mark_declaration` (comme `record_tax_filing` pour la TVA
et l'IS) renvoie un aperçu et attend que l'utilisateur l'approuve dans Kledg
(page Actions IA à approuver) ; avec le contrôle total, il suit le mode
d'exécution de la connexion.

## Stockage

Table `declaration_statuses` (migration
`20261105090000_local_taxes_and_declaration_statuses`) : une ligne par
société et échéance (`companyId`, `deadlineId` unique), avec les dates, le
montant, la pièce (`attachmentId`, clé étrangère vers les pièces jointes,
effacée si la pièce disparaît) ou sa référence, la note, qui l'a créée et
modifiée. Contraintes de la base : identifiant au format du calendrier,
montant jamais négatif, pas de date pour une échéance non due, pas de ligne
vide. Table d'une société : les quatre politiques `kledg_rls_*` sur
`companyId` ([rls.md](rls.md)).

## Tests

- `lib/deadlines/__tests__/engine.test.ts`, `settings.test.ts`,
  `deadlines-routes.db.test.ts` : le calendrier règle par règle, dont le
  premier exercice à l'IS après l'impôt sur le revenu, les échéances de CFE
  désactivées et les amendes de la DAS2 ; `training-deadlines.test.ts` :
  taxe sur les salaires, rien pour une taxe nulle.
- `lib/local-taxes/__tests__/local-taxes.test.ts` : échéances de CFE et de
  CVAE, arrêt de la CVAE en 2030.
- `lib/declarations/__tests__/status.test.ts` : statuts, délai de
  télédéclaration, dépôt et paiement, faits des autres modules ;
  `electronic-means.test.ts` : dépôt en ligne, télérèglement, majoration.
- `lib/declarations/__tests__/declarations.db.test.ts` (PostgreSQL, aussi
  avec `KLEDG_RLS=enforce`) : statuts depuis la TVA, l'IS, l'approbation et
  l'avis de CFE, enregistrements par rôle, refus des champs verrouillés,
  validations, mises à jour partielles et retrait, accueil du mode simple,
  contraintes de la base.
- `lib/mcp/__tests__/local-tax-tools.test.ts`, la matrice des autorisations,
  l'isolation des sociétés (`lib/rls/__tests__`) et
  `components/features/dashboard/__tests__/deadline-widget.test.tsx`.
