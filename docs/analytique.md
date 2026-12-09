# Comptabilité analytique

Le guide d'utilisation (créer un axe et ses étiquettes, étiqueter une écriture, lire le résultat par étiquette) est sur le site : [La comptabilité analytique](https://www.kledg.com/fr/docs/pilotage/la-comptabilite-analytique). Cette page décrit le fonctionnement technique : code, API, règles de calcul, droits et limites d'implémentation.

Le résultat de chaque projet, activité ou établissement, d'après des étiquettes données aux lignes de charges et de produits des écritures (#197). Code : `lib/analytics`, pages `/analytique/axes` (Axes analytiques) et `/analytique` (Résultat analytique), cartes « Analytique » de la page d'une écriture, d'une facture et d'une note de frais, filtre par étiquette du grand livre et de la balance, outils MCP `list_analytic_axes`, `get_entry_analytics`, `get_analytic_report` et, avec l'accès brouillons, `create_analytic_axis`, `create_analytic_tag`, `manage_analytic_axes`, `manage_analytic_keys`, `set_entry_analytics`, `set_document_analytics`. Les règles d'affectation, les factures et les notes de frais donnent aussi des étiquettes aux écritures qu'elles créent.

## Sources

- Le PCG au 1er janvier 2026 répartit les opérations en 8 classes de comptes (art. 1131-1) : il n'y a plus de classe 9 analytique. Il ne cite la comptabilité analytique qu'en passant, comme une comptabilité que l'entité tient ou non (art. 618-13, coût standard) et pour les entreprises à plusieurs établissements (art. 1211-18). Kledg ne crée donc aucun compte analytique : les étiquettes vivent à côté des écritures.
- Le FEC n'a aucun champ analytique (article A47 A-1 du LPF) ; des colonnes en plus seraient admises (FAQ du FEC de la DGFiP, question 6). Kledg n'en ajoute pas : le FEC reste celui des écritures.
- L'administration peut demander la comptabilité analytique ou budgétaire quand elle existe, si elle concourt indirectement à la formation des résultats (BOI-BIC-DECLA-30-10-20-40, § 230), et l'entreprise conserve ce qui justifie ses écritures, directement ou indirectement (§ 490). Les étiquettes et l'historique de leurs changements sont donc conservés et consultables.
- La validation fige les éléments de l'écriture (PCG art. 1031-3 ; BOI-BIC-DECLA-30-10-20-40, § 100) ; la clôture garantit l'intangibilité des enregistrements de l'exercice (PCG art. 1031-4). Les étiquettes ne sont pas des éléments de l'écriture : elles ne changent ni son journal, ni ses comptes, ni ses montants, ni son empreinte. Kledg permet donc de les changer sur une écriture validée, en consignant chaque changement, et les fige à la clôture de l'exercice. Aucun texte ne tranche ce point ; c'est la lecture la plus prudente.

## Axes et étiquettes

API `GET|POST /api/analytics/axes`, `PATCH|DELETE /api/analytics/axes/[id]`, `POST /api/analytics/axes/[id]/tags`, `PATCH|DELETE /api/analytics/tags/[id]` (`lib/analytics/manage-analytics.service.ts`).

- Un **axe** est une façon de découper le résultat (Projet, Activité, Établissement) ; ses **étiquettes** en sont les valeurs (un projet, une activité). Une ligne peut recevoir une étiquette sur chaque axe.
- Deux axes d'une société, ou deux étiquettes d'un axe, n'ont pas le même nom, sans tenir compte des majuscules. Au plus 20 axes par société, 500 étiquettes par axe, 80 caractères par nom.
- **Archiver** un axe ou une étiquette garde les lignes qu'il a déjà, mais il n'en reçoit plus de nouvelles. Il reste dans le résultat des périodes où il a des montants.
- **Supprimer** n'est possible que pour un axe ou une étiquette qu'aucune ligne, aucune clé (pour une étiquette) et aucune règle d'affectation n'utilise (409 sinon) : une étiquette utilisée s'archive. Supprimer un axe supprime ses clés.
- Chaque création, modification et suppression est consignée au journal d'audit (`ANALYTIC_AXIS_*`, `ANALYTIC_TAG_*`, `ANALYTIC_KEY_*`, `ANALYTIC_DOCUMENT_UPDATE`), dans la même transaction que le changement, avec l'état d'avant (nom, archivage, parts d'une clé, étiquettes d'un document). Les écritures d'une société passent une à une (verrou consultatif `kledg:analytic-axes:<société>`), si bien que les limites et les noms en double restent vrais jusqu'à l'insertion.
- Base : tables `analytic_axes`, `analytic_tags` ; une étiquette reste dans la société de son axe (clé étrangère composée `axisId, companyId`) ; sécurité au niveau des lignes ([rls.md](rls.md)).

## Clés de répartition

API `POST /api/analytics/axes/[id]/keys`, `PATCH|DELETE /api/analytics/keys/[id]` ; listées avec leur axe par `GET /api/analytics/axes` (`lib/analytics/manage-keys.service.ts`).

- Une **clé** est une répartition d'un axe entre ses étiquettes, à réutiliser (« Loyer : 50 % Lyon, 50 % Paris »). Ses parts sont en pourcentage, deux décimales au plus (enregistrées en centièmes de pour cent, `basisPoints`), et font exactement 100 %. Chaque étiquette y figure une fois, de l'axe de la clé, non archivée. Au plus 100 clés par axe et 20 étiquettes par clé ; deux clés d'un axe n'ont pas le même nom.
- **Appliquer une clé** à une ligne (carte « Analytique » de l'écriture, `keyId` à la place de `shares` dans `PUT /api/entries/[id]/analytics`, règle d'affectation) revient à donner ses pourcentages : mêmes arrondis, même refus d'une part arrondie à zéro. La répartition est **copiée** sur la ligne : modifier ou supprimer la clé ensuite ne change pas les lignes déjà réparties. Le journal d'audit nomme la clé (`keyName`).
- Une clé **archivée** n'est plus proposée ni appliquée (409) ; elle se rétablit. Une clé qu'une règle utilise ne se supprime pas (409).
- Chaque création, modification et suppression est consignée (`ANALYTIC_KEY_*`), sous le verrou des axes de la société.
- Base : tables `analytic_keys`, `analytic_key_shares` (clés étrangères composées : une part reste dans l'axe et la société de sa clé, une étiquette ne se supprime pas tant qu'une clé la contient) ; contrainte `analytic_key_shares_basis_points` (1 à 10 000).

## Étiquettes données par une règle

Une [règle d'affectation](regles-d-affectation.md) peut donner, pour chaque axe, une étiquette ou une clé (`analytics` de `POST|PUT /api/transaction-rules`, `lib/analytics/rule-analytics.ts`).

- À l'application (`applyRule`, `lib/transactions/rule-executor.ts`), dans la transaction qui crée le brouillon, les lignes de classe 6 et 7 reçoivent l'étiquette (toute la ligne) ou la répartition de la clé. La ligne de banque et la TVA n'en reçoivent pas. Le changement est consigné comme un changement à la main (`ANALYTIC_ALLOCATIONS_UPDATE`), avec la règle comme source (`source: { kind: 'rule', ruleId, ruleName }`) ; la page de l'écriture affiche « par la règle ».
- Ce qui a été archivé depuis l'enregistrement de la règle (axe, étiquette, clé ou étiquette d'une clé) est sauté et noté (`skipped`) : la ligne reste sans étiquette sur cet axe. Une ligne trop petite pour une clé (une part arrondie à zéro) reste aussi sans étiquette.
- À l'enregistrement, l'axe, l'étiquette et la clé sont de la société de la règle, l'étiquette ou la clé de cet axe, aucun archivé ; un axe une seule fois. `analytics` omis garde les étiquettes de la règle, donné (même vide) les remplace. **Dupliquer** une règle reprend ses étiquettes ; une copie vers une autre société (bibliothèque de règles) ne les reprend pas.
- Base : table `transaction_rule_analytics` (une ligne par règle et par axe, contrainte `transaction_rule_analytics_tag_or_key` : une étiquette ou une clé, pas les deux). L'empreinte d'une règle approuvée par MCP inclut ses étiquettes.
- Les mêmes étiquettes sont données quand l'écriture vient de la règle par un autre chemin (`applyRuleAnalyticsInTx`) :
  - **mode simplifié** : confirmer une dépense que la règle a reconnue (`confirmExpense`, `lib/simple/confirm-expense.service.ts`) ;
  - **Rapprochement** : enregistrer l'écriture proposée par la règle (`ruleId` de `POST /api/transactions/[id]/reconcile`, `reconcileWithNewEntry`). Le dialogue n'envoie `ruleId` que si les lignes proposées n'ont pas été changées ; une règle d'une autre société ne donne rien.
- **Écritures déjà créées** : `POST /api/transaction-rules/[id]/apply-analytics` (bouton **Appliquer aux écritures existantes** de la section Analytique d'une règle enregistrée, outil MCP `apply_rule_analytics`, droit `entries:update`, `lib/analytics/rule-analytics-past.service.ts`) donne les étiquettes de la règle aux écritures créées depuis une opération bancaire (`sourceBankTransactionId`) que ses conditions reconnaissent (`findMatchingRules`, cette règle seule), dans les exercices ouverts, sans l'écriture de clôture. Seules les lignes de classe 6 et 7 sans étiquette sur un axe de la règle en reçoivent une : une ligne déjà étiquetée sur cet axe, à la main ou autrement, ne change pas. `dryRun` compte les écritures et les lignes sans rien écrire (le bouton le fait d'abord et demande confirmation). Chaque écriture dans sa propre transaction, ligne de l'écriture verrouillée, journalisée avec la règle pour source comme une écriture que la règle crée ; 500 écritures au plus par appel (`remaining` dit ce qui reste). Refus (409) pour une règle sans étiquette, dont les étiquettes sont archivées, sans condition, ou pour un exercice clôturé demandé ; 404 pour la règle d'une autre société.

## Étiquettes des factures et des notes de frais

API `GET|PUT /api/invoices/[id]/analytics` et `GET|PUT /api/expense-reports/[id]/analytics` (`lib/analytics/document-analytics.service.ts`).

- Une facture (achat ou vente) ou une note de frais porte, pour chaque axe, une étiquette ou une clé, comme une règle (mêmes contrôles : axe une seule fois, de la société, étiquette ou clé de cet axe, rien d'archivé). Elles sont gardées sur le document, pas sur ses lignes : les lignes d'une facture ou d'une note de frais sont réécrites à chaque modification.
- À la **comptabilisation** (`postInvoice`, `postExpenseReport`), dans la même transaction, les lignes de classe 6 et 7 de l'écriture les reçoivent ; tiers, TVA et compte du salarié n'en reçoivent pas. L'historique de l'écriture nomme le document (`source: { kind: 'invoice', invoiceId, number }` ou `{ kind: 'expense_report', reportId, number }`). Ce qui a été archivé depuis est sauté et noté.
- **Comptabilisé**, le document ne change plus d'étiquettes (409) : l'écriture les porte, ligne par ligne, et elles se changent sur sa page. Décomptabiliser puis comptabiliser de nouveau redonne celles du document. Le changement verrouille la ligne du document, comme la comptabilisation.
- Base : tables `invoice_analytics` et `expense_report_analytics` (une ligne par document et par axe, contrainte `<table>_tag_or_key`), supprimées avec le document. Une étiquette, une clé ou un axe qu'un document utilise ne se supprime pas (409). Chaque changement est consigné (`ANALYTIC_DOCUMENT_UPDATE`).

## Filtre du grand livre et de la balance

`axisId` et `tagId` (les deux, ou aucun) dans `GET /api/reports/grand-livre` et `GET /api/reports/trial-balance` (`LedgerReportQuerySchema`, `lib/reports/report-query.ts`) : le grand livre et la balance ne prennent que la part de chaque ligne que l'étiquette a reçue (`lineAmountsSql` de `lib/reports/ledger/aggregate.ts`). Une part positive est un débit, une part négative un crédit. Seuls les comptes de classe 6 et 7 ont des parts : le grand livre et la balance filtrés sont donc ceux du résultat de l'étiquette. Une étiquette d'un autre axe ou d'une autre société répond 404. La réponse nomme l'axe et l'étiquette (`analyticTag`).

- `tagId=none` (`UNTAGGED`) : les lignes qu'aucune étiquette de l'axe n'a reçues, c'est-à-dire la ligne « Sans étiquette » du résultat analytique. Ce sont les lignes des comptes de classe 6 et 7, pour ce que les étiquettes de l'axe n'ont pas reçu (une ligne est répartie en entier ou pas du tout, donc toute la ligne), hors écriture de clôture comme le résultat analytique. Un axe d'une autre société répond 404 ; la réponse nomme l'axe et « Sans étiquette » (`tagId: "none"`).
- La page Grand livre lit le filtre dans son adresse (`?fiscalYearId=` ou `?startDate=&endDate=`, puis `&axisId=&tagId=`) : c'est la cible du lien de chaque ligne du résultat analytique. La liste « Étiquette analytique » du grand livre et de la balance propose aussi « Sans étiquette (axe) » pour chaque axe.

## Étiquettes des lignes

API `GET|PUT /api/entries/[id]/analytics` (`lib/analytics/set-entry-analytics.service.ts`, règles pures dans `lib/analytics/allocations.ts`).

- Seules les lignes des comptes de **classe 6** (charges) et **7** (produits) reçoivent des étiquettes : l'analytique découpe le résultat, un compte de bilan n'est le coût ou le produit d'aucun projet.
- Le **montant d'une ligne** est son débit moins son crédit, en centimes. Sur un axe, les parts d'une ligne font exactement ce montant : une ligne est entièrement répartie sur l'axe, ou pas du tout (son montant va alors à « Sans étiquette »). Les parts sont enregistrées avec le signe de la ligne.
- Les parts se donnent toutes en **montant** (centimes positifs, quel que soit le sens de la ligne) ou toutes en **pourcentage** (deux décimales au plus, 100 % au total). En pourcentage, chaque part est arrondie vers zéro et la dernière prend le reste, comme toute répartition d'un montant dans Kledg ([conventions.md](conventions.md#money)) ; une part qui s'arrondit à zéro est refusée. Au plus 20 étiquettes par ligne et par axe.
- **Carte « Analytique » de l'écriture** (`components/features/analytics/entry-analytics-card.tsx`) : sur chaque axe, les parts d'une ligne se saisissent en pourcentage ou en euros (bouton « % » ou « € »), et l'éditeur envoie `percent` ou `amountCents` en conséquence. Des parts enregistrées s'ouvrent en pourcentage quand deux décimales de pourcentage redonnent leurs centimes, en euros sinon (1 000,00 € d'une ligne de 3 000,00 € ne font que 33,33 % à peu près). Changer d'unité convertit les parts ; revenir à l'unité d'avant sans rien modifier redonne les valeurs saisies. Seuls les axes dont les centimes changent sont envoyés. Avec le droit `ledger:manage`, « Nouvelle étiquette... » dans la liste des étiquettes crée l'étiquette sur l'axe (`POST /api/analytics/axes/[id]/tags`, refusé sur un axe archivé) et la choisit pour la part ; elle reste créée même si les étiquettes de l'écriture ne sont pas enregistrées.
- `PUT` remplace les parts des lignes et des axes donnés (une liste vide retire les étiquettes de la ligne sur l'axe), garde les autres et ignore ce qui ne change pas. Une étiquette archivée, d'un autre axe ou d'une autre société est refusée.
- **Brouillon ou écriture validée** : les étiquettes vivent hors du grand livre (table `entry_line_allocations`), si bien que l'écriture, son empreinte et le FEC ne changent pas.
- **Historique** : chaque changement écrit au journal d'audit `ANALYTIC_ALLOCATIONS_UPDATE`, dans la même transaction, avec l'écriture, et par ligne et par axe les parts avant et après (noms des étiquettes à ce moment). La page de l'écriture et `GET` en montrent les 20 derniers. Les changements d'une même écriture passent un à un (la ligne de l'écriture est verrouillée), si bien que l'« avant » est bien l'état remplacé.
- **Exercice clôturé** : le service répond 409, et la base refuse toute écriture dans `entry_line_allocations` d'un exercice clôturé (déclencheur `entry_line_allocations_guard`, qui appelle `kledg_assert_fiscal_year_open`). Le même déclencheur refuse toute modification d'une part (on la supprime et on en crée une autre) et une part d'une autre société que sa ligne.
- **Brouillon modifié** : quand les lignes d'un brouillon sont réécrites, une nouvelle ligne de même compte, même débit et même crédit qu'une ancienne reprend ses étiquettes (`lib/analytics/carry-allocations.ts`), avant que les étiquettes données avec les lignes ne s'appliquent ([ci-dessous](#étiquettes-données-avec-lécriture)).
- **Contre-passation** : l'écriture d'extourne reprend les étiquettes de l'écriture d'origine, en sens inverse, si bien que les deux s'annulent aussi par étiquette. Si l'extourne est dans un autre exercice, ses comptes sont pris par numéro dans le plan de cet exercice.

## Lignes à étiqueter

Page **Lignes à étiqueter** (`/[companyId]/analytique/lignes`), API `GET /api/analytics/lines?companyId=&axisId=&fiscalYearId=&startDate=&endDate=&account=&search=&show=&page=` et `POST /api/analytics/lines/tag` (`lib/analytics/lines-to-tag.service.ts`).

- **Liste** : les lignes des comptes de classe 6 et 7 de l'exercice, brouillons et écritures validées, sans l'écriture de clôture (journal CL, que le résultat par étiquette laisse aussi de côté). Par défaut celles qui n'ont aucune étiquette sur l'axe (`show=untagged`), sinon celles qui en ont (`tagged`) ou toutes (`all`). Filtres : période, début du numéro de compte (`6`, `6226`), texte (libellé de la ligne ou de l'écriture, référence, tiers, numéro d'écriture). Les plus récentes d'abord, 50 par page, avec le nombre de lignes et leur total (débit moins crédit) pour les filtres.
- **Étiqueter** : `POST` donne à des lignes choisies (200 au plus) une étiquette de l'axe à 100 % ou une clé de l'axe (`tagId` ou `keyId`), à la place de leurs étiquettes sur cet axe ; les autres axes restent. Les lignes sont regroupées par écriture et chaque écriture passe par `setEntryAnalytics`, avec ses contrôles et sa ligne au journal d'audit. Une écriture refusée (exercice clôturé, ligne qui n'est pas de classe 6 ou 7, étiquette archivée) ne bloque pas les autres : la réponse la liste avec sa raison (`failed`), ses lignes gardent leurs étiquettes. Une ligne introuvable ou d'une autre société fait refuser toute la demande avec le même message, sans dire laquelle.

## Étiquettes données avec l'écriture

`analytics` sur une ligne de `POST /api/entries` et `PATCH /api/entries/[id]` (`EntryLineBody`, `lib/api/entry-input.ts`), des outils MCP `create_draft_entry` et `update_draft_entry`, et du formulaire de saisie (`components/features/accounting/entry-form.tsx`).

- Par axe, `{ axisId, tagId }` donne toute la ligne à l'étiquette, `{ axisId, keyId }` la répartit selon la clé, `{ axisId }` seul (ou `tagId: null`) retire les étiquettes de la ligne sur l'axe ; une étiquette et une clé ensemble répondent 400 (`EntryLineAnalyticSchema`, `lib/analytics/set-entry-analytics.service.ts`). Les axes non donnés ne changent pas. Une répartition entre plusieurs étiquettes à la main reste sur `PUT /api/entries/[id]/analytics`.
- **Même transaction** : les services des écritures (`createEntryInTx`, `updateDraftEntry`) écrivent les lignes (`createManyAndReturn`, pour retrouver chaque ligne), reprennent les étiquettes des lignes inchangées d'un brouillon, valident l'écriture si demandé, puis appellent `setEntryAnalyticsInTx`, le cœur de `setEntryAnalytics` : mêmes contrôles, même calcul des parts, même ligne `ANALYTIC_ALLOCATIONS_UPDATE` au journal d'audit (avec le numéro définitif d'une écriture créée validée). Un refus annule toute l'écriture.
- **Contrôles** : seulement les lignes de classe 6 et 7 (400 sinon) ; axe, étiquette et clé cherchés dans la société (404 pour ceux d'une autre) ; étiquette ou clé d'un autre axe, axe deux fois sur une ligne : 400 ; une étiquette, une clé ou un axe archivé ne reçoit plus de nouvelle ligne (409), mais une étiquette archivée que la ligne a déjà se garde.
- **Droit** : `entries:update` en plus du droit de la route quand une ligne porte `analytics` (`POST /api/entries`, `create_draft_entry`).
- **Formulaire** : sous chaque ligne d'un compte de classe 6 ou 7, une liste par axe actif (axe non archivé avec une étiquette active) : « Aucune étiquette », les étiquettes, puis les clés avec leurs pourcentages (`EntryLineAnalytics`, `components/features/analytics/entry-line-analytics.tsx`). Affiché seulement avec le droit `entries:update` et un axe actif. En modifiant un brouillon, le formulaire lit `GET /api/entries/[id]/analytics` : une ligne qui a une seule étiquette sur un axe la montre choisie ; une ligne répartie entre plusieurs étiquettes montre sa répartition en lecture seule, avec un lien vers la page de l'écriture, et le formulaire n'envoie rien pour cet axe, si bien que la répartition est gardée (tant que la ligne garde son compte et son montant ; sinon elle la perd et la liste revient). Le formulaire envoie, pour chaque axe actif, l'étiquette ou la clé choisie, et en modification aussi les axes laissés sans étiquette. Si les étiquettes du brouillon ne se chargent pas, le formulaire n'en montre ni n'en envoie : elles restent inchangées.

## Import d'un fichier

API `POST /api/analytics/import` (multipart : `companyId`, `fiscalYearId`, `file`, `mode` `preview` ou `import`, `createMissingTags` `true`), bouton « Importer un fichier » de la page Axes analytiques (`components/features/analytics/analytic-import-dialog.tsx`). Lecture du fichier : `lib/analytics/import-csv.ts` ; rapprochement avec les livres et écriture : `lib/analytics/import-analytics.service.ts`.

- **Format** : un fichier CSV, une ligne par part d'une ligne d'écriture sur un axe, la première ligne étant l'en-tête :

  ```
  Écriture;Compte;Axe;Étiquette;Pourcentage
  42;606400;Projet;Chantier Lyon;60
  42;606400;Projet;Chantier Paris;40
  43;706000;Activité;Conseil;100
  ```

  | Colonne | Contenu |
  | --- | --- |
  | `Écriture` (requise) | Numéro de l'écriture dans l'exercice choisi à l'import (les numéros recommencent à 1 chaque exercice) ; un brouillon se désigne par son numéro provisoire `BR-...`. |
  | `Compte` (requis) | Numéro exact du compte de la ligne, de classe 6 ou 7. |
  | `Axe`, `Étiquette` (requis) | Noms, sans tenir compte des majuscules. |
  | `Pourcentage` ou `Montant` | La part : en pourcentage de la ligne (deux décimales au plus) ou en euros (positifs, quel que soit le sens de la ligne). Les deux colonnes peuvent être présentes, chaque ligne en remplit une. |
  | `Libellé`, `Montant ligne` (facultatifs) | Choisissent la ligne quand l'écriture en a plusieurs sur le compte : libellé de la ligne (sans tenir compte des majuscules), montant de la ligne en euros (sans signe). |

  Les en-têtes se lisent sans accents, majuscules ni ponctuation (« N° écriture », « Pourcentage (%) », « CompteNum ») ; les autres colonnes sont ignorées. Séparateur `;`, tabulation ou `,`, celui que l'en-tête emploie le plus (avec `,`, un montant à virgule se met entre guillemets). UTF-8 avec ou sans BOM ; Windows-1252 (export CSV d'Excel) est lu aussi. Nombres à la française (« 1 234,56 », « 33,33 % ») ou avec un point.
- **Une ligne d'écriture, un axe** : les lignes du fichier qui visent la même ligne d'écriture sur le même axe en forment la répartition, qui **remplace** celle de la ligne sur cet axe, comme `PUT /api/entries/[id]/analytics` ; les autres axes et les autres lignes ne changent pas. Les pourcentages font 100 %, ou les montants celui de la ligne. Mêmes contrôles que la page de l'écriture (`planEntryAllocations` de `set-entry-analytics.service.ts`) : classe 6 ou 7, étiquette de l'axe, une étiquette archivée ne reçoit pas de nouvelle ligne, part arrondie à zéro refusée, au plus 20 étiquettes par ligne et par axe. Une ligne refusée fait refuser les autres lignes de la même répartition.
- **Plusieurs lignes sur le compte** : refusé, sauf si `Libellé` ou `Montant ligne` désigne une seule ligne. Kledg ne répartit pas une même part sur plusieurs lignes : en montant, la part ne peut pas aller à deux lignes, et en pourcentage, étiqueter toutes les lignes du compte pourrait étiqueter une ligne que le fichier ne visait pas. Deux lignes de même compte, même libellé et même montant se font depuis la page de l'écriture.
- **Étiquettes manquantes** : refusées, sauf avec « Créer les étiquettes manquantes » (`createMissingTags`, droit `ledger:manage` en plus), qui les crée sur leur axe (pas sur un axe archivé, au plus 500 par axe), consignées `ANALYTIC_TAG_CREATE`. Un **axe** n'est jamais créé par un fichier.
- **Aperçu, puis import** : l'aperçu (`mode=preview`) n'écrit rien et répond, pour chaque ligne du fichier, `ok` ou le message d'erreur en français, avec les totaux (lignes à étiqueter, écritures, lignes déjà étiquetées ainsi, étiquettes à créer, lignes refusées). L'import (`mode=import`) relit le même fichier et refait tout le rapprochement dans sa transaction, sous les verrous : rien de l'aperçu n'est repris.
- **Tout ou rien** : une seule ligne refusée fait refuser l'import (400, les lignes refusées dans `details.rows`) ; sinon les étiquettes créées, les parts de toutes les écritures et leurs traces s'enregistrent dans une seule transaction. Verrous : celui des axes de la société (`kledg:analytic-axes:<société>`), puis les lignes des écritures visées (`FOR UPDATE`, dans l'ordre des identifiants), comme un enregistrement depuis la page d'une écriture.
- **Historique** : chaque écriture changée reçoit sa ligne `ANALYTIC_ALLOCATIONS_UPDATE` (parts avant et après), avec le fichier comme origine (`source: { kind: 'import', fileName }`) ; sa page affiche « par l'import du fichier ». L'import lui-même est consigné `ANALYTIC_IMPORT` (exercice, fichier, totaux).
- **Exercice clôturé** : refusé (409) à l'aperçu comme à l'import ; la base le refuse aussi (déclencheur `entry_line_allocations_guard`). L'exercice, les axes, les étiquettes et les écritures sont cherchés dans la société de la requête seulement : l'exercice d'une autre société répond 404, un axe ou une écriture d'une autre société est introuvable.
- **Limites** : 2 Mo et 5 000 lignes par fichier (au-delà, découper le fichier), 200 caractères par cellule, limite d'imports de l'utilisateur (`import`, 30 en 10 minutes, aperçus compris).

## Résultat par étiquette

API `GET /api/reports/analytic?companyId=&axisId=&fiscalYearId=&startDate=&endDate=&view=&crossAxisId=`, `GET /api/reports/analytic/export-excel` (mêmes paramètres) (`lib/analytics/get-analytic-report.service.ts`, calcul pur dans `lib/analytics/report.ts` et `lib/analytics/cross.ts`).

- **Écritures prises** : les mêmes que le compte de résultat, c'est-à-dire les écritures validées de l'exercice, sans l'écriture de clôture, sur les comptes de classe 6 et 7 (`validatedLines` de `lib/reports/ledger/aggregate.ts`). Les brouillons ne comptent pas. L'exercice en cours par défaut, en entier ou du jour au jour choisis.
- Pour chaque étiquette : ses **produits** (crédit moins débit des parts sur la classe 7), ses **charges** (débit moins crédit des parts sur la classe 6) et son **résultat** (produits moins charges), avec le détail par compte.
- **Sans étiquette** : ce qu'aucune étiquette de l'axe n'a reçu, compte par compte. Le total des lignes est donc le résultat du compte de résultat sur la même période.
- Une étiquette active sans montant apparaît à zéro ; une étiquette archivée n'apparaît que si elle a des montants sur la période.
- **Lignes d'un montant** : chaque ligne de la page (« Sans étiquette » comprise) ouvre le grand livre sur la même période (l'exercice quand le rapport le couvre en entier), filtré sur l'étiquette ou sur `tagId=none` (voir [Filtre du grand livre et de la balance](#filtre-du-grand-livre-et-de-la-balance)). Le grand livre filtré donne, compte par compte, les montants du détail de la ligne.
- **Excel** : deux feuilles, « Résultat par étiquette » et « Détail par compte », plus la feuille de la vue demandée (« Résultat par mois », « Comparaison N-1 », « Croisement ») ; fichier `Analytique_<axe>_<société>_<date>.xlsx`.

### Par mois

`view=monthly` ajoute `monthly` : le résultat de chaque étiquette pour chaque mois civil de la période (`months`, `yyyy-mm`), et le total de chaque mois. Les montants sont groupés par mois de la date de l'écriture dans la même requête que le total (comme `sumAccountTotalsByMonth`, dates à minuit UTC, donc le mois du jour civil quel que soit le fuseau de la base), et chaque mois est son propre résultat analytique (`buildAnalyticMonthly`) : les mois d'une ligne font son résultat sur la période, au centime. Une étiquette dont les mois s'annulent sur la période apparaît quand même.

### Comparé à l'exercice précédent

`view=compare` ajoute `comparison` : pour chaque étiquette, produits, charges et résultat de la période (N) et de la même période de l'exercice précédent (N-1), et la variation du résultat (N moins N-1). L'exercice précédent est celui de la société qui finit le plus tard avant le début de l'exercice. Sans dates, N-1 est cet exercice en entier ; avec des dates, ce sont les mêmes jours un an plus tôt (le 29 février devient le 28), ramenés dans les bornes de l'exercice précédent. Les étiquettes appartiennent à l'axe, pas à l'exercice : une étiquette est la même ligne les deux années. Sans exercice précédent, `previousFiscalYear` est `null` et la page le dit.

### Croisement de deux axes

`crossAxisId` (un autre axe de la société ; le même axe répond 400, l'axe d'une autre société 404) ajoute `cross` : la matrice des résultats de chaque paire (étiquette de l'axe, étiquette du second axe), avec « Sans étiquette » des deux côtés (toujours affichée, en dernier). Les totaux des lignes sont le résultat par étiquette de l'axe, les totaux des colonnes le résultat par étiquette du second axe, et le total le résultat de la période, au centime.

- **Part d'une ligne pour une paire** : une ligne de montant m (débit moins crédit) a sur l'axe A des parts x_a et sur l'axe B des parts y_b, chacune complétée par sa part « Sans étiquette » (m moins ce que les étiquettes ont reçu), si bien que chaque liste fait m. Sa part pour (a, b) est x_a × y_b / m.
- **Arrondi, ligne par ligne** (`crossSplitLine`) : chaque case prend la partie entière par défaut de sa valeur exacte (en entiers longs, sans virgule flottante) ; il manque alors à chaque ligne a et à chaque colonne b un nombre entier de centimes. Ces centimes vont, un au plus par case, aux cases de cette ligne et de cette colonne qui avaient une fraction, la plus grande fraction d'abord (plus fort reste). Quand les plus fortes fractions ne suffisent pas à servir à la fois chaque ligne et chaque colonne, un chemin augmentant déplace un centime d'une case à une autre de la même ligne pour servir la colonne qui manque encore (une telle répartition existe toujours : les fractions exactes en sont une, et le polytope de transport a des sommets entiers). Chaque case est donc sa valeur exacte arrondie au centime inférieur ou supérieur, ses cases d'une ligne font exactement x_a et celles d'une colonne exactement y_b. Sommées sur les lignes d'écriture, les lignes de la matrice redonnent le résultat par étiquette de l'axe A et ses colonnes celui de l'axe B, sans écart d'arrondi.
- **Calcul borné** : les lignes sans part sur aucun des deux axes vont en entier à (sans étiquette, sans étiquette), sommées par PostgreSQL. Les autres sont lues par paquets de 2 000 (`CROSS_BATCH_SIZE`, par identifiant de ligne) avec leurs parts sur les deux axes, réparties puis additionnées : la mémoire ne dépend pas de la taille de l'exercice. Mêmes lignes que le résultat par étiquette (écritures validées, sans l'écriture de clôture, comptes de classe 6 et 7).
- Le résultat d'une case est l'opposé de son montant signé (les produits sont des crédits, les charges des débits), comme le résultat d'une étiquette.

## Budget par étiquette

Une étiquette (un projet) peut avoir son budget pour un exercice, à côté de celui de l'entreprise, comparé à la part des écritures qu'elle a reçue : [budget](budget.md#budget-dune-étiquette-projet). Le widget « Projets suivis » du [tableau de bord](tableau-de-bord.md) donne, pour chaque étiquette qui a un budget, son résultat à date face au prévu. Une étiquette ou un axe qui a un budget ne se supprime pas (409).

## Droits

| Action | Droit |
| --- | --- |
| Créer, renommer, archiver, supprimer un axe, une étiquette ou une clé, y compris une étiquette créée depuis la page d'une écriture | `ledger:manage` |
| Donner des étiquettes à une règle d'affectation | `ledger:manage` (droit des règles) |
| Lire les axes et les étiquettes d'une écriture, d'une facture ou d'une note de frais | `entries:read` |
| Lister les lignes à étiqueter | `entries:read` |
| Changer les étiquettes d'une écriture, d'une facture ou d'une note de frais, étiqueter des lignes en une fois | `entries:update` |

| Changer les étiquettes d'une écriture, d'une facture ou d'une note de frais | `entries:update` |
| Importer des étiquettes d'un fichier | `entries:update`, et `ledger:manage` pour créer les étiquettes manquantes |
| Résultat par étiquette | `reports:read` |
| Export Excel | `reports:export`, dans la limite d'exports de l'utilisateur |

## MCP

`list_analytic_axes`, `list_lines_to_tag` et `get_entry_analytics` (droit `entries:read`), `get_analytic_report` (droit `reports:read`, `detail` pour les comptes, `view` `total`, `monthly` ou `compare`, `crossAxisId` pour la matrice de deux axes) : montants en euros, parts aussi en pourcentage de la ligne. `export_report` avec `analytic_excel` et `axisId` (et `view`, `crossAxisId`) renvoie le fichier Excel.

Avec l'accès Lecture et brouillons (`kledg:write`), comme les routes : `create_analytic_axis` et `create_analytic_tag` (droit `ledger:manage`), `manage_analytic_axes` (renommer, archiver, rétablir ou supprimer un axe ou une étiquette, droit `ledger:manage`), `manage_analytic_keys` (créer, modifier, archiver, rétablir ou supprimer une clé, droit `ledger:manage`), `set_entry_analytics` (droit `entries:update`, parts en euros ou en pourcentage, ou `keyId`), `tag_lines` (une étiquette ou une clé pour des lignes de plusieurs écritures, droit `entries:update`), `apply_rule_analytics` (les étiquettes d'une règle aux écritures déjà créées, droit `entries:update`), `analytics` par ligne dans `create_draft_entry` et `update_draft_entry` (une étiquette ou une clé par axe, droit `entries:update`), `set_document_analytics` (étiquettes d'une facture ou d'une note de frais ; sans `analytics`, lecture). `get_trial_balance` et `get_ledger_report` prennent `axisId` et `tagId` (`none` pour les lignes sans étiquette de l'axe). `list_analytic_axes` donne les clés de chaque axe. `create_rule` et `update_rule` (accès complet) prennent `analytics`. Ces outils ne touchent jamais les écritures. Voir [mcp.md](mcp.md).

## Hors de cette version

- Pas de widget distinct par projet : un seul widget, « Projets suivis », les liste (cinq au plus, les autres dans Budget).
- Pas d'étiquette par ligne de facture ou de note de frais : une par axe pour tout le document, à détailler ensuite sur l'écriture.
- Pas de colonnes analytiques dans le FEC ni dans les autres exports.
- Pas de lien d'une case de la matrice croisée, d'un mois ou d'une colonne N-1 vers ses lignes : le grand livre filtre sur une étiquette d'un seul axe, sur la période choisie. Le lien est sur chaque ligne de la vue par étiquette.
