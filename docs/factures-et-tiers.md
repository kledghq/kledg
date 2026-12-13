# Factures et tiers

Le guide d'utilisation (tiers, saisie d'une facture, numérotation des factures de vente, création dans Qonto, comptabilisation, règlements, TVA sur les encaissements, import Qonto, facturation électronique) est sur le site : [Les factures et les tiers](https://www.kledg.com/fr/docs/ventes-et-achats/les-factures-et-les-tiers) et [Faire ses factures clients avec Qonto](https://www.kledg.com/fr/docs/ventes-et-achats/factures-clients-avec-qonto). Cette page décrit le fonctionnement technique : code, API, règles de calcul, droits et limites d'implémentation.

Le journal des achats et des ventes : les clients et fournisseurs (tiers), les factures reçues et émises enregistrées avec leurs lignes et leur TVA par taux, leur comptabilisation, leurs règlements venus de la banque, et leur import depuis Qonto. Kledg **enregistre** les factures, il ne les émet pas et ne les envoie pas. Code : `lib/tiers`, `lib/invoices`, `lib/integrations/providers/qonto/invoicing.ts`.

## Tiers

Page **Factures, Tiers** (`/tiers`), API `GET|POST /api/tiers`, `GET|PATCH|DELETE /api/tiers/[id]`, `POST /api/tiers/attach-auxiliary`, `GET /api/reports/tiers-flows` ([flux de l'exercice](#flux-de-lexercice)), outils MCP `list_tiers` et `get_tiers_flows`.

- **Client ou fournisseur**, propre à une société : nom, SIREN et SIRET (clé de Luhn vérifiée, exception de La Poste comprise), numéro de TVA intracommunautaire (clé vérifiée pour un numéro français, forme pour les autres), e-mail, adresse (une adresse de la société, supprimée avec le dernier lien qui l'utilise), notes.
- **Compte auxiliaire** (FEC `CompAuxNum`, LPF art. A47 A-1) : unique dans la société, C00001, C00002... pour les clients, F00001... pour les fournisseurs quand il n'est pas saisi. C'est lui qui relie le tiers aux lignes d'écriture : le lettrage, la balance auxiliaire et la balance âgée regroupent les lignes par compte auxiliaire et affichent le nom du tiers. Une fois que le tiers porte des factures, son compte auxiliaire ne change plus (les écritures passées ne sont jamais réécrites) et le tiers ne se supprime plus.
- **Comptes par défaut** : compte collectif (411 pour un client, 401 pour un fournisseur, ou un autre compte 41 ou 40, 404 pour les fournisseurs d'immobilisations par exemple), compte de charge (classe 6 ou 2) ou de produit (classe 7) proposé sur les lignes, taux de TVA proposé.
- **Délai de paiement** propre au tiers, sinon celui de la société ([lettrage et tiers](lettrage-et-tiers.md#balance-âgée)) : 60 jours ou 45 jours fin de mois en règle générale (Code de commerce art. L441-10, I, al. 2 et 3) ; un délai plus long, permis par les délais sectoriels (L441-11) ou à l'export (L441-12), s'enregistre avec un avertissement, jusqu'à 365 jours (vérifié à l'enregistrement et par une contrainte de la base). La balance âgée l'applique aux factures du tiers. Un fournisseur peut porter le secteur de ses ventes dont le délai maximal est plus court (L441-11, II), confronté à son délai et à l'échéance de ses factures.
- **Créer depuis les écritures** : crée un tiers pour chaque compte auxiliaire déjà porté par des lignes des comptes 40 et 41 (import FEC par exemple), nommé d'après le libellé des lignes. Aucune ligne n'est modifiée ; un numéro déjà relié à un tiers est laissé tel quel ; un numéro présent à la fois sur des comptes clients et fournisseurs est signalé, jamais deviné. Relancer l'opération ne crée rien de plus.
- Droits : lecture `entries:read`, création `entries:create`, modification `entries:update`, suppression `entries:delete`.

### Flux de l'exercice

En tête de la page Tiers, la carte « Clients et fournisseurs de l'exercice » dessine un diagramme de flux d'un exercice (choisi dans la carte, l'exercice en cours par défaut) : à gauche les clients qui facturent vers la société, à droite les fournisseurs vers lesquels elle paie, l'épaisseur suivant le montant. API `GET /api/reports/tiers-flows?companyId=&fiscalYearId=`, outil MCP `get_tiers_flows`, droit `reports:read`. Code : `lib/reports/third-parties/tiers-flows.ts`.

- **Montants** : TTC, sur les écritures validées de l'exercice. Une ligne d'un compte 411 compte quand son écriture a aussi une ligne de produit (classe 7) ; une ligne d'un compte 401, quand son écriture a une ligne de charge (classe 6) ou d'immobilisation (classe 2). Les règlements (banque), les brouillons et l'écriture d'à-nouveaux (journal AN) ne comptent pas ; un avoir passe en déduction. Client : débit moins crédit de ses lignes ; fournisseur : crédit moins débit.
- **Tiers** : regroupés par compte auxiliaire, nommés d'après le tiers enregistré, sinon le libellé des lignes ; les lignes sans compte auxiliaire forment un groupe « Sans compte auxiliaire ». Seuls les montants positifs apparaissent. Les 8 plus importants de chaque côté sont dessinés, les autres réunis en « Autres clients (N) » ou « Autres fournisseurs (N) ».
- **Lecture** : clients et fournisseurs ont chacun leur couleur, nommée dans la légende ; l'infobulle donne le montant et la part du côté. « Lire les flux en texte » donne tous les montants et parts en deux tableaux. La page n'est pas listée en mode simple.

## Factures

Pages **Factures, Factures d'achat** (`/invoices/purchases`) et **Factures de vente** (`/invoices/sales`), fiche d'une facture (`/invoices/[id]`). API `GET|POST /api/invoices`, `GET|PATCH|DELETE /api/invoices/[id]`, `PATCH /api/invoices/[id]/lines`. Outils MCP `list_invoices`, `get_invoice` et, en contrôle total, `create_draft_invoice`.

- **Une facture** : tiers (un client pour une vente, un fournisseur pour un achat), numéro, date, échéance, date de livraison ou de réalisation, type (facture 380, avoir 381 ou facture d'acompte 386, codes UNTDID 1001), libellé, lignes.
- **Date de livraison ou de réalisation** (facultative, `deliveryDate`, EN 16931 BT-72 ; « Date de versement de l'acompte » pour une facture d'acompte) : le jour où le bien a été livré ou la prestation réalisée. Une facture de vente dont cette date diffère de sa date porte la mention « Date de livraison ou de fin d'exécution de la prestation : … » (CGI ann. II art. 242 nonies A, I, 10°, [LEGIARTI000050811276](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000050811276)), donnée sur la fiche (`deliveryMention`), à reporter sur le document émis. Sur un achat en autoliquidation, elle date la TVA due par la société (voir [Comptabilisation](#comptabilisation)). Une date plus de dix ans avant la facture ou plus d'un an après est refusée (erreur de saisie probable). Outil MCP `create_draft_invoice` : argument `deliveryDate`.
- **Lignes** (CGI ann. II art. 242 nonies A, I, 8°) : désignation, quantité (trois décimales), prix unitaire hors taxe, taux de TVA propre à chaque ligne, compte, nature (bien ou prestation), immobilisation pour un achat. Une facture porte autant de taux que nécessaire. Seuls les taux français sont acceptés sur une facture saisie (20, 13, 10, 8,5, 5,5, 2,1, 1,75, 1,05, 0,9 et 0 %, CGI art. 278 à 281 nonies, 296 et 297) ; une société en franchise en base (CGI art. 293 B) ne facture pas de TVA.
- **Vente exonérée de formation** (CGI art. 261, 4, 4° a) : une ligne à 0 % peut être marquée « Exonérée, formation ». La facture porte alors la mention exigée par l'article 242 nonies A, I, 12° de l'annexe II du CGI, « Exonération de TVA, article 261, 4, 4° a du CGI » par défaut ou le texte de la société (page Factures de vente), en nommant les lignes exonérées d'une facture mixte ; jamais sur une ligne taxée. Kledg n'émet pas de facture : la mention est donnée sur la fiche et par l'API, à reporter sur le document émis. Une contrainte de la base refuse une exonération sur une ligne qui n'est pas à 0 %.
- **Numéro** : unique dans la société pour une facture de vente (numérotation chronologique et continue, CGI ann. II art. 242 nonies A, I, 7°), donné par Kledg, par Qonto ou saisi selon la [numérotation](#numérotation-des-factures-de-vente) ; unique par fournisseur pour une facture d'achat, saisi tel qu'il figure sur la facture du fournisseur.
- **Échéance** : celle saisie, ou la date de la facture plus le délai du tiers, sinon celui de la société. Une échéance saisie à la main au-delà de la règle générale (60 jours après la facture, ou 45 jours fin de mois sous l'une ou l'autre des lectures admises, la plus tardive des trois dates, Code de commerce art. L441-10) est acceptée : une facture de vente porte alors un avertissement (`dueDateWarning`) qui rappelle les cas où la loi le permet (L441-11, L441-12, loi étrangère) ; une facture d'achat garde l'échéance écrite par le fournisseur. Une échéance au-delà du plafond du secteur enregistré (L441-11, II : celui de la société pour une vente, celui du fournisseur pour un achat, [lettrage et tiers](lettrage-et-tiers.md#balance-âgée)) ajoute un avertissement. Une échéance plus d'un an après la facture est refusée (erreur de saisie probable).
- **Statut**, déduit et jamais enregistré : brouillon (aucune écriture), comptabilisée, payée partiellement, payée (voir Règlements), passée en perte (voir [Passage en perte](#passage-en-perte)). Une facture se modifie et se supprime tant qu'elle est en brouillon.

### Numérotation des factures de vente

Source : CGI ann. II art. 242 nonies A, I, 7° (« un numéro unique basé sur une séquence chronologique et continue ») et BOFiP BOI-TVA-DECLA-30-20-20-10 (version du 18 octobre 2013), § 70 à 100 : la numérotation peut se faire par séries distinctes quand les conditions d'exercice de l'activité le justifient (§ 80, par exemple plusieurs modalités d'émission des factures, § 100) ; chaque série est chronologique au fur et à mesure de l'émission, continue, et deux factures émises la même année ne portent jamais le même numéro ; un préfixe distinct par série est conseillé (§ 90). Un avoir est une facture : il a son numéro, dans la série des factures ou dans la sienne.

**Réglage** (Informations, carte « Numérotation des factures » ; `GET|PUT /api/companies/[id]/invoice-numbering`, droits `settings:read` et `settings:update` ; MCP `get_company_settings` et `update_company_settings`, section `invoice_numbering`), enregistré dans `companies.invoiceNumbering` (JSON, `lib/invoices/numbering/settings.ts`) avec une entrée du journal d'audit (`UPDATE_INVOICE_NUMBERING`, avant et après) :

| Option | Valeurs | Par défaut |
| --- | --- | --- |
| Numérotation | automatique (Kledg) ou saisie (la société numérote ailleurs) | automatique pour une société créée depuis cette version ; saisie pour une société qui existait avant (voir plus bas) |
| Format | préfixe (20 caractères au plus : lettres, chiffres, `- / _ .`), année sur 4 ou 2 chiffres ou sans année, mois facultatif, séparateur (`-`, `/`, `_`, `.` ou aucun), chiffres de la séquence (1 à 9, complétés par des zéros ; au-delà le numéro s'allonge, il n'est jamais coupé) | `F{YYYY}-{SEQ:4}`, soit F2026-0001 |
| Remise à 1 | chaque année civile, à chaque exercice (l'année imprimée est celle de la fin de l'exercice), ou jamais | chaque année civile |
| Avoirs | dans la série des factures, ou dans leur propre série avec leur préfixe | série des factures, préfixe A |
| Prochain numéro | reprise de la séquence de la période en cours pour une société venant d'un autre outil : seulement à la hausse, jamais sur un numéro déjà donné ou déjà enregistré ; seulement avant le premier numéro donné par Kledg dans la période, et juste après le plus haut numéro déjà enregistré quand il y en a, pour ne jamais laisser de trou (CGI ann. II art. 242 nonies A, I, 7° : séquence chronologique et continue) | |
| Créer dans Qonto | voir [création dans Qonto](#création-dans-qonto) | oui quand la connexion Qonto le permet |

Une remise à 1 exige l'année dans le format (sinon deux factures porteraient le même numéro) ; l'aperçu du réglage montre le format et le prochain numéro.

**Attribution** (`lib/invoices/numbering/series.ts`, `post-invoice.service.ts`) :

- Une facture de vente numérotée par Kledg est enregistrée **sans numéro** (« Numéro attribué à l'émission », avec le prochain numéro prévu à titre indicatif). Elle reçoit le numéro suivant de sa série **quand elle est comptabilisée**, dans la transaction qui crée son écriture. Supprimer un brouillon ne laisse donc aucun trou.
- Le compteur de chaque série et période est une ligne de `invoice_number_counters` (société, série, période ; sécurité au niveau des lignes par société). La comptabilisation prend le verrou consultatif `kledg:invoice-number:<société>` (le même que le contrôle d'unicité d'un numéro saisi), puis verrouille la ligne du compteur (`SELECT ... FOR UPDATE`) et la met à jour : deux comptabilisations simultanées s'attendent et reçoivent deux numéros consécutifs ; une comptabilisation refusée ou annulée annule aussi la mise à jour du compteur et ne consomme aucun numéro.
- Chronologie : une facture datée d'avant une facture déjà numérotée de la même période est refusée (« Datez-la du ... au plus tôt »), jamais numérotée après elle.
- Une facture numérotée garde son numéro : supprimer son écriture en brouillon la ramène en brouillon avec son numéro, sa date et son type ne changent plus, et elle ne se supprime pas (un avoir l'annule).
- Kledg ne produit pas le document de la facture : le numéro donné à la comptabilisation est celui à porter sur la facture envoyée au client (ou utilisez la création dans Qonto, qui produit le PDF).

**Sociétés existantes** : la migration `20261115090000_invoice_numbering` les passe en numérotation saisie (`{"mode": "MANUAL", "legacy": true}`), pour ne rien changer sous leurs pieds ; Informations et la page Factures de vente les invitent à configurer la numérotation automatique, jusqu'à ce que le réglage soit enregistré. Une société créée ensuite numérote automatiquement (réglage vide, F{YYYY}-{SEQ:4}).

**Factures existantes** : elles gardent leur numéro (migration `20261115090000_invoice_numbering` : origine `QONTO` pour les factures importées, `MANAGEMENT_FEES` pour les factures de frais de gestion, `MANUAL` pour les autres). Le compteur d'une période est créé à la première comptabilisation, après le plus grand numéro de même format déjà enregistré dans la société pour cette période (lu par une expression régulière construite depuis le format), ou au prochain numéro réglé s'il est plus grand. Un numéro déjà pris n'est jamais redonné.

**Origine du numéro** (`invoices.origin`, affichée dans la liste et sur la facture) :

| Origine | Numéro |
| --- | --- |
| `AUTO` | Série de Kledg, donné à la comptabilisation |
| `MANUAL` | Saisi : factures d'achat, ou ventes d'une société qui numérote ailleurs (unicité vérifiée comme avant) |
| `RECORDED` | « Enregistrer une facture déjà émise » : facture émise avant Kledg ou ailleurs, numéro saisi, pièce jointe possible, jamais envoyée à Qonto. Elle ne prend ni ne décale la séquence : un numéro du format de la série de Kledg, dans une période où la série a commencé et au-delà de son dernier numéro, est refusé (Kledg le donnerait plus tard) ; dans une période où la série n'a pas commencé, c'est de l'historique, et la série commencera après lui. Date passée possible, avec les règles des exercices et périodes clôturés à la comptabilisation |
| `QONTO` | Numéro de Qonto (facture créée dans Qonto par Kledg, ou importée) : jamais modifié |
| `MANAGEMENT_FEES` | Série de la convention de frais de gestion |

Le choix se fait dans le formulaire (« Émission » : Créer la facture dans Qonto, Numéroter dans Kledg, Enregistrer une facture déjà émise), par l'API (`numbering` : `qonto`, `kledg`, `recorded` ; absent : le réglage de la société) et par l'outil MCP `create_draft_invoice` (même champ). En numérotation automatique, un numéro envoyé sans `recorded` est refusé (400).

**Frais de gestion** : leurs factures gardent la série de leur convention, `<préfixe>-<année>-<numéro>` (FG-2026-001, [frais de gestion](frais-de-gestion.md)). C'est une série distincte admise (§ 80 et 90 : préfixe propre, usage justifié par la convention) ; elle est numérotée à la génération, sous le verrou de la convention, et ne tire pas de numéro dans la série de la société. Les unifier aurait demandé de numéroter ces factures à la comptabilisation et de changer la génération et son idempotence : décision de les garder à part.

### Création dans Qonto

Pour une société connectée à Qonto, une nouvelle facture de vente est **créée d'abord dans Qonto** (réglage « Créer les factures de vente dans Qonto », activé par défaut quand la connexion le permet) : Qonto lui donne son numéro et son PDF, Kledg la garde, la montre « Créée dans Qonto » et la comptabilise comme toute facture, avec le numéro de Qonto. La numérotation de Kledg s'applique aux sociétés sans Qonto, ou quand le réglage est désactivé. `lib/invoices/create-in-qonto.service.ts`.

Points d'accès, vérifiés dans la référence publique de l'API Business de Qonto le 5 octobre 2026 ; le tableau [Endpoints access](https://docs.qonto.com/get-started/business-api/authentication/introduction) les ouvre à la clé API que Kledg enregistre déjà :

| Point d'accès | Portée OAuth | Usage |
| --- | --- | --- |
| `GET /v2/organization` | `organization.read` | IBAN du compte principal, imprimé sur la facture (`payment_methods.iban`, obligatoire) |
| `GET /v2/clients?filter[...]` | `client.read` | Retrouver le client d'un tiers (SIRET, SIREN, TVA ou nom exact) |
| [`POST /v2/clients`](https://docs.qonto.com/api-reference/business-api/clients/create-a-client) | `client.write` | Créer le client (devise EUR, langue fr, adresse de facturation obligatoire) ; son identifiant est gardé sur le tiers |
| [`POST /v2/client_invoices`](https://docs.qonto.com/api-reference/business-api/expense-management/client-quotes-notes/client-invoices/create-a-client-invoice) | `client_invoice.write` | Créer la facture : client, dates, devise, IBAN, lignes (titre de 40 caractères, quantité, prix unitaire, taux en fraction « 0.2 ») ; statut `unpaid` (finalisée), numéro donné par Qonto quand sa numérotation automatique est active (réglage par défaut de Qonto) |
| `GET /v2/client_invoices?filter[created_at_from]` | `client_invoices.read` | Retrouver une facture dont la réponse s'est perdue |

- **Jamais deux fois** : l'[en-tête d'idempotence de Qonto](https://docs.qonto.com/get-started/general/idempotent-requests) n'est pas proposé sur ces points d'accès. Kledg enregistre donc la facture (origine `QONTO`, sans numéro, demande en attente) avant de l'envoyer. Qonto refuse (4xx) : rien n'existe chez Qonto, l'enregistrement est supprimé et l'erreur dite en français. Qonto ne répond pas (délai, 5xx) : la facture reste « en attente de Qonto », ne se comptabilise ni ne se supprime ; **Reprendre la création dans Qonto** (`POST /api/invoices/[id]/qonto`, MCP `manage_invoice` action `resume_qonto`) cherche d'abord chez Qonto une facture créée depuis la demande pour le même client, la même date, le même total et le même nombre de lignes, et ne l'envoie à nouveau que si elle n'existe pas ; la reprise est réservée (une seule à la fois). L'import Qonto complète aussi une facture en attente au lieu de l'importer une seconde fois.
- **Brouillon ou facture finalisée** : « Facture finalisée dans Qonto » (par défaut, numérotée tout de suite par Qonto) ou « Brouillon dans Qonto » (API `qontoStatus` : `finalized` ou `draft`, même champ dans `create_draft_invoice`). La création d'un brouillon (`status: draft`) est ouverte à la clé API ; la référence ne dit pas si Qonto numérote un brouillon, Kledg ignore donc tout numéro d'un brouillon. Le brouillon reste un brouillon dans Kledg (`qontoDraft`), sans numéro et non comptabilisable ; une fois finalisé dans Qonto (même identifiant), l'import Qonto le retrouve par son identifiant, lui donne son numéro et ses montants et garde les comptes choisis dans Kledg. Il peut être supprimé de Kledg (son brouillon reste alors dans Qonto).
- Après création, Qonto fait foi : montants du document (les comptes choisis dans Kledg restent sur les lignes), pas de modification ni de suppression dans Kledg (un avoir l'annule).
- **Droits** : si Qonto refuse la connexion (401 ou 403), Kledg enregistre la raison (« Qonto refuse la création de factures avec cette connexion »), numérote les factures lui-même et l'affiche dans le réglage et le formulaire ; enregistrer de nouveau la numérotation efface ce refus. Avec une clé API, la référence ouvre la création d'une facture finalisée ou en brouillon ; la finalisation d'un brouillon (« Finalize a client invoice ») et la création d'un avoir (« Create a credit note ») ne figurent pas dans le tableau des points d'accès ouverts à une clé API (leurs pages citent pourtant la clé) : Kledg ne les appelle pas, un brouillon se finalise dans Qonto et les avoirs sont numérotés par Kledg.
- Les factures déjà émises (`recorded`) et les avoirs ne sont jamais envoyés à Qonto.

### Arrondis

Tous les montants sont des centimes entiers ; les taux sont en points de base (2000 pour 20 %). Règle (`lib/invoices/amounts.ts`, la même dans le formulaire et sur le serveur) :

1. **Ligne** : total hors taxe = quantité x prix unitaire, arrondi au centime, la demie au centime supérieur (arrondi commercial).
2. **TVA par taux** : sur la somme des totaux hors taxe des lignes de ce taux, arrondie de la même façon, jamais ligne par ligne. L'article 242 nonies A, I, 11° de l'annexe II du CGI exige « par taux d'imposition, le total hors taxe et la taxe correspondante » : le montant légal de TVA est celui du détail par taux, et l'arrondir une fois par taux garde la taxe égale au taux appliqué à la base. C'est aussi la règle de la norme EN 16931 (BR-CO-17), si bien qu'une facture Factur-X, UBL ou CII importée plus tard donne les mêmes montants. Exemple : trois lignes de 0,10 € à 5,5 % donnent 0,02 € de TVA (0,30 € x 5,5 % = 0,0165 €), et non 0,03 €.
3. **Total TTC** = somme des bases + somme des TVA.

Les totaux envoyés par un client de l'API sont ignorés : le serveur les recalcule. Une facture importée garde les montants du document (voir Qonto).

## Comptabilisation

Bouton **Comptabiliser**, `POST /api/invoices/[id]/post` (droit `entries:create`) ; `DELETE` supprime l'écriture tant qu'elle est en brouillon et qu'aucun règlement n'est enregistré (droit `entries:delete`).

La facture crée une **écriture en brouillon** datée du jour de la facture, au journal des achats (AC) ou des ventes (VE), par le chemin unique de création des écritures (`createEntryInTx` : équilibre au centime, journal et comptes de la société, exercice ouvert contenant la date). Comptes du PCG (art. 1121-1, liste des comptes) :

| | Achat | Vente |
| --- | --- | --- |
| Tiers | 401 (ou le compte collectif du tiers) au crédit, TTC, avec le compte auxiliaire | 411 au débit, TTC, avec le compte auxiliaire |
| Lignes | Classe 6 (ou 2 pour une immobilisation) au débit, HT, une ligne par ligne de facture | Classe 7 au crédit, HT ; sans compte : 706 pour une prestation, 707 pour un bien |
| TVA | 44566 « TVA sur autres biens et services » au débit, par taux ; 44562 « TVA sur immobilisations » pour les immobilisations ; 44588 « TVA déductible en attente de paiement » pour les prestations, sauf fournisseur ayant opté pour les débits | 44571 « TVA collectée » au crédit, par taux ; 44574 pour les prestations sous le régime des encaissements |

- **Exercice** : celui qui contient la date de la facture, et lui seul. Aucun exercice ne la contient : refus (400) ; il est clôturé : refus (409). Kledg ne se rabat jamais sur un autre exercice.
- **Comptes** : cherchés dans le plan de comptes de cet exercice et de cette société, jamais reçus comme identifiants. Un code saisi doit exister tel quel ; un compte par défaut (401, 411, 44566, 706...) est trouvé par sa racine (401, puis 401000, puis le premier sous-compte). Un compte absent : refus avec le compte à créer.
- **Avoir** (381) : les mêmes lignes, sens inversés.
- **Facture d'acompte** (386, bouton **Acompte** du formulaire, argument `deposit` de `create_draft_invoice`) : ni produit ni charge, ses lignes hors taxe vont au **4191** « Clients - Avances et acomptes reçus sur commandes » (vente), au **4091** « Fournisseurs - Avances et acomptes versés sur commandes » (achat) ou au **238** pour une immobilisation (PCG art. 1121-1), quel que soit le compte des lignes. Sa TVA est exigible à l'encaissement de l'acompte, pour une livraison de biens depuis le 1er janvier 2023 comme pour une prestation (CGI art. 269, 2, a, [LEGIARTI000044983827](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000044983827) : « en cas de versement préalable d'un acompte, la taxe devient exigible au moment de son encaissement » ; CIBS art. L214-2 à compter de 2027), et déductible chez l'acheteur au même moment : toute la TVA d'une facture d'acompte attend au 44574 (vente) ou au 44588 (achat) et passe en 44571 ou 44566 avec le règlement, comme celle des prestations (une prestation sous l'option pour les débits reste taxée à la facture). Une facture d'acompte est numérotée dans la série des factures ; elle ne se crée pas dans Qonto, ne se passe pas en perte et ne porte pas l'autoliquidation d'une acquisition intracommunautaire (un acompte ne rend pas cette TVA exigible, CGI art. 269, 2, d). **Non fait** : la facture définitive ne déduit pas l'acompte ; passez l'écriture qui solde le 4191 ou le 4091 et reprend la TVA de l'acompte (la fiche le rappelle).
- **Autoliquidation et date de livraison** : la TVA d'une acquisition intracommunautaire est exigible le 15 du mois qui suit la livraison, ou à la facture si elle est antérieure (CGI art. 269, 2, d ; CIBS art. L214-3), celle d'une prestation d'un fournisseur établi hors de France à sa réalisation (CGI art. 269, 2, b bis ; CIBS art. L214-7). Quand la date de livraison de la facture d'achat place ce jour dans un mois antérieur à celui de la facture, Kledg passe la TVA autoliquidée (due au 4452, déduite au 44566 ou 44562, la part non déductible en charge) dans une **seconde écriture en brouillon au journal OD**, datée de ce jour, dans l'exercice qui le contient, liée à la facture (`vatDueEntryId`) : la déclaration de TVA de cette période la lit. Si aucun exercice ouvert ni période ouverte ne contient ce jour, la TVA reste dans l'écriture de la facture et la fiche dit de la déclarer sur la bonne période. Décomptabiliser la facture supprime aussi ce brouillon, et est refusé une fois l'écriture de TVA validée. L'autoliquidation interne (sous-traitance du BTP...) reste au sous-compte 44526 dans l'écriture de la facture.
- **Franchise en base** (CGI art. 293 B) : la TVA d'un achat n'est pas déductible, elle s'ajoute à la charge de chaque ligne.
- **Un taux partagé** entre deux comptes de TVA (une immobilisation et une fourniture au même taux) : la TVA du taux se répartit au prorata des bases, le reste au centime sur la plus grosse, pour que les lignes de TVA fassent exactement la TVA du document.
- Une facture se comptabilise une fois : la ligne de la facture est verrouillée pendant la comptabilisation (deux clics simultanés donnent une écriture et un refus). Supprimer l'écriture en brouillon depuis Écritures ramène la facture en brouillon. Une écriture validée se corrige par contre-passation (PCG art. 1031-3). Une facture dont un règlement a été confirmé dans les recettes à vérifier du mode simple ne peut être ni décomptabilisée depuis la facture ni supprimée tant que ce rapprochement n'est pas annulé ([catégories simples](categories-simples.md#recettes-à-vérifier)).
- Taux étranger (facture importée d'un fournisseur européen) : refus, la TVA étrangère ou l'autoliquidation se saisit à la main.

### TVA sur les encaissements (CGI art. 269, 2, c)

La TVA d'une prestation de services est exigible à l'encaissement du prix ; la société peut opter pour la payer d'après les débits (l'option figure alors sur ses factures, CGI ann. II art. 242 nonies A, I, 11° bis). Les livraisons de biens sont taxées à la livraison (art. 269, 2, a).

- L'option se règle dans **Informations**, avec les régimes de TVA (`GET|PUT /api/companies/[id]/vat-settings`, droit `settings:update`) ; la page **Factures de vente** en montre le résumé avec un lien vers le réglage. Par défaut : TVA sur les encaissements. Les lignes d'écriture des règles d'affectation ont leur propre indicateur de TVA sur les débits, qui devrait reprendre ce réglage par défaut.
- Sans option, la TVA des lignes « prestation » d'une facture de vente va au compte **44574 « TVA collectée en attente d'encaissement »**, subdivision du 4457 que la société crée dans son plan de comptes (Kledg le demande s'il manque). Le 44587 n'est pas utilisé : le PCG le réserve aux factures à établir.
- À chaque règlement enregistré sur la facture, Kledg crée une **écriture en brouillon au journal OD**, datée du règlement et dans son exercice : 44574 au débit, 44571 au crédit, pour la TVA du règlement (TVA en attente x règlement / TTC, arrondie au centime ; le règlement qui solde la facture prend le reste, de sorte que les virements font exactement la TVA en attente). Retirer le règlement supprime ce brouillon. Une facture lettrée dans Lettrage (à la main ou automatiquement) sans que son règlement ait été enregistré reçoit le même virement pour la TVA encore en attente, daté du dernier règlement du lettrage, avec ce règlement enregistré sur la facture (`lib/invoices/vat-transfer.ts`). Un jour dans une période clôturée passe au premier jour ouvert, le jour du règlement en date de pièce. Une facture lettrée avec un avoir du même tiers (avoir déduit avant paiement, ou porté au solde client Stripe puis utilisé par une facture suivante) est réglée par compensation : le prix est payé, et la réduction de l'avoir rendue, le jour où le dernier document du lettrage existe. La TVA encore en attente de chacun (le reste de la facture, toute celle de l'avoir, en sens inverse) passe alors en 44571 à la date de la dernière écriture du lettrage (CGI art. 269, 2, c, paiement par compensation ; art. 272, 1, réduction du prix une fois rendu), le règlement enregistré sur sa propre ligne client du lettrage. De même pour un achat (44588 vers 44566). Si le lettrage n'a ni règlement libre ni avoir (un même règlement pour plusieurs factures), la déclaration de TVA signale les factures payées dont la TVA attend encore en 44574.
- Achats (#120) : la TVA d'une prestation achetée n'est déductible qu'une fois payée (CGI art. 271, I, 2 : le droit à déduction naît quand la taxe devient exigible chez le fournisseur, à l'encaissement, art. 269, 2, c ; BOI-TVA-DED-20-10-20). Sans autre indication, la TVA des lignes « prestation » d'une facture d'achat va au compte **44588 « TVA déductible en attente de paiement »**, subdivision du 4458 « taxes à régulariser ou en attente » (PCG art. 1131-1), que Kledg crée dans l'exercice s'il manque. Le règlement enregistré sur la facture, ou le lettrage qui la solde, la vire au 44566 à la date du paiement, par le même mécanisme que les ventes. Un fournisseur qui a opté pour les débits (mention de ses factures) se coche sur sa fiche (**Ce fournisseur a opté pour le paiement de la TVA d'après les débits**, `Tiers.vatOnDebits`) : sa TVA est alors déduite à la facture. Les immobilisations gardent le 44562 à la facture. La déclaration de TVA affiche la TVA en attente au 44588 et signale les factures payées dont la TVA n'a pas été virée.

## Règlements

Bloc **Règlements** de la fiche, `GET /api/invoices/[id]/payments/candidates`, `POST /api/invoices/[id]/payments`, `DELETE /api/invoices/[id]/payments/[paymentId]`, `POST /api/invoices/[id]/settle` (droits `entries:read` et `entries:update`).

- Un règlement vient de la banque : c'est la ligne d'une écriture **validée** et **rapprochée** avec une transaction bancaire, sur le même compte que la facture (401..., 411...), du côté opposé, du même tiers ou sans compte auxiliaire (une ligne de rapprochement n'en a souvent pas), non lettrée et pas déjà enregistrée sur une autre facture. Kledg propose ces lignes, les montants exacts en premier.
- Une ligne règle une seule facture, pour tout son montant, sans dépasser le reste à payer. Un virement qui règle plusieurs factures se lettre à la main dans Lettrage, avec toutes ses factures.
- **Paiement partiel** : Kledg n'a pas de lettrage partiel ([lettrage et tiers](lettrage-et-tiers.md#lettrage)). Un règlement qui ne solde pas la facture est enregistré sans lettrage : la facture est « payée partiellement » et son reste dû se déduit des règlements enregistrés.
- **Paiement complet** : dès que les règlements couvrent la facture, Kledg lettre la ligne de tiers de la facture avec les lignes des règlements par le service de lettrage (groupe équilibré, écritures validées, même exercice, code suivant du compte). Si ce n'est pas encore possible (écriture de la facture en brouillon, règlement sur l'exercice suivant), la facture est « payée », la raison est affichée et **Lettrer avec ses règlements** relance le lettrage plus tard. Un règlement sur l'exercice suivant se lettre avec les à-nouveaux dans Lettrage.
- Une facture lettrée à la main dans Lettrage est « payée ». Retirer un règlement d'une facture lettrée exige de la délettrer d'abord.

## Passage en perte

Bouton **Passer en perte** de la fiche d'une facture de vente, `GET /api/invoices/[id]/write-off?date=&event=&invoiceCorrected=` (aperçu, droit `entries:read`), `POST /api/invoices/[id]/write-off` (droit `entries:create`), `DELETE /api/invoices/[id]/write-off` (droit `entries:delete`), outil MCP `write_off_invoice` en contrôle total. Code : `lib/invoices/write-off.ts` (calcul) et `lib/invoices/write-off-invoice.service.ts`.

- **Quelle facture** : une facture de vente (380) taxée en France, dont l'écriture est validée, ni lettrée ni payée en entier. Le reste dû (TTC moins les règlements enregistrés) est passé en perte, une fois.
- **Motif** : créance définitivement irrécouvrable, ou liquidation judiciaire du client prononcée (dès la date du jugement). Un simple retard de paiement ne suffit pas.
- **Écriture en brouillon au journal OD**, datée du passage en perte (jamais avant la facture, dans un exercice et une période ouverts) : crédit du compte client (411 et compte auxiliaire) du reste dû ; débit du **6541** « Créances de l'exercice » ou du **6544** « Créances des exercices antérieurs » selon que la facture est de l'exercice du passage en perte (PCG art. 1221-65 et 1121-1, liste des comptes en vigueur au 1er janvier 2026 : le 654 remplace l'ancien 6714), hors taxe ; débit du **44571** de la TVA collectée sur ce reste, récupérée (CGI art. 272, 1, [LEGIARTI000031817248](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031817248), jusqu'au 31 décembre 2026 ; CIBS art. L214-14, [LEGIARTI000054525625](https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000054525625), ensuite) ; débit du **44574** pour la TVA de prestations encore en attente d'encaissement, jamais devenue exigible. La TVA du reste est celle de la facture au prorata du reste dans le TTC, arrondie au centime.
- **Condition** (`lostReceivableVat`) : jusqu'au 31 décembre 2026, et après une liquidation judiciaire, la facture initiale doit avoir été rectifiée, par un duplicata portant la mention « Facture demeurée impayée pour la somme de … (prix net) et pour la somme de … (TVA correspondante) qui ne peut faire l'objet d'une déduction (CGI, art. 272) » (BOI-TVA-DED-40-10-20), que l'aperçu donne avec les montants. Sans cette rectification, le passage en perte est refusé : la TVA n'est jamais laissée de côté.
- La facture est alors « passée en perte » : son reste dû est nul et elle n'accepte plus de règlement. Lettrez sa ligne client avec l'écriture du passage en perte une fois celle-ci validée. **Annuler le passage en perte** supprime l'écriture tant qu'elle est en brouillon ; validée, elle se corrige par contre-passation (PCG art. 1031-3). Une facture passée en perte ne se décomptabilise pas.

## Synchronisation

Un outil qui recopie les factures et les tiers ailleurs (un CRM, un outil de pilotage) les lit par les outils MCP `list_invoices` et `list_tiers` avec `updatedSince` : seules les lignes modifiées depuis cet instant, la plus ancienne modification d'abord, page par page (`cursor`, `nextCursor` ; [conventions du serveur MCP](mcp.md#conventions-communes)). Chaque facture porte l'identifiant de son tiers (`tiersId`), sa devise, la date de son dernier règlement (`lastPaymentDate`, date de l'écriture du règlement) et sa date de modification (`updatedAt`) ; chaque tiers son email, son adresse et sa date de modification.

Le statut, le payé, le reste dû et le numéro d'écriture d'une facture se déduisent d'autres lignes que la facture. Pour qu'une synchronisation ne manque aucun changement de statut, des déclencheurs de la base (migration `20261204090000_invoice_change_tracking`) avancent `updatedAt` de la facture, quel que soit le chemin :

- règlement enregistré, retiré ou supprimé avec sa ligne (`invoice_payments`) ;
- lettrage ou délettrage d'une ligne de son écriture, avec ses règlements ou à la main dans Lettrage ;
- validation de son écriture (numéro définitif) ;
- suppression de son écriture en brouillon depuis les écritures, qui la ramène en brouillon (lien effacé par la base).

La modification d'un tiers (nom, email, adresse) ne change pas ses factures : elle se lit dans `list_tiers`. Le nombre de factures d'un tiers (`invoiceCount`) ne change pas non plus sa date de modification.

## Import Qonto

Bouton **Importer de Qonto** des pages de factures, `POST /api/invoices/import-qonto` (droits `entries:create` et `banking:read`, limité comme tout appel bancaire). Lecture seule chez Qonto, avec la clé API déjà enregistrée pour la société.

Points d'accès utilisés, vérifiés dans la référence publique de l'API Business de Qonto (docs.qonto.com, le 4 octobre 2026), tous accessibles avec une clé API :

| Point d'accès | Portée OAuth | Ce que Kledg en tire |
| --- | --- | --- |
| `GET /v2/clients` | `client.read` | Clients : nom, e-mail, SIREN ou SIRET (`tax_identification_number`), TVA, adresse de facturation |
| `GET /v2/client_invoices` | `client_invoices.read` | Factures de vente : numéro, dates, statut, lignes (`items` : quantité, prix unitaire, taux en fraction « 0.2 », TVA), total, client, pièce |
| `GET /v2/supplier_invoices` | `supplier_invoice.read` | Factures d'achat : fournisseur, numéro, dates, statut, totaux, détail `taxes` (taux en pourcentage « 20 »), pièce ; pas de lignes |
| `GET /v2/attachments/{id}` | `attachment.read` | Le PDF de la facture : lien signé valable 30 minutes |

Non utilisés : Qonto ne publie pas de liste des fournisseurs (ils viennent des factures d'achat). Les points d'accès `/customers`, `/invoices`, `/payments`, `/vendors` et `/suppliers` ne figurent pas dans la référence publique : Kledg ne les appelle pas.

- **Idempotent** : un tiers est retrouvé par son identifiant Qonto, une facture par le sien ; relancer l'import ne crée rien deux fois. Un fournisseur sans identifiant connu est rapproché d'un tiers de même nom.
- Factures de vente : une ligne Kledg par ligne Qonto ; la TVA par taux est celle du document quand Qonto la donne, et le total doit égaler le total du document au centime. Les brouillons et factures annulées sont ignorés ; une ligne avec remise, ou des montants qui ne tombent pas juste, écartent la facture avec la raison.
- Factures d'achat : une ligne par taux, dont la base se déduit de la taxe (taxe / taux), le reste du total hors taxe allant au taux de 0 % s'il existe, sinon à la plus grosse base ; chaque base doit redonner sa taxe à un centime près. La TVA retenue est celle du document. Les factures rejetées ou écartées chez Qonto sont ignorées.
- Une facture importée est un brouillon qui garde les montants du document ; le compte de ses lignes (ou le compte par défaut du fournisseur) est requis pour la comptabiliser. Une facture déjà comptabilisée garde ses montants ; seul son statut Qonto est mis à jour.
- **Pièce jointe** : Kledg ne stocke pas le PDF d'une facture Qonto. Il garde l'identifiant de la pièce et demande un lien frais à Qonto à chaque ouverture (`GET /api/invoices/[id]/attachment`) ; le lien n'est suivi que vers les hôtes de fichiers de Qonto, en https, vers une adresse publique, sans redirection, avec un délai et une taille maximale (`lib/integrations/providers/qonto/files.ts`).
- Tests : l'API est simulée sur l'adresse du bac à sable Qonto de la configuration (`QONTO_ENVIRONMENT=sandbox`), sans réseau.

## Import Stripe

Bouton **Importer de Stripe** de la page des factures de vente, `POST /api/invoices/import-stripe` et outil MCP `import_stripe_invoices` (droits `entries:create` et `banking:read`, limité comme tout appel bancaire). Lecture seule chez Stripe, avec la clé restreinte de la connexion Stripe ([connexions bancaires](connexions-bancaires.md#stripe-directe-solde-du-compte-de-paiement)) : elle doit aussi pouvoir lire les factures, les clients, les paiements et les taux de taxe. Code : `lib/invoices/import-stripe-invoices.service.ts`, `stripe-mapping.ts`, `stripe-payments.service.ts` (#189).

Points d'accès utilisés, vérifiés dans la référence de l'API Stripe (docs.stripe.com, version `2026-11-18.endive`, envoyée dans l'en-tête `Stripe-Version`) :

| Point d'accès | Ce que Kledg en tire |
| --- | --- |
| `GET /v1/invoices` | Factures : numéro, statut, date d'effet, échéance, client tel qu'imprimé sur la facture (nom, e-mail, adresse, numéro de TVA `eu_vat`), lignes, total |
| `GET /v1/invoices/{id}/lines` | Les lignes d'une facture dont la liste intégrée est tronquée |
| `GET /v1/invoice_payments?invoice=…` | Les paiements d'une facture payée : depuis la version 2025-03-31 (Basil), la facture ne porte plus son paiement |
| `GET /v1/charges?payment_intent=…` | Les paiements (`ch_…`) d'une intention de paiement, l'identifiant que portent les opérations du compte Stripe |
| `GET /v1/tax_rates/{id}` | Le taux de taxe (`txr_…`) qu'une ligne ne fait que nommer : pays, type de taxe (`vat`), pourcentage. Lu une fois par import |

Ce qui est importé :

- **Factures finalisées** (statuts `open`, `paid`, `uncollectible`), en euros, comme factures de vente d'origine Stripe (`source` et `origin` `STRIPE`, identifiant `in_…` dans `externalId`). Les brouillons et les factures annulées (`void`) sont ignorés. Le numéro reste celui de Stripe, hors des séries de Kledg (CGI ann. II art. 242 nonies A, I, 7°). Date d'émission : la date d'effet de la facture, heure de Paris.
- **Lignes** : une ligne par ligne Stripe. Base HT : le montant taxable de sa taxe (remises déduites, prix TTC ramené au HT), sinon son montant moins ses remises. TVA : celle que Stripe a calculée, au taux que Stripe nomme (`taxes[].tax_rate_details.tax_rate`), jamais déduit des montants : 20 % est aussi le taux normal de l'Autriche et de la Bulgarie (tableau des taux de la Commission européenne), seul le pays du taux distingue la TVA française (#190).
- **TVA française** : un taux de type `vat` d'un pays du territoire de la TVA française (France continentale et Corse, Monaco, Guadeloupe, Martinique, La Réunion : BOI-TVA-CHAMP-20-10), à un taux français, dont la taxe sur la base redonne celle de la ligne au centime près. Un taux créé à la main dans Stripe sans pays compte comme français pour un client de ce territoire ou sans adresse, et seulement pour lui. Une taxe nulle (autoliquidation, client exonéré, pas de collecte) donne une ligne à 0 %, quel que soit le pays.
- **TVA d'un autre État membre** (guichet unique OSS, #190) : un taux de type `vat` d'un État membre de l'Union autre que la France (vente à distance de biens ou service à un particulier taxé dans cet État, CGI art. 258 A, 259 B, 259 D et 298 sexdecies G), à un taux de 0 à 27 % dont la taxe sur la base redonne celle de la ligne au centime près. La facture garde l'État (`Invoice.vatCountry`) ; comptabilisée, sa TVA va au 44579, jamais sur la CA3 : voir [guichet unique OSS](declarations-tva.md#guichet-unique-oss).
- **Écartées, avec la raison** : la TVA d'un pays hors de l'Union, une facture taxée dans plusieurs pays (France et un autre État, ou deux autres États : une déclaration par facture), une autre taxe (sales tax...), plusieurs taxes sur une ligne, une ligne négative (prorata, avoir), un total qui ne tombe pas juste au centime : la facture est signalée, jamais devinée.
- **Clients** : un tiers client par client Stripe (`Tiers.stripeId`, unique par société), créé depuis la facture ; son nom et son e-mail suivent la dernière facture importée.
- **Pas de doublon** : une facture se retrouve par son identifiant Stripe, et un numéro déjà présent au registre des ventes (une facture émise dans Kledg) écarte la facture Stripe. Une facture déjà comptabilisée garde ses montants : seuls son statut Stripe et ses paiements sont mis à jour.

**Paiements et lettrage.** La facture garde les identifiants des paiements qui l'ont réglée (`Invoice.externalPaymentRefs`, `ch_…`). En mode par paiement, chaque paiement est une opération `stripe.charge` du compte Stripe dont la référence est cet identifiant : le paiement d'une facture se retrouve par son identifiant, jamais par son montant. Une fois la facture comptabilisée, Kledg prépare en brouillon l'écriture du paiement : débit du compte Stripe, crédit du compte client de la facture avec le compte auxiliaire du client, à la place de la vente (706) que proposerait la règle « Paiements reçus sur Stripe ». La commission reste une ligne à part, passée par sa règle. À la validation de l'écriture, le paiement s'enregistre sur la facture et la lettre quand elle est payée en entier. Cela se fait à l'import et à chaque actualisation (avant les règles). Un paiement déjà rapproché d'une autre écriture (une vente en 706 passée avant l'import) est signalé, jamais passé deux fois : choisissez l'écriture qui reste.

**Avoirs.** Après les factures, Kledg lit les avoirs Stripe (`GET /v1/credit_notes`, même date de début ; [avoirs](https://docs.stripe.com/api/credit_notes/object)) :

- **Importés** : les avoirs émis (`issued`), en avoir de vente (381) du client de la facture qu'ils créditent, avec le libellé « Avoir sur la facture n° … » (l'avoir doit citer la facture qu'il rectifie, BOI-TVA-DECLA-30-20-20-20). Les avoirs annulés (`void`) sont ignorés. Un avoir dont la facture n'est pas dans Kledg est écarté : importez ou saisissez d'abord la facture.
- **Montants** : les règles des factures sur ses lignes (base, taux nommé par Stripe, TVA française ou d'un autre État membre), en montants positifs ; comptabilisé, l'avoir passe les mêmes comptes en sens inverses, et un avoir d'un autre État membre vient en déduction de la déclaration OSS de son trimestre.
- **Remboursements** : l'avoir garde les identifiants des remboursements qui l'ont payé (`refunds[].refund`, `re_…`). Chaque remboursement (`stripe.refund`, débit du compte Stripe) est préparé en brouillon : débit du compte client avec son compte auxiliaire, crédit du compte Stripe ; validé, il s'enregistre sur l'avoir et le lettre. - **Avoir imputé avant paiement** (`pre_payment`) : le client paie la facture moins l'avoir, rien n'est remboursé. L'avoir garde la facture qu'il rectifie (`Invoice.creditedInvoiceId`, référence de la facture précédente EN 16931 BT-25) ; quand la facture, ses paiements et l'avoir sont validés et que la facture égale ses paiements plus l'avoir, Kledg lettre ensemble leurs lignes client. - **Avoir porté au solde client** : l'avoir crédite le solde client Stripe (`customer_balance_transaction` ; montant : `post_payment_amount` moins ses remboursements et `out_of_band_amount`), qu'une facture suivante consomme (`ending_balance` moins `starting_balance`, un crédit étant négatif). Les deux montants sont gardés (`Invoice.customerBalanceCents`). Stripe ne dit pas quel avoir a financé quelle facture : Kledg prend les avoirs du client par date, comme le solde s'est constitué, et lettre chaque facture validée avec ses paiements et les avoirs entiers dont la somme égale le crédit utilisé. Il s'arrête, pour ce client, au premier cas qu'il ne sait pas trancher (avoir partagé entre deux factures, crédit venu d'ailleurs, document non validé, avoir daté après la facture), à lettrer à la main.

Plusieurs avoirs sur une facture ou un règlement hors Stripe se lettrent à la main (Lettrage).

**Mode par virement.** Une ligne additionne les paiements (ou les remboursements) d'un mois d'un virement Stripe et garde l'identifiant de chacun (`providerData.transactions`). Quand certains sont des paiements de factures importées et comptabilisées (ou des remboursements d'avoirs), la ligne reçoit une seule écriture : le compte Stripe pour toute la ligne, le compte client de chaque facture pour sa part (une ligne par facture, avec le compte auxiliaire), et le reste par la règle que la ligne rencontre, sur le montant du reste seulement. À la validation, chaque ligne client s'enregistre sur sa facture et la lettre quand elle est payée en entier. Une ligne dont une facture n'est pas encore comptabilisée attend ; un reste qu'aucune règle ne prend est signalé, la ligne reste à passer à la main.

**Factures payées hors Stripe.** Une facture marquée payée hors Stripe (virement reçu sur un autre compte) n'a pas de paiement Stripe à rattacher : le virement passe au compte client par sa banque, puis s'enregistre sur la facture depuis la facture (règlements proposés : mouvements rapprochés du compte client, montants exacts d'abord), qui la lettre quand elle est payée en entier.

Non pris en charge : un solde client crédité autrement que par un avoir importé (ajustement, trop-perçu), à lettrer à la main.

### Paiements sans facture (Stripe Tax)

Un paiement Checkout ou Payment Link ne crée pas de facture Stripe (sauf option de la session) : la règle « Paiements reçus sur Stripe » le passerait en vente à 20 %. Quand Stripe a calculé sa taxe (Stripe Tax, ou taux de taxe sur la session), Kledg le passe avec cette taxe, avant les règles, à chaque actualisation (#190). Code : `lib/invoices/stripe-tax-payments.service.ts`, `stripe-tax-mapping.ts`.

- **Lecture** : pour chaque opération `stripe.charge` non rapprochée qui n'est pas le paiement d'une facture importée, `GET /v1/charges/{id}` donne l'intention de paiement, puis `GET /v1/checkout/sessions?payment_intent=…` avec `expand[]=data.total_details.breakdown` donne la session et sa taxe par taux : montant, base (`taxable_amount`) et taux complet, avec son pays et son type ([objet Checkout Session](https://docs.stripe.com/api/checkout/sessions/object), [liste](https://docs.stripe.com/api/checkout/sessions/list)). Les Payment Links créent des sessions Checkout. Ce qui a été lu reste sur l'opération (`BankTransaction.stripeTax`) : Stripe n'est interrogé qu'une fois par paiement, 50 au plus par actualisation.
- **Chaque taux** suit la règle des factures importées : TVA française à un taux français, TVA d'un autre État membre pour le guichet unique, taxe nulle à 0 % (autoliquidation, export, client exonéré).
- **Écriture** (brouillon, rapprochée) : débit du compte Stripe du montant payé, crédit de la vente (le compte de classe 7 de la règle que l'opération suit, sinon 706) du montant hors taxe, crédit de la TVA par taux : 44571 pour la TVA française, exigible puisque le paiement est l'encaissement (CGI art. 269, 2, a et c), 44579 pour celle d'un autre État membre, comptée dans la [déclaration OSS](declarations-tva.md#guichet-unique-oss) du trimestre. La commission reste une ligne à part, passée par sa règle.
- **Laissés aux règles** : un paiement sans session Checkout (API, abonnement facturé), une session qui a créé une facture (importée avec les factures), une session sans taxe calculée par Stripe. Une session que Kledg ne prend pas (autre devise, total différent du paiement, taxe hors de l'Union ou de plusieurs pays) est signalée au journal et laissée aux règles.
- Il faut le droit de lecture des sessions Checkout ([connexions bancaires](connexions-bancaires.md)). Sans lui, l'étape s'arrête et les paiements restent aux règles.

- **Remboursements** : un remboursement (`stripe.refund`, `re_…`) d'un paiement passé avec sa taxe nomme son paiement (`GET /v1/refunds/{id}`, [remboursement](https://docs.stripe.com/api/refunds/retrieve)). Il reprend la part de chaque taux : toutes les lignes pour un remboursement total, sinon le montant réparti au prorata du TTC de chaque taux, la TVA de chaque part à son taux. Mêmes comptes, sens inverses : la TVA de la période du remboursement diminue (CGI art. 272, 1), et pour un autre État membre la déclaration OSS de son trimestre. Le remboursement d'un autre paiement reste à la règle « Remboursements Stripe ».
- **Mode par virement** : une ligne de virement additionne plusieurs paiements (ou remboursements). Kledg lit la taxe de chacun de la même façon (hors paiements de factures importées et remboursements d'avoirs) et la garde sur la ligne, par identifiant (`stripeTax` de type `payout`, `complete` une fois tout lu : la lecture se répartit sur plusieurs actualisations, 50 appels au plus chacune). La ligne attend d'être lue en entier, puis reçoit une seule écriture : la part des factures au compte client, chaque paiement taxé avec sa vente et sa TVA par pays et par taux (44571 ou 44579), le reste par la règle. Un paiement que Stripe ne sait pas lire va avec le reste. Sans le droit de lire les sessions Checkout, la ligne n'est pas lue et passe comme avant ; la déclaration OSS compte chaque paiement taxé de la ligne. Les actualisations lisent la taxe avant de rattacher les paiements aux factures.

## Facturation électronique

**Kledg n'est pas une plateforme agréée** (PA, longtemps appelée plateforme de dématérialisation partenaire) et ne transmet rien. Il **produit** la facture électronique d'une vente (Factur-X, CII, UBL), les statuts et les données d'e-reporting, que la société dépose sur sa plateforme ([facturation électronique](facturation-electronique.md)), et il **importe** le fichier d'une facture reçue ([ci-dessous](#import-dune-facture-électronique)). Calendrier de la réforme (CGI art. 289 bis et 290, tels que modifiés par la loi n° 2026-103 de finances pour 2026, qui n'a pas changé les dates ; [impots.gouv.fr](https://www.impots.gouv.fr/professionnel/questions/partir-de-quand-suis-je-concerne-par-la-reforme-de-la-facturation)) :

| Date | Obligation |
| --- | --- |
| 1er septembre 2026 | Toutes les entreprises assujetties à la TVA établies en France doivent pouvoir **recevoir** les factures électroniques de leurs fournisseurs assujettis établis en France, par une plateforme agréée de leur choix. Les grandes entreprises et les ETI **émettent** leurs factures électroniques et transmettent leurs données de transaction (ventes aux particuliers, opérations internationales) et de paiement (e-reporting). |
| 1er septembre 2027 | Les PME et les microentreprises émettent à leur tour leurs factures électroniques et transmettent leurs données de transaction et de paiement. |

Conséquences pour Kledg :

- La réception et l'émission passent par la plateforme agréée choisie par la société (liste DGFiP sur impots.gouv.fr ; Chorus Pro reste le portail du secteur public). Kledg enregistre les factures reçues (saisie, import Qonto, import du fichier Factur-X, CII ou UBL) et produit le fichier des ventes. La liaison directe avec une plateforme, par son API, n'a qu'une interface et un double de test (`lib/e-invoicing/platform`).
- Les mentions de la réforme (SIREN du client, adresse de livraison si elle diffère, catégorie de l'opération, option pour le paiement de la TVA d'après les débits, CGI ann. II art. 242 nonies A, I, 1°, 7° bis, 8° bis et 11° bis) sont portées par la facture électronique de Kledg. L'**adresse de livraison** se saisit sur une facture de vente (`deliveryAddress` : rue, complément, code postal, ville, pays ; `null` l'efface), quand elle diffère de celle du client.

Le modèle de facture de Kledg est déjà aligné sur la norme EN 16931, pour qu'un import électronique produise les mêmes données qu'une saisie :

- **Parties** : SIREN et numéro de TVA du vendeur et de l'acheteur, figés sur la facture tels que le document les porte (EN 16931 BT-30, BT-31, BT-47, BT-48), indépendamment de la fiche du tiers.
- **Type de document** : code UNTDID 1001 (`typeCode` : 380 facture, 381 avoir, 386 facture d'acompte ; BT-3).
- **Date de livraison** (BT-72, `ActualDeliveryDate` en UBL, `ActualDeliverySupplyChainEvent` en CII) : reprise sur la facture importée quand elle est plausible (dix ans avant la facture au plus, un an après au plus).
- **Détail de la TVA** par taux, enregistré (`invoice_vat_breakdowns`, BG-23 : base BT-116, taux BT-119, taxe BT-117), calculé par la règle EN 16931 pour une facture saisie, repris tel quel pour une facture importée.
- **Lignes** : quantité, prix unitaire net, taux, total net (BG-25 : BT-129, BT-146, BT-152, BT-131) et nature bien ou prestation (CGI ann. II art. 242 nonies A, I, 8° bis).
- **Source et identifiant externe** (`source`, `externalId`, unique) : une réception depuis une plateforme retrouvera ses factures par leur identifiant de plateforme, comme Qonto aujourd'hui.

Kledg ne deviendra pas lui-même une plateforme agréée.

### Import d'une facture électronique

Bouton **Importer une facture électronique** de la page Factures d'achat, `POST /api/invoices/import-e-invoice` (formulaire `companyId`, `file`, `mode` : `import` par défaut, `preview` lit sans écrire ; droit `entries:create`, limite `import`), outil MCP `import_e_invoice`. Code : `lib/invoices/e-invoice/` (lecture, sans base de données) et `lib/invoices/import-e-invoice.service.ts` (enregistrement). Guide : [Les factures et les tiers](https://www.kledg.com/fr/docs/ventes-et-achats/les-factures-et-les-tiers).

**Formats** : les trois syntaxes de la réforme (spécifications externes de la DGFiP).

| Fichier | Lecture |
| --- | --- |
| PDF Factur-X (ou ZUGFeRD) | Le XML CII joint au PDF/A-3 (`/Type /EmbeddedFile`, compressé FlateDecode ou non), trouvé sans analyseur PDF complet ni dépendance : un flux ne peut pas être dans un flux d'objets (ISO 32000-1, 7.5.7). Un PDF chiffré, ou sans XML joint, est refusé. |
| XML CII (`CrossIndustryInvoice`, D16B) | Liaison EN 16931-3-3. |
| XML UBL 2.1 (`Invoice` ou `CreditNote`) | Liaison EN 16931-3-2. |

Un XML qui déclare un DOCTYPE est refusé avant la lecture (aucune expansion d'entité, aucune entité externe). Un XML fait 5 Mo au plus, un PDF la taille maximale d'envoi.

**Contrôles** (`normalize.ts`) : les montants du document sont gardés, jamais recalculés, après les règles de cohérence de la norme EN 16931-1 qu'un document valide respecte déjà :

- BR-CO-13 : total hors taxe (BT-109) = somme des bases par taux (BT-116) ;
- BR-CO-14 : total de TVA (BT-110) = somme des TVA par taux (BT-117) ;
- BR-CO-15 : total TTC (BT-112) = BT-109 + BT-110.

Une facture qui en enfreint une est refusée avec la règle citée. Sont aussi refusés : une autre devise que l'euro ; un type de document autre que 380 (facture), 381 (avoir), 386 (facture d'acompte), 393 et 396 (facture et avoir affacturés), par exemple 384 (rectificative) ou 389 (autofacture) ; un total négatif ; le profil MINIMUM sans détail de TVA (sauf s'il n'a pas de TVA). Deux catégories au même taux (exonération E et taux zéro Z à 0 %) font une seule ligne du détail par taux.

**Lignes** : les lignes Kledg n'ont ni remise ni montant négatif (`invoice_lines_values_check`). Les lignes du document sont gardées quand, taux par taux, leurs montants nets (BT-131) font la base du détail ; une ligne dont la quantité et le prix ne redonnent pas le montant à la précision de Kledg (3 décimales, centimes) devient une unité à son montant. Sinon (remises ou frais de pied de facture, BG-20 et BG-21 ; ligne négative ; profil BASIC WL ou MINIMUM sans lignes ; plus de 200 lignes), Kledg enregistre une ligne par taux, à la base du détail, comme une facture d'achat Qonto, et le dit.

**Avertissements** rendus avec le résultat : autoliquidation (catégorie AE, CGI art. 283) et acquisition intracommunautaire (catégorie K, CGI art. 256 bis), dont la TVA due par l'acheteur n'est pas sur la facture et n'est pas comptabilisée par Kledg ; taux qui n'est pas un taux français ; acompte déjà versé (BT-113) ; lignes regroupées par taux ; acheteur sans SIREN ni numéro de TVA.

**Enregistrement** :

- seule une facture **adressée à la société** est importée : un SIREN (BT-47) ou un numéro de TVA (BT-48) d'acheteur qui n'est pas celui de la société est refusé, comme une facture émise par la société elle-même ;
- le **fournisseur** est retrouvé par SIREN, puis numéro de TVA, puis nom ; sinon il est créé (nom, SIREN, SIRET, TVA, adresse du document), dans la même transaction que la facture. Le SIREN vient de l'identifiant légal (schéma 0002), du SIRET (0009) ou de l'adresse électronique française (schéma 0225, « SIREN_suffixe ») ; un identifiant dont la clé est fausse est ignoré ;
- la facture est un **brouillon d'achat** (`source` `E_INVOICE`, origine `MANUAL` : le numéro est celui du fournisseur), avec les lignes, le détail par taux et les totaux du document, le compte par défaut du fournisseur sur les lignes, l'échéance du document (sinon les conditions du fournisseur, puis de la société). Comme une facture Qonto, seuls ses comptes et natures se modifient ;
- **idempotent** : le même fichier (SHA-256), ou le même numéro chez le même fournisseur, ne crée rien la deuxième fois et renvoie la facture existante. La vérification est refaite sous le verrou des numéros de factures de la société (`lockInvoiceNumbers`) : deux imports simultanés n'en créent qu'une ;
- le **fichier est conservé tel quel** (LPF art. L102 B : une facture électronique se conserve dans son format d'origine), dans le stockage des justificatifs (`receipt_files`, [stockage](justificatifs-photo.md#stockage)), lié par `invoices.documentFileId`. Il s'ouvre par `GET /api/invoices/[id]/attachment` et l'outil `get_file`. Le nettoyage des fichiers de justificatifs ne supprime jamais le fichier d'une facture ; supprimer le brouillon supprime son fichier.

## Reprise de données d'un autre logiciel

Kledg ne contient aucun import d'archive. Un outil de migration externe peut reprendre les factures, clients, fournisseurs et paiements d'un autre logiciel vers ces tables, par le service (`createTiers`, `createInvoice`, `postInvoice`, `recordInvoicePayment`) plutôt qu'en SQL, pour garder les contrôles :

| Table Kledg | Champs à renseigner | Remarques |
| --- | --- | --- |
| `tiers` | `companyId`, `kind` (CUSTOMER pour un client, SUPPLIER pour un fournisseur), `name`, `siren`, `siret`, `vatNumber`, `email`, `auxiliaryAccountNumber` (le compte auxiliaire déjà porté par les écritures reprises, sinon laisser Kledg le choisir), `paymentTermsDays` et `paymentTermsEndOfMonth` (ou rien), `qontoId` (identifiant Qonto du client ou du fournisseur s'il est connu) | Un client et un fournisseur de même nom font deux tiers. Les identifiants invalides doivent être laissés vides. |
| `invoices` | `direction` (SALE ou PURCHASE), `tiersId`, `number`, `issueDate`, `dueDate`, `typeCode` (380 ou 381), `label`, `source` (QONTO quand la facture venait de Qonto, avec `externalId` = identifiant Qonto, sinon MANUAL), `externalAttachmentId` | Les totaux sont recalculés par Kledg à partir des lignes ; une facture à un seul taux sans lignes devient une ligne par taux. |
| `invoice_lines` | `label`, `quantity`, `unitPrice`, `vatRateBp` (taux x 100), `accountCode` (compte de charge ou de produit), `nature`, `fixedAsset` | |
| `invoice_vat_breakdowns` | rempli par Kledg | |
| `invoice_payments` | `entryLineId` : ligne de tiers de l'écriture bancaire rapprochée et validée qui règle la facture | Les règlements repris qui ne correspondent pas à une écriture rapprochée restent dans Lettrage. |

L'écriture d'une facture reprise est celle que `postInvoice` crée dans l'exercice de sa date ; une facture d'un exercice clôturé n'est pas comptabilisée (ses écritures sont déjà dans l'exercice, par le FEC).

## Limites

- Kledg produit la facture électronique d'une vente mais ne l'envoie pas ([facturation électronique](facturation-electronique.md)), et ne gère ni retenue de garantie, ni facture en devise ; une facture d'acompte se comptabilise, mais sa déduction sur la facture définitive se passe à la main. La date de livraison n'est pas envoyée à Qonto pour une facture créée dans Qonto : la mention se porte dans Qonto. Une facture créée dans Qonto porte les mentions que Qonto imprime ; la facture électronique de Kledg porte celles de la réforme.
- Un avoir (381) n'enregistre pas la référence de la facture qu'il rectifie, que le document de l'avoir doit porter (BOI-TVA-DECLA-30-20-20-20) : à porter dans le libellé.
- Les factures de frais de gestion sont numérotées par Kledg dans la série de la convention. Supprimer un brouillon qui n'est pas le dernier de la série laisse un trou dans la numérotation (CGI ann. II art. 242 nonies A, I, 7°) : une facture émise s'annule plutôt par un avoir.
- Une facture d'achat importée de Qonto n'a qu'une ligne par taux : Qonto ne fournit pas les lignes des factures fournisseurs.
- La TVA des achats de prestations sous le régime des encaissements est passée à la date de la facture (voir plus haut).
