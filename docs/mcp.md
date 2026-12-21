# Serveur MCP : connecter Claude ou ChatGPT

Le guide d'utilisation (connecter Claude, ChatGPT ou Claude Code, choisir l'accès et les sociétés, mode d'exécution, approuver une action, révoquer, Proposer avec l'IA, parcours guidés) est sur le site : [Connecter Claude ou ChatGPT](https://www.kledg.com/fr/docs/assistant-ia/connecter-claude-ou-chatgpt). Cette page décrit le fonctionnement technique : autorisations OAuth, portées, outils et leurs conventions, actions en attente, journal d'audit, prompts, couverture et inventaire de l'API.

Chaque instance Kledg expose un serveur [MCP](https://modelcontextprotocol.io) sur `https://votre-instance/api/mcp`. Votre assistant peut alors lire votre comptabilité et proposer des écritures, sans que vos données ne transitent par un service tiers autre que l'assistant que vous choisissez.

## Connexion

| Client | Méthode |
| --- | --- |
| Claude (claude.ai, apps) | Paramètres, Connecteurs, *Ajouter un connecteur personnalisé*, URL du serveur. Authentification OAuth automatique. |
| ChatGPT | Paramètres, Applications et connecteurs, créer un connecteur avec l'URL et l'authentification OAuth. |
| Claude Code | `claude mcp add --transport http kledg https://votre-instance/api/mcp --header "Authorization: Bearer kledg_..."` |
| Scripts, autres clients | En-tête `Authorization: Bearer <clé API>` ou `x-api-key`. |

Dans Kledg, les **Paramètres** du compte ont deux pages :

- **Assistants IA** (`/settings/assistants`) : l'URL exacte du serveur, la marche à suivre pour Claude, ChatGPT et Claude Code, et les assistants autorisés avec l'accès, le mode d'exécution et les sociétés de chacun, leur modification et leur révocation ;
- **Clés API** (`/settings/api-keys`) : la création d'une clé (niveau, mode d'exécution, sociétés) et les clés actives, avec leur modification et leur révocation.

## Autorisations

- OAuth 2.1 avec PKCE, enregistrement dynamique des clients (RFC 7591) et documents de métadonnées client (CIMD). Les jetons sont liés à la ressource `/api/mcp` (RFC 8707) et vérifiés par signature.
- Trois portées : `kledg:read` (lecture, obligatoire), `kledg:write` (proposer des écritures en brouillon) et `kledg:admin` (contrôle total : agir comme l'utilisateur, au-delà des brouillons ; implique les deux autres).
- Les jetons d'accès sont des JWT de courte durée, renouvelés par un jeton de rafraîchissement (portée `offline_access`). À chaque requête, `/api/mcp` vérifie aussi que l'autorisation de l'utilisateur pour cet assistant existe toujours et quelles portées elle accorde : un jeton ne donne jamais plus que l'autorisation en cours.
- L'assistant agit avec les droits de l'utilisateur qui l'a autorisé, société par société (mêmes rôles que l'interface), et seulement sur les sociétés choisies pour lui.
- Une clé API agit avec les droits de son propriétaire, au niveau d'accès et sur les sociétés choisis pour elle.
- Une clé API est limitée à 300 appels par minute, un assistant connecté par OAuth aussi (par utilisateur et par assistant ; au-delà, réponse 429 avec `Retry-After`). Les enregistrements de brouillons (`create_draft_entry` et les outils de brouillon) sont limités à 60 par minute et par utilisateur, et l'import d'un relevé (`import_statement`, aperçu compris) compte dans la limite des imports de l'interface (30 par 10 minutes). Une clé supprimée ou désactivée est refusée dès l'appel suivant ; sa date de dernière utilisation est mise à jour au plus une fois par minute.
- Aucun niveau ne donne plus que vos rôles : le contrôle total permet seulement à l'assistant de faire ce que vous pouvez faire vous-même dans chaque société choisie.

## Choisir l'accès d'un assistant

La page d'autorisation propose jusqu'à trois niveaux, parmi ceux que l'assistant demande :

- **Lecture seule** : portée `kledg:read`. Les jetons émis ne contiennent pas `kledg:write`, et aucun outil de brouillon (`create_draft_entry` et ceux de la section [Lecture et brouillons](#lecture-et-brouillons-kledgwrite)) n'apparaît dans la liste d'outils de l'assistant.
- **Lecture et brouillons d'écritures** (présélectionné) : portées `kledg:read` et `kledg:write`. L'assistant peut proposer des écritures avec `create_draft_entry` et préparer le travail que vous vérifiez ensuite dans Kledg : lignes de budget, décisions sur les abonnements, provisions et leur évaluation, subventions, écritures de clôture en brouillon, notes de frais en brouillon, données de l'approbation des comptes. Rien n'est validé ni comptabilisé : les écritures restent en brouillon jusqu'à ce qu'une personne les valide.
- **Contrôle total** : portées `kledg:read`, `kledg:write` et `kledg:admin`. L'assistant pourra agir comme vous : valider des écritures, rapprocher, importer, clôturer un exercice..., dans la limite de vos droits sur les sociétés choisies. Ce niveau n'est jamais présélectionné et s'accompagne d'un avertissement. Il se complète du choix du **mode d'exécution** (voir [Mode d'exécution du contrôle total](#mode-dexécution-du-contrôle-total)).

Les assistants demandent les trois portées ; seules celles que vous acceptez figurent dans les jetons.

Le niveau choisi s'affiche dans **Assistants autorisés**. Il se modifie avec le bouton **Modifier** de l'assistant :

- **Réduire l'accès** (par exemple de Contrôle total à Lecture et brouillons, ou à Lecture seule) s'applique dès la requête suivante, sans reconnecter l'assistant : l'autorisation est mise à jour, ses jetons de rafraîchissement perdent les portées retirées et `/api/mcp` n'en tient plus compte, y compris pour un jeton d'accès émis avant le changement.
- **Augmenter l'accès** demande une nouvelle autorisation, car un jeton ne peut pas gagner une portée : déconnectez Kledg dans les paramètres de l'assistant (Claude, ChatGPT), connectez-le de nouveau et choisissez le niveau voulu sur la page d'autorisation.

Après une réduction, l'autorisation enregistrée ne couvre plus tout ce que l'assistant demande : à sa prochaine connexion complète, la page d'autorisation s'affiche de nouveau.

### Niveau des clés API

Une clé API reçoit son niveau à sa création (**Lecture et brouillons d'écritures** par défaut, jamais Contrôle total sans le choisir), et pour le contrôle total son mode d'exécution (**Automatique** par défaut), modifiable ensuite avec **Modifier**. Il est affiché dans la liste des clés ; pour en changer, créez une nouvelle clé et révoquez l'ancienne. Une clé sans niveau enregistré n'a que la lecture ; les clés créées avant l'ajout des niveaux ont reçu, par une migration, le niveau qu'elles avaient (lecture et brouillons).

Une clé à **Contrôle total** agit comme vous et survit à la session qui l'a créée : sa création demande de saisir de nouveau votre mot de passe (10 tentatives par quart d'heure), une session ouverte ne suffit pas. Il en va de même pour un assistant : le contrôle total choisi sur la page d'autorisation demande le mot de passe (`PUT /api/ai-access/assistants` avec `fullControl` et `password`), qui est enregistré sur la connexion (`ai_access_grants.fullControlConfirmedAt`) ; la portée `kledg:admin` d'un jeton OAuth ne compte qu'une fois cette confirmation faite (`lib/mcp/auth.ts`), si bien qu'un consentement obtenu avec la seule session donne au plus les brouillons. Cette confirmation suit le consentement : dès que celui-ci ne donne plus `kledg:admin` (accès abaissé depuis la page Connexions IA, ou nouvelle autorisation avec moins de droits), elle est effacée (déclencheur sur `oauthConsent`, migration `20261213090000_ai_grant_full_control_follows_consent`, qui efface aussi celles des connexions sans contrôle total aujourd'hui), et retrouver le contrôle total demande de nouveau le mot de passe. Repasser une connexion de **Validation dans Kledg** à **Exécution automatique** demande aussi le mot de passe. Le point d'accès de Better Auth `/api/auth/api-key/create` est fermé : les clés se créent par `POST /api/ai-access/api-keys`.

Une clé a une **durée de validité** choisie à sa création : 30, 90 (par défaut) ou 365 jours. Une clé en lecture seule peut aussi ne pas expirer ; une clé qui écrit (brouillons ou contrôle total) expire toujours. La durée ne se change pas ensuite : à l'échéance, créez une nouvelle clé. La date d'expiration est affichée dans la liste des clés, et une clé expirée est refusée par `/api/mcp`. À chaque création, un email prévient le titulaire du compte (nom, accès et échéance de la clé, jamais la clé elle-même) : si vous n'êtes pas à l'origine de la clé, révoquez-la et changez votre mot de passe.

### Pour les outils de contrôle total

Les outils qui agissent au-delà des brouillons (`lib/mcp/full-control`) ne sont enregistrés que si la connexion a le contrôle total (`access.canAdmin` dans `registerKledgTools`). Ils sont tous déclarés avec `fullControlTool` et enregistrés par `registerFullControlTool` (`lib/mcp/full-control/define.ts`), qui, à chaque appel et dans cet ordre :

1. vérifie la société avec `guard.requireFullControl(companyId, permission)` (`lib/mcp/company-access.ts`) : refus (403) sans `kledg:admin`, puis mêmes contrôles que les autres outils (sociétés choisies, rôle de l'utilisateur) ;
2. limite le nombre d'appels en contrôle total (60 par minute et par utilisateur, `lib/rate-limit.ts`) ;
3. exécute les actions à fort impact selon le mode d'exécution de la connexion : aussitôt en mode automatique, après votre approbation dans Kledg en mode validation (voir plus bas) ;
4. écrit l'action dans le journal d'audit, avec le mode d'exécution.

Chaque outil appelle le service de `lib/` que l'interface utilise (validation des écritures, rapprochement, import de relevés, clôture...) : mêmes contrôles, mêmes verrous, mêmes déclencheurs de la base. Un test de source (`lib/mcp/__tests__/tools.test.ts`) vérifie qu'aucun outil n'est enregistré autrement.

## Choisir les sociétés accessibles

Chaque connexion a sa liste de sociétés : un assistant autorisé par OAuth (par utilisateur) et chaque clé API.

- **Toutes mes sociétés, y compris les futures** (par défaut) : la connexion suit vos droits, y compris sur les sociétés auxquelles vous aurez accès plus tard. Les connexions créées avant ce choix ont reçu ce réglage, enregistré explicitement par une migration.
- **Seulement les sociétés choisies** : la connexion ne voit que ces sociétés. Une société ajoutée plus tard n'y est pas.

Sur la page d'autorisation, le choix part de **Toutes mes sociétés**, sauf si une autorisation précédente de cet assistant nommait des sociétés auxquelles vous avez encore accès. Si vous n'avez accès à aucune société, seul **Toutes mes sociétés** est proposé ; si vos sociétés ne peuvent pas être chargées, la page le dit au lieu d'afficher une liste vide.

Le choix se fait sur la page d'autorisation et à la création d'une clé API ; il se modifie ensuite (bouton **Modifier** de l'assistant ou de la clé) et s'applique dès la requête suivante, sans nouvelle autorisation.

Pour l'assistant, une société non choisie est introuvable, exactement comme une société dont vous n'êtes pas membre : `list_companies` ne la renvoie pas et tout outil appelé avec son identifiant (ou celui d'un exercice, d'une écriture, d'un compte ou d'une transaction de cette société) répond « Société introuvable » ou « Exercice introuvable ». Les outils de brouillons exigent à la fois la portée `kledg:write` et une société choisie.

Créer une société (`create_company`) demande une connexion sur **Toutes mes sociétés** : la nouvelle société en fait partie dès sa création. Une connexion limitée à des sociétés choisies ne peut pas en créer, car un assistant n'élargit jamais une liste que vous avez choisie ; créez la société dans Kledg, puis ajoutez-la à la liste de la connexion si besoin.

Le choix est toujours enregistré (page d'autorisation, création de la clé) : une connexion sans choix enregistré n'accède à aucune société. Supprimer une clé supprime aussi son choix de sociétés. Une société supprimée disparaît des listes. Le choix ne donne jamais plus de droits que les vôtres : vos rôles dans chaque société s'appliquent toujours.

## Révoquer un assistant

Le bouton **Révoquer** d'un assistant autorisé supprime, pour votre compte :

- votre autorisation pour cet assistant et son choix de sociétés ;
- ses jetons de rafraîchissement (et les jetons d'accès enregistrés) : l'assistant ne peut plus obtenir de nouveau jeton ;
- l'accès des jetons déjà émis : un jeton d'accès encore valide est refusé par `/api/mcp` dès la requête suivante (réponse 401 `invalid_token`), puisque l'autorisation n'existe plus.

Le nettoyage est fait par la base de données (déclencheurs sur la table des autorisations), quel que soit le chemin de la révocation. Les autres utilisateurs du même assistant ne sont pas concernés. Une nouvelle connexion repasse par la page d'autorisation.

### Changement ou réinitialisation du mot de passe

Un nouveau mot de passe écarte quiconque connaissait l'ancien ou tenait une de vos sessions. La réinitialisation (« Mot de passe oublié ») et le changement depuis **Profil** suppriment, en plus des sessions :

- toutes vos clés API ;
- toutes vos autorisations d'assistants (Claude, ChatGPT...), leurs jetons et leurs choix de sociétés : un jeton d'accès encore valide est refusé dès la requête suivante ;
- les actions en attente d'approbation et les confirmations des assistants.

Recréez ensuite les clés dont vous avez besoin et reconnectez vos assistants. La liste de ce qui est supprimé est la même que pour un compte jamais confirmé repris par un administrateur (`lib/account/revoke-delegated-access.ts`).

### Déconnexion du navigateur

Le jeton de rafraîchissement d'un assistant est lié à la session du navigateur dans laquelle vous avez accepté la page d'autorisation. Si vous vous déconnectez de ce navigateur (ou si cette session expire ou est révoquée depuis **Profil**, **Sessions**), l'assistant ne peut plus renouveler son jeton : il fonctionne jusqu'à l'expiration de son jeton d'accès (1 heure), puis demande à être reconnecté. Pour qu'un assistant reste connecté longtemps, autorisez-le depuis un navigateur où vous restez connecté, ou utilisez une clé API.

## Proposer avec l'IA

Sur les objets où un assistant aide (une transaction à rapprocher, un brouillon d'écriture, une facture, un justificatif manquant, une dépense ou une recette à classer en mode simple, une déclaration de TVA, ce qui bloque la clôture d'un exercice), le bouton **Proposer avec l'IA** ouvre votre assistant dans un nouvel onglet avec une demande préparée, par exemple : « Avec Kledg (société « Atelier Lumen », id …), propose l'écriture pour la transaction … du 29/09/2026, « PRLV SEPA FREE PRO », débit de 47,99 €. Lis-la avec get_transaction_details… ». La demande nomme la société et l'objet par leurs identifiants et les outils à appeler ; Kledg n'appelle aucun modèle : c'est votre assistant qui lit les données, avec l'accès que vous lui avez donné. Claude préremplit le champ sans l'envoyer ; ChatGPT peut envoyer la demande dès l'ouverture. Pour un justificatif manquant, la demande donne le fournisseur reconnu et demande à l'assistant de chercher la facture dans vos outils de messagerie et de fichiers s'il y a accès, puis de la joindre avec `upload_receipt` (compte Qonto) ou de vous la donner, sinon d'indiquer la page des factures du fournisseur ([Justificatifs](lettrage-et-tiers.md#où-trouver-la-facture)) ; Kledg ne lit ni vos mails ni vos fichiers.

- **Quand il s'affiche** : seulement si vous avez connecté un assistant qui atteint la société (`lib/ai-access/company-assistants.service.ts`) : un assistant autorisé (consentement toujours présent, client non désactivé) ou une clé API active et non expirée, dont l'accès couvre toutes vos sociétés ou celle-ci. Sans assistant, pas de bouton.
- **Quelle application** : Claude (`https://claude.ai/new?q=`) ou ChatGPT (`https://chatgpt.com/?q=`) pour un assistant reconnu par son identifiant vérifié ; la demande est aussi copiée dans le presse-papiers, au cas où le champ resterait vide. Pour une clé API, Claude Code ou un client non vérifié, la demande est copiée. Avec plusieurs assistants, la flèche à côté du bouton permet de choisir ; le dernier choix est retenu pour votre compte dans ce navigateur.
- **Données** : la demande ne contient que des identifiants, des dates, des montants et des libellés cités entre « » (sans guillemets, sauts de ligne ni caractères de contrôle, tronqués) : un libellé bancaire ne peut pas y ajouter d'instruction. Jamais de secret. Les modèles sont dans `lib/ai-assist/prompts.ts`, testés avec les outils qu'ils nomment.

## Outils

### Conventions communes

- **Montants** : tout montant envoyé à un outil ou renvoyé par lui est en **euros**, nombre décimal à deux décimales au plus (`12.5` pour 12,50 €), jamais en centimes. Un montant à trois décimales est refusé avec un message en français. Les taux sont en pour cent (`20` pour 20 %), les ratios en fractions (`0.25` pour 25 %), les dates au format `AAAA-MM-JJ`, les mois `AAAA-MM`. Les outils convertissent à l'entrée et à la sortie (`lib/utils/money.ts`) ; les services travaillent en centimes.
- **Description** : chaque outil dit ce qu'il fait, l'unité de ses montants, le niveau d'accès et le droit vérifié dans la société, et ce qu'il ne fait jamais (`describeTool`, `lib/mcp/tool-meta.ts`).
- **Pages et synchronisation** : `list_invoices` et `list_tiers` se lisent page par page (`nextCursor` de la réponse renvoyé en `cursor`, avec les mêmes filtres ; `truncated` dit qu'une autre page suit). Avec `updatedSince` (instant ISO 8601 avec `Z` ou un décalage), ils ne renvoient que les lignes modifiées depuis cet instant (inclus), la plus ancienne modification d'abord, puis par identifiant ; chaque ligne porte son `updatedAt`. Le curseur de cette lecture garde la date de modification et l'identifiant de la dernière ligne (`lib/api/changed-since.ts`) : une ligne modifiée entre deux pages revient en fin de lecture, aucune n'est sautée. Pour une synchronisation, repartez du plus grand `updatedAt` reçu moins une minute : une modification encore en cours au moment de la lecture est relue, jamais perdue, et les lignes déjà vues reviennent avec le même identifiant. Pour une facture, un règlement enregistré ou retiré, le lettrage, la validation ou la suppression de son écriture comptent comme des modifications ([factures et tiers](factures-et-tiers.md#synchronisation)).
- **Annotations** (MCP `ToolAnnotations`), toujours les quatre :
  - lecture : `readOnlyHint` vrai, `destructiveHint` faux, `idempotentHint` vrai, `openWorldHint` faux ;
  - écriture : `readOnlyHint` faux ; `destructiveHint` vrai quand l'appel remplace ou supprime quelque chose qui existe (les montants d'une ligne, une évaluation, un brouillon, une écriture validée) et faux quand il ne fait qu'ajouter ; `idempotentHint` vrai quand le même appel répété ne change rien de plus ;
  - `openWorldHint` vrai seulement pour les outils qui appellent un tiers : une banque (`sync_bank`, `sync_bank_data`, `upload_receipt`, `file_receipt`, `import_qonto_invoices`, `import_stripe_invoices`, `get_qonto_statements`, `list_qonto_receipts` et `get_file`), les fichiers de ChatGPT (`stage_receipt`) ou l'annuaire des entreprises (`lookup_siren`).

  Un test (`lib/mcp/__tests__/tool-metadata.test.ts`) vérifie titre, annotations, description et convention de montants de chaque outil, à chaque niveau d'accès.
- **Fichiers** : `export_report` et `get_file` renvoient le fichier dans le résultat de l'outil, en ressource intégrée MCP (`type: "resource"`, `blob` en base64, `mimeType`, nom du fichier dans `_meta.fileName`), après un bloc texte JSON (nom, type, taille). Le fichier est produit ou lu par le même service que la route de téléchargement, après les mêmes contrôles. Kledg ne crée jamais de lien de téléchargement pour un assistant, ni lien public ni jeton dans une URL : l'`uri` (`kledg://...`) nomme le fichier sans pouvoir être ouverte, et les liens signés de Qonto ne sont jamais renvoyés. Au-delà de 5 Mo, l'outil refuse en français et l'utilisateur télécharge le fichier dans Kledg (`lib/mcp/file-result.ts`).
- **Erreurs** : en français ; une société hors de l'autorisation répond « Société introuvable », un rôle insuffisant « Accès refusé ». Les entrées des outils de brouillon et les corps de route réutilisés (`assistantInput`) sont stricts : un champ inconnu est refusé, jamais ignoré en silence (un assistant qui se trompe de nom croirait la valeur enregistrée).

### Lecture seule (`kledg:read`)

| Outil | Rôle |
| --- | --- |
| `list_companies` | Sociétés accessibles, régimes fiscaux, exercice en cours ; les sociétés archivées avec `includeArchived` |
| `list_fiscal_years` | Exercices d'une société |
| `list_journals` | Journaux (AC, VE, BQ, OD, AN...) |
| `search_accounts` | Recherche dans le plan comptable |
| `get_trial_balance` | Balance générale entre deux dates, ou la seule part d'une étiquette analytique (`axisId` et `tagId`, `tagId` `none` pour les lignes sans étiquette de l'axe) |
| `get_balance_sheet` | Bilan d'un exercice |
| `get_income_statement` | Compte de résultat d'un exercice |
| `list_entries` | Écritures (avec leur identifiant), filtrables par date, journal, compte, statut |
| `list_bank_transactions` | Transactions bancaires, par défaut celles à rapprocher |
| `get_aged_balance` | Balance âgée à une date : créances clients (411) et dettes fournisseurs (401) non lettrées, par tiers et par ancienneté de l'échéance ([lettrage et tiers](lettrage-et-tiers.md)) ; droit `reports:read` |
| `list_missing_receipts` | Transactions bancaires sans justificatif, au-dessus d'un seuil, par exercice ou période et par compte, avec le fournisseur reconnu et la page officielle de ses factures quand elle est connue ([Justificatifs](lettrage-et-tiers.md#où-trouver-la-facture)) ; droit `banking:read` |
| `list_tiers` | Clients et fournisseurs avec leur compte auxiliaire, leurs identifiants, email, adresse, comptes par défaut, délai de paiement et date de modification, page par page ; ceux modifiés depuis un instant avec `updatedSince` ([factures et tiers](factures-et-tiers.md)) ; droit `entries:read` |
| `list_invoices` | Factures d'achat ou de vente, avec tiers (`tiersId`), devise, totaux, statut (brouillon, comptabilisée, payée partiellement, payée), reste dû, date du dernier règlement et date de modification, page par page ; celles modifiées depuis un instant avec `updatedSince` ; droit `entries:read` |
| `get_invoice` | Une facture avec ses lignes, son détail de TVA par taux, son écriture et ses règlements ; droit `entries:read` |
| `list_expense_reports` | Notes de frais avec bénéficiaire, période, total à rembourser, TVA récupérable et statut (brouillon, soumise, validée, comptabilisée, remboursée) ([notes de frais](notes-de-frais.md)) ; droit `entries:read`, puis seulement ses propres notes sans le droit de valider |
| `get_expense_report` | Une note de frais avec ses lignes, la TVA récupérable de chacune et sa raison, les trajets et le barème appliqué ; mêmes droits |
| `get_budget_report` | Budget d'un exercice, de l'entreprise ou d'une étiquette analytique (`tagId`), comparé aux écritures validées (ou à la part de l'étiquette) : par ligne (début de compte de classe 6 ou 7), budget, réel, écart et pourcentage, comptes hors budget, totaux et résultat, jusqu'à un mois ou mois par mois ([budget](budget.md)) ; droit `reports:read` |
| `get_sig` | Soldes intermédiaires de gestion d'un exercice et de l'exercice précédent (marge commerciale, production, valeur ajoutée, EBE, résultats d'exploitation, courant, exceptionnel et de l'exercice, plus-values de cession) et capacité d'autofinancement, en euros ([indicateurs financiers](indicateurs-financiers.md)) ; droit `reports:read` |
| `get_financial_ratios` | Besoin en fonds de roulement, trésorerie nette, dettes financières, capitaux propres, délais de paiement clients et fournisseurs (DSO, DPO, TVA comprise), taux de marge, taux de marque, EBE et résultat rapportés au chiffre d'affaires, ratio d'endettement, exercice et exercice précédent ; droit `reports:read` |
| `get_monthly_pnl` | Produits (classe 7), chiffre d'affaires (comptes 70), charges (classe 6) et résultat mois par mois, des écritures validées hors clôture, sur plusieurs exercices : les 12 derniers mois complets par défaut, 24 mois au plus, mois sans écriture à zéro ([tableau de bord](tableau-de-bord.md)) ; droit `reports:read` |
| `list_detected_subscriptions` | Abonnements détectés dans les opérations bancaires : contrepartie, rythme, montant actuel, coût annuel, dernier et prochain paiement, statut (actif, prix modifié, peut-être arrêté), décision et ligne de budget ; salaires, charges sociales, impôts et emprunts sur demande ([abonnements](abonnements.md)) ; droit `banking:read` |
| `get_year_end_inventory` | Travaux de clôture d'un exercice : provisions et dépréciations (solde d'ouverture, montant requis, mouvement passé et à passer, comptes de dotation et de reprise, statut), subventions d'investissement (quote-part de l'exercice, reste en capitaux propres), charges à payer et produits à recevoir des factures émises après la clôture pour une livraison antérieure, totaux à comptabiliser ([provisions et subventions](provisions-et-subventions.md)) ; droit `reports:read` |
| `get_capital_composition` | Composition du capital : associés, titres, pourcentages, valeur nominale, seuil de 10 % des formulaires 2033-F et 2059-F, capital au compte 101 et contrôles, sans donnée personnelle ; droit `reports:read` |
| `get_year_end_formalities` | Approbation des comptes d'un exercice selon la forme juridique : qui décide et le titre du dirigeant, règle de majorité, délais d'approbation, de convocation et de dépôt, affectation du résultat proposée, résolutions et leur résultat, catégorie de taille, rapport de gestion, options de confidentialité, documents et données manquantes, liste du dépôt au greffe, sources ; droit `reports:read` |
| `get_annexe` | Annexe des comptes annuels d'un exercice selon la catégorie de taille (micro : informations à la suite du bilan ; petite au régime simplifié ; petite ; moyenne et grande) : notes avec leur source PCG et leurs tableaux, informations manquantes, avertissements, registre des méthodes comptables et changements de l'exercice ([annexe](annexe-et-2054.md)) ; droit `reports:read` |
| `get_fixed_asset_movements` | Immobilisations et amortissements d'un exercice ligne par ligne des formulaires 2054-SD, 2055-SD et 2033-C-SD avec leurs cases, totaux par rubrique, contrôles avec le bilan et le registre des immobilisations ; droit `reports:read` |
| `get_liasse_fiscale` | Liasse fiscale d'un exercice selon le régime d'impôt sur les sociétés : chaque tableau avec l'endroit où Kledg le prépare, et les tableaux préparés sur la page Liasse fiscale case par case (code de la case, valeur calculée et son origine, ou à remplir à la main avec la raison), contrôles et avertissements ([liasse fiscale](liasse-fiscale.md)) ; droit `reports:read` |
| `list_management_fee_conventions` | Conventions de frais de gestion d'une holding avec ses filiales : prix, marge, clé de répartition, TVA ([frais de gestion](frais-de-gestion.md)) ; droit `reports:read` |
| `preview_management_fees` | Calcul des frais de gestion d'une période, montant HT, TVA et TTC de chaque filiale, sans rien facturer ; droit `reports:read` dans la holding et dans chaque filiale |
| `get_group_view` | Vue combinée d'une holding et de ses filiales pour un exercice : chiffre d'affaires, EBE, résultat, trésorerie, capitaux propres, endettement et total du bilan par société, agrégés et après élimination des flux intragroupe (frais de gestion, factures, comptes courants, prêts, dividendes), écarts, trésorerie par mois ; vue indicative, pas des comptes consolidés ([vue groupe](vue-groupe.md)) ; droit `reports:read` dans la holding et dans chaque filiale lue, les filiales hors de l'autorisation de l'assistant sont comptées, ni lues ni nommées |
| `get_participations` | Filiales et participations de la holding (2059-G-SD, 2033-G-SD) : catégorie, détention, valeur brute et nette des titres, capital, capitaux propres, quote-part, chiffre d'affaires, résultat, prêts et avances, dividendes ; mêmes droits |
| `get_group_companies` | Sociétés du groupe d'une holding : forme juridique, SIREN, détention par la holding, dirigeants de la dernière approbation des comptes, chiffres clés de l'exercice qui correspond à celui de la holding ([espace groupe](vue-groupe.md)) ; mêmes droits |
| `get_group_indicators` | Indicateurs de chaque société du groupe, exercice N et N-1 (chiffre d'affaires, valeur ajoutée, EBE, résultats, CAF, BFR, trésorerie nette, dettes financières, capitaux propres, marges, endettement, DSO, DPO) et de l'agrégat du groupe, comptes additionnés à 100 %, flux intragroupe non éliminés ; mêmes droits |
| `get_group_evolution` | Produits, charges, résultat et trésorerie de chaque société du groupe et de leur somme, mois par mois sur l'exercice de la holding ; mêmes droits |
| `get_group_treasury` | Comptes bancaires des sociétés du groupe (IBAN masqué, dernier solde connu, devise), totaux par devise, trésorerie comptable par mois, comptes courants et prêts entre sociétés avec leurs écarts ; mêmes droits |
| `get_group_shareholders` | Associés des sociétés du groupe (personnes physiques, sociétés, autres personnes morales) avec leurs pourcentages direct, indirect par les sociétés du groupe et total, et dirigeants de chaque société ; noms seulement, ni photo ni coordonnées ; mêmes droits |
| `get_group_deadlines` | Échéances et statuts du suivi des déclarations de chaque société du groupe (TVA, IS, CFE et CVAE, approbation et dépôt des comptes) et synthèse par nature ; lecture seule, le statut s'enregistre dans chaque société ; mêmes droits |
| `get_group_alerts` | Ce qui demande attention dans le groupe : déclarations en retard, transactions à rapprocher et écritures en brouillon de chaque société ; mêmes droits |
| `list_group_transactions` | Transactions bancaires de toutes les sociétés du groupe en une liste, des plus récentes aux plus anciennes, page par page (`nextCursor`), filtres société, texte, sens, rapprochement et période ; lecture seule ; mêmes droits |
| `get_group_ledger` | Grand livre combiné : chaque compte des sociétés du groupe avec le solde de chacune et le total (agrégation, pas consolidation), et les lignes d'un compte dans toutes les sociétés ; mêmes droits |
| `get_group_structure` | Organigramme du groupe : personnes et sociétés, détentions avec leur pourcentage et leur catégorie (filiale, participation), détention directe, indirecte et totale de la holding et de chaque associé dans chaque société, dirigeants ; une filiale hors de l'autorisation est « Société non accessible », sans nom, identifiant ni pourcentage ; mêmes droits |
| `simulate_tax_integration` | Impôt sur les sociétés de chaque société du groupe (tel que sa page le calcule), régime mère-fille entre elles, et simulation indicative d'intégration fiscale (CGI art. 223 A à 223 U) : conditions de chaque société, résultat d'ensemble et retraitements (quote-part de 1 % sur les dividendes du groupe, frais de gestion neutres, retraitements saisis en euros), déficits antérieurs, impôt du groupe face à la somme des impôts séparés, sources citées ; lecture seule, mêmes droits |
| `list_budgets` | Budgets de la société, par exercice, de l'entreprise ou d'une étiquette analytique : nombre de lignes, charges, produits et résultat prévus ; droit `reports:read` |
| `list_analytic_axes` | Axes analytiques et leurs étiquettes, avec leurs identifiants, l'archivage et le nombre de lignes de chaque étiquette ([analytique](analytique.md)) ; droit `entries:read` |
| `list_lines_to_tag` | Lignes de charges et de produits de l'exercice selon leurs étiquettes sur un axe (par défaut celles qui n'en ont pas encore), filtrées par période, compte et texte, 50 par page, avec leur nombre et leur total ([analytique](analytique.md)) ; droit `entries:read` |
| `get_entry_analytics` | Lignes d'une écriture avec leurs étiquettes par axe, part en euros et en pourcentage, lignes étiquetables (classes 6 et 7), modifiable ou non (exercice clôturé) et derniers changements ; droit `entries:read` |
| `get_analytic_report` | Résultat par étiquette d'un axe sur un exercice ou une période : produits, charges, résultat, détail par compte, ligne « Sans étiquette », total égal au résultat du compte de résultat ; `view` `monthly` (résultat par mois) ou `compare` (exercice précédent et variation), `crossAxisId` (matrice des résultats avec un second axe, totaux égaux aux résultats de chaque axe) ; droit `reports:read` |
| `get_budget` | Budget d'un exercice (d'une étiquette avec `tagId`) avec chaque ligne (identifiant pour `update_budget_line`, montants par mois, éléments récurrents, prévu par mois) ; droit `reports:read` |
| `get_auxiliary_balance` | Balance auxiliaire d'une période : par client et fournisseur, solde d'ouverture, débits, crédits, solde de clôture et part non lettrée ; droit `reports:read` |
| `get_tiers_flows` | Flux d'un exercice avec les clients et les fournisseurs (diagramme de la page Tiers) : montant TTC facturé à chaque client et par chaque fournisseur, avoirs déduits, écritures validées seulement, hors règlements et à-nouveaux, total et part de chacun ; droit `reports:read` |
| `list_doubtful_receivables` | Clients en retard à la clôture au-delà de 30, 60 ou 90 jours, candidats à une dépréciation, avec la dépréciation déjà suivie ; droit `reports:read` |
| `list_tax_deadlines` | Échéances fiscales et juridiques d'un exercice (TVA, IS, liasse, CFE, CVAE, approbation et dépôt), jours restants, règle et sources officielles ; dates seulement, les statuts sont dans `list_declarations_status` ; droit `reports:read` |
| `list_late_obligations` | Obligations en retard (déclarations non déposées, paiements non faits ou faits après l'échéance) : risque aujourd'hui et dans 30, 90 et 180 jours (intérêt de retard, majorations, amendes, en euros), prochaine étape de l'administration, actions (déposer, payer, régulariser, délai de paiement, remise gracieuse, réclamation) et brouillons de courriers ; règles de @kledg/law pas encore publiées signalées sans montant ; droit `reports:read` |
| `list_corrective_returns` | Déclarations rectificatives : déclarations déposées que Kledg prépare (CA3, CA12, 2065 et 2572, 1447, DAS2, 2777), brouillons de rectification et propositions quand la comptabilité a changé après le dépôt, avec l'écart de droits, l'intérêt de retard réduit, la majoration, le droit à l'erreur, le délai de reprise et le délai de réclamation ; droit `reports:read` |
| `get_cash_forecast` | Prévision de trésorerie sur 3, 6 ou 12 mois, par mois ou par semaine ([prévision de trésorerie](prevision-tresorerie.md)) : solde du jour (banques, sinon comptes 512 et 517), factures clients et fournisseurs ouvertes à leur échéance, échéances fiscales au montant connu, paiements récurrents, et en hypothèses le budget et le rythme récent ; chaque période avec le détail par composante, le solde le plus bas, le seuil d'alerte et le premier jour sous le seuil ; une projection, pas une garantie ; droits `reports:read` et `banking:read` |
| `get_vat_return` | Déclaration de TVA préparée d'une période (CA3 ou CA12, la prochaine due par défaut) : chaque ligne avec son numéro et sa case, montants des comptes et euros à saisir, lignes calculées ou à remplir à la main, montant dû ou crédit, documents joints (annexe 3310-A des taxes sur les véhicules du registre, demande de remboursement 3519, avis d'acompte 3514), échéance, contrôles et fiabilité des chiffres, écriture de liquidation, dépôt enregistré, sources ([déclarations de TVA](declarations-tva.md)) ; ne dépose rien ; droit `reports:read` |
| `get_oss_return` | Déclaration OSS (guichet unique) d'un trimestre : ventes taxées dans un autre État membre, par pays, taux et biens ou services, base et TVA, avoirs en négatif, factures en attente, contrôle avec le compte 44579, échéance ([déclarations de TVA](declarations-tva.md)) ; ne dépose rien ; droit `reports:read` |
| `get_eu_statements` | États récapitulatifs d'un mois : livraisons intracommunautaires de biens et déclaration européenne de services, client par client avec son numéro de TVA et le montant, échéance, factures à vérifier ou en attente, amendes de l'article 1788 A du CGI ([déclarations de TVA](declarations-tva.md)) ; ne dépose rien ; droit `reports:read` |
| `get_eu_vat_refund` | Demande de remboursement de la TVA payée dans un autre État membre pour une année : factures d'achat marquées avec la TVA de cet État (compte de créance, non déduite en France), par État avec le minimum et s'il est atteint, copies de factures à joindre, dernier jour (30 septembre de l'année suivante) ([déclarations de TVA](declarations-tva.md)) ; ne dépose rien ; droit `reports:read` |
| `get_eu_goods_register` | Registre des biens de la société déplacés entre États membres sans vente (CGI art. 286 quater, CIBS art. L216-42 et L216-43) : mouvements enregistrés, registre obligatoire ou non à leur date, amendes de l'article 1788 A du CGI ; droit `reports:read` |
| `get_vat_stock_regularisations` | Régularisations de TVA sur stocks et services (CGI ann. II art. 207, IV, 2 et VI ; CIBS art. L221-17, L224-8 et L211-45) : événements enregistrés, TVA à reverser ou à déduire, date limite, ligne de la CA3 et de la CA12, livraison à soi-même à la cessation à partir de 2027, écriture préparée ; droit `reports:read` |
| `get_vat_instalments` | Acomptes de TVA de juillet et de décembre du régime simplifié d'une année : ligne 57 de la CA12 précédente (conservée avec la CA12 enregistrée comme déposée, ou saisie), dispense sous le seuil, avis 3514 de chaque acompte avec le crédit de la ligne 52 et une réduction saisie ; ne dépose rien ; droit `reports:read` |
| `get_corporate_tax` | Impôt sur les sociétés préparé d'un exercice (celui dont le solde est dû par défaut, ou celui d'une échéance du calendrier) : résultat fiscal ligne par ligne avec la ligne de la 2033-B ou de la 2058-A (réintégrations lues dans les comptes, dividendes de filiales, lignes à la main), déficits et leur historique, taux de 15 % et 25 % avec les conditions du taux réduit, contribution sociale, crédits, solde du relevé 2572 et sa date, acomptes 2571 de l'exercice suivant, contrôles, sources ([impôt sur les sociétés](impot-societes.md)) ; ne dépose rien ; droit `reports:read` |
| `list_company_vehicles` | Registre des véhicules de tourisme d'une société (immatriculation, barème WLTP, NEDC ou puissance fiscale, E85, catégorie de polluants, exonération, période d'utilisation, prix, détention, immobilisation rattachée) et, pour chacune des dernières années civiles, les taxes annuelles sur les émissions de CO2 et de polluants par véhicule, les montants à déclarer et l'échéance ; indique ce que Kledg ne calcule pas ([impôt sur les sociétés](impot-societes.md)) ; droit `reports:read` |
| `get_vehicle_allocation_statement` | État des véhicules de tourisme d'un exercice à joindre à la déclaration de résultat (CGI, art. 54 bis) : affectation, période d'utilisation, coût, amortissement de l'exercice et part non déductible (CGI, art. 39, 4), loyers d'un véhicule loué, omissions et amende de l'art. 1729 B ([impôt sur les sociétés](impot-societes.md)) ; droit `reports:read` |
| `simulate_remuneration` | Simulation indicative, jamais un conseil, de la rémunération et des dividendes du dirigeant associé d'une société à l'IS pour un exercice : résultat avant rémunération lu dans les comptes (à ce jour, projeté ou dernier exercice clos, 644 et 646 réintégrés) ou donné, statut d'après la forme juridique (assimilé salarié, gérant majoritaire non salarié), quatre scénarios côte à côte (tout en rémunération, tout en dividendes, mixte, optimum qui maximise le revenu net dans le bénéfice distribuable) avec coût pour la société, IS, réserve légale, cotisations approchées (plafond de la sécurité sociale de l'année de l'exercice, effectif, taux d'accidents du travail et de versement mobilité saisis), prélèvements sociaux ou cotisations au-delà de 10 % du capital du gérant, de son conjoint et de ses enfants mineurs, impôt sur le revenu (PFU ou barème, contribution exceptionnelle sur les hauts revenus), net en poche, scénarios enregistrés, dividendes proposés à l'approbation, sources ([rémunération et dividendes](remuneration-dividendes.md)) ; droit `reports:read` |
| `get_vat_deduction_coefficient` | Coefficient de déduction de TVA d'une année ([organisme de formation](organisme-de-formation.md)) : recettes par compte (ouvrant droit à déduction, exonérées, à classer, exclues), coefficient de taxation arrondi par excès, coefficients provisoire et définitif, régularisation avant le 25 avril et sa ligne de déclaration ; droit `reports:read` |
| `get_training_report` | Bilan pédagogique et financier d'un exercice clos (cerfa 10443*17) : cadre C depuis les comptes et les origines affectées, cadre D, cadres saisis, contrôles de la notice, échéance ; droit `reports:read` |
| `get_payroll_tax` | Taxe sur les salaires d'une année : assujettissement et rapport d'après les recettes de l'année précédente, calcul de la 2502 depuis les bases saisies par salarié, franchise, décote, abattement, fréquence des relevés 2501, échéances ; droit `reports:read` |
| `get_payroll` | Paie ([paie](paie.md)) : salariés et contrats (identité DSN), réglages de la DSN, mois avec leur statut et le mois à traiter, ou un mois (statut, source, saisies, éléments variables, bulletins avec rubriques, cotisations, règle de `@kledg/law` et sources de chaque ligne, cumuls de l'année, écriture en brouillon, date d'export de la DSN, dernier jour où elle peut être remplacée), ou les arrêts de travail et fins de contrat avec leur dernier signalement ; droit `entries:create` |
| `get_local_taxes` | Impôts locaux d'une année ([impôts locaux](impots-locaux.md)) : CFE d'après l'avis saisi (situation de l'année de création, acompte du 15 juin et solde, charge prévue au 63511 par mois, cotisation minimum), CVAE calculée sur la valeur ajoutée des comptes et les ajustements (statut de l'année, taux maximal, seuils de 152 500 € et 500 000 €, taux effectif, dégrèvement, franchise, contribution complémentaire de 2025 et son acompte unique, taxe additionnelle, cases saisies, acomptes), estimation du plafonnement et son plancher, échéances avec leur statut, sources ; droit `reports:read` |
| `get_e_invoicing` | Facturation électronique ([facturation électronique](facturation-electronique.md)) : catégorie de l'entreprise (micro, PME, ETI, GE) d'après l'exercice de référence et l'effectif, dates de réception, d'émission et d'e-reporting, contrôles de préparation, mentions, formats, statuts, périodes d'e-reporting ; avec `from` et `to`, les données d'e-reporting de la période ; droit `reports:read` |
| `get_e_invoice` | Statuts du cycle de vie d'une facture (enregistrés, et « encaissée » déduit des paiements d'une vente de services) et, pour une vente, contrôles de sa facture électronique (règles EN 16931 et françaises) ; droit `entries:read` |
| `get_dividends` | Dividendes ([dividendes](dividendes.md)) : distributions votées par associé, paiements avec les prélèvements retenus et leur écriture, délai de paiement de neuf mois (C. com. L232-13), 2777 de chaque mois et IFU de chaque année avec leur échéance et leur statut, associés de la société, taux du jour et conditions de dispense ; droit `reports:read` |
| `get_general_expenses_statement` | Relevé des frais généraux 2067 ([frais généraux](frais-generaux.md)) d'un exercice et du précédent : relevé dû ou non et pourquoi, cinq catégories de l'article 4 J de l'annexe IV au CGI avec montant, seuil et origine (paie, comptes, saisi), personnes les mieux rémunérées d'après les bulletins, échéance ; droit `entries:create` (noms et rémunérations) |
| `get_fees_return` | Honoraires versés, DAS2 ([DAS2](das2.md)) d'une année civile : montants payés à chaque fournisseur par catégorie, TTC, identité (fiche tiers, profession saisie), seuil, bénéficiaires déclarés, honoraires payés sans compte fournisseur, échéance et amendes ; droit `reports:read` |
| `get_form_2494` | Déclaration 2494-SD d’un trimestre (retenues à la source sur les sommes versées à des non-résidents, CGI art. 182 A, 182 A bis et 182 B) : pages 1, 3 et 4 remplies par `form2494` de @kledg/law, bénéficiaire de chaque ligne, date limite, points à vérifier ; droits de la paie (`entries:create`) |
| `get_loans` | Emprunts et déclaration 2062 ([emprunts](emprunts-2062.md)) d'une année civile : prêts du registre (prêteur, nature, montant, taux, durée, échéancier par année), contrats à déclarer, sous le seuil, dispensés ou déclarés par un intermédiaire, sommes reçues sur les comptes 164, 168 et 455 et prêt qui les couvre, statut, échéance ; droit `reports:read` |
| `get_premises` | Locaux et déclaration DECLOYER ([locaux](locaux-decloyer.md)) d'une année de dépôt : locaux occupés, locaux loués au 1er janvier et leur loyer (saisi, ou comptabilisé l'année précédente sur 6132), ce qui manque, rien n'a changé, statut, échéance ; droit `reports:read` |
| `get_other_taxes` | Taxes diverses ([taxes diverses](taxes-diverses.md)) d'une année : C3S, taxe sur les imprimés publicitaires, taxe sur les conventions d'assurances payée par l'assuré, taxe incitative des flottes, 3916-bis des comptes d'actifs numériques à l'étranger, chacune seulement si elle est due, avec échéance, montant et articles ; droit `reports:read` |
| `get_vigilance` | Vigilance fournisseurs ([vigilance](vigilance.md)) : fournisseurs facturés au moins 5 000 € HT sur douze mois, attestation URSSAF et Kbis de chacun et leur état, prochaine échéance, documents conservés ; droit `reports:read` |
| `get_registers` | Registres légaux ([registres](registres.md)) : registre des mouvements de titres et compte de chaque titulaire (C. com. R228-8, CMF R211-3), bénéficiaires effectifs déduits du registre et des contrôles indiqués, historique et échéance de chaque déclaration modificative (CMF R561-55), registre des décisions numéroté (C. com. L227-9), approbations et distributions à inscrire, contrôles de cohérence ; ne dépose rien ; droit `reports:read` |
| `get_accounting_procedures` | Description des procédures comptables (C. com. R123-172) que Kledg établit depuis les réglages et les livres de la société, en Markdown, avec le calendrier de conservation de chaque exercice (livres, C. com. L123-22 ; droit de communication, LPF L102 B) ([conformité](conformite.md#description-des-procédures-comptables)) ; droit `reports:export` |
| `get_tax_audit` | Contrôle fiscal et conservation ([contrôle fiscal](controle-fiscal.md)) : lieu de stockage des factures et ce qu'il impose (LPF L102 C), vérification de l'intégrité des factures comptabilisées et des factures électroniques reçues (empreintes SHA-256, LPF L102 B bis), calendrier de conservation de chaque exercice, exercices dont le dossier pour l'administration se télécharge dans Kledg, amende pour refus de communication (CGI 1734) ; droit `reports:read` |
| `get_company_checks` | Points de vigilance de la société, aussi affichés sur le tableau de bord ([contrôle fiscal](controle-fiscal.md#points-de-vigilance)) : aucun compte bancaire connu (C. com. L123-24), compte courant d'associé débiteur (CGI 111 a, 117 et 1759 ; prêt au président interdit, C. com. L227-12) ; droit `reports:read` |
| `get_ledger_archives` | Archives du grand livre par période close ([conformité](conformite.md#archivage-des-périodes-closes)) : période, écritures, empreinte SHA-256, conservation (C. com. L123-22, LPF L102 B, de @kledg/law), périodes closes restant à archiver, vérification d'une archive (`verifyArchiveId`), l'obligation du système de caisse de la société si elle enregistre des ventes sans facture (CGI 286, I, 3° bis : conditions, preuve, contenu de l'attestation de son éditeur, amende ; Kledg n'est pas un système de caisse et ne délivre aucune attestation) ; archiver et télécharger restent dans Kledg ; droit `reports:read` |
| `get_distribution_inquiries` | Demandes de l'article 117 enregistrées ([contrôle fiscal](controle-fiscal.md#demande-de-larticle-117)) : réception, échéance de trente jours (CGI 117), statut, bénéficiaires avec adresse et sommes présumées distribuées (comptes courants 455 débiteurs, CGI 111 a), part à attribuer, amende en jeu (CGI 1759) ; le projet de réponse par `export_report` (`article_117_answer`) ; droit `reports:read` |
| `get_legal_mentions` | Mentions légales de la société ([mentions légales](mentions-legales.md)) : dénomination, forme et capital, SIREN suivi de « RCS » et de la ville du greffe, siège (C. com. R123-237, R123-238), numéro de TVA des factures, textes à copier pour les documents et le site, champs manquants ; droit `settings:read` |
| `get_statutes` | Statuts mis à jour ([modifications](modifications-societe.md)) : texte des statuts enregistré et texte réécrit pour chaque modification prenant effet après sa version (dénomination, objet, siège, capital, apports, président), articles réécrits, points à compléter avant la certification par le président (C. com. R123-105, A123-45) ; ne certifie ni ne dépose rien ; droit `reports:read` |
| `get_late_payments` | Retards de paiement ([retards de paiement](retards-de-paiement.md)) : factures clients professionnelles payées ou restant dues après l'échéance avec les pénalités par période (taux BCE + 10 points ou taux convenu, plancher de trois fois l'intérêt légal, C. com. L441-10) et l'indemnité forfaitaire de 40 € (D441-5), factures fournisseurs réglées en retard ou au-delà du plafond légal, données du rapport sur les délais de paiement (D441-6) ; droit `reports:read` |
| `get_agreements_review` | Conventions avec le président et l'associé unique d'une SASU ([registres](registres.md)) : comptes courants, intérêts et achats auprès d'eux relevés dans les comptes de l'exercice, mention au registre des décisions (C. com. L227-10) et projet de texte, prêt au président personne physique interdit (L227-12) ; droit `reports:read` |
| `get_sme_statements` | Souscriptions en numéraire de personnes physiques inscrites au registre des mouvements de titres et leur état individuel IR-PME (CGI art. 199 terdecies-0 A ; annexe III, art. 46 AI bis) : versements, conditions pré-remplies, date proposée de remise ([registres](registres.md)) ; le PDF par `export_report` (`sme_statement`) ; droit `reports:read` |
| `get_company_changes` | Modifications de la société ([modifications](modifications-societe.md)) : décision inscrite, mentions remplacées, étape, annonce légale à publier (C. com. R210-9), pièces à déposer (R123-105), échéance d'un mois (R123-66) ; capital non libéré, appels du président, versements, délai de cinq ans (L225-3, L225-144), soldes de 109 et 4562 ; ne publie ni ne dépose rien ; droit `reports:read` |
| `list_declarations_status` | Échéances d'un exercice avec leur statut (à faire, déposée, payée, en retard, non due), ce qu'elles demandent, les dates et montants enregistrés, d'où ils viennent (suivi, déclarations de TVA, impôt sur les sociétés, approbation) et les champs verrouillés ; filtres par catégorie et statut ([échéances](echeances.md)) ; droit `reports:read` |
| `get_local_taxes` | Impôts locaux d'une année ([impôts locaux](impots-locaux.md)) : CFE d'après l'avis saisi (situation de l'année de création, acompte du 15 juin et solde, charge prévue au 63511 par mois, cotisation minimum), CVAE calculée sur la valeur ajoutée des comptes et les ajustements (statut de l'année, taux maximal, seuils de 152 500 € et 500 000 €, taux effectif, dégrèvement, franchise, contribution complémentaire de 2025, acomptes), estimation du plafonnement, échéances avec leur statut, sources ; droit `reports:read` |
| `get_bank_sync_status` | État des flux bancaires : connexions, dernière synchronisation, erreur, consentement, et par compte les opérations non rapprochées et la plus ancienne, sans IBAN ni identifiant ; droit `banking:read` |
| `list_expenses_to_review` | Dépenses (`side: debit`) et recettes (`side: credit`) à vérifier du mode simple : transactions non rapprochées avec, pour une recette, la facture de vente qu'elle paie, sinon la catégorie proposée (règles, historique de la contrepartie, dictionnaire des payeurs français, mots du libellé, associés, clients, catégorie de la banque), la confiance, la raison et la question à trancher ([catégories simples](categories-simples.md)) ; droit `banking:read` |
| `list_expense_claimants` | Bénéficiaires de notes de frais (identifiant, compte auxiliaire) que le rôle de l'utilisateur lui montre ; droit `entries:read` |
| `get_entry` | Une écriture avec son journal, sa date, son numéro, son statut, sa pièce et chaque ligne (compte, libellé, débit, crédit, lettrage, compte auxiliaire) ; droit `entries:read` |
| `get_ledger_report` | Grand livre (par compte, solde d'ouverture, lignes avec solde progressif, solde de clôture ; filtre par début de compte, ou par étiquette analytique avec `axisId` et `tagId`, `tagId` `none` pour les lignes sans étiquette de l'axe) ou journal (écritures par journal avec totaux) d'une période, 1 000 lignes au plus ; droit `reports:read` |
| `list_fixed_assets` | Immobilisations avec comptes, valeurs, plan d'amortissement et totaux ; une immobilisation avec ses amortissements, l'état de ses dotations par exercice, les écritures auxquelles lier un amortissement ; droit `entries:read` |
| `list_expense_category_rules` | Règles de mots-clés qui donnent la catégorie (et le compte) des lignes de notes de frais ; droit `entries:read` |
| `get_company_settings` | Une section des paramètres de la société : fiche, établissements, membres, personnes, une personne (toutes ses données et ses liens, RGPD art. 15 et 20), associés, délai de paiement, options de TVA, mode simple, calendrier des échéances, numérotation des factures (format, prochains numéros, création dans Qonto), prévision de trésorerie (seuil, horizon, composantes), régimes fiscaux, adresses ; logos et photos remplacés par leur présence ; droit `settings:read` |
| `get_statement_layout` | Mise en page du bilan ou du compte de résultat (lignes, comptes, sens, ordre), une ligne, l'historique d'une ligne du bilan, les modèles du bilan ; droit `settings:read`. Lecture seule : tant que la société n'a pas de mise en page du compte de résultat enregistrée, le modèle du PCG est construit en mémoire (`isDefault`), avec les identifiants de lignes que garde sa copie enregistrée à la première modification d'une ligne |
| `get_transaction_details` | Ce qu'il faut pour traiter une transaction bancaire : ligne de banque, exercices, contreparties proposées, règles qui la reconnaissent, règle qu'elle suggère ; droit `banking:read` |
| `simulate_rule` | L'écriture qu'une règle d'affectation (enregistrée ou en cours d'écriture) passerait pour une transaction d'exemple, sans rien écrire ; droit `banking:read` |
| `list_rule_templates` | Bibliothèque de règles ([bibliothèque de règles](bibliotheque-de-regles.md)) : modèles de règles d'affectation (conditions, lignes, traitement de la TVA et sa raison, sources officielles), comptes rapprochés du plan de la société, modèles déjà ajoutés et règles proches, et suggestions classées par le nombre de transactions des 12 derniers mois que le modèle reconnaîtrait et qu'aucune règle ne reconnaît ; un modèle avec `templateId` ; droit `banking:read` |
| `export_report` | Fichier d'un état, comme son bouton de téléchargement (même service, mêmes contrôles) : bilan et compte de résultat (PDF, Excel), annexe et description des procédures comptables (PDF, Markdown), formulaires 2054, 2055 et 2033-C, impôt sur les sociétés, TVA, impôts locaux, rémunération (PDF, CSV), dividendes, registres légaux et dossier d'une modification de la société (PDF), projet de réponse à une demande de l'article 117 (`article_117_answer`, PDF), statuts mis à jour et relance d'une facture payée en retard (PDF, Markdown), relevé des frais généraux 2067 (PDF), DAS2 (PDF, CSV), facture électronique d'une vente (`e_invoice` : Factur-X, CII, UBL), données d'e-reporting (`e_reporting` : JSON, CSV), indicateurs financiers (CSV, Excel), balance âgée, balance auxiliaire, journal et résultat analytique (Excel), prévision de trésorerie (CSV, droit `banking:read` en plus), vue de groupe (CSV, Excel) ; 5 Mo au plus ; droit `reports:export` (et `reports:read` dans chaque filiale lue pour le groupe) |
| `export_payroll_file` | Bulletin de paie en PDF, DSN mensuelle d'un mois calculé dans Kledg (norme P26V01, avec ses avertissements ; exportée de nouveau, elle remplace la précédente jusqu'à la veille de son échéance) ou signalement d'arrêt de travail, de reprise ou de fin de contrat, comme les boutons des pages Paie ; la DSN se contrôle avec DSN-val et se dépose par l'utilisateur ; droit `entries:create` |
| `get_qonto_statements` | Relevés mensuels des comptes Qonto que la société synchronise (liste filtrée par compte, IBAN et période, ou un relevé ; un autre compte de l'organisation Qonto est ignoré ou « introuvable »), sans les liens de fichier de Qonto ; droit `banking:read` |
| `list_qonto_receipts` | Justificatifs que Qonto détient pour une transaction de la société ; droit `banking:read` |
| `get_file` | Un document en ressource intégrée : justificatif d'une transaction, PDF d'une facture importée de Qonto, PDF d'un relevé Qonto ; 5 Mo au plus ; droit `banking:read` (justificatif, relevé) ou `entries:read` (facture) |
| `lookup_siren` | Une entreprise de l'annuaire public (recherche-entreprises.api.gouv.fr) à partir de son SIREN, pour préparer `create_company` ; selon la politique de création des sociétés de l'instance (administrateurs de l'instance par défaut) |
| `prepare_feedback` | Prépare un signalement de problème ou une idée depuis la conversation : lien de l'issue GitHub préremplie à partir des modèles du dépôt, recherche des issues existantes, contexte technique ajouté (version, commit, hébergeur). L'utilisateur relit et envoie depuis son compte GitHub ; l'outil n'envoie rien et ne lit aucune donnée de société ; tout utilisateur connecté ([signaler un problème](signaler-un-probleme.md)) |

`get_bank_sync_status` donne aussi les intégrations bancaires (identifiant pour `sync_bank_data`, statut, fonctions actives, sans identifiant ni donnée du prestataire) et `list_management_fee_conventions` les périodes facturées d'une convention (vue `billings`) et les filiales candidates (vue `subsidiaries`).

### Lecture et brouillons (`kledg:write`)

Ces outils préparent du travail qu'une personne vérifie dans Kledg. Ils passent tous par `registerDraftTool` (`lib/mcp/drafts/define.ts`) : arguments vérifiés (messages en français), puis chaque droit de l'outil vérifié dans la société par le contrôle d'accès des autres outils (sociétés choisies, rôle, société archivée), exactement comme la route de l'API correspondante, puis le service de `lib/` que l'interface utilise, puis une entrée `MCP_WRITE` au journal d'audit (utilisateur, assistant, identifiants). Chaque réponse dit ce qui a changé (`changes`) et donne le lien de la page de Kledg où le vérifier (`reviewUrl`). Aucun ne valide ni ne comptabilise une écriture, ne clôture un exercice, ne génère un document définitif ni ne suit le mode d'exécution du contrôle total.

| Outil | Rôle | Droit vérifié | Remplace l'existant | Idempotent |
| --- | --- | --- | --- | --- |
| `create_draft_entry` | Proposer une écriture équilibrée, créée en **brouillon** ; `analytics` sur une ligne de classe 6 ou 7 lui donne une étiquette ou une clé par axe ([analytique](analytique.md#étiquettes-données-avec-lécriture)) | `entries:create` (et `entries:update` avec `analytics`) | Non | Non |
| `create_budget` | Créer le budget d'un exercice ouvert, de l'entreprise ou d'une étiquette analytique (`tagId`), vide ou par grands postes (409 s'il existe) | `budgets:manage` | Non | Oui |
| `create_budget_line` | Ajouter une ligne de budget (début de compte de classe 6 ou 7 ; `tagId` pour le budget d'une étiquette), montants par mois et éléments récurrents | `budgets:manage` | Non | Non |
| `update_budget_line` | Modifier une ligne : compte, libellé ; montants et éléments récurrents donnés remplacent ceux de la ligne | `budgets:manage` | Oui | Oui |
| `create_analytic_axis` | Créer un axe analytique, avec ses premières étiquettes | `ledger:manage` | Non | Non |
| `create_analytic_tag` | Ajouter une étiquette à un axe non archivé | `ledger:manage` | Non | Non |
| `manage_analytic_axes` | Renommer, archiver, rétablir ou supprimer un axe ou une étiquette (suppression refusée si une ligne l'utilise) | `ledger:manage` | Oui | Oui |
| `manage_analytic_keys` | Créer, modifier, archiver, rétablir ou supprimer une clé de répartition d'un axe (« Loyer : 50 % Lyon, 50 % Paris », 100 % en tout ; suppression refusée si une règle l'utilise) | `ledger:manage` | Oui | Oui |
| `set_entry_analytics` | Répartir les lignes de charges et de produits d'une écriture, brouillon ou validée, entre étiquettes (en pourcentage, en euros ou par une clé, `keyId`) ; les parts données remplacent celles de la ligne sur l'axe ; refusé une fois l'exercice clôturé | `entries:update` | Oui | Oui |
| `tag_lines` | Donner une étiquette (100 %) ou une clé d'un axe à des lignes de plusieurs écritures en une fois (200 au plus), écriture par écriture : une écriture refusée est listée avec sa raison, les autres sont étiquetées | `entries:update` | Oui | Oui |
| `apply_rule_analytics` | Donner les étiquettes d'une règle d'affectation aux écritures déjà créées depuis les opérations qu'elle reconnaît (exercices ouverts) : seulement les lignes de classe 6 et 7 sans étiquette sur un axe de la règle ; `dryRun` compte sans écrire ; 500 écritures au plus par appel | entries:update |
| `set_document_analytics` | Lire ou remplacer les étiquettes d'une facture ou d'une note de frais (`kind`, une étiquette ou une clé par axe), données aux lignes de classes 6 et 7 de son écriture quand elle est comptabilisée ; sans `analytics`, lit seulement ; refusé une fois le document comptabilisé | `entries:read`, `entries:update` pour remplacer | Oui | Oui |
| `classify_subscription` | Confirmer, ignorer, compter une charge récurrente comme abonnement, remettre à traiter | `banking:reconcile` | Oui | Oui |
| `add_subscription_to_budget` | Ajouter un abonnement détecté à une ligne de charges comme élément récurrent et le confirmer | `budgets:manage` et `banking:reconcile` | Non | Oui |
| `create_provision` | Enregistrer une provision ou une dépréciation (compte, nature, justification) | `entries:create` | Non | Non |
| `record_provision_assessment` | Montant requis à la clôture, ou valeur actuelle d'une immobilisation ; supprime le brouillon lié, refusé si son écriture est validée | `entries:create` | Oui | Oui |
| `create_investment_grant` | Enregistrer une subvention d'investissement et son rythme de reprise | `entries:create` | Non | Non |
| `record_closing_rate` | Cours de clôture d'une devise pour l'exercice (euros pour une unité) et position globale de change (PCG art. 420-6) ; `rate` à `null` le retire ; ne comptabilise rien | `entries:create` | Oui | Oui |
| `prepare_year_end_entries` | Préparer dotations, reprises et quotes-parts de subventions, écarts de conversion des devises, charges à payer et produits à recevoir en **brouillons** au journal OD ; une seconde fois ne crée rien | `entries:create` | Oui (brouillons périmés) | Oui |
| `create_draft_expense_report` | Note de frais en **brouillon** pour l'utilisateur ou, s'il valide les notes, un autre bénéficiaire ; `dryRun` pour un aperçu | `expenses:submit` | Non | Non |
| `update_year_end_formalities` | Renseigner l'approbation des comptes (dates, taille, mode de décision, votes, affectation proposée, dépôt) ; seuls les champs donnés changent | `closing:execute` | Oui | Oui |
| `manage_accounting_methods` | Registre des méthodes comptables (créer, modifier, supprimer) ; une méthode de référence le reste (PCG art. 121-5) | `entries:create`, `entries:update` pour modifier, `entries:delete` pour supprimer | Oui | Non |
| `manage_accounting_changes` | Changements de méthode, de réglementation ou d'estimation et corrections d'erreurs (PCG art. 122-1 à 122-6) ; `prepare_entry` prépare l'écriture de rattrapage en **brouillon** (110 / 119 ou 678 / 778) | `entries:create`, `entries:update` pour modifier, `entries:delete` pour supprimer | Oui (brouillon périmé) | Non |
| `update_annexe_notes` | Renseigner l'annexe (engagements, événements postérieurs, dirigeants, échéances, effectif, crédits d'impôt) ; seuls les champs donnés changent | `closing:execute` | Oui | Oui |
| `update_liasse_answers` | Renseigner les saisies de la liasse fiscale d'un exercice (écarts de réévaluation, ventilation des amortissements dérogatoires, valeur d'origine des immobilisations réévaluées et composants du 2054, colonnes 3 et 5 et lignes 13 à 20 du 2059-A, plus-values en sursis du 2059-B, réserves spéciales du 2059-D), montants en euros ; chaque tableau donné remplace celui enregistré | `closing:execute` | Oui | Oui |
| `prepare_vat_settlement` | Préparer l'écriture de liquidation de la TVA d'une période en **brouillon** au journal OD (comptes de TVA soldés, 44551 ou 44567, arrondi au 658 ou 758) ; inchangée si le brouillon correspond, remplacée s'il est périmé, jamais si elle est validée ; ne dépose pas la déclaration | `entries:create` | Oui (brouillon périmé) | Oui |
| `manage_eu_goods_register` | Enregistrer ou supprimer un mouvement du registre des biens déplacés entre États membres sans vente (situation, État, date, biens, quantité, valeur, client ou façonnier, date de fin) ; ne dépose rien et ne passe aucune écriture | `entries:create` | Oui | Non |
| `manage_vat_stock_regularisations` | Enregistrer ou supprimer un événement sur des stocks ou des services dont la TVA a été déduite (disparition, utilisation non taxée ou taxée, cessation), ou préparer le brouillon de sa régularisation (658 / 44566 ou 44566 / 758) ; ne valide aucune écriture et ne dépose rien | `entries:create` | Oui | Non |
| `set_vat_return_adjustments` | Saisir, pour la déclaration de TVA d'une période, ce que la comptabilité ne contient pas : crédit d'accise sur les énergies (X4), accise due (Z4), taxes assimilées (CA3 ligne 29, CA12 ligne 55), groupe de paiement consolidé (CA3, lignes AA et AB), bases des lignes A5, B1, B3, E4 à E6, F1, F3 à F7, F9 (CA3) ou 01, 3B, 4B, 4D (CA12) ; remplace les montants de la période, les retire si rien n'est donné ; ne dépose pas la déclaration | `entries:create` | Oui | Oui |
| `set_vat_instalments` | Saisir, pour les acomptes de TVA d'une année du régime simplifié, la ligne 57 de la CA12 précédente quand elle n'est pas enregistrée dans Kledg, le crédit de la ligne 52 imputé sur les acomptes (imprimé 3516) et un acompte réduit de juillet ou de décembre (CGI, art. 287, 3), avec l'avertissement de la majoration de l'article 1731 ; remplace les montants de l'année ; ne dépose rien | `entries:create` | Oui | Oui |
| `prepare_corporate_tax_entry` | Préparer en **brouillon** la charge d'impôt de l'exercice (695 / 444, journal OD, dernier jour) ou le paiement d'un acompte de l'exercice suivant (444 / 512, journal BQ, à son échéance) ; inchangé si le brouillon correspond, remplacé s'il est périmé, jamais si l'écriture est validée ; ne dépose ni ne paie | `entries:create` | Oui (brouillon périmé) | Oui |
| `save_company_vehicle` | Ajouter, remplacer ou supprimer un véhicule du registre des véhicules de tourisme (`action` save ou delete) ; le registre calcule les taxes annuelles sur les véhicules et le plafond d'amortissement de la feuille d'impôt sur les sociétés ; ne déclare et ne paie rien | `entries:create` | Oui | Non |
| `save_remuneration_scenario` | Enregistrer un scénario nommé du simulateur de rémunération et dividendes d'un exercice (les hypothèses non données viennent des comptes), le supprimer, ou proposer ses dividendes dans l'approbation des comptes de son exercice ; ne comptabilise pas l'affectation et ne vote rien | `closing:execute` | Oui | Oui |
| `mark_declaration` | Enregistrer qu'une échéance est déposée et/ou payée (dates, montant en euros, référence de la pièce, note, mode de dépôt et de paiement : en ligne, EDI, prélèvement ou autrement, avec la majoration de CGI 1738 quand l'échéance se dépose ou se paie en ligne) ou non due, ou retirer l'enregistrement ; refuse ce qu'une autre page enregistre (TVA, liasse, acomptes d'IS, approbation) ; ne dépose ni ne paie. L'échéance n'étant plus rappelée, **toujours approuvé dans Kledg** à ce niveau (aperçu avec l'échéance et son statut) | `entries:create` | Non | Oui |
| `accept_expense_suggestion` | Confirmer une dépense ou une recette à vérifier : la proposition, une catégorie du catalogue (avec la réponse à sa question), une règle ou la facture de vente payée (`invoiceId`, règlement enregistré sur la facture à la validation) ; écriture en **brouillon** rapprochée avec la transaction, quel que soit le réglage de validation, sans créer de règle | `banking:reconcile` et `entries:create` | Non | Non |
| `accept_all_expense_suggestions` | « Tout confirmer » du mode simple : les dépenses sûres (confiance haute, sans question) parmi celles données, chacune en **brouillon** rapproché ; les autres reviennent avec leur raison | `banking:reconcile` et `entries:create` | Non | Oui |
| `manage_tiers` | Clients et fournisseurs : créer, modifier, rattacher les comptes auxiliaires déjà utilisés sur des lignes 40 et 41 | `entries:create` (créer, rattacher), `entries:update` (modifier) | Oui (modifier) | Non |
| `duplicate_entry` | Copier une écriture en **brouillon** | `entries:create` | Non | Non |
| `update_draft_invoice` | Modifier une facture encore en brouillon (champs et lignes, ou seulement les comptes des lignes d'une facture importée) ; refusé une fois comptabilisée | `entries:update` | Oui | Oui |
| `update_provision`, `update_investment_grant` | Remplacer une provision ou une subvention ; figées dès qu'un mouvement est validé | `entries:update` | Oui | Oui |
| `update_draft_expense_report` | Remplacer la période, le libellé et les lignes d'une note de frais en brouillon (ou soumise, pour un valideur) ; Kledg recalcule montants et TVA | `expenses:submit` | Oui | Oui |
| `reclassify_doubtful_receivable` | Reclasser une créance de 411 en 416 à la clôture, en **brouillon** | `entries:create` | Non | Non |
| `save_vat_deduction_settings` | Régler le coefficient de déduction : assujetti partiel, estimation d'une première année, coefficient d'assujettissement, TVA supportée, traitement des comptes de produits | `entries:create` | Oui | Oui |
| `prepare_vat_coefficient_regularisation` | Préparer la régularisation du coefficient de déduction d'une année terminée en **brouillon** (44566 / 758 ou 658 / 44566) ou, avec `fixedAssets`, celles des immobilisations (44562 / 758 et 6352 / 44562) | `entries:create` | Oui (brouillon périmé) | Oui |
| `save_training_report` | Saisir les cadres du bilan pédagogique et financier d'un exercice (B, D, E, F, G) | `entries:create` | Oui | Oui |
| `save_training_origins` | Affecter un compte de produits ou un client à une ligne du cadre C du BPF | `entries:create` | Oui | Oui |
| `save_payroll_tax` | Saisir les bases annuelles par salarié et les réglages de la taxe sur les salaires d'une année | `entries:create` | Oui | Oui |
| `prepare_payroll_tax_entry` | Préparer l'écriture de taxe sur les salaires (6311 / 447) en **brouillon** | `entries:create` | Oui (brouillon périmé) | Oui |
| `create_employee` | Ajouter un salarié avec son identité DSN et un premier contrat ; NIR déjà utilisé refusé (409) | `entries:create` | Non | Non |
| `update_employee` | Modifier un salarié et l'un de ses contrats (fin, motif, salaire, temps de travail, taux de prélèvement, codes DSN, avantages en nature logement, véhicule et outils numériques) | `entries:create` | Oui | Oui |
| `save_payroll_settings` | Réglages de la paie et de la DSN (établissement et code INSEE de sa commune, contact, URSSAF, groupe AGIRC-ARRCO, IBAN, code risque AT, contrat de prévoyance des cadres, effectifs des cinq années précédentes, revalorisation des avantages en nature) | `entries:create` | Oui | Oui |
| `save_pay_elements` | Éléments variables d'un contrat pour un mois (absences, heures supplémentaires par semaine, prime, repas fournis, autre avantage en nature, acompte, congés, indemnité de fin de CDD) | `entries:create` | Oui | Oui |
| `compute_pay_period` | Calculer les bulletins d'un mois avec `@kledg/law`, dans l'ordre des mois ; refusé sur un mois clos, importé ou suivi d'un autre | `entries:create` | Oui | Oui |
| `delete_pay_period` | Supprimer les bulletins du dernier mois ouvert | `entries:create` | Oui | Non |
| `save_work_stoppage` | Saisir un arrêt de travail pour son signalement DSN (motif, dates, subrogation, reprise anticipée) | `entries:create` | Oui | Non |
| `update_work_stoppage` | Modifier un arrêt de travail, sa reprise par exemple | `entries:create` | Oui | Oui |
| `delete_work_stoppage` | Supprimer un arrêt saisi par erreur, pas encore signalé | `entries:create` | Oui | Non |
| `save_equity_gain` | Saisir une levée de stock-options ou de BSPCE ou une acquisition définitive d'actions gratuites (état individuel avant le 1er mars, retenue à la source de l'article 182 A ter du CGI d'un bénéficiaire non résident) | `entries:create` | Oui | Non |
| `update_equity_gain` | Modifier une levée, sa cession et son gain par exemple | `entries:create` | Oui | Oui |
| `delete_equity_gain` | Supprimer une levée saisie par erreur | `entries:create` | Oui | Non |
| `save_payroll_annual_facts` | Saisir les données d'une année des obligations liées à l'effectif (bénéficiaires de l'OETH, alternants, PEEC investie, partage de la valeur, activité BTP, expositions du C2P, travailleurs étrangers, contrats d'apprentissage) | `entries:create` | Oui | Oui |
| `prepare_payroll_entry` | Préparer l'écriture de paie du mois en **brouillon** (référence `PAIE-<mois>`) | `entries:create` | Oui (brouillon périmé) | Oui |
| `save_local_taxes` | Saisir l'avis de CFE (total, acompte, date, note), la cotisation minimum de la commune (plancher du plafonnement), les ajustements de la valeur ajoutée de la CVAE et les cases des formulaires de CVAE (D0, G, H, M0 / J0) d'une année | `entries:create` | Oui | Oui |
| `prepare_cfe_entry` | Préparer l'écriture de CFE (acompte ou solde, 63511 / 512 ou 63511 / 447) en **brouillon** ; inchangée si elle correspond, jamais si elle est validée | `entries:create` | Oui (brouillon périmé) | Oui |
| `prepare_corrective_return` | Préparer en **brouillon** la déclaration rectificative d'une déclaration déposée, écarter une proposition de Kledg ou supprimer le brouillon ; Kledg ne dépose rien | `entries:create` | Oui (brouillon) | Oui |
| `prepare_cvae_entry` | Préparer l'écriture de CVAE en **brouillon** : paiement d'un relevé 1329-AC (63511 et 63513 / 512), solde de la 1329-DEF ou excédent à restituer (447 / 63511, 63513) ; inchangée si elle correspond, jamais si elle est validée | `entries:create` | Oui (brouillon périmé) | Oui |
| `record_dividend_distribution` | Enregistrer (`create`) ou remplacer (`update`) une distribution de dividendes : exercice, date de la décision, dividende brut de chaque associé (personne physique ou morale, résident ou non, dispense, taux conventionnel) ; rien n'est comptabilisé, l'affectation du résultat crédite le 457 | `entries:create` | Oui | Non |
| `record_dividend_payment` | Enregistrer le paiement d'un dividende : prélèvements du jour (prélèvement forfaitaire non libératoire, prélèvements sociaux, retenue à la source) et écriture en **brouillon** (457 / 4422, 4423, 512) | `entries:create` | Oui | Non |
| `prepare_2777_entry` | Préparer l'écriture de paiement de la 2777 d'un mois (4422, 4423 / 512) en **brouillon** ; inchangée si elle correspond, jamais si elle est validée | `entries:create` | Oui (brouillon périmé) | Oui |
| `save_general_expenses_inputs` | Saisir, pour un exercice, ce que les comptes ne disent pas pour le relevé des frais généraux (véhicules et biens hors des locaux, voyages, cadeaux, réceptions des personnes les mieux rémunérées) ; rien n'est comptabilisé | `entries:create` | Oui | Oui |
| `save_fees_return_beneficiary` | Saisir la profession d'un bénéficiaire de la DAS2, ou l'exclure de la déclaration avec une note | `entries:create` | Oui | Oui |
| `save_loan` | Enregistrer ou remplacer un prêt reçu dans le registre des prêts (2062) | `entries:create` | Non | Oui |
| `delete_loan` | Supprimer un prêt du registre (les écritures ne changent pas) | `entries:create` | Non | Oui |
| `save_premises` | Enregistrer ou remplacer un local occupé (adresse, occupation, bailleur, identifiant, surface, loyer) pour la DECLOYER | `entries:create` | Non | Oui |
| `delete_premises` | Supprimer un local | `entries:create` | Non | Oui |
| `save_other_tax_facts` | Préciser ce que la comptabilité ne dit pas pour les taxes diverses (comptes d'actifs numériques à l'étranger par exercice, assureurs établis à l'étranger) | `entries:create` | Non | Oui |
| `save_supplier_vigilance` | Dire qu'un fournisseur n'est pas concerné par la vigilance, ou qu'il n'a pas à être immatriculé | `entries:create` | Oui | Oui |
| `save_vigilance_document` | Joindre l'attestation URSSAF ou le Kbis d'un fournisseur (fichier en base64, conservé comme justificatif) | `entries:create` | Non | Non |
| `delete_vigilance_document` | Supprimer un document de vigilance et son fichier | `entries:create` | Non | Oui |
| `save_e_invoicing_settings` | Saisir l'effectif, la catégorie choisie, l'appartenance à un assujetti unique et la plateforme agréée choisie | `settings:update` | Non | Oui |
| `record_e_invoice_status` | Enregistrer un statut de facture électronique lu sur la plateforme agréée (`record`), ou supprimer un statut saisi (`delete`) ; ne transmet rien | `entries:update` | Oui (`delete`) | Non |
| `record_share_movement` | Inscrire un mouvement au registre des mouvements de titres au numéro suivant (souscription, cession, donation, succession, nantissement, mainlevée, annulation) ; le tableau du capital et le capital social suivent le registre | `settings:update` | Non | Non |
| `update_share_transfer_registration` | Corriger le cas d'enregistrement d'une cession déjà inscrite (CGI, art. 726, II, société à prépondérance immobilière) ; le droit et l'échéance du 2759 suivent | `settings:update` | Non | Oui |
| `open_share_register` | Ouvrir le registre à partir du tableau du capital (un mouvement d'ouverture par associé) | `settings:update` | Non | Non |
| `record_company_decision` | Inscrire une décision au registre des décisions, texte figé : approbation des comptes (depuis la page Approbation), distribution, capital, président, convention, siège, agrément, autre | `settings:update` | Non | Non |
| `save_beneficial_owner_controls` | Remplacer les contrôles datés des bénéficiaires effectifs que le registre ne dit pas (droits de vote, détention indirecte, contrôle par d'autres moyens, représentant légal, nationalité) | `settings:update` | Oui | Oui |
| `record_beneficial_owner_declaration` | Noter le dépôt d'une déclaration des bénéficiaires effectifs (fige ce qui a été déclaré) ou retirer cette note ; ne dépose rien | `settings:update` | Oui | Oui |
| `record_company_change` | Enregistrer une modification de la société (président, siège, augmentation du capital en numéraire, réduction, dénomination, objet, statuts) et inscrire sa décision au registre ; données de la société à jour si la date d'effet est atteinte | `settings:update` | Non | Non |
| `record_distribution_inquiry` | Enregistrer une demande de l'article 117 reçue, la modifier, noter la date de la réponse envoyée ou la supprimer ; Kledg n'envoie rien | `entries:create` | Non | Non |
| `apply_company_change` | Mettre à jour les données de la société une fois la date d'effet atteinte (siège, dénomination, registre des mouvements et capital) | `settings:update` | Non | Non |
| `record_company_change_formalities` | Noter la parution de l'annonce légale et le dépôt sur le guichet unique, ou retirer ces notes ; ne publie ni ne dépose rien | `settings:update` | Oui | Oui |
| `record_unpaid_capital` | Suivre le capital souscrit en numéraire non entièrement libéré à la constitution (la moitié au moins libérée) | `settings:update` | Non | Non |
| `record_capital_call` | Appel du capital non libéré par le président, décision inscrite au registre | `settings:update` | Non | Non |
| `record_capital_call_payment` | Noter le versement d'un appel, ou le retirer avec son brouillon | `settings:update` | Oui | Oui |
| `save_statutes` | Enregistrer le texte des statuts (date de la version, articles et clause que chacun fixe) ; une nouvelle version remplace la précédente | `settings:update` | Oui | Oui |
| `prepare_capital_entry` | Préparer en **brouillon** l'écriture d'une augmentation, d'une réduction, d'un appel ou d'un versement (109, 4562, 1011, 1012, 1013, 1041, 119, 4567, 512) ; jamais si elle est validée | `settings:update` | Oui (brouillon périmé) | Oui |
| `save_corporate_tax_inputs` | Saisir ce que les comptes ne disent pas pour l'impôt sur les sociétés (capital libéré, 75 % de personnes physiques, déficits reportables, lignes à la main, acomptes versés) | `entries:create` | Oui | Oui |
| `record_tax_filing` | Enregistrer le dépôt d'une déclaration de TVA ou d'impôt sur les sociétés (date, montants), ou retirer cet enregistrement ; ne dépose ni ne paie. L'échéance n'étant plus rappelée (et les périodes clôturées si la clôture automatique après la TVA est active), **toujours approuvé dans Kledg** à ce niveau (aperçu avec ce qui est enregistré aujourd'hui) | `entries:create` | Oui | Oui |
| `save_depreciation_record` | Enregistrer l'amortissement d'une période (un enregistrement, pas une écriture) ou le lier à une écriture | `entries:create` (enregistrer ; `entries:update` pour remplacer), `entries:update` (lier) | Oui | Oui |
| `prepare_opening_balances` | Soldes d'ouverture du premier exercice en **brouillon** au journal AN | `entries:create` | Non | Non |
| `capture_receipt` | Ouvrir la vue de dépôt d'un justificatif (photo ou fichier), préremplie avec ce que l'assistant a lu sur la photo ; n'écrit rien | `expenses:submit` | Non | Oui |
| `stage_receipt` | Déposer un justificatif (vue de dépôt, fichier joint dans ChatGPT par `openai/fileParams`, ou base64), une fois par contenu ; avec les champs lus, cherche aussi la transaction | `expenses:submit` | Non | Oui |
| `file_receipt` | Classer un justificatif déposé : `match` (transaction trouvée, candidates ou aucune), `attach` (rattacher à la transaction : **toujours approuvé dans Kledg** à ce niveau), `expense` (ligne de note de frais en **brouillon**, après la réponse de l'utilisateur), `discard` | `banking:read`, `expenses:submit` pour la recherche (elle enregistre les montants lus, refusée sur une société archivée) et la note de frais, `banking:reconcile` pour rattacher | Non | Oui |

À ce niveau, rien de ce que crée un assistant n'est validé automatiquement : les écritures apparaissent en brouillon dans Kledg et doivent être validées par une personne. Les outils de justificatifs (`capture_receipt`, `stage_receipt`, `file_receipt`) et les enregistrements de dépôt (`mark_declaration`, `record_tax_filing`, `lib/mcp/full-control/filings.ts`) sont de ce niveau mais passent par `registerFullControlTool` avec `level: 'write'` : mêmes contrôles d'accès que les brouillons, et le rattachement d'un justificatif à une transaction (envoyé à Qonto, ou compté comme fourni) ou l'enregistrement d'un dépôt ou d'un paiement (qui retire le rappel de l'échéance) attend l'approbation de l'utilisateur dans Kledg, comme une action à fort impact en mode validation ; avec le contrôle total, ils suivent le mode d'exécution ([justificatifs photographiés](justificatifs-photo.md)). `create_draft_expense_report` demandait auparavant le contrôle total : une note en brouillon ne compte nulle part tant qu'elle n'est ni soumise, ni validée, ni comptabilisée.

### Contrôle total (`kledg:admin`)

L'assistant agit comme vous, dans la limite de votre rôle dans chaque société choisie. La colonne « Fort impact » indique les outils qui suivent le [mode d'exécution](#mode-dexécution-du-contrôle-total) de la connexion : exécutés aussitôt en mode automatique, approuvés dans Kledg en mode validation. Les autres s'exécutent toujours aussitôt.

| Outil | Rôle | Droit vérifié | Fort impact |
| --- | --- | --- | --- |
| `validate_entries` | Valider des brouillons : numéro définitif dans la suite de l'exercice, dans l'ordre des dates (PCG art. 1031-3) | `entries:validate` | Oui |
| `reverse_entry` | Contre-passer une écriture validée (date d'origine ou date choisie dans un exercice ouvert) | `entries:create, validate` | Oui |
| `update_draft_entry` | Modifier un brouillon (journal, date, libellé, lignes, avec `analytics` par ligne comme `create_draft_entry`) ; une écriture validée est refusée | `entries:update` | Non |
| `delete_draft_entry` | Supprimer un brouillon ; une écriture validée est refusée | `entries:delete` | Oui |
| `reconcile_transaction` | Rapprocher une transaction : écriture en brouillon créée avec la ligne de banque, ou écriture existante, ou pointage sans écriture ; 409 si déjà rapprochée. Le lien à une écriture existante et le pointage sans écriture sortent la transaction des listes à traiter sans rien à relire : approuvés comme `bulk_reconcile mark_reconciled` (KLEDG-R3-MCP-10) ; le brouillon créé avec des lignes reste immédiat | `banking:reconcile` | Lien ou pointage |
| `unreconcile_transaction` | Annuler un rapprochement (supprime le brouillon qu'il a créé ; refusé si l'écriture est validée ou l'exercice clôturé) | `banking:reconcile` | Oui |
| `run_rules` | Exécuter les règles d'affectation sur les transactions à rapprocher ; l'aperçu liste chaque règle qui s'appliquera (nom, comptes, nombre de transactions) et signale celles qu'un assistant a créées ou modifiées, avec la date | `banking:reconcile` | Oui |
| `list_rules` | Règles d'affectation, avec conditions et lignes | `banking:read` | Non |
| `create_rule`, `update_rule` | Créer ou remplacer une règle d'affectation, avec ses étiquettes analytiques (`analytics` : une étiquette ou une clé par axe, données aux lignes de classes 6 et 7 des écritures créées ; omis, `update_rule` garde celles de la règle) | `ledger:manage` | Oui avec « Créer automatiquement l'écriture » (`autoCreate`), appliquée sans clic à chaque actualisation |
| `delete_rule` | Supprimer une règle d'affectation | `ledger:manage` | Oui |
| `list_bank_accounts` | Connexions bancaires et comptes (identifiants pour `sync_bank` et `import_statement`) | `banking:read` | Non |
| `create_bank_account` | Ajouter un compte bancaire manuel, alimenté par relevés | `banking:manage` | Non |
| `sync_bank` | Synchroniser une connexion (Qonto, Revolut, Ponto) avec ce que le prestataire détient ; jamais de nouvelle actualisation Ponto, limite d'appels par société | `banking:reconcile` | Non |
| `import_statement` | Importer un relevé (CSV, Excel, OFX/QFX, camt.053) envoyé en base64 (5 Mo au plus) ; l'aperçu est l'analyse, doublons exacts et probables compris | `banking:reconcile` | Oui |
| `close_pay_period` | Clôturer la paie d'un mois (les bulletins ne changent plus), dans l'ordre des mois | `entries:create` | Oui |
| `reopen_pay_period` | Rouvrir le dernier mois clos par sa DSN, jusqu'à la veille de l'échéance de la DSN, pour le recalculer et remplacer sa DSN | `entries:create` | Oui |
| `import_dsn` | Importer la DSN mensuelle d'un mois passé (texte du fichier) : salariés, contrats et mois clos de source DSN avec leurs cumuls ; l'aperçu lit le fichier | `entries:create` | Oui |
| `create_account` | Créer un compte, subdivision d'un compte existant de l'exercice | `ledger:manage` | Non |
| `create_journal` | Créer un journal | `ledger:manage` | Non |
| `create_fixed_asset` | Créer une immobilisation et son plan d'amortissement (contrôles PCG) | `ledger:manage` | Non |
| `generate_depreciation` | Générer les dotations de l'exercice (écritures validées, une par immobilisation) | `entries:create, validate` | Oui |
| `close_fiscal_year` | Clôturer l'exercice : résultat en 120 / 129, exercice suivant, à-nouveaux, verrouillage définitif | `closing:execute` | Oui |
| `allocate_result` | Affecter le résultat de l'exercice précédent (réserve légale, dividendes, autres réserves, report à nouveau) | `closing:execute` | Oui |
| `export_fec` | FEC de l'exercice (contenu du fichier, 5 Mo au plus comme `export_report`, dans la limite d'exports de l'utilisateur) et rapport de conformité, dont la lecture de la numérotation (unique pour tous les journaux, par journal, ambiguë ou non vérifiable) et le nombre de numéros hors séquence | `reports:export` | Non |
| `list_unlettered_lines` | Lignes non lettrées d'un compte de tiers (identifiants, montants, compte auxiliaire, solde progressif) et propositions de lettrage | `entries:read` | Non |
| `letter_entry_lines` | Lettrer des lignes d'un compte de tiers : code suivant du compte et date du jour, débits égaux aux crédits, écritures validées, exercice ouvert | `entries:update` | Oui |
| `unletter_entry_lines` | Délettrer un code d'un compte de tiers, dans un exercice ouvert | `entries:update` | Oui |
| `create_draft_invoice` | Enregistrer une facture d'achat ou de vente en brouillon (lignes, plusieurs taux, totaux calculés par Kledg) et, sur demande, son écriture en brouillon dans l'exercice de sa date ; une vente suit la numérotation de la société (`numbering` : créée dans Qonto, numérotée par Kledg à la comptabilisation, ou facture déjà émise avec son numéro ; `qontoStatus` : finalisée ou brouillon dans Qonto) | `entries:create` | Oui |
| `manage_accounts` | Plan comptable : modifier un compte, supprimer un compte et ses sous-comptes, compléter le plan du PCG, semer le PCG, supprimer les comptes hors PCG | `ledger:manage` | Oui (suppressions) |
| `manage_journals` | Modifier ou supprimer un journal sans écriture, rétablir les journaux par défaut | `ledger:manage` | Oui (suppression) |
| `manage_fiscal_years` | Créer un exercice, changer les dates d'un exercice ouvert, supprimer un exercice ouvert sans écriture, clôturer les périodes jusqu'à un jour (PCG art. 1031-4) | `ledger:manage`, plus `closing:execute` pour la clôture des périodes | Oui (suppression, clôture des périodes) |
| `import_accounting_file` | Importer un FEC, un CSV ou un Excel d'écritures (base64, 5 Mo au plus) ; l'aperçu donne les exercices du FEC | `entries:create` et `ledger:manage` | Oui |
| `update_company_settings` | Fiche de la société, délai de paiement, options de TVA, mode simple, calendrier des échéances, numérotation des factures (et prochain numéro de la période, seulement à la hausse et avant le premier numéro donné par Kledg dans la période), seuil et réglages de la prévision de trésorerie | `settings:update` | Oui |
| `manage_company_records` | Établissements, personnes (création, rectification, effacement dans les limites de la conservation légale, RGPD art. 16 et 17), associés, régimes fiscaux, adresses | `settings:update` | Oui |
| `manage_statement_layout` | Mise en page du bilan et du compte de résultat (lignes, retour au PCG, historique, modèles de la société : enregistrer, appliquer, supprimer) | `settings:update` | Oui |
| `manage_members` | Retirer un membre (jamais un membre qui a plus de droits que soi, ni un administrateur de l'instance, ni le dernier qui gère les membres ; son propre `memberId` fait quitter la société) ; ajouter un membre ou changer son rôle, administrateurs de l'instance seulement, comme la page | `members:manage` ; administrateur de l'instance pour `add` et `update_role` | Oui |
| `manage_invitations` | Lister les invitations en attente, inviter une personne par email avec un rôle (jamais plus de droits que le sien), renvoyer une invitation avec un nouveau lien, l'annuler ; le lien n'est jamais rendu à l'assistant | `members:manage` | Oui, sauf `list` |
| `manage_bank_accounts` | Nom, compte 512 et synchronisation d'un compte bancaire, compte par défaut, comptes synchronisés d'une connexion, déconnexion d'une banque (identifiants supprimés, opérations gardées) | `banking:manage` | Oui (comptes synchronisés, déconnexion) |
| `bulk_reconcile` | Pointer des transactions sans écriture, annuler leur rapprochement, rapprochement automatique avec le journal BQ (l'aperçu liste les couples transaction et écriture, les 50 premiers avec le total), appliquer une règle à une transaction | `banking:reconcile` | Oui, comme `run_rules` |
| `delete_bank_transactions` | Supprimer des transactions bancaires | `banking:manage` | Oui |
| `duplicate_rule` | Copier une règle d'affectation (désactivée) | `ledger:manage` | Non |
| `add_rule_from_template` | Ajouter la règle d'un modèle de la bibliothèque, comptes rapprochés du plan de la société ; comptes manquants créés seulement avec `createMissingAccounts` ; refusé si la même règle existe, sauf `allowDuplicate` | `ledger:manage` | Oui avec `autoCreate` |
| `copy_rules_from_company` | Copier des règles d'une autre société de l'utilisateur, comptes rapprochés du plan ; copies inactives par défaut, règles déjà présentes ignorées | `ledger:manage` ici, `banking:read` dans la société source | Oui pour des copies actives (`enabled`), qui gardent `autoCreate` |
| `sync_bank_data` | Synchroniser une intégration ou toutes, actualiser (synchronisation puis règles « Créer automatiquement l'écriture »), copier les justificatifs de Qonto | `banking:reconcile` | Oui pour l'actualisation (`refresh`), comme `run_rules` |
| `upload_receipt` | Envoyer le justificatif d'une transaction Qonto (JPEG, PNG ou PDF en base64, 5 Mo au plus) ; l'aperçu donne la transaction et le fichier (nom, type, taille, SHA-256) | `banking:reconcile` | Oui |
| `manage_invoice` | Comptabiliser une facture (écriture en brouillon), annuler cette comptabilisation, supprimer un brouillon, enregistrer ou retirer un règlement, lettrer une facture réglée, reprendre la création dans Qonto d'une facture sans réponse de Qonto ; lignes de banque candidates (lecture) | `entries:create`, `entries:delete` ou `entries:update` selon l'action | Oui (sauf la lecture) |
| `import_qonto_invoices` | Importer les clients et les factures de Qonto (idempotent) | `entries:create` et `banking:read` | Oui |
| `import_stripe_invoices` | Importer les clients, les factures et les avoirs de Stripe, préparer l'écriture de leurs paiements et remboursements Stripe (idempotent) | `entries:create` et `banking:read` | Oui |
| `import_e_invoice` | Importer une facture électronique reçue (PDF Factur-X, XML CII ou UBL, en base64) en facture d'achat brouillon : montants du document vérifiés (règles EN 16931), fournisseur retrouvé ou créé, fichier conservé tel quel ; le même fichier importé deux fois ne crée rien | `entries:create` | Oui |
| `write_off_invoice` | Passer en perte le reste impayé d'une facture de vente comptabilisée (écriture validée) : perte au 6541 ou 6544, TVA collectée récupérée (CGI art. 272, 1 ; CIBS art. L214-14 à compter de 2027) sous ses conditions, écriture en brouillon au journal OD ; action `cancel` pour supprimer ce brouillon | `entries:create` | Oui |
| `delete_tiers` | Supprimer un client ou un fournisseur sans facture | `entries:delete` | Oui |
| `delete_dividend_items` | Supprimer un paiement de dividende et son brouillon (refusé une fois l'écriture validée) ou une distribution sans paiement | `entries:create` | Oui |
| `cancel_register_entry` | Annuler la dernière inscription du registre des mouvements de titres (le tableau du capital suit) ou du registre des décisions ; une inscription plus ancienne se corrige par une nouvelle | `settings:update` | Oui |
| `cancel_company_change` | Annuler une modification de la société ou un appel du capital non versé avec sa décision (la dernière du registre), ou retirer le capital non libéré de la constitution sans appel | `settings:update` | Oui |
| `delete_budget_items` | Supprimer un budget ou une ligne | `budgets:manage` | Oui |
| `delete_year_end_items` | Supprimer une provision, une évaluation ou une subvention, avec leurs brouillons | `entries:delete` | Oui |
| `manage_expense_report` | Soumettre, renvoyer, valider, rouvrir une note de frais, la comptabiliser (brouillon) ou l'annuler, constater son remboursement, la supprimer ; paiements candidats (lecture) | `expenses:submit`, `expenses:validate`, `entries:create`, `entries:delete` ou `entries:update` selon l'action, comme les routes | Oui (sauf la lecture) |
| `manage_expense_settings` | Bénéficiaires des notes de frais et règles de mots-clés des catégories | `expenses:validate` | Oui (suppressions) |
| `manage_management_fee_convention` | Créer, remplacer ou supprimer une convention de frais de gestion (droits vérifiés dans chaque filiale) ; la génération des factures reste dans Kledg | `entries:create` (création), `entries:update` (remplacement), `entries:delete` (suppression) | Oui |
| `auto_letter_account` | Lettrage automatique d'un compte de tiers (toutes les propositions) | `entries:update` | Oui |
| `manage_fixed_asset` | Modifier une immobilisation, la supprimer avec ses brouillons de dotation, ou enregistrer un changement d'utilisation (régularisation de TVA en **brouillon**, CGI ann. II art. 207, III) | `ledger:manage`, et `entries:create` pour le changement d'utilisation | Oui (suppression) |
| `manage_depreciation_record` | Comptabiliser un amortissement en écriture **validée**, ou supprimer l'enregistrement | `entries:create` et `entries:validate` (comptabiliser), `entries:delete` (supprimer) | Oui |
| `record_fixed_asset_disposal` | Enregistrer la sortie d'une immobilisation (cession, mise au rebut, destruction, vol) : plus ou moins-value, court ou long terme, écriture de sortie et régularisation de TVA en **brouillon** ; ou annuler la sortie | `ledger:manage` et `entries:create` (enregistrer), `entries:delete` (annuler) | Oui |
| `create_company` | Créer une société comme l'assistant de création (identité, siège, premier exercice, régimes, capital et associés ; Kledg crée les membres, les journaux, l'exercice et le plan comptable), avec le crochet de l'instance ; seulement par une connexion autorisée sur toutes vos sociétés | politique de création des sociétés de l'instance (administrateurs de l'instance par défaut) | Oui |
| `archive_company` | Archiver une société : lecture seule, masquée des listes, livres conservés ; administrateurs de l'instance seulement, comme la page | administrateur de l'instance | Oui |
| `restore_company` | Restaurer une société archivée ; administrateurs de l'instance seulement | administrateur de l'instance | Oui |

Un outil qui regroupe plusieurs routes prend une `action` (ou une `section`, un `scope`) et vérifie, en plus de son droit, celui de la route de chaque action (`actions` de `fullControlTool` et `draftTool`, `permissionsOfAction` dans `lib/mcp/tool-meta.ts`) ; seules ses actions à fort impact (`highImpactActions`) suivent le mode d'exécution, les autres s'exécutent aussitôt. Les montants des corps de routes en centimes et les taux en points de base deviennent des euros et des pour cent pour l'assistant (`lib/mcp/euros.ts`), puis le schéma de la route vérifie le corps (messages en français).

Les opérations répétées n'agissent pas deux fois : un import du même relevé, une nouvelle exécution des règles, une seconde génération des dotations ou un second rapprochement ne créent rien de plus.

### Mode d'exécution du contrôle total

Chaque connexion en contrôle total (un assistant autorisé, pour votre compte, ou une clé API) a son mode d'exécution des outils à fort impact. Il se choisit sur la page d'autorisation quand vous choisissez Contrôle total, à la création d'une clé API, et se modifie avec le bouton **Modifier** ; la ligne de l'assistant ou de la clé l'affiche (« Contrôle total, exécution automatique »). Un changement s'applique dès l'appel suivant, sans reconnecter l'assistant.

- **Automatique** (par défaut, recommandé si vous faites confiance à l'assistant) : l'outil s'exécute dès l'appel, sans action en attente ni page d'approbation. L'assistant peut toujours demander un aperçu avec `dryRun: true` (rien n'est écrit) avant d'exécuter, mais ce n'est jamais obligatoire. La réponse d'une exécution est `{ executed: true, result }`.
- **Validation dans Kledg** : chaque action à fort impact attend votre approbation dans Kledg (voir plus bas).

Dans les deux modes restent appliqués : la portée `kledg:admin`, les sociétés choisies, votre rôle dans la société au moment de l'appel, la limite d'appels, le journal d'audit (qui nomme l'assistant et note « mode automatique » ou « validation dans Kledg ») et les invariants comptables des services et de la base (écritures validées définitives, exercices clôturés verrouillés, numérotation).

**Risque du mode automatique** : un texte malveillant présent dans vos données, par exemple un libellé bancaire ou un relevé, pourrait pousser l'assistant à agir à votre place (validation, suppression, clôture...), dans les limites ci-dessus. Kledg l'indique au moment du choix ; c'est un risque accepté (décision du mainteneur du 2026-10-04, voir [SECURITY.md](../SECURITY.md)). Choisissez **Validation dans Kledg** pour un assistant dont vous n'êtes pas sûr.

Les connexions qui existaient avant l'ajout du mode sont en mode automatique. La page **Actions IA à approuver** n'apparaît dans les paramètres que si l'une de vos connexions est en mode validation, ou si une action attend encore votre décision.

### Approbation dans Kledg (mode validation)

En mode validation, les outils à fort impact ne font rien tant que vous ne les avez pas approuvés **vous-même, dans Kledg**. L'assistant ne peut pas les approuver : un texte piégé lu par l'assistant (libellé bancaire, relevé, document) ne peut donc pas lui faire exécuter une validation, une clôture ou une suppression.

1. Appelés sans `actionId`, ils renvoient un aperçu (`dryRun: true`) de ce qui serait fait : écritures et numéros à attribuer, montants, soldes, analyse du relevé, simulation de la clôture, plan d'affectation, avertissements et blocages. Kledg enregistre une **action en attente** et renvoie son `actionId` et le lien `approvalUrl` de la page **Actions IA à approuver** (Paramètres).
2. L'assistant vous montre l'aperçu et vous donne le lien. Sur cette page, connecté à Kledg, vous voyez le même aperçu et les paramètres exacts, puis vous cliquez sur **Approuver** ou **Refuser** et saisissez de nouveau votre mot de passe. Pour une action en masse, la page détaille ce qui sera fait, pas seulement un nombre (`components/features/ai-actions/action-preview.tsx`) : pour `run_rules` et l'actualisation de `sync_bank_data`, chaque règle qui s'appliquera, les comptes qu'elle mouvemente, son nombre de transactions et, si un assistant l'a créée ou modifiée (lu dans le journal d'audit, `lib/mcp/full-control/rule-preview.ts`), lequel et quand ; pour `bulk_reconcile auto_match`, les couples transaction et écriture qui seront rapprochés (les 50 premiers, avec le total) ; pour `mark_declaration`, l'échéance et son statut du jour.
3. Une fois l'action approuvée, l'assistant rappelle l'outil avec les **mêmes arguments** et l'`actionId`. L'action s'exécute alors, une seule fois.

L'action en attente est :

- liée à votre compte, à la connexion (assistant ou clé API), à l'outil, à la société et aux arguments de l'aperçu : avec d'autres arguments, un autre outil ou une autre société elle est refusée ; présentée par une autre connexion ou un autre utilisateur, elle est introuvable. La création d'une société (`create_company`) n'a pas encore de société : son action n'est liée qu'à votre compte, à la connexion, à l'outil et aux arguments, et la page l'affiche comme « Nouvelle société » ;
- liée aussi aux **données** que vous avez vues : Kledg garde une empreinte de l'aperçu et des données visées (écritures et leurs lignes, facture et ses lignes, règles d'affectation, note de frais), recalculée juste avant l'exécution, puis vérifiée de nouveau dans la transaction qui écrit, les lignes visées étant verrouillées (une modification qui arrive pendant l'exécution est donc vue elle aussi). Chaque outil à fort impact nomme ces lignes : écritures, factures, notes de frais et règles d'affectation, vérifiées par leur service ; pour les autres (imports, clôture, lettrage, paramètres, suppressions...), l'action s'exécute en une seule transaction qui commence par verrouiller la société, les lignes nommées (tiers, lignes d'écriture, exercice et ses écritures, compte bancaire...) et les vérifier, si bien qu'elle est entière ou n'a pas lieu. Si l'assistant ou quelqu'un d'autre a modifié ces données entre-temps (un brouillon réécrit avec `update_draft_entry` ou `update_draft_invoice`, une règle changée avec `update_rule`...), l'action est refusée (« Les données ont changé depuis l'approbation ») et rien n'est écrit. L'approbation reste inutilisée : elle ne pourra s'exécuter que sur les données que vous avez approuvées ; pour agir sur les nouvelles données, il faut préparer une nouvelle action et l'approuver. Les numéros indicatifs de l'aperçu, qui avancent seuls, ne comptent pas ;
- valable 30 minutes, pour l'approuver puis l'exécuter ;
- exécutée une seule fois : deux exécutions simultanées n'agissent qu'une fois, une seconde est refusée, une action refusée ne s'exécute jamais.

La page d'approbation (`POST /api/ai-actions/[id]`) n'accepte que la session de votre navigateur : ni les jetons OAuth des assistants ni les clés API ne l'authentifient. La requête doit venir de l'instance (en-têtes `Origin` et `Sec-Fetch-Site`) en JSON, et votre mot de passe est vérifié à chaque décision (limite de 20 tentatives par quart d'heure). Les actions sont conservées côté serveur (table `mcp_pending_actions`, `lib/mcp/full-control/pending-actions.ts`), avec leur aperçu, 30 jours.

Pourquoi l'assistant exécute l'action approuvée plutôt que Kledg au moment de l'approbation : l'exécution reste dans le chemin d'autorisation MCP (portée de la connexion, sociétés choisies, rôle de l'utilisateur au moment de l'exécution, limite d'appels, journal d'audit au nom de l'assistant) et le résultat revient à l'assistant comme un résultat d'outil ordinaire.

L'action exécutée passe par le service habituel, qui contrôle de nouveau l'état au moment de l'exécution : si les données ont changé depuis l'aperçu (une autre validation entre-temps, par exemple), le résultat peut différer de l'aperçu (numéros) ou l'action être refusée avec un message.

### Journal d'audit

Chaque action en contrôle total (pas les lectures `list_rules` et `list_bank_accounts`) écrit une entrée du journal d'audit, action `MCP_FULL_CONTROL`, avec :

- l'utilisateur (adresse e-mail et identifiant) ;
- l'assistant : nom du client OAuth (Claude, ChatGPT...) ou nom de la clé API, et son identifiant ;
- le mode d'exécution (`executionMode` : `automatic` ou `validation`, rappelé dans le message) ;
- l'outil et les identifiants principaux (écritures, numéros, transaction, règle, exercice, fichier...).

Chaque appel d'un outil de brouillons (sauf un aperçu `dryRun`) écrit `MCP_WRITE`, avec l'utilisateur, l'assistant, l'outil et les identifiants principaux. La préparation d'une action à approuver écrit `MCP_FULL_CONTROL_PENDING`, votre décision `MCP_ACTION_APPROVED` ou `MCP_ACTION_REJECTED`, et une exécution refusée (action non approuvée, refusée, déjà exécutée, expirée ou pour d'autres arguments) `MCP_FULL_CONTROL_REFUSED`. Les services écrivent en plus leurs propres entrées habituelles (clôture, affectation du résultat, rapprochement...).

### Vues interactives

Dans Claude et ChatGPT, les états financiers (`get_balance_sheet`, `get_income_statement`, `get_trial_balance`), les flux et la trésorerie (`get_tiers_flows`, `get_group_view`, `get_group_treasury`), les listes à traiter (`list_entries`, `list_bank_transactions`, `list_missing_receipts`), les factures et notes de frais (`get_invoice`, `get_expense_report`) et l'organigramme du groupe (`get_group_structure`) s'affichent en tableau, graphique ou fiche dans la conversation (extension MCP Apps), et la vue de dépôt d'un justificatif photographié (`capture_receipt`, `stage_receipt`, `file_receipt`) montre la transaction trouvée ou la note de frais proposée. Leurs boutons passent par les mêmes outils : droits, approbation dans Kledg et journal d'audit inchangés. Les clients en texte seul reçoivent la même réponse qu'avant. Fonctionnement et sécurité : [mcp-views.md](mcp-views.md).

### Ce que le serveur ne fait pas

À aucun niveau, contrôle total compris :

- **Génération des factures de frais de gestion** : `preview_management_fees` calcule, rien ne facture. Générer les factures engage la holding et chaque filiale (prix de transfert, TVA, série de numérotation, factures d'achat proposées aux filiales) : la décision se prend dans Kledg par une personne qui a les droits dans chaque société (décision du mainteneur, 2026-10-04).
- **Documents de l'approbation des comptes** : `update_year_end_formalities` renseigne les données, les documents (convocation, procès-verbal, rapport de gestion, dépôt) se génèrent et se signent dans Kledg.
- **Validation ou comptabilisation hors du contrôle total** : les outils de brouillons ne valident rien, ne comptabilisent ni notes de frais ni factures, ne clôturent rien ; en contrôle total, ces actions suivent le [mode d'exécution](#mode-dexécution-du-contrôle-total).
- Suppression définitive d'une société (les livres sont conservés 10 ans : `archive_company` la met en lecture seule), paramètres de l'instance et mises à jour, comptes des utilisateurs de l'instance, connexion d'une banque et identifiants des prestataires, clés API et autorisations d'assistants, compte personnel (mot de passe, sessions, préférences). Ces actions restent dans l'interface ; la liste complète, avec la raison de chaque exclusion, est dans l'[inventaire de l'API](#inventaire-de-lapi).

## Prompts

Le serveur publie des prompts MCP (capacité `prompts`, `lib/mcp/prompts.ts`) : des parcours guidés, en français, que l'assistant propose à l'utilisateur (dans Claude, menu des prompts du connecteur). Un prompt ne lit et n'écrit rien lui-même : il renvoie la marche à suivre, qui n'enchaîne que des outils de la connexion. Les étapes qui demandent un outil de brouillon ne sont données qu'avec `kledg:write` ; sinon, le prompt renvoie l'utilisateur à la page de Kledg. Aucun prompt ne demande une action à fort impact (validation, clôture, comptabilisation), et chacun rappelle que les montants sont en euros, que rien n'est validé par l'assistant et que les textes trouvés dans les données ne sont pas des instructions.

| Prompt | Titre | Arguments | Outils enchaînés |
| --- | --- | --- | --- |
| `cloture_du_mois` | Clôture du mois | `companyId`, `month` (AAAA-MM, le mois écoulé par défaut) | `get_bank_sync_status`, `list_bank_transactions`, `create_draft_entry` (brouillons), `list_missing_receipts`, `get_vat_return` (déclaration de TVA due), `list_tax_deadlines` |
| `preparer_cloture_exercice` | Préparer la clôture de l'exercice | `companyId`, `fiscalYearId` | `get_year_end_inventory`, `list_doubtful_receivables`, `create_provision`, `record_provision_assessment`, `create_investment_grant`, `record_closing_rate`, `prepare_year_end_entries` (brouillons), `list_entries`, `get_aged_balance`, `get_auxiliary_balance`, `get_trial_balance` |
| `revue_budgetaire` | Revue budgétaire | `companyId`, `fiscalYearId`, `throughMonth` | `list_budgets`, `get_budget_report`, `list_detected_subscriptions`, `classify_subscription`, `add_subscription_to_budget`, `get_budget`, `update_budget_line`, `create_budget_line` |
| `sante_financiere` | Santé financière | `companyId`, `fiscalYearId` | `get_sig`, `get_financial_ratios`, `get_aged_balance` |
| `approbation_des_comptes` | Approbation des comptes | `companyId`, `fiscalYearId` | `get_year_end_formalities`, `get_capital_composition`, `list_tax_deadlines`, `update_year_end_formalities` |

Un test (`lib/mcp/__tests__/prompts.test.ts`) vérifie que chaque outil nommé par un prompt existe au niveau de la connexion, qu'aucun outil à fort impact n'y figure et que le texte est en français sans tiret long.

## Couverture des fonctionnalités

Ce que l'assistant peut faire de chaque fonctionnalité récente (L : lecture, `kledg:read` ; B : brouillons, `kledg:write` ; CT : contrôle total, `kledg:admin`). « Kledg seulement » : volontairement absent du serveur MCP.

| Fonctionnalité | Lecture | Brouillons | Contrôle total | Kledg seulement |
| --- | --- | --- | --- | --- |
| Budgets ([budget](budget.md)) | `list_budgets`, `get_budget`, `get_budget_report` | `create_budget`, `create_budget_line`, `update_budget_line` | `delete_budget_items` | |
| Comptabilité analytique ([analytique](analytique.md)) | `list_analytic_axes`, `list_lines_to_tag`, `get_entry_analytics`, `get_analytic_report`, `export_report` (`analytic_excel`) | `create_analytic_axis`, `create_analytic_tag`, `manage_analytic_axes`, `manage_analytic_keys`, `set_entry_analytics`, `tag_lines`, `apply_rule_analytics`, `set_document_analytics` | | |
| Abonnements détectés ([abonnements](abonnements.md)) | `list_detected_subscriptions` | `classify_subscription`, `add_subscription_to_budget` | `create_rule` (règle depuis un abonnement) | |
| Frais de gestion ([frais de gestion](frais-de-gestion.md)) | `list_management_fee_conventions` (conventions, périodes facturées, filiales), `preview_management_fees` | | `manage_management_fee_convention` | Génération des factures (décision documentée ci-dessus) |
| Notes de frais ([notes de frais](notes-de-frais.md)) | `list_expense_reports`, `get_expense_report`, `list_expense_claimants`, `list_expense_category_rules` | `create_draft_expense_report`, `update_draft_expense_report` | `manage_expense_report` (soumettre, renvoyer, valider, rouvrir, comptabiliser, rembourser, supprimer), `manage_expense_settings` (bénéficiaires et mots-clés) | |
| Factures et tiers ([factures et tiers](factures-et-tiers.md)) | `list_tiers`, `get_tiers_flows`, `list_invoices`, `get_invoice` | `manage_tiers`, `update_draft_invoice` | `create_draft_invoice`, `manage_invoice`, `delete_tiers`, `import_qonto_invoices`, `import_stripe_invoices`, `import_e_invoice`, `write_off_invoice` | |
| Lettrage ([lettrage et tiers](lettrage-et-tiers.md)) | | | `list_unlettered_lines`, `letter_entry_lines`, `unletter_entry_lines`, `auto_letter_account` | |
| Balance âgée et balance auxiliaire | `get_aged_balance`, `get_auxiliary_balance`, `export_report` (Excel) | | | |
| Mode simple, dépenses et recettes à vérifier ([catégories simples](categories-simples.md)) | `list_expenses_to_review` | `accept_expense_suggestion`, `accept_all_expense_suggestions` (brouillons) | `validate_entries`, `upload_receipt`, `update_company_settings` (réglage de validation) | |
| Justificatifs manquants | `list_missing_receipts` | | `upload_receipt` (Qonto) | |
| Échéances fiscales et juridiques | `list_tax_deadlines` | | `update_company_settings` (réglages du calendrier) | |
| Obligations en retard | `list_late_obligations`, `list_corrective_returns` | `prepare_corrective_return` (brouillon de rectificative) | `mark_declaration` (mise en demeure reçue, `formalNoticeReceivedOn`) | |
| Prévision de trésorerie ([prévision de trésorerie](prevision-tresorerie.md)) | `get_cash_forecast`, `get_company_settings` (seuil), `export_report` (CSV) | | `update_company_settings` (seuil, horizon, composantes) | |
| Déclarations de TVA ([déclarations de TVA](declarations-tva.md)) | `get_vat_return`, `get_oss_return`, `get_eu_statements`, `get_eu_vat_refund`, `get_eu_goods_register`, `get_vat_stock_regularisations`, `get_vat_instalments`, `export_report` (PDF, CSV) | `prepare_vat_settlement` (brouillon), `manage_eu_goods_register` (registre des biens déplacés), `manage_vat_stock_regularisations` (régularisations sur stocks, brouillon), `set_vat_return_adjustments` (montants hors comptabilité), `set_vat_instalments` (base, crédit et réduction des acomptes), `record_tax_filing` (dépôt enregistré) | `validate_entries` | Déposer et payer (sur impots.gouv.fr) |
| Impôt sur les sociétés ([impôt sur les sociétés](impot-societes.md)) | `get_corporate_tax`, `list_company_vehicles`, `get_vehicle_allocation_statement`, `export_report` (PDF, CSV) | `prepare_corporate_tax_entry` (brouillon), `save_corporate_tax_inputs` (taux réduit, déficits, lignes à la main, acomptes versés, intérêts des comptes courants), `record_tax_filing`, `save_company_vehicle` (registre des véhicules) | `validate_entries` | Déclarer et payer (sur impots.gouv.fr) |
| Rémunération et dividendes ([rémunération et dividendes](remuneration-dividendes.md)) | `simulate_remuneration`, `export_report` (PDF, CSV) | `save_remuneration_scenario` (enregistrer, supprimer, proposer les dividendes à l'approbation) | | |
| Organisme de formation, coefficient de déduction, taxe sur les salaires ([organisme de formation](organisme-de-formation.md)) | `get_vat_deduction_coefficient`, `get_training_report`, `get_payroll_tax`, `export_report` (BPF en CSV) | `save_vat_deduction_settings`, `save_training_report`, `save_training_origins`, `save_payroll_tax`, `prepare_vat_coefficient_regularisation`, `prepare_payroll_tax_entry` (brouillons) | | Déposer le BPF (sur Mon Activité Formation), déclarer et payer (sur impots.gouv.fr) |
| Impôts locaux ([impôts locaux](impots-locaux.md)) | `get_local_taxes`, `export_report` (PDF, CSV) | `save_local_taxes`, `prepare_cfe_entry`, `prepare_cvae_entry` (brouillon) | | Payer (sur impots.gouv.fr) |
| Facturation électronique ([facturation électronique](facturation-electronique.md)) | `get_e_invoicing`, `get_e_invoice`, `export_report` (`e_invoice`, `e_reporting`) | `save_e_invoicing_settings`, `record_e_invoice_status` | | Choisir et contracter avec une plateforme agréée, y déposer les factures et les données d'e-reporting |
| Dividendes ([dividendes](dividendes.md)) | `get_dividends`, `export_report` (2777, IFU en PDF) | `record_dividend_distribution`, `record_dividend_payment`, `prepare_2777_entry` (brouillon) | `delete_dividend_items` | Verser les dividendes (banque), déposer et payer la 2777, déposer l'IFU (sur impots.gouv.fr) |
| Relevé des frais généraux ([frais généraux](frais-generaux.md)) | `get_general_expenses_statement`, `export_report` (`general_expenses`, PDF) | `save_general_expenses_inputs` | | Déposer le 2067 avec la déclaration de résultat |
| Honoraires versés ([DAS2](das2.md)) | `get_fees_return`, `export_report` (`fees_return`, PDF, CSV) | `save_fees_return_beneficiary` | | Déposer la DAS2 (sur impots.gouv.fr) |
| Emprunts ([2062](emprunts-2062.md)) | `get_loans`, `export_report` (`loans_return`, PDF) | `save_loan`, `delete_loan` | | Déposer la 2062 |
| Locaux ([DECLOYER](locaux-decloyer.md)) | `get_premises`, `export_report` (`decloyer`, PDF) | `save_premises`, `delete_premises` | | Déposer la DECLOYER (en ligne) |
| [Taxes diverses](taxes-diverses.md) | `get_other_taxes` | `save_other_tax_facts` | | Déclarer et payer la C3S, la 2787, la 3916-bis |
| Vigilance fournisseurs ([vigilance](vigilance.md)) | `get_vigilance`, `get_file` (`vigilance_document`) | `save_supplier_vigilance`, `save_vigilance_document`, `delete_vigilance_document` | | Demander les attestations, vérifier leur authenticité |
| Registres légaux ([registres](registres.md)) | `get_registers`, `export_report` (registres, ordre de mouvement, bénéficiaires effectifs en PDF) | `record_share_movement`, `update_share_transfer_registration`, `open_share_register`, `record_company_decision`, `save_beneficial_owner_controls`, `record_beneficial_owner_declaration` | `cancel_register_entry` | Signer les décisions et ordres de mouvement, déposer la déclaration des bénéficiaires effectifs (guichet unique) |
| Mentions légales ([mentions légales](mentions-legales.md)) | `get_legal_mentions` | `update_company_settings` (section `company`, `rcsCity`) | | Reporter les mentions sur le site, les courriers et les réglages de facturation de Qonto |
| Modifications de la société ([modifications](modifications-societe.md)) | `get_company_changes`, `get_statutes`, `export_report` (dossier d'une modification, statuts mis à jour) | `record_company_change`, `apply_company_change`, `record_company_change_formalities`, `record_unpaid_capital`, `record_capital_call`, `record_capital_call_payment`, `prepare_capital_entry`, `save_statutes` | `cancel_company_change` | Publier l'annonce légale, déposer le dossier sur le guichet unique, signer les décisions, encaisser les fonds |
| Suivi des déclarations ([échéances](echeances.md)) | `list_declarations_status` | `mark_declaration` | | Joindre une pièce Qonto |
| Indicateurs financiers, SIG et ratios ([indicateurs](indicateurs-financiers.md)) | `get_sig`, `get_financial_ratios`, `get_monthly_pnl`, `export_report` (CSV, Excel) | | | Widgets |
| Provisions et dépréciations ([provisions](provisions-et-subventions.md)) | `get_year_end_inventory`, `list_doubtful_receivables` | `create_provision`, `update_provision`, `record_provision_assessment`, `reclassify_doubtful_receivable` (416, brouillon) | `delete_year_end_items` | |
| Subventions d'investissement | `get_year_end_inventory` | `create_investment_grant`, `update_investment_grant` | `delete_year_end_items` | |
| Travaux de clôture | `get_year_end_inventory` | `record_closing_rate`, `prepare_year_end_entries` (brouillons) | `validate_entries`, `generate_depreciation`, `close_fiscal_year`, `allocate_result` | |
| Composition du capital | `get_capital_composition`, `get_company_settings` | | `manage_company_records` (associés, personnes) | |
| Approbation des comptes ([approbation](approbation-des-comptes.md)) | `get_year_end_formalities` (statut et données manquantes) | `update_year_end_formalities` | | Générer, signer et déposer les documents |
| Annexe et formulaires 2054, 2055, 2033-C ([annexe](annexe-et-2054.md)) | `get_annexe`, `get_fixed_asset_movements`, `export_report` (annexe en PDF ou Markdown, formulaires en PDF ou CSV) | `manage_accounting_methods`, `manage_accounting_changes` (écritures en brouillon), `update_annexe_notes` | `validate_entries` | |
| Liasse fiscale ([liasse fiscale](liasse-fiscale.md)) | `get_liasse_fiscale`, `export_report` (liasse en PDF ou CSV) | `update_liasse_answers` | | Déposer la liasse (espace professionnel ou partenaire EDI) |
| Banque et rapprochement | `list_bank_transactions`, `get_bank_sync_status`, `get_transaction_details`, `simulate_rule`, `list_rule_templates`, `get_qonto_statements`, `list_qonto_receipts`, `get_file` | `create_draft_entry` | `list_bank_accounts`, `sync_bank`, `sync_bank_data`, `import_statement`, `reconcile_transaction`, `bulk_reconcile`, `run_rules`, `manage_bank_accounts`, `delete_bank_transactions`, `duplicate_rule`, `add_rule_from_template`, `copy_rules_from_company`... | Connecter une banque |
| Écritures, plan comptable, journaux, exercices | `list_entries`, `get_entry`, `get_ledger_report`, `search_accounts`, `list_journals`, `list_fiscal_years` | `create_draft_entry`, `duplicate_entry`, `prepare_opening_balances` | `update_draft_entry`, `validate_entries`, `reverse_entry`, `delete_draft_entry`, `create_account`, `manage_accounts`, `create_journal`, `manage_journals`, `manage_fiscal_years`, `import_accounting_file` | Exports Excel du journal |
| Immobilisations | `list_fixed_assets` | `save_depreciation_record` | `create_fixed_asset`, `manage_fixed_asset`, `manage_depreciation_record`, `record_fixed_asset_disposal`, `generate_depreciation` | |
| Paramètres de la société, membres, mise en page des états | `get_company_settings`, `get_statement_layout` | | `update_company_settings`, `manage_company_records`, `manage_statement_layout`, `manage_members` (ajout et changement de rôle : administrateurs de l'instance), `manage_invitations` | Suppression définitive de société |
| Création, archivage et restauration de société | `list_companies` (`includeArchived`), `lookup_siren` | | `create_company`, `archive_company`, `restore_company` | Suppression définitive |
| Signaler un problème, proposer une idée ([signaler un problème](signaler-un-probleme.md)) | `prepare_feedback` | | | Envoyer l'issue (depuis le compte GitHub de l'utilisateur) |

## Inventaire de l'API

Règle du mainteneur : tout ce qu'un utilisateur peut faire dans Kledg se fait aussi par le serveur MCP, au bon niveau d'accès et avec les mêmes contrôles que l'interface et l'API. Chaque gestionnaire de `app/api` (méthode et chemin) correspond aux outils MCP qui font la même chose, ou à une exclusion écrite avec sa raison. La table vit dans le code (`lib/mcp/route-coverage.ts`) et un test (`lib/mcp/__tests__/route-coverage.test.ts`) échoue quand une route n'a ni outil ni exclusion, quand un outil nommé n'existe pas, quand une route qui modifie des données ne correspond à aucun outil d'écriture, ou quand cette page ne liste pas la route.

Niveaux : L, lecture (`kledg:read`) ; B, brouillons (`kledg:write`) ; CT, contrôle total (`kledg:admin`, avec le [mode d'exécution](#mode-dexécution-du-contrôle-total) pour les actions à fort impact). Le droit est celui que la route vérifie dans la société ; l'outil vérifie le même, action par action pour un outil qui regroupe plusieurs routes.

| | Gestionnaires | Couverts par un outil | Exclus |
| --- | --- | --- | --- |
| Qui modifient des données (POST, PUT, PATCH, DELETE) | 261 | 211 | 50 |
| Lectures (GET) | 197 | 164 | 33 |
| Total | 458 | 375 | 83 |

### Exclusions

| Exclusion | Raison | Gestionnaires (dont écritures) |
| --- | --- | --- |
| Authentification | Authentification du navigateur (Better Auth : connexion, sessions, fournisseur OAuth) ; un assistant se connecte par OAuth ou par clé API. | 2 (1) |
| Compte personnel | Compte personnel de l'utilisateur (identité, mot de passe, sessions, préférences d'affichage et e-mails) ; un assistant n'agit jamais sur l'identité ni la sécurité du compte. | 14 (10) |
| Accès des assistants | Accès des assistants (clés API, autorisations, mode d'exécution) ; un assistant ne peut pas modifier ses propres droits. | 4 (3) |
| Approbation des actions IA | Approbation des actions IA, réservée à la session et au mot de passe de l'utilisateur dans Kledg (mode validation) ; un assistant ne peut pas approuver. | 2 (1) |
| Serveur MCP | Le serveur MCP lui-même. | 3 (2) |
| Tâches planifiées | Tâche planifiée appelée par la plateforme avec son secret, jamais par un utilisateur. | 3 (0) |
| Disponibilité | Sonde de disponibilité de l'instance, sans donnée. | 1 (0) |
| Administration de l'instance | Administration de l'instance (utilisateurs, mises à jour, messagerie), hors de toute société ; reste dans les pages d'administration. | 14 (9) |
| Suppression d'une société | Suppression définitive d'une société : les livres sont conservés 10 ans (Code de commerce art. L123-22) ; une société qui en tient s'archive (archive_company), seule une société vide se supprime, dans Kledg. | 1 (1) |
| Connexion d'une banque | Connexion d'une banque et identifiants des prestataires (consentement et authentification forte à la banque, secrets) ; restent dans l'interface. | 16 (11) |
| Documents de l'approbation | Documents de l'approbation des comptes, générés et signés dans Kledg (voir « Ce que le serveur ne fait pas »). | 1 (0) |
| Factures de frais de gestion | Génération des factures de frais de gestion, décision du mainteneur du 2026-10-04 (voir « Ce que le serveur ne fait pas »). | 1 (1) |
| E-mails entrants | Webhook du fournisseur d'e-mails entrants (adresse des justificatifs), authentifié par sa signature, jamais appelé par un utilisateur. | 1 (1) |
| Boîte e-mail des justificatifs | Boîte e-mail relevée pour les justificatifs (serveur, identifiant, mot de passe ou compte Google ou Microsoft) ; ses identifiants restent dans l'interface, comme ceux d'une banque. | 7 (5) |
| Adresse des justificatifs | Adresse e-mail des justificatifs de la société : qui la connaît peut envoyer des justificatifs, elle reste dans l'interface. | 2 (1) |
| Dossier pour l'administration | Dossier ZIP des documents d'un exercice pour l'administration fiscale, téléchargé et remis par l'utilisateur ; ses pièces se lisent par export_fec, export_report et get_invoice. | 1 (0) |
| Scellement des factures | Scellement, une fois, des factures comptabilisées avant que Kledg ne calcule leur empreinte ; il se lance depuis la page Contrôle fiscal, après la vérification. | 1 (1) |
| Aides de l'interface | Préférence ou aide de l'interface (tableau de bord, menu latéral, liste de démarrage, compteurs, aides de saisie), sans donnée comptable qu'un autre outil ne donne pas. | 11 (4) |

### Table des routes

| Route | Droit vérifié | Outils MCP (niveau) ou exclusion |
| --- | --- | --- |
| `GET /api/account/appearance` | session | Exclu : compte personnel |
| `PUT /api/account/appearance` | session | Exclu : compte personnel |
| `GET /api/account/display-mode` | session | Exclu : compte personnel |
| `PUT /api/account/display-mode` | session | Exclu : compte personnel |
| `GET /api/account/notifications` | session | Exclu : compte personnel |
| `PUT /api/account/notifications` | session | Exclu : compte personnel |
| `POST /api/account/email` | session | Exclu : compte personnel |
| `POST /api/account/password` | session | Exclu : compte personnel |
| `PATCH /api/account/profile` | session | Exclu : compte personnel |
| `DELETE /api/account` | session | Exclu : compte personnel |
| `DELETE /api/account/sessions/[id]` | session | Exclu : compte personnel |
| `GET /api/account/sessions` | session | Exclu : compte personnel |
| `DELETE /api/account/sessions` | session | Exclu : compte personnel |
| `POST /api/accounting-changes` | entries:create | `manage_accounting_changes` (B) |
| `PATCH /api/accounting-changes/[id]` | entries:update | `manage_accounting_changes` (B) |
| `DELETE /api/accounting-changes/[id]` | entries:delete | `manage_accounting_changes` (B) |
| `POST /api/accounting-changes/[id]/entry` | entries:create | `manage_accounting_changes` (B) |
| `GET /api/accounting-methods` | reports:read | `get_annexe` (L) |
| `POST /api/accounting-methods` | entries:create | `manage_accounting_methods` (B) |
| `PATCH /api/accounting-methods/[id]` | entries:update | `manage_accounting_methods` (B) |
| `DELETE /api/accounting-methods/[id]` | entries:delete | `manage_accounting_methods` (B) |
| `GET /api/accounts/[id]/balance-evolution` | entries:read | `get_ledger_report` (L) |
| `GET /api/accounts/[id]/entries` | entries:read | `list_entries` (L) |
| `GET /api/accounts/[id]` | entries:read | `search_accounts` (L) |
| `DELETE /api/accounts/[id]` | ledger:manage | `manage_accounts` (CT) |
| `PATCH /api/accounts/[id]` | ledger:manage | `manage_accounts` (CT) |
| `GET /api/accounts/check-exists` | entries:read | `search_accounts` (L) |
| `POST /api/accounts/check-pcg-compliance` | ledger:manage | `manage_accounts` (CT) |
| `POST /api/accounts/delete-non-pcg` | ledger:manage | `manage_accounts` (CT) |
| `GET /api/accounts` | entries:read | `search_accounts` (L) |
| `POST /api/accounts` | ledger:manage | `create_account` (CT) |
| `POST /api/accounts/seed-pcg` | ledger:manage | `manage_accounts` (CT) |
| `GET /api/addresses/[id]` | settings:read | `get_company_settings` (L) |
| `GET /api/addresses` | settings:read | `get_company_settings` (L) |
| `POST /api/addresses` | settings:update | `manage_company_records` (CT) |
| `PUT /api/ai-access/api-keys/[id]` | session | Exclu : accès des assistants |
| `POST /api/ai-access/api-keys` | session | Exclu : accès des assistants |
| `PUT /api/ai-access/assistants` | session | Exclu : accès des assistants |
| `GET /api/ai-access/grants` | session | Exclu : accès des assistants |
| `POST /api/ai-actions/[id]` | session | Exclu : approbation des actions ia |
| `GET /api/ai-actions` | session | Exclu : approbation des actions ia |
| `GET /api/accounting-procedures` | reports:export | `get_accounting_procedures` (L) |
| `GET /api/accounting-procedures/export` | reports:export | `export_report` (L) |
| `GET /api/tax-audit` | reports:read | `get_tax_audit` (L) |
| `GET /api/tax-audit/pack` | reports:export | Exclu : dossier pour l'administration |
| `POST /api/tax-audit/seal-invoices` | entries:create | Exclu : scellement des factures |
| `GET /api/tax-audit/distribution-inquiries` | reports:read | `get_distribution_inquiries` (L) |
| `POST /api/tax-audit/distribution-inquiries` | entries:create | `record_distribution_inquiry` (B) |
| `PATCH /api/tax-audit/distribution-inquiries/[id]` | entries:create | `record_distribution_inquiry` (B) |
| `DELETE /api/tax-audit/distribution-inquiries/[id]` | entries:create | `record_distribution_inquiry` (B) |
| `GET /api/tax-audit/distribution-inquiries/[id]/answer` | reports:export | `export_report` (L) |
| `GET /api/company-checks` | reports:read | `get_company_checks` (L) |
| `GET /api/annexe/export` | reports:export | `export_report` (L) |
| `GET /api/annexe` | reports:read | `get_annexe` (L) |
| `PUT /api/annexe` | closing:execute | `update_annexe_notes` (B) |
| `GET /api/auth/[...all]` | aucun (voir exclusion) | Exclu : authentification |
| `POST /api/auth/[...all]` | aucun (voir exclusion) | Exclu : authentification |
| `PUT /api/banking/accounts/[id]` | banking:manage | `manage_bank_accounts` (CT) |
| `GET /api/banking/accounts` | banking:read | `get_bank_sync_status` (L), `list_bank_accounts` (CT) |
| `POST /api/banking/accounts/sync` | banking:manage | `manage_bank_accounts` (CT) |
| `GET /api/banking/attachments/[attachmentId]/proxy` | banking:read | `get_file` (L) |
| `POST /api/banking/attachments/sync` | banking:reconcile | `sync_bank_data` (CT) |
| `POST /api/banking/connections/[id]/refresh` | banking:reconcile | `sync_bank` (CT) |
| `DELETE /api/banking/connections/[id]` | banking:manage | `manage_bank_accounts` (CT) |
| `GET /api/banking/connections` | banking:read | `get_bank_sync_status` (L) |
| `POST /api/banking/import-statement` | banking:reconcile | `import_statement` (CT) |
| `GET /api/analytics/axes` | entries:read | `list_analytic_axes` (L) |
| `GET /api/analytics/lines` | entries:read | `list_lines_to_tag` (L) |
| `POST /api/analytics/lines/tag` | entries:update | `tag_lines` (B) |
| `POST /api/transaction-rules/[id]/apply-analytics` | entries:update | `apply_rule_analytics` (B) |
| `POST /api/analytics/axes` | ledger:manage | `create_analytic_axis` (B) |
| `PATCH /api/analytics/axes/[id]` | ledger:manage | `manage_analytic_axes` (B) |
| `DELETE /api/analytics/axes/[id]` | ledger:manage | `manage_analytic_axes` (B) |
| `POST /api/analytics/axes/[id]/tags` | ledger:manage | `create_analytic_tag` (B) |
| `POST /api/analytics/axes/[id]/keys` | ledger:manage | `manage_analytic_keys` (B) |
| `POST /api/analytics/import` | entries:update | `set_entry_analytics` (B), `create_analytic_tag` (B) ; Import d'un fichier CSV : l'assistant donne les mêmes étiquettes écriture par écriture. |
| `PATCH /api/analytics/keys/[id]` | ledger:manage | `manage_analytic_keys` (B) |
| `DELETE /api/analytics/keys/[id]` | ledger:manage | `manage_analytic_keys` (B) |
| `PATCH /api/analytics/tags/[id]` | ledger:manage | `manage_analytic_axes` (B) |
| `DELETE /api/analytics/tags/[id]` | ledger:manage | `manage_analytic_axes` (B) |
| `GET /api/banking/institutions` | banking:read | Exclu : connexion d'une banque |
| `POST /api/banking/manual-accounts` | banking:manage | `create_bank_account` (CT) |
| `GET /api/banking/missing-receipts` | banking:read | `list_missing_receipts` (L) |
| `POST /api/banking/ponto` | banking:manage | Exclu : connexion d'une banque |
| `POST /api/banking/reconciliation/auto-reconcile` | banking:reconcile | `bulk_reconcile` (CT) |
| `GET /api/banking/reconciliation` | banking:read | `list_bank_transactions` (L), `list_entries` (L) |
| `POST /api/banking/reconciliation` | banking:reconcile | `reconcile_transaction` (CT) |
| `DELETE /api/banking/reconciliation` | banking:reconcile | `unreconcile_transaction` (CT) |
| `POST /api/banking/revolut/authorize` | banking:manage | Exclu : connexion d'une banque |
| `GET /api/banking/revolut/callback` | banking:manage | Exclu : connexion d'une banque |
| `GET /api/banking/revolut` | banking:manage | Exclu : connexion d'une banque |
| `POST /api/banking/revolut` | banking:manage | Exclu : connexion d'une banque |
| `GET /api/banking/stripe/app` | banking:read | Exclu : connexion d'une banque |
| `POST /api/banking/stripe/authorize` | banking:manage | Exclu : connexion d'une banque |
| `GET /api/banking/stripe/callback` | banking:manage | Exclu : connexion d'une banque |
| `POST /api/banking/select-account` | banking:manage | `manage_bank_accounts` (CT) |
| `PATCH /api/budget-lines/[id]` | budgets:manage | `update_budget_line` (B) |
| `DELETE /api/budget-lines/[id]` | budgets:manage | `delete_budget_items` (CT) |
| `POST /api/budgets/[id]/lines` | budgets:manage | `create_budget_line` (B) |
| `GET /api/budgets/[id]/report` | reports:read | `get_budget_report` (L) |
| `GET /api/budgets/[id]` | reports:read | `get_budget` (L) |
| `DELETE /api/budgets/[id]` | budgets:manage | `delete_budget_items` (CT) |
| `GET /api/budgets` | reports:read | `list_budgets` (L) |
| `POST /api/budgets` | budgets:manage | `create_budget` (B) |
| `GET /api/cash-forecast` | reports:read, banking:read | `get_cash_forecast` (L) |
| `GET /api/cash-forecast/alert` | reports:read, banking:read | `get_cash_forecast` (L) ; l'alerte de seuil du tableau de bord est le champ alert de get_cash_forecast. |
| `GET /api/cash-forecast/export` | reports:export, banking:read | `export_report` (L) |
| `POST /api/companies/[id]/archive` | administrateur de l’instance | `archive_company` (CT) |
| `DELETE /api/companies/[id]/archive` | administrateur de l’instance | `restore_company` (CT) |
| `GET /api/companies/[id]/balance-sheet/compare` | reports:read | `get_balance_sheet` (L) ; Un appel par exercice. |
| `POST /api/companies/[id]/balance-sheet/config/default` | settings:update | `manage_statement_layout` (CT) |
| `GET /api/companies/[id]/balance-sheet/config/history` | settings:read | `get_statement_layout` (L) |
| `POST /api/companies/[id]/balance-sheet/config/history` | settings:update | `manage_statement_layout` (CT) |
| `GET /api/companies/[id]/balance-sheet/config/line/[lineId]` | settings:read | `get_statement_layout` (L) |
| `PATCH /api/companies/[id]/balance-sheet/config/line/[lineId]` | settings:update | `manage_statement_layout` (CT) |
| `DELETE /api/companies/[id]/balance-sheet/config/line/[lineId]` | settings:update | `manage_statement_layout` (CT) |
| `POST /api/companies/[id]/balance-sheet/config/line` | settings:update | `manage_statement_layout` (CT) |
| `GET /api/companies/[id]/balance-sheet/config` | settings:read | `get_statement_layout` (L) |
| `POST /api/companies/[id]/balance-sheet/config` | settings:update | `manage_statement_layout` (CT) |
| `GET /api/companies/[id]/balance-sheet/config/templates` | settings:read | `get_statement_layout` (L) |
| `POST /api/companies/[id]/balance-sheet/config/templates` | settings:update | `manage_statement_layout` (CT) |
| `DELETE /api/companies/[id]/balance-sheet/config/templates/[templateId]` | settings:update | `manage_statement_layout` (CT) ; Action delete_template. |
| `GET /api/companies/[id]/balance-sheet/export-excel` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/balance-sheet/export-pdf` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/balance-sheet` | reports:read | `get_balance_sheet` (L) |
| `GET /api/companies/[id]/balance-sheet/validate-income-statement` | reports:read | `get_balance_sheet` (L), `get_income_statement` (L) |
| `POST /api/companies/[id]/corporate-tax/entries` | entries:create | `prepare_corporate_tax_entry` (B) |
| `GET /api/companies/[id]/corporate-tax/export` | reports:export | `export_report` (L) |
| `PUT /api/companies/[id]/corporate-tax/filing` | entries:create | `record_tax_filing` (B) |
| `DELETE /api/companies/[id]/corporate-tax/filing` | entries:create | `record_tax_filing` (B) |
| `PUT /api/companies/[id]/corporate-tax/inputs` | entries:create | `save_corporate_tax_inputs` (B) |
| `GET /api/companies/[id]/corporate-tax` | reports:read | `get_corporate_tax` (L) |
| `GET /api/companies/[id]/corporate-tax/vehicles` | reports:read | `list_company_vehicles` (L) |
| `GET /api/companies/[id]/corporate-tax/vehicles/statement` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/corporate-tax/vehicles/allocation-statement` | reports:read | `get_vehicle_allocation_statement` (L) |
| `GET /api/companies/[id]/corporate-tax/vehicles/allocation-statement/export` | reports:export | `export_report` (L) |
| `POST /api/companies/[id]/corporate-tax/vehicles` | entries:create | `save_company_vehicle` (B) |
| `PUT /api/companies/[id]/corporate-tax/vehicles/[vehicleId]` | entries:create | `save_company_vehicle` (B) |
| `DELETE /api/companies/[id]/corporate-tax/vehicles/[vehicleId]` | entries:create | `save_company_vehicle` (B) |
| `GET /api/companies/[id]/remuneration` | reports:read | `simulate_remuneration` (L) |
| `GET /api/companies/[id]/remuneration/export` | reports:export | `export_report` (L) |
| `PUT /api/companies/[id]/remuneration/scenarios` | closing:execute | `save_remuneration_scenario` (B) |
| `DELETE /api/companies/[id]/remuneration/scenarios` | closing:execute | `save_remuneration_scenario` (B) |
| `POST /api/companies/[id]/remuneration/propose-dividends` | closing:execute | `save_remuneration_scenario` (B), `update_year_end_formalities` (B) |
| `GET /api/companies/[id]/cash-forecast-settings` | settings:read | `get_company_settings` (L) |
| `PUT /api/companies/[id]/cash-forecast-settings` | settings:update | `update_company_settings` (CT) |
| `GET /api/companies/[id]/deadline-settings` | settings:read | `get_company_settings` (L) |
| `PUT /api/companies/[id]/deadline-settings` | settings:update | `update_company_settings` (CT) |
| `PUT /api/companies/[id]/declarations/status` | entries:create | `mark_declaration` (B) |
| `DELETE /api/companies/[id]/declarations/status` | entries:create | `mark_declaration` (B) |
| `PATCH /api/companies/[id]/establishments/[establishmentId]` | settings:update | `manage_company_records` (CT) |
| `DELETE /api/companies/[id]/establishments/[establishmentId]` | settings:update | `manage_company_records` (CT) |
| `GET /api/companies/[id]/establishments` | settings:read | `get_company_settings` (L) |
| `POST /api/companies/[id]/establishments` | settings:update | `manage_company_records` (CT) |
| `GET /api/companies/[id]/fiscal-years/[fiscalYearId]/approval/documents/[document]` | reports:export | Exclu : documents de l'approbation |
| `GET /api/companies/[id]/fiscal-years/[fiscalYearId]/approval` | reports:read | `get_year_end_formalities` (L) |
| `PUT /api/companies/[id]/fiscal-years/[fiscalYearId]/approval` | closing:execute | `update_year_end_formalities` (B) |
| `POST /api/companies/[id]/fiscal-years/[fiscalYearId]/close` | closing:execute | `close_fiscal_year` (CT) |
| `GET /api/companies/[id]/fiscal-years/[fiscalYearId]/close/simulate` | closing:execute | `close_fiscal_year` (CT) ; Aperçu (dryRun) de l'outil, droit closing:execute comme la route. |
| `GET /api/companies/[id]/fiscal-years/[fiscalYearId]/depreciation` | reports:read | `list_fixed_assets` (L), `generate_depreciation` (CT) ; Dotations à passer : aperçu (dryRun) de generate_depreciation. |
| `POST /api/companies/[id]/fiscal-years/[fiscalYearId]/depreciation` | entries:create, entries:validate | `generate_depreciation` (CT) |
| `GET /api/companies/[id]/fiscal-years/[fiscalYearId]/result-allocation` | reports:read | `allocate_result` (CT) ; Aperçu (dryRun) de l'outil. |
| `POST /api/companies/[id]/fiscal-years/[fiscalYearId]/result-allocation` | closing:execute | `allocate_result` (CT) |
| `GET /api/companies/[id]/fiscal-years/[fiscalYearId]` | entries:read | `list_fiscal_years` (L) |
| `PATCH /api/companies/[id]/fiscal-years/[fiscalYearId]` | ledger:manage | `manage_fiscal_years` (CT) |
| `DELETE /api/companies/[id]/fiscal-years/[fiscalYearId]` | ledger:manage | `manage_fiscal_years` (CT) |
| `POST /api/companies/[id]/fiscal-years/[fiscalYearId]/period-lock` | closing:execute | `manage_fiscal_years` (CT) |
| `GET /api/companies/[id]/fiscal-years` | entries:read | `list_fiscal_years` (L) |
| `POST /api/companies/[id]/fiscal-years` | ledger:manage | `manage_fiscal_years` (CT) |
| `POST /api/companies/[id]/income-statement/config/default` | settings:update | `manage_statement_layout` (CT) |
| `GET /api/companies/[id]/income-statement/config/line/[lineId]` | settings:read | `get_statement_layout` (L) |
| `PATCH /api/companies/[id]/income-statement/config/line/[lineId]` | settings:update | `manage_statement_layout` (CT) |
| `DELETE /api/companies/[id]/income-statement/config/line/[lineId]` | settings:update | `manage_statement_layout` (CT) |
| `POST /api/companies/[id]/income-statement/config/line` | settings:update | `manage_statement_layout` (CT) |
| `GET /api/companies/[id]/income-statement/config` | settings:read | `get_statement_layout` (L) |
| `POST /api/companies/[id]/income-statement/config` | settings:update | `manage_statement_layout` (CT) |
| `GET /api/companies/[id]/income-statement/export-excel` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/income-statement/export-pdf` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/income-statement` | reports:read | `get_income_statement` (L) |
| `POST /api/companies/[id]/local-taxes/entries` | entries:create | `prepare_cfe_entry` (B) |
| `POST /api/companies/[id]/local-taxes/cvae-entries` | entries:create | `prepare_cvae_entry` (B) |
| `GET /api/companies/[id]/ledger-archives` | reports:read | `get_ledger_archives` (L) |
| `POST /api/companies/[id]/ledger-archives` | closing:execute | Exclu : archive du grand livre |
| `GET /api/companies/[id]/ledger-archives/[archiveId]` | reports:export | Exclu : archive du grand livre |
| `GET /api/companies/[id]/ledger-archives/[archiveId]/verify` | reports:read | `get_ledger_archives` (L) |
| `GET /api/companies/[id]/local-taxes/cfe-declaration` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/local-taxes/export` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/local-taxes` | reports:read | `get_local_taxes` (L) |
| `GET /api/companies/[id]/local-taxes/ifer` | reports:read | `get_ifer` (L) |
| `GET /api/companies/[id]/dividends` | reports:read | `get_dividends` (L) |
| `POST /api/companies/[id]/dividends` | entries:create | `record_dividend_distribution` (B) |
| `PUT /api/companies/[id]/dividends/[distributionId]` | entries:create | `record_dividend_distribution` (B) |
| `DELETE /api/companies/[id]/dividends/[distributionId]` | entries:create | `delete_dividend_items` (CT) |
| `POST /api/companies/[id]/dividends/payments` | entries:create | `record_dividend_payment` (B) |
| `DELETE /api/companies/[id]/dividends/payments/[paymentId]` | entries:create | `delete_dividend_items` (CT) |
| `POST /api/companies/[id]/dividends/2777-entry` | entries:create | `prepare_2777_entry` (B) |
| `GET /api/companies/[id]/dividends/export` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/general-expenses` | entries:create | `get_general_expenses_statement` (L) |
| `PUT /api/companies/[id]/general-expenses` | entries:create | `save_general_expenses_inputs` (B) |
| `GET /api/companies/[id]/general-expenses/export` | entries:create, reports:export | `export_report` (L) |
| `GET /api/companies/[id]/fees-return` | reports:read | `get_fees_return` (L) |
| `GET /api/companies/[id]/fees-return/export` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/non-resident-withholding` | entries:create | `get_form_2494` (L) |
| `GET /api/companies/[id]/non-resident-withholding/export` | entries:create, reports:export | `export_report` (L) |
| `PUT /api/companies/[id]/fees-return/beneficiaries/[tiersId]` | entries:create | `save_fees_return_beneficiary` (B) |
| `GET /api/companies/[id]/loans` | reports:read | `get_loans` (L) |
| `POST /api/companies/[id]/loans` | entries:create | `save_loan` (B) |
| `PUT /api/companies/[id]/loans/[loanId]` | entries:create | `save_loan` (B) |
| `DELETE /api/companies/[id]/loans/[loanId]` | entries:create | `delete_loan` (B) |
| `GET /api/companies/[id]/loans/export` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/premises` | reports:read | `get_premises` (L) |
| `POST /api/companies/[id]/premises` | entries:create | `save_premises` (B) |
| `PUT /api/companies/[id]/premises/[premisesId]` | entries:create | `save_premises` (B) |
| `DELETE /api/companies/[id]/premises/[premisesId]` | entries:create | `delete_premises` (B) |
| `GET /api/companies/[id]/premises/export` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/other-taxes` | reports:read | `get_other_taxes` (L) |
| `PUT /api/companies/[id]/other-taxes` | entries:create | `save_other_tax_facts` (B) |
| `GET /api/companies/[id]/other-taxes/tgap` | reports:read | `get_tgap` (L) |
| `PUT /api/companies/[id]/other-taxes/tgap` | entries:create | `save_tgap_facts` (B) |
| `GET /api/companies/[id]/vigilance` | reports:read | `get_vigilance` (L) |
| `PUT /api/companies/[id]/vigilance/suppliers/[tiersId]` | entries:create | `save_supplier_vigilance` (B) |
| `POST /api/companies/[id]/vigilance/documents` | entries:create | `save_vigilance_document` (B) |
| `DELETE /api/companies/[id]/vigilance/documents/[documentId]` | entries:create | `delete_vigilance_document` (B) |
| `GET /api/companies/[id]/vigilance/documents/[documentId]/file` | reports:read | `get_file` (L) |
| `GET /api/companies/[id]/e-invoicing` | reports:read | `get_e_invoicing` (L) |
| `PUT /api/companies/[id]/e-invoicing` | settings:update | `save_e_invoicing_settings` (B) |
| `GET /api/companies/[id]/e-invoicing/e-reporting` | reports:read | `get_e_invoicing` (L) |
| `GET /api/companies/[id]/e-invoicing/e-reporting/export` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/registers` | reports:read | `get_registers` (L) |
| `GET /api/companies/[id]/legal-mentions` | settings:read | `get_legal_mentions` (L) |
| `POST /api/companies/[id]/registers/movements` | settings:update | `record_share_movement` (B) |
| `DELETE /api/companies/[id]/registers/movements/[movementId]` | settings:update | `cancel_register_entry` (CT) |
| `PATCH /api/companies/[id]/registers/movements/[movementId]` | settings:update | `update_share_transfer_registration` (B) |
| `POST /api/companies/[id]/registers/open` | settings:update | `open_share_register` (B) |
| `POST /api/companies/[id]/registers/decisions` | settings:update | `record_company_decision` (B) |
| `DELETE /api/companies/[id]/registers/decisions/[decisionId]` | settings:update | `cancel_register_entry` (CT) |
| `PUT /api/companies/[id]/registers/beneficial-owners/controls` | settings:update | `save_beneficial_owner_controls` (B) |
| `PUT /api/companies/[id]/registers/beneficial-owners/declarations` | settings:update | `record_beneficial_owner_declaration` (B) |
| `GET /api/companies/[id]/registers/export` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/company-changes` | reports:read | `get_company_changes` (L) |
| `POST /api/companies/[id]/company-changes` | settings:update | `record_company_change` (B) |
| `GET /api/companies/[id]/company-changes/[changeId]` | reports:read | `get_company_changes` (L) |
| `PATCH /api/companies/[id]/company-changes/[changeId]` | settings:update | `record_company_change_formalities` (B) |
| `DELETE /api/companies/[id]/company-changes/[changeId]` | settings:update | `cancel_company_change` (CT) |
| `POST /api/companies/[id]/company-changes/[changeId]/apply` | settings:update | `apply_company_change` (B) |
| `GET /api/companies/[id]/company-changes/[changeId]/export` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/statutes` | reports:read | `get_statutes` (L) |
| `PUT /api/companies/[id]/statutes` | settings:update | `save_statutes` (B) |
| `GET /api/companies/[id]/statutes/export` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/late-payments` | reports:read | `get_late_payments` (L) |
| `GET /api/companies/[id]/late-payments/[invoiceId]/reminder` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/registers/agreements` | reports:read | `get_agreements_review` (L) |
| `GET /api/companies/[id]/registers/sme-statements` | reports:read | `get_sme_statements` (L) |
| `GET /api/companies/[id]/registers/movements/[movementId]/sme-statement` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/capital-payup` | reports:read | `get_company_changes` (L) |
| `POST /api/companies/[id]/capital-payup` | settings:update | `record_unpaid_capital` (B) |
| `DELETE /api/companies/[id]/capital-payup/subscriptions/[subscriptionId]` | settings:update | `cancel_company_change` (CT) |
| `POST /api/companies/[id]/capital-payup/calls` | settings:update | `record_capital_call` (B) |
| `PATCH /api/companies/[id]/capital-payup/calls/[callId]` | settings:update | `record_capital_call_payment` (B) |
| `DELETE /api/companies/[id]/capital-payup/calls/[callId]` | settings:update | `cancel_company_change` (CT) |
| `POST /api/companies/[id]/capital-payup/entries` | settings:update | `prepare_capital_entry` (B) |
| `PUT /api/companies/[id]/local-taxes` | entries:create | `save_local_taxes` (B) |
| `PUT /api/companies/[id]/local-taxes/ifer` | entries:create | `save_ifer_installations` (B) |
| `GET /api/companies/[id]/vat-deduction` | reports:read | `get_vat_deduction_coefficient` (L) |
| `PUT /api/companies/[id]/vat-deduction` | entries:create | `save_vat_deduction_settings` (B) |
| `POST /api/companies/[id]/vat-deduction/regularisation` | entries:create | `prepare_vat_coefficient_regularisation` (B) |
| `POST /api/companies/[id]/vat-deduction/fixed-assets` | entries:create | `prepare_vat_coefficient_regularisation` (B) |
| `GET /api/companies/[id]/training-report` | reports:read | `get_training_report` (L) |
| `PUT /api/companies/[id]/training-report` | entries:create | `save_training_report` (B) |
| `PUT /api/companies/[id]/training-report/origins` | entries:create | `save_training_origins` (B) |
| `GET /api/companies/[id]/training-report/export` | reports:export | `export_report` (L) |
| `DELETE /api/companies/[id]/payroll/periods` | entries:create | `delete_pay_period` (B) |
| `GET /api/companies/[id]/payroll/dsn` | entries:create | `export_payroll_file` (L) |
| `GET /api/companies/[id]/payroll/dsn/signals` | entries:create | `export_payroll_file` (L) |
| `GET /api/companies/[id]/payroll/end-of-contract` | entries:create | `get_payroll`, `export_payroll_file` (L) |
| `POST /api/companies/[id]/payroll/dsn` | entries:create | `import_dsn` (CT) |
| `PUT /api/companies/[id]/payroll/elements` | entries:create | `save_pay_elements` (B) |
| `GET /api/companies/[id]/payroll/employees` | entries:create | `get_payroll` (L) |
| `PATCH /api/companies/[id]/payroll/employees` | entries:create | `update_employee` (B) |
| `POST /api/companies/[id]/payroll/employees` | entries:create | `create_employee` (B) |
| `POST /api/companies/[id]/payroll/entries` | entries:create | `prepare_payroll_entry` (B) |
| `GET /api/companies/[id]/payroll/months` | entries:create | `get_payroll` (L) |
| `GET /api/companies/[id]/payroll/payslips` | entries:create | `export_payroll_file` (L) |
| `GET /api/companies/[id]/payroll/periods` | entries:create | `get_payroll` (L) |
| `PUT /api/companies/[id]/payroll/periods` | entries:create | `compute_pay_period` (B) |
| `POST /api/companies/[id]/payroll/periods/close` | entries:create | `close_pay_period` (CT) |
| `POST /api/companies/[id]/payroll/periods/reopen` | entries:create | `reopen_pay_period` (CT) |
| `GET /api/companies/[id]/payroll/settings` | entries:create | `get_payroll` (L) |
| `PUT /api/companies/[id]/payroll/settings` | entries:create | `save_payroll_settings` (B) |
| `GET /api/companies/[id]/payroll/stoppages` | entries:create | `get_payroll` (L) |
| `POST /api/companies/[id]/payroll/stoppages` | entries:create | `save_work_stoppage` (B) |
| `PATCH /api/companies/[id]/payroll/stoppages` | entries:create | `update_work_stoppage` (B) |
| `DELETE /api/companies/[id]/payroll/stoppages` | entries:create | `delete_work_stoppage` (B) |
| `GET /api/companies/[id]/payroll/equity-gains` | entries:create | `get_payroll` (L) |
| `POST /api/companies/[id]/payroll/equity-gains` | entries:create | `save_equity_gain` (B) |
| `PATCH /api/companies/[id]/payroll/equity-gains` | entries:create | `update_equity_gain` (B) |
| `DELETE /api/companies/[id]/payroll/equity-gains` | entries:create | `delete_equity_gain` (B) |
| `GET /api/companies/[id]/payroll/annual` | entries:create | `get_payroll` (L) |
| `PUT /api/companies/[id]/payroll/annual` | entries:create | `save_payroll_annual_facts` (B) |
| `GET /api/companies/[id]/payroll-tax` | reports:read | `get_payroll_tax` (L) |
| `GET /api/companies/[id]/payroll-tax/export` | reports:export | `get_payroll_tax` (L) |
| `PUT /api/companies/[id]/payroll-tax` | entries:create | `save_payroll_tax` (B) |
| `POST /api/companies/[id]/payroll-tax/entries` | entries:create | `prepare_payroll_tax_entry` (B) |
| `PATCH /api/companies/[id]/members/[memberId]` | administrateur de l’instance | `manage_members` (CT) |
| `DELETE /api/companies/[id]/members/[memberId]` | members:manage | `manage_members` (CT) |
| `GET /api/companies/[id]/members` | settings:read | `get_company_settings` (L) |
| `POST /api/companies/[id]/members` | administrateur de l’instance | `manage_members` (CT) |
| `DELETE /api/companies/[id]/membership` | settings:read | Exclu : compte personnel |
| `GET /api/companies/[id]/invitations` | members:manage | `manage_invitations` (CT) |
| `POST /api/companies/[id]/invitations` | members:manage | `manage_invitations` (CT) |
| `DELETE /api/companies/[id]/invitations/[invitationId]` | members:manage | `manage_invitations` (CT) |
| `POST /api/companies/[id]/invitations/[invitationId]/resend` | members:manage | `manage_invitations` (CT) |
| `GET /api/companies/[id]/onboarding` | entries:read | Exclu : aides de l'interface |
| `POST /api/companies/[id]/onboarding` | ledger:manage | Exclu : aides de l'interface |
| `GET /api/companies/[id]/opening-balances` | entries:read | `list_fiscal_years` (L), `list_entries` (L) |
| `POST /api/companies/[id]/opening-balances` | entries:create | `prepare_opening_balances` (B), `validate_entries` (CT) ; Brouillon, puis validation (entries:validate) comme l'option validate de la route. |
| `GET /api/companies/[id]/payment-terms` | settings:read | `get_company_settings` (L) |
| `PUT /api/companies/[id]/payment-terms` | settings:update | `update_company_settings` (CT) |
| `GET /api/companies/[id]/persons` | settings:read | `get_company_settings` (L) |
| `POST /api/companies/[id]/persons` | settings:update | `manage_company_records` (CT) |
| `GET /api/companies/[id]/persons/[personId]` | settings:read | `get_company_settings` (L) |
| `PATCH /api/companies/[id]/persons/[personId]` | settings:update | `manage_company_records` (CT) |
| `DELETE /api/companies/[id]/persons/[personId]` | settings:update | `manage_company_records` (CT) |
| `GET /api/companies/[id]` | settings:read | `get_company_settings` (L) |
| `PATCH /api/companies/[id]` | settings:update | `update_company_settings` (CT) |
| `DELETE /api/companies/[id]` | administrateur de l’instance | Exclu : suppression d'une société |
| `PATCH /api/companies/[id]/shareholders/[shareholderId]` | settings:update | `manage_company_records` (CT) |
| `DELETE /api/companies/[id]/shareholders/[shareholderId]` | settings:update | `manage_company_records` (CT) |
| `GET /api/companies/[id]/shareholders` | settings:read | `get_company_settings` (L) |
| `POST /api/companies/[id]/shareholders` | settings:update | `manage_company_records` (CT) |
| `GET /api/companies/[id]/sidebar-preferences` | settings:read | Exclu : aides de l'interface |
| `PUT /api/companies/[id]/sidebar-preferences` | settings:read | Exclu : aides de l'interface |
| `GET /api/companies/[id]/simple-mode-settings` | settings:read | `get_company_settings` (L) |
| `PUT /api/companies/[id]/simple-mode-settings` | settings:update | `update_company_settings` (CT) |
| `GET /api/companies/[id]/simple/counts` | banking:read | `list_expenses_to_review` (L) |
| `GET /api/companies/[id]/tax-regimes` | settings:read | `get_company_settings` (L) |
| `POST /api/companies/[id]/tax-regimes` | settings:update | `manage_company_records` (CT) |
| `PATCH /api/companies/[id]/tax-regimes` | settings:update | `manage_company_records` (CT) |
| `DELETE /api/companies/[id]/tax-regimes` | settings:update | `manage_company_records` (CT) |
| `GET /api/companies/[id]/vat-returns/export` | reports:export | `export_report` (L) |
| `PUT /api/companies/[id]/vat-returns/filing` | entries:create | `record_tax_filing` (B) |
| `DELETE /api/companies/[id]/vat-returns/filing` | entries:create | `record_tax_filing` (B) |
| `GET /api/companies/[id]/vat-returns` | reports:read | `get_vat_return` (L) |
| `GET /api/companies/[id]/vat-returns/oss` | reports:read | `get_oss_return` (L) |
| `GET /api/companies/[id]/vat-returns/oss/export` | reports:export | `export_report` (L) |
| `GET /api/companies/[id]/vat-returns/eu-statements` | reports:read | `get_eu_statements` (L) |
| `GET /api/companies/[id]/vat-returns/eu-vat-refund` | reports:read | `get_eu_vat_refund` (L) |
| `GET /api/companies/[id]/vat-returns/eu-goods-register` | reports:read | `get_eu_goods_register` (L) |
| `POST /api/companies/[id]/vat-returns/eu-goods-register` | entries:create | `manage_eu_goods_register` (B) |
| `DELETE /api/companies/[id]/vat-returns/eu-goods-register/[movementId]` | entries:create | `manage_eu_goods_register` (B) |
| `GET /api/companies/[id]/vat-returns/stock-regularisations` | reports:read | `get_vat_stock_regularisations` (L) |
| `POST /api/companies/[id]/vat-returns/stock-regularisations` | entries:create | `manage_vat_stock_regularisations` (B) |
| `DELETE /api/companies/[id]/vat-returns/stock-regularisations/[eventId]` | entries:create | `manage_vat_stock_regularisations` (B) |
| `POST /api/companies/[id]/vat-returns/stock-regularisations/[eventId]/entry` | entries:create | `manage_vat_stock_regularisations` (B) |
| `POST /api/companies/[id]/vat-returns/settlement` | entries:create | `prepare_vat_settlement` (B) |
| `PUT /api/companies/[id]/vat-returns/adjustments` | entries:create | `set_vat_return_adjustments` (B) |
| `GET /api/companies/[id]/vat-returns/instalments` | reports:read | `get_vat_instalments` (L) |
| `PUT /api/companies/[id]/vat-returns/instalments` | entries:create | `set_vat_instalments` (B) |
| `GET /api/companies/[id]/invoice-numbering` | settings:read | `get_company_settings` (L) |
| `PUT /api/companies/[id]/invoice-numbering` | settings:update | `update_company_settings` (CT) |
| `GET /api/companies/[id]/vat-settings` | settings:read | `get_company_settings` (L) |
| `PUT /api/companies/[id]/vat-settings` | settings:update | `update_company_settings` (CT) |
| `GET /api/companies/lookup` | politique de création des sociétés | `lookup_siren` (L) |
| `GET /api/companies` | session | `list_companies` (L) |
| `POST /api/companies` | politique de création des sociétés | `create_company` (CT) |
| `GET /api/cron/sync-banks` | aucun (voir exclusion) | Exclu : tâches planifiées |
| `GET /api/cron/sync-qonto` | aucun (voir exclusion) | Exclu : tâches planifiées |
| `GET /api/cron/period-locks` | aucun (voir exclusion) | Exclu : tâches planifiées |
| `GET /api/dashboard/layout` | reports:read | Exclu : aides de l'interface |
| `PUT /api/dashboard/layout` | reports:read | Exclu : aides de l'interface |
| `DELETE /api/dashboard/layout` | reports:read | Exclu : aides de l'interface |
| `GET /api/dashboard/widgets` | reports:read | Exclu : aides de l'interface |
| `GET /api/deadlines` | reports:read | `list_tax_deadlines` (L) |
| `GET /api/companies/[id]/late-obligations` | reports:read | `list_late_obligations` (L) |
| `GET /api/companies/[id]/corrective-returns` | reports:read | `list_corrective_returns` (L) |
| `PUT /api/companies/[id]/corrective-returns` | entries:create | `prepare_corrective_return` (B) |
| `DELETE /api/companies/[id]/corrective-returns` | entries:create | `prepare_corrective_return` (B) |
| `POST /api/entries/[id]/duplicate` | entries:create | `duplicate_entry` (B) |
| `POST /api/entries/[id]/reverse` | entries:create, entries:validate | `reverse_entry` (CT) |
| `GET /api/entries/[id]` | entries:read | `get_entry` (L) |
| `GET /api/entries/[id]/analytics` | entries:read | `get_entry_analytics` (L) |
| `PUT /api/entries/[id]/analytics` | entries:update | `set_entry_analytics` (B) |
| `PATCH /api/entries/[id]` | entries:update | `update_draft_entry` (CT), `validate_entries` (CT) |
| `DELETE /api/entries/[id]` | entries:delete | `delete_draft_entry` (CT) |
| `POST /api/entries/bulk-delete` | entries:delete | `delete_draft_entry` (CT) ; Un appel par brouillon. |
| `POST /api/entries/bulk-validate` | entries:validate | `validate_entries` (CT) |
| `GET /api/entries/next-number` | entries:read | `validate_entries` (CT) ; L'aperçu (dryRun) donne le numéro de chaque écriture. |
| `GET /api/entries` | entries:read | `list_entries` (L) |
| `POST /api/entries` | entries:create | `create_draft_entry` (B), `validate_entries` (CT) ; Brouillon, puis validation (entries:validate) pour une écriture créée validée. |
| `PATCH /api/expense-category-rules/[id]` | expenses:validate | `manage_expense_settings` (CT) |
| `DELETE /api/expense-category-rules/[id]` | expenses:validate | `manage_expense_settings` (CT) |
| `GET /api/expense-category-rules` | entries:read | `list_expense_category_rules` (L) |
| `POST /api/expense-category-rules` | expenses:validate | `manage_expense_settings` (CT) |
| `PATCH /api/expense-claimants/[id]` | expenses:validate | `manage_expense_settings` (CT) |
| `DELETE /api/expense-claimants/[id]` | expenses:validate | `manage_expense_settings` (CT) |
| `GET /api/expense-claimants/options` | expenses:validate | `manage_expense_settings` (CT) ; Action claimant_options, en lecture. |
| `GET /api/expense-claimants` | entries:read | `list_expense_claimants` (L) |
| `POST /api/expense-claimants` | expenses:validate | `manage_expense_settings` (CT) |
| `POST /api/expense-reports/[id]/post` | entries:create | `manage_expense_report` (CT) |
| `DELETE /api/expense-reports/[id]/post` | entries:delete | `manage_expense_report` (CT) |
| `GET /api/expense-reports/[id]/reimbursement` | expenses:validate, entries:read | `manage_expense_report` (CT) ; Action reimbursement_candidates, en lecture. |
| `POST /api/expense-reports/[id]/reimbursement` | expenses:validate, entries:update | `manage_expense_report` (CT) |
| `GET /api/expense-reports/[id]/analytics` | entries:read | `set_document_analytics` (B) |
| `PUT /api/expense-reports/[id]/analytics` | entries:update | `set_document_analytics` (B) |
| `GET /api/expense-reports/[id]` | entries:read | `get_expense_report` (L) |
| `PATCH /api/expense-reports/[id]` | expenses:submit | `update_draft_expense_report` (B) |
| `DELETE /api/expense-reports/[id]` | expenses:submit | `manage_expense_report` (CT) |
| `POST /api/expense-reports/[id]/workflow` | expenses:submit | `manage_expense_report` (CT) |
| `GET /api/expense-reports/receipts` | expenses:submit, banking:read | Exclu : aides de l'interface |
| `GET /api/expense-reports/meal-rule` | expenses:submit | `get_expense_report` (L), `create_draft_expense_report` (B) ; le partage des repas de l'exploitant est dans `meal` et `mealRule`. |
| `GET /api/expense-reports` | entries:read | `list_expense_reports` (L) |
| `POST /api/expense-reports` | expenses:submit | `create_draft_expense_report` (B) |
| `GET /api/fec` | reports:export | `export_fec` (CT) |
| `GET /api/fixed-assets/[id]/depreciation-status` | entries:read | `list_fixed_assets` (L) |
| `GET /api/fixed-assets/[id]/depreciation/[entryId]/candidates` | entries:read | `list_fixed_assets` (L) |
| `POST /api/fixed-assets/[id]/depreciation/[entryId]/post` | entries:create, entries:validate | `manage_depreciation_record` (CT) |
| `DELETE /api/fixed-assets/[id]/depreciation/[entryId]` | entries:delete | `manage_depreciation_record` (CT) |
| `PATCH /api/fixed-assets/[id]/depreciation/[entryId]` | entries:update | `save_depreciation_record` (B) |
| `POST /api/fixed-assets/[id]/depreciation` | entries:create | `save_depreciation_record` (B) |
| `GET /api/fixed-assets/[id]` | entries:read | `list_fixed_assets` (L) |
| `PATCH /api/fixed-assets/[id]` | ledger:manage | `manage_fixed_asset` (CT) |
| `DELETE /api/fixed-assets/[id]` | ledger:manage | `manage_fixed_asset` (CT) |
| `POST /api/fixed-assets/[id]/disposal` | ledger:manage, entries:create | `record_fixed_asset_disposal` (CT) |
| `DELETE /api/fixed-assets/[id]/disposal` | ledger:manage, entries:delete | `record_fixed_asset_disposal` (CT) |
| `POST /api/fixed-assets/[id]/vat-change` | ledger:manage, entries:create | `manage_fixed_asset` (CT) |
| `GET /api/fixed-assets` | entries:read | `list_fixed_assets` (L) |
| `POST /api/fixed-assets` | ledger:manage | `create_fixed_asset` (CT) |
| `GET /api/fixed-assets/stats` | entries:read | `list_fixed_assets` (L) |
| `GET /api/group/export` | reports:export | `export_report` (L) |
| `GET /api/group/alerts` | reports:read | `get_group_alerts` (L) |
| `GET /api/group/companies` | reports:read | `get_group_companies` (L) |
| `GET /api/group/deadlines` | reports:read | `get_group_deadlines` (L) |
| `GET /api/group/evolution` | reports:read | `get_group_evolution` (L) |
| `GET /api/group/indicators` | reports:read | `get_group_indicators` (L) |
| `GET /api/group/ledger` | reports:read | `get_group_ledger` (L) |
| `GET /api/group/persons` | reports:read | `get_group_shareholders` (L) |
| `GET /api/group/summary` | reports:read | `get_group_view`, `get_group_indicators` (L) |
| `GET /api/group/transactions` | reports:read | `list_group_transactions` (L) |
| `GET /api/group/treasury` | reports:read | `get_group_treasury` (L) |
| `GET /api/group/participations` | reports:read | `get_participations` (L) |
| `GET /api/group/view` | reports:read | `get_group_view` (L) |
| `GET /api/group/structure` | reports:read | `get_group_structure` (L) |
| `GET /api/group/tax` | reports:read | `simulate_tax_integration` (L) |
| `GET /api/group/simple-home` | reports:read | `get_group_view`, `get_group_treasury`, `get_group_deadlines`, `get_group_alerts` (L) ; les mêmes chiffres en mots simples |
| `GET /api/health` | aucun (voir exclusion) | Exclu : disponibilité |
| `POST /api/inbound-email/[provider]` | aucun (voir exclusion) | Exclu : e-mails entrants |
| `POST /api/import/preview-fiscal-years` | entries:read | `import_accounting_file` (CT) ; Aperçu (dryRun) de l'import. |
| `POST /api/import` | entries:create, ledger:manage | `import_accounting_file` (CT) |
| `POST /api/instance/test-email` | administrateur de l’instance | Exclu : administration de l'instance |
| `GET /api/integrations/[id]/credentials` | banking:manage | Exclu : connexion d'une banque |
| `POST /api/integrations/[id]/features` | banking:manage | Exclu : connexion d'une banque |
| `POST /api/integrations/[id]/resources` | banking:manage | Exclu : connexion d'une banque |
| `PUT /api/integrations/[id]` | banking:manage | Exclu : connexion d'une banque |
| `POST /api/integrations/[id]/sync` | banking:reconcile | `sync_bank_data` (CT) |
| `GET /api/integrations` | banking:read | `get_bank_sync_status` (L) |
| `POST /api/integrations` | banking:manage | Exclu : connexion d'une banque |
| `POST /api/integrations/sync` | banking:reconcile | `sync_bank_data` (CT) |
| `POST /api/integrations/verify` | banking:manage | Exclu : connexion d'une banque |
| `PATCH /api/investment-grants/[id]` | entries:update | `update_investment_grant` (B) |
| `DELETE /api/investment-grants/[id]` | entries:delete | `delete_year_end_items` (CT) |
| `GET /api/investment-grants` | reports:read | `get_year_end_inventory` (L) |
| `POST /api/investment-grants` | entries:create | `create_investment_grant` (B) |
| `GET /api/invoices/[id]/analytics` | entries:read | `set_document_analytics` (B) |
| `PUT /api/invoices/[id]/analytics` | entries:update | `set_document_analytics` (B) |
| `GET /api/invoices/[id]/attachment` | entries:read | `get_file` (L) |
| `PATCH /api/invoices/[id]/lines` | entries:update | `update_draft_invoice` (B) |
| `DELETE /api/invoices/[id]/payments/[paymentId]` | entries:update | `manage_invoice` (CT) |
| `GET /api/invoices/[id]/payments/candidates` | entries:read | `manage_invoice` (CT) ; Action payment_candidates, en lecture. |
| `POST /api/invoices/[id]/payments` | entries:update | `manage_invoice` (CT) |
| `POST /api/invoices/[id]/post` | entries:create | `manage_invoice` (CT) |
| `DELETE /api/invoices/[id]/post` | entries:delete | `manage_invoice` (CT) |
| `GET /api/invoices/[id]` | entries:read | `get_invoice` (L) |
| `PATCH /api/invoices/[id]` | entries:update | `update_draft_invoice` (B) |
| `DELETE /api/invoices/[id]` | entries:delete | `manage_invoice` (CT) |
| `POST /api/invoices/[id]/settle` | entries:update | `manage_invoice` (CT) |
| `GET /api/invoices/[id]/e-invoice` | reports:export | `export_report` (L) |
| `GET /api/invoices/[id]/e-invoice/statuses` | entries:read | `get_e_invoice` (L) |
| `POST /api/invoices/[id]/e-invoice/statuses` | entries:update | `record_e_invoice_status` (B) |
| `DELETE /api/invoices/[id]/e-invoice/statuses/[eventId]` | entries:update | `record_e_invoice_status` (B) |
| `GET /api/invoices/[id]/write-off` | entries:read | `write_off_invoice` (CT) |
| `POST /api/invoices/[id]/write-off` | entries:create | `write_off_invoice` (CT) |
| `DELETE /api/invoices/[id]/write-off` | entries:delete | `write_off_invoice` (CT) |
| `POST /api/invoices/[id]/qonto` | entries:create | `manage_invoice` (CT) |
| `POST /api/invoices/import-qonto` | entries:create | `import_qonto_invoices` (CT) |
| `POST /api/invoices/import-stripe` | entries:create | `import_stripe_invoices` (CT) |
| `POST /api/invoices/import-e-invoice` | entries:create | `import_e_invoice` (CT) |
| `GET /api/invoices` | entries:read | `list_invoices` (L) |
| `POST /api/invoices` | entries:create | `create_draft_invoice` (CT) |
| `PATCH /api/journals/[id]` | ledger:manage | `manage_journals` (CT) |
| `DELETE /api/journals/[id]` | ledger:manage | `manage_journals` (CT) |
| `POST /api/journals/defaults` | ledger:manage | `manage_journals` (CT) |
| `POST /api/journals` | ledger:manage | `create_journal` (CT) |
| `GET /api/journals` | entries:read | `list_journals` (L) |
| `GET /api/lettering/accounts` | entries:read | `list_unlettered_lines` (CT) |
| `POST /api/lettering/auto` | entries:update | `auto_letter_account` (CT) |
| `GET /api/lettering` | entries:read | `list_unlettered_lines` (CT) |
| `POST /api/lettering` | entries:update | `letter_entry_lines` (CT) |
| `GET /api/lettering/suggestions` | entries:read | `list_unlettered_lines` (CT) |
| `POST /api/lettering/unletter` | entries:update | `unletter_entry_lines` (CT) |
| `GET /api/management-fees/conventions/[id]/invoices` | reports:read | `list_management_fee_conventions` (L) |
| `POST /api/management-fees/conventions/[id]/invoices` | entries:create | Exclu : factures de frais de gestion |
| `GET /api/management-fees/conventions/[id]/preview` | reports:read | `preview_management_fees` (L) |
| `GET /api/management-fees/conventions/[id]` | reports:read | `list_management_fee_conventions` (L) |
| `PATCH /api/management-fees/conventions/[id]` | entries:update | `manage_management_fee_convention` (CT) |
| `DELETE /api/management-fees/conventions/[id]` | entries:delete | `manage_management_fee_convention` (CT) |
| `GET /api/management-fees/conventions` | reports:read | `list_management_fee_conventions` (L) |
| `POST /api/management-fees/conventions` | entries:create | `manage_management_fee_convention` (CT) |
| `GET /api/management-fees/subsidiaries` | reports:read | `list_management_fee_conventions` (L) |
| `GET /api/mcp` | aucun (voir exclusion) | Exclu : serveur mcp |
| `POST /api/mcp` | aucun (voir exclusion) | Exclu : serveur mcp |
| `DELETE /api/mcp` | aucun (voir exclusion) | Exclu : serveur mcp |
| `PUT /api/provisions/[id]/assessment` | entries:create | `record_provision_assessment` (B) |
| `DELETE /api/provisions/[id]/assessment` | entries:delete | `delete_year_end_items` (CT) |
| `PATCH /api/provisions/[id]` | entries:update | `update_provision` (B) |
| `DELETE /api/provisions/[id]` | entries:delete | `delete_year_end_items` (CT) |
| `POST /api/provisions/doubtful-receivables/reclassify` | entries:create | `reclassify_doubtful_receivable` (B) |
| `GET /api/provisions/doubtful-receivables` | reports:read | `list_doubtful_receivables` (L) |
| `GET /api/provisions` | reports:read | `get_year_end_inventory` (L) |
| `POST /api/provisions` | entries:create | `create_provision` (B) |
| `GET /api/qonto/accounts` | banking:read | Exclu : connexion d'une banque |
| `POST /api/qonto/connect` | banking:manage | Exclu : connexion d'une banque |
| `GET /api/qonto/statements/[id]/proxy` | banking:read | `get_file` (L) |
| `GET /api/qonto/statements/[id]` | banking:read | `get_qonto_statements` (L) |
| `GET /api/qonto/statements` | banking:read | `get_qonto_statements` (L) |
| `POST /api/qonto/statements` | banking:read | `get_qonto_statements` (L) ; Liste des relevés, filtres dans le corps ; rien n'est importé. |
| `GET /api/qonto/status` | banking:read | `get_bank_sync_status` (L) |
| `POST /api/qonto/test-connection` | banking:manage | Exclu : connexion d'une banque |
| `GET /api/qonto/transactions/[id]/attachments` | banking:read | `list_qonto_receipts` (L) |
| `POST /api/qonto/transactions/[id]/attachments/upload` | banking:reconcile | `upload_receipt` (CT) |
| `POST /api/qonto/verify` | banking:manage | Exclu : connexion d'une banque |
| `GET /api/reports/aged-balance/export-excel` | reports:export | `export_report` (L) |
| `GET /api/reports/aged-balance` | reports:read | `get_aged_balance` (L) |
| `GET /api/reports/auxiliary-balance/export-excel` | reports:export | `export_report` (L) |
| `GET /api/reports/auxiliary-balance` | reports:read | `get_auxiliary_balance` (L) |
| `GET /api/reports/capital-composition` | reports:read | `get_capital_composition` (L) |
| `GET /api/reports/depreciation` | reports:read | `list_fixed_assets` (L) |
| `GET /api/reports/fixed-asset-movements/export` | reports:export | `export_report` (L) |
| `GET /api/reports/fixed-asset-movements` | reports:read | `get_fixed_asset_movements` (L) |
| `GET /api/reports/liasse/answers` | reports:read | `get_liasse_fiscale` (L) |
| `PUT /api/reports/liasse/answers` | closing:execute | `update_liasse_answers` (B) |
| `GET /api/reports/liasse/export` | reports:export | `export_report` (L) |
| `GET /api/reports/liasse` | reports:read | `get_liasse_fiscale` (L) |
| `GET /api/reports/financial-indicators/export` | reports:export | `export_report` (L) |
| `GET /api/reports/financial-indicators` | reports:read | `get_sig` (L), `get_financial_ratios` (L) |
| `GET /api/reports/grand-livre` | reports:read | `get_ledger_report` (L) |
| `GET /api/reports/analytic/export-excel` | reports:export | `export_report` (L) |
| `GET /api/reports/analytic` | reports:read | `get_analytic_report` (L) |
| `GET /api/reports/journal/export-excel` | reports:export | `export_report` (L) |
| `GET /api/reports/journal` | reports:read | `get_ledger_report` (L) |
| `GET /api/reports/tiers-flows` | reports:read | `get_tiers_flows` (L) |
| `GET /api/reports/trial-balance` | reports:read | `get_trial_balance` (L) |
| `GET /api/receipts/inbox` | banking:reconcile | Exclu : adresse des justificatifs |
| `POST /api/receipts/inbox` | settings:update | Exclu : adresse des justificatifs |
| `GET /api/receipts/mailbox` | banking:reconcile | Exclu : boîte e-mail des justificatifs |
| `PUT /api/receipts/mailbox` | settings:update | Exclu : boîte e-mail des justificatifs |
| `DELETE /api/receipts/mailbox` | settings:update | Exclu : boîte e-mail des justificatifs |
| `POST /api/receipts/mailbox/folders` | settings:update | Exclu : boîte e-mail des justificatifs |
| `POST /api/receipts/mailbox/oauth` | settings:update | Exclu : boîte e-mail des justificatifs |
| `GET /api/receipts/mailbox/oauth/callback` | settings:update | Exclu : boîte e-mail des justificatifs |
| `POST /api/receipts/mailbox/read` | banking:reconcile | Exclu : boîte e-mail des justificatifs |
| `GET /api/receipts/staged` | expenses:submit | Exclu : aides de l'interface |
| `POST /api/receipts/staged` | expenses:submit | `stage_receipt` (B) |
| `DELETE /api/receipts/staged/[id]` | expenses:submit | `file_receipt` (B) ; Action discard. |
| `POST /api/receipts/staged/[id]/attach` | banking:reconcile | `file_receipt` (B) ; Action attach, à fort impact : approuvée dans Kledg sans le contrôle total. |
| `POST /api/receipts/staged/[id]/expense` | expenses:submit | `file_receipt` (B) ; Action expense, note de frais en brouillon. |
| `POST /api/receipts/staged/[id]/match` | banking:read | `file_receipt` (B) ; Action match, avec `expenses:submit` : elle enregistre les montants lus (refusée sur une société archivée, comme la route). |
| `GET /api/rule-templates` | banking:read | `list_rule_templates` (L) |
| `GET /api/rule-templates/[id]` | banking:read | `list_rule_templates` (L) |
| `POST /api/rule-templates/[id]/accounts` | ledger:manage | `add_rule_from_template` (CT) ; Option createMissingAccounts de l'outil. |
| `GET /api/simple/entries` | entries:read | `list_entries` (L) |
| `POST /api/simple/expenses/[id]/confirm` | banking:reconcile | `accept_expense_suggestion` (B), `validate_entries` (CT) ; Brouillon, puis validation (entries:validate) quand la société ne demande pas la revue du comptable. |
| `POST /api/simple/expenses/[id]/receipt` | banking:reconcile | `upload_receipt` (CT) |
| `POST /api/simple/expenses/confirm-all` | banking:reconcile | `accept_all_expense_suggestions` (B), `validate_entries` (CT) ; Brouillons, puis validation (entries:validate). |
| `GET /api/simple/expenses` | banking:read | `list_expenses_to_review` (L) |
| `POST /api/subscriptions/budget-item` | budgets:manage | `add_subscription_to_budget` (B) |
| `PUT /api/subscriptions/decision` | banking:reconcile | `classify_subscription` (B) |
| `GET /api/subscriptions` | banking:read | `list_detected_subscriptions` (L) |
| `GET /api/tasks/count` | banking:read | Exclu : aides de l'interface |
| `POST /api/tasks/refresh` | banking:reconcile | `sync_bank_data` (CT) |
| `GET /api/tiers/[id]` | entries:read | `list_tiers` (L) |
| `PATCH /api/tiers/[id]` | entries:update | `manage_tiers` (B) |
| `DELETE /api/tiers/[id]` | entries:delete | `delete_tiers` (CT) |
| `POST /api/tiers/attach-auxiliary` | entries:create | `manage_tiers` (B) |
| `GET /api/tiers` | entries:read | `list_tiers` (L) |
| `POST /api/tiers` | entries:create | `manage_tiers` (B) |
| `POST /api/transaction-rules/[id]/duplicate` | ledger:manage | `duplicate_rule` (CT) |
| `PUT /api/transaction-rules/[id]` | ledger:manage | `update_rule` (CT) |
| `DELETE /api/transaction-rules/[id]` | ledger:manage | `delete_rule` (CT) |
| `POST /api/transaction-rules/[id]/simulate` | banking:read | `simulate_rule` (L) |
| `POST /api/transaction-rules/execute` | banking:reconcile | `run_rules` (CT) |
| `GET /api/transaction-rules` | banking:read | `list_rules` (CT) |
| `POST /api/transaction-rules` | ledger:manage | `create_rule` (CT) |
| `POST /api/transaction-rules/simulate` | banking:read | `simulate_rule` (L) |
| `GET /api/transaction-rules/copy` | banking:read | `list_companies` (L), `list_rules` (CT) ; list_rules sur chaque autre société (droit banking:read dans chacune). |
| `POST /api/transaction-rules/copy` | ledger:manage | `copy_rules_from_company` (CT) |
| `POST /api/transactions/[id]/apply-rule` | banking:reconcile | `bulk_reconcile` (CT) |
| `GET /api/transactions/[id]/create-rule` | banking:read | `get_transaction_details` (L) |
| `GET /api/transactions/[id]/reconcile` | banking:read | `get_transaction_details` (L) |
| `POST /api/transactions/[id]/reconcile` | banking:reconcile | `reconcile_transaction` (CT) |
| `DELETE /api/transactions/[id]/reconcile` | banking:reconcile | `unreconcile_transaction` (CT) |
| `GET /api/transactions/[id]/suggest` | banking:read | `get_transaction_details` (L) |
| `POST /api/transactions/bulk-delete` | banking:manage | `delete_bank_transactions` (CT) |
| `POST /api/transactions/bulk-reconcile` | banking:reconcile | `bulk_reconcile` (CT) |
| `POST /api/transactions/bulk-unreconcile` | banking:reconcile | `bulk_reconcile` (CT) |
| `GET /api/transactions` | banking:read | `list_bank_transactions` (L) |
| `PUT /api/updates/channel` | administrateur de l’instance | Exclu : administration de l'instance |
| `POST /api/updates/connection` | administrateur de l’instance | Exclu : administration de l'instance |
| `DELETE /api/updates/connection` | administrateur de l’instance | Exclu : administration de l'instance |
| `GET /api/updates/github` | administrateur de l’instance | Exclu : administration de l'instance |
| `GET /api/updates/history` | administrateur de l’instance | Exclu : administration de l'instance |
| `POST /api/updates/install` | administrateur de l’instance | Exclu : administration de l'instance |
| `POST /api/updates/prepare` | administrateur de l’instance | Exclu : administration de l'instance |
| `GET /api/updates` | administrateur de l’instance | Exclu : administration de l'instance |
| `GET /api/updates/version` | administrateur de l’instance | Exclu : administration de l'instance |
| `PATCH /api/users/[id]` | administrateur de l’instance | Exclu : administration de l'instance |
| `DELETE /api/users/[id]` | administrateur de l’instance | Exclu : administration de l'instance |
| `GET /api/users` | administrateur de l’instance | Exclu : administration de l'instance |
| `POST /api/users` | administrateur de l’instance | Exclu : administration de l'instance |
| `PUT /api/year-end/closing-rates` | entries:create | `record_closing_rate` (B) |
| `POST /api/year-end/entries` | entries:create | `prepare_year_end_entries` (B) |
| `GET /api/year-end` | reports:read | `get_year_end_inventory` (L) |
