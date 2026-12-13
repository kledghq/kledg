# Approbation des comptes et dépôt au greffe

Le guide d'utilisation (à quoi sert l'approbation, étapes, règles expliquées) est sur le site : [Approuver les comptes et les déposer au greffe](https://www.kledg.com/fr/docs/cloture/approuver-les-comptes). Cette page décrit le fonctionnement technique : code, API, règles de calcul, droits et limites d'implémentation.

Après la clôture, les associés approuvent les comptes de l'exercice et décident de l'affectation du résultat, puis la société dépose les comptes au greffe. Kledg prépare les documents de cette étape selon la forme juridique de la société, à partir des écritures, des informations de la société et de ses associés, et de ce que l'utilisateur renseigne. Code : `lib/approval` ; page Saisie, Approbation des comptes (`/approval`) ; routes `GET` et `PUT /api/companies/[id]/fiscal-years/[fiscalYearId]/approval`, `GET .../approval/documents/[document]?format=pdf|md` ; outils MCP `get_year_end_formalities` et, avec l'accès brouillons (droit `closing:execute`), `update_year_end_formalities`, qui renseigne les données (dates, catégorie de taille, mode de décision, votes, affectation proposée) sans jamais générer de document (voir [mcp.md](mcp.md)).

Kledg n'invente rien : une donnée que la loi exige et que Kledg ne connaît pas (ville du greffe, date et lieu de l'assemblée, présence et votes, dividendes des trois exercices précédents...) est demandée dans le formulaire, et chaque document liste ce qui lui manque. Un document ne se génère que lorsque rien ne lui manque.

Textes vérifiés le 4 octobre 2026 sur la version consolidée du Code de commerce et du Code civil (données Légifrance du 1er octobre 2026).

## Selon la forme juridique

| Forme | Qui décide | Dirigeant | Délai d'approbation | Majorité | Registre | Dépôt au greffe |
|---|---|---|---|---|---|---|
| SARL, SELARL | Assemblée générale ordinaire des associés, ou consultation écrite si les statuts la prévoient (C. com. art. L223-26, L223-27) | gérant | six mois après la clôture, prolongation par ordonnance du président du tribunal de commerce (L223-26) | plus de la moitié des parts sociales ; sur deuxième consultation, majorité des votes émis, sauf clause des statuts (L223-29) | procès-verbaux, registre coté et paraphé (R223-24, R221-3) | oui (L232-22) |
| EURL | L'associé unique, seul (L223-31) | gérant | six mois (L223-31) | décision de l'associé unique | registre des décisions (L223-31, R223-26) | oui (L232-22) |
| SAS, SELAS | La collectivité des associés, dans les formes des statuts (L227-9) | président | aucun délai légal pour une SAS pluripersonnelle : L227-1 exclut L225-100 des règles de la SA applicables ; celui des statuts, six mois le plus souvent | celle des statuts (L227-9) | registre prévu par les statuts | oui (L232-23) |
| SASU | L'associé unique (L227-9) | président, jamais un gérant | six mois (L227-9) | décision de l'associé unique | registre des décisions (L227-9) | oui (L232-23) |
| SA (conseil d'administration) | Assemblée générale ordinaire des actionnaires (L225-100) | président du conseil d'administration | six mois, prolongation par décision de justice (L225-100) | quorum du cinquième des actions ayant le droit de vote sur première convocation, aucun sur deuxième ; majorité des voix exprimées, sans les abstentions (L225-98) | registre spécial (R225-106) | oui (L232-23) |
| SCI | Les associés, dans les conditions des statuts, à l'unanimité à défaut (C. civ. art. 1852, 1853) | gérant | au moins une fois par an (C. civ. art. 1856) | celle des statuts, unanimité à défaut (C. civ. art. 1852) | registre des procès-verbaux | non : une société civile ne dépose pas ses comptes |

- Une SARL ou une SAS dont un seul associé est enregistré suit les règles de l'associé unique (EURL, SASU), quelle que soit la forme choisie : la page le signale.
- Dans une SARL, les associés qui participent à distance ne sont pas comptés pour l'approbation des comptes (L223-27) : la page le rappelle quand un associé est noté « à distance ».
- Dépôt valant approbation : dans une EURL dont l'associé unique est le seul gérant, et dans une SASU dont l'associé unique, personne physique, est le président, le dépôt au greffe de l'inventaire et des comptes annuels signés dans les six mois vaut approbation, sans inscrire le récépissé au registre (L223-31, L227-9). La décision d'affectation du résultat reste à déposer (L232-22, L232-23) : Kledg prépare la décision de l'associé unique dans tous les cas.
- SNC, SCS, SCA et entrepreneur individuel ne sont pas pris en charge : la page le dit au lieu de deviner.

## Les documents

| Document | Quand | Contenu |
|---|---|---|
| Convocation, ou lettre de consultation écrite | Assemblée ou consultation écrite, jamais pour un associé unique | Date, heure, lieu, ordre du jour, pièces jointes (comptes annuels, rapport de gestion s'il est établi, rapport du commissaire aux comptes, texte des projets de résolutions), les projets de résolutions. SARL : lettre recommandée quinze jours avant au moins, inventaire tenu au siège pendant ces quinze jours (R223-18, R223-20) ; SA : quinze jours sur première convocation (R225-69) ; SCI : quinze jours, lettre recommandée (décret n° 78-704, art. 40 et 41) ; SAS : selon les statuts. La page indique la date limite d'envoi et signale une convocation tardive. Consultation écrite d'une SARL : les associés disposent de quinze jours au moins à compter de la réception des projets de résolution (R223-22) ; la page avertit quand la lettre, envoyée le dernier jour, arriverait trop tard. |
| Rapport de gestion | Obligatoire sauf dispense, ou à la demande | Activité et situation, résultats (chiffre d'affaires et résultat lus dans les écritures), événements importants depuis la clôture, recherche et développement, évolution prévisible (L232-1 II). Quand la loi impose le rapport, aussi : situation d'endettement (1°), succursales existantes (3°), principaux risques et incertitudes (5°), mécénat pour un rapport établi depuis le 1er janvier 2027 (5° bis, loi n° 2026-403, art. 6 : dons ouvrant droit à la réduction d'impôt de l'article 238 bis du CGI, bénéficiaires, actions soutenues, effets attendus, contreparties), ressources incorporelles essentielles d'une grande entreprise (7°) et prises de participation ou de contrôle de l'exercice dans une société ayant son siège en France (L233-6) ; « Aucun » ou « Aucune » quand il n'y en a pas. Kledg rappelle les dons (6238, 6713) et les débits des comptes 261 et 266 de l'exercice, et avertit quand le rapport les dit inexistants. Les indicateurs clés (4°) et la politique de couverture (6°) ne sont demandés que dans la mesure où ils sont nécessaires ou pertinents : à ajouter au texte de l'activité. Proposition d'affectation, dividendes des trois exercices précédents (CGI art. 243 bis), dépenses non déductibles (CGI art. 223 quater). Pour une SCI : rapport écrit de la gérance (C. civ. art. 1856). |
| Procès-verbal, ou décision de l'associé unique | Toujours | Date, lieu, associés présents ou représentés avec leurs titres, règle de quorum et de majorité, ordre du jour, documents présentés, texte de chaque résolution et résultat du vote (R223-24 pour la SARL, dont le procès-verbal d'une consultation écrite porte en annexe la réponse de chaque associé, al. 2 ; R225-106 pour la SA) ; dans une SA, composition du bureau : président de séance, deux scrutateurs (les deux actionnaires présents disposant du plus grand nombre de voix qui acceptent, R225-101 ; Kledg les propose dans l'ordre des voix, l'utilisateur les saisit) et secrétaire désigné par le bureau, tous signataires du procès-verbal (R225-106) ; pour un associé unique, décision consignée au registre. |
| Feuille de présence | Assemblée (obligatoire dans une SA, R225-95 ; utile ailleurs pour établir le quorum et la majorité) | Associés, titres, présence ou représentation, colonne de signature, certifiée exacte par le bureau, qui la signe (président de séance, scrutateurs et secrétaire dans une SA). |
| Déclaration de confidentialité, ou de publication simplifiée | Option choisie au dépôt | Catégorie de la société, exclusions, demande de non-publication (L232-25, R123-111-1). Le guichet unique propose le modèle fixé par arrêté : ce document en reprend les éléments. |
| Annexe des comptes annuels, ou informations à la suite du bilan | Toujours ; facultative pour une micro-entreprise (L123-16-1) | Notes selon la catégorie de taille, établies par `lib/annexe` avec leurs propres informations manquantes ([annexe](annexe-et-2054.md)). |
| Liste du dépôt au greffe | Sociétés commerciales | Pièces, délai, canal, sanction. |

Chaque document se télécharge en PDF ou en Markdown ; les deux formats viennent du même contenu (`lib/approval/documents`).

### Les résolutions

1. **Approbation des comptes** tels qu'arrêtés par la gérance, le président ou le conseil d'administration (L232-1), avec le résultat de l'exercice. Pour une société à l'impôt sur les sociétés, l'approbation des dépenses non déductibles de l'article 39, 4 du CGI, ou le constat qu'il n'y en a pas (CGI art. 223 quater), quand le montant est renseigné.
2. **Conventions réglementées** : SARL (L223-19), SAS (L227-10), SA (L225-38 à L225-40). Dans une SARL et une SA, les associés ou actionnaires intéressés ne votent pas. Pour un associé unique, seulement quand des conventions ont été conclues : elles sont mentionnées au registre des décisions.
3. **Affectation du résultat** : celle que Kledg comptabilise ensuite (`lib/accounting/result-allocation`) : réserve légale d'un vingtième du bénéfice diminué des pertes antérieures, jusqu'au dixième du capital (L232-10, SARL et sociétés par actions), réserves statutaires (1063) déduites du bénéfice distribuable, dividendes dans la limite du bénéfice distribuable (L232-11 al. 1), distribution prélevée sur les autres réserves (1068) une fois le bénéfice distribuable distribué, la résolution nommant le poste prélevé (L232-11 al. 2), autres réserves, apurement du report à nouveau débiteur, report à nouveau. Une perte va au report à nouveau. Le dixième du capital s'arrondit au centime supérieur, comme le vingtième. Aucune distribution ne peut faire passer les capitaux propres sous le capital augmenté des réserves non distribuables (1061, 1062, 1063, 105 et les dotations de cette affectation ; L232-11 al. 3) : Kledg la refuse et indique le maximum. Pour un exercice déficitaire, une distribution prélevée sur les autres réserves reste possible quand il ne reste aucun bénéfice distribuable. Les acomptes sur dividendes déjà versés (débit du 1209) ne diminuent pas le résultat à affecter : ils font partie du dividende voté, qui doit les couvrir, et l'écriture d'affectation solde le 1209 et ne crédite le 457 que du reste (PCG art. 941-12 ; `planAllocation`, `allocationBalances`). Mise en paiement des dividendes dans les neuf mois de la clôture (L232-13). Rappel des dividendes des trois exercices précédents (CGI art. 243 bis) pour une société à l'impôt sur les sociétés.
4. **Pouvoirs pour les formalités**.

Pas de résolution de **quitus** : aucune décision des associés ne peut éteindre une action en responsabilité contre les dirigeants (L223-22 pour la SARL, L225-253 pour la SA), elle n'aurait donc pas l'effet que son nom suggère.

### Votes

Une voix par part ou par action (les droits de vote double ne sont pas modélisés : les voix exprimées se saisissent). Pour chaque résolution, l'utilisateur coche « à l'unanimité des présents et représentés » ou saisit les voix pour, contre et les abstentions ; Kledg applique la règle de la forme (tableau ci-dessus) et écrit « adoptée » ou « rejetée » avec le détail. Une SAS demande la règle de ses statuts (majorité, voix comptées, quorum, article) ; une SCI applique l'unanimité quand les statuts ne disent rien. Si l'approbation est rejetée, la délibération de refus se dépose au greffe dans le même délai (L232-22 II, L232-23 II).

## Taille de la société

La catégorie décide de la dispense de rapport de gestion et des options de confidentialité. Seuils du décret n° 2024-152 (C. com. art. D123-200 et D230-1), pour les exercices ouverts depuis le 1er janvier 2024 :

| Catégorie | Total du bilan | Chiffre d'affaires net | Effectif moyen |
|---|---|---|---|
| Micro-entreprise | 450 000 € | 900 000 € | 10 |
| Petite entreprise | 7 500 000 € | 15 000 000 € | 50 |
| Moyenne entreprise | 25 000 000 € | 50 000 000 € | 250 |

Un exercice ouvert avant le 1er janvier 2024 se lit avec les seuils du décret n° 2020-101 (350 000 €, 700 000 € et 10 ; 6 000 000 €, 12 000 000 € et 50 ; 20 000 000 €, 40 000 000 € et 250) : c'est la date d'ouverture de l'exercice dont on établit les comptes qui choisit les seuils, et les deux exercices comparés se lisent avec les mêmes. Les seuils s'apprécient « sur une base annuelle » (L123-16, L123-16-1) : le chiffre d'affaires d'un exercice qui ne dure pas douze mois est ramené à douze mois (durée en mois entiers) ; le total du bilan et l'effectif moyen ne sont pas proratisés. Seuils et catégories sont comparés dans les tests à la règle Catala `companySize` de `@kledg/law`.

Une société relève d'une catégorie quand elle ne dépasse pas deux des trois seuils ; un changement de catégorie ne compte que sur deux exercices consécutifs (L123-16, L123-16-1, D230-1). Kledg lit le total du bilan et le chiffre d'affaires (comptes 70) de l'exercice et du précédent dans les écritures validées, demande l'effectif, propose une catégorie et laisse l'utilisateur la confirmer : la même catégorie sur les deux exercices est retenue ; quand ils diffèrent, la société garde la catégorie de l'exercice précédent, puisque le franchissement des seuils dans un sens ou dans l'autre n'a d'incidence qu'au second exercice consécutif (une petite entreprise qui dépasse les seuils pour la première fois reste petite, et reste dispensée de rapport de gestion).

- **Rapport de gestion** : les sociétés commerciales micro et petites en sont dispensées (L232-1 IV), sauf les entités de l'article L123-16-2 (établissements de crédit, assurances, sociétés cotées, organismes faisant appel à la générosité publique) et les sociétés dont l'activité consiste à gérer des titres de participations ou des valeurs mobilières (case « holding » des informations de la société). Une SCI établit toujours un rapport écrit (C. civ. art. 1856). Une SA établit aussi le rapport sur le gouvernement d'entreprise (L225-37), que Kledg ne génère pas.
- **Confidentialité au dépôt** (L232-25) : une micro-entreprise peut demander que ses comptes annuels ne soient pas rendus publics (pas pour une entité de L123-16-2 ni une société de gestion de titres) ; une petite entreprise, que son compte de résultat ne le soit pas ; une moyenne entreprise, que son bilan et son annexe soient publiés sous une forme simplifiée (pas pour une entité de L123-16-2 ni une société d'un groupe au sens de L233-16). Les comptes restent communiqués aux autorités judiciaires et administratives et à la Banque de France.

## Dépôt au greffe et échéances

Une société commerciale dépose, dans le mois qui suit l'approbation, ou dans les deux mois en cas de dépôt par voie électronique (L232-22 pour la SARL et l'EURL, L232-23 pour la SA, la SAS et la SASU) :

- les comptes annuels (bilan, compte de résultat, annexe ; une micro-entreprise peut ne pas établir d'annexe, L123-16-1) ;
- la proposition d'affectation du résultat et la résolution ou la décision votée ;
- le rapport du commissaire aux comptes s'il y en a un ;
- la déclaration de confidentialité si l'option est choisie ;
- en cas de refus d'approbation, une copie de la délibération.

Le rapport de gestion n'est pas déposé (sauf par les sociétés cotées et les sociétés soumises à la publication d'informations en matière de durabilité, L232-6-3 et L233-28-4, L232-23 I dans sa version du 3 mai 2025) : il est tenu à la disposition de qui le demande. Le dépôt se fait sur le guichet unique des formalités des entreprises (formalites.entreprises.gouv.fr) ; des frais de greffe s'appliquent. Un défaut de dépôt est une contravention de la cinquième classe (R247-3) et peut donner lieu à une injonction sous astreinte (L123-5-1).

Les échéances d'approbation et de dépôt restent calculées par le calendrier des échéances (`lib/deadlines`, page Échéances), sans doublon : la page d'approbation appelle les mêmes fonctions (`approvalDeadlineOf`, `filingDeadlineOf`). Quand la date d'approbation est enregistrée, le calendrier compte le dépôt depuis cette date au lieu de la date limite d'approbation, et note les dates d'approbation et de dépôt enregistrées. Le choix « dépôt en ligne » de la page d'approbation prend le pas, pour l'exercice, sur le réglage de la carte Échéances.

## Capitaux propres inférieurs à la moitié du capital

Quand les comptes font apparaître des capitaux propres inférieurs à la moitié du capital social, les associés décident, dans les quatre mois qui suivent l'approbation de ces comptes, s'il y a lieu à dissolution anticipée de la société, et la décision est publiée. Sans dissolution, les capitaux propres sont reconstitués à hauteur de la moitié du capital, ou le capital réduit, au plus tard à la clôture du deuxième exercice qui suit celui au cours duquel les pertes ont été constatées (C. com. art. L223-42 pour la SARL et l'EURL, L225-248 pour la SA, applicable à la SAS et à la SASU par L227-1). Une société civile n'est pas concernée.

La page d'approbation le signale (`equityAlert`, `lib/approval/equity.ts`) :

- capitaux propres du bilan (PCG art. 934-1, classes 10 à 14 : capital, réserves, report à nouveau, résultat de l'exercice, subventions d'investissement, provisions réglementées), comparés à la moitié du capital social de la fiche société, sinon du solde du 101 ;
- date limite de la décision, quatre mois après la date d'approbation enregistrée, comptés de quantième à quantième (approbation le 30 juin : 30 octobre) ;
- date limite de reconstitution : la clôture du deuxième exercice qui suit celui où tombe l'approbation, lue dans les exercices de la société quand Kledg les tient (un exercice raccourci ou allongé déplace la date) ; les exercices pas encore créés sont supposés durer douze mois, et le message le dit ;
- depuis le 11 mars 2023 (loi n° 2023-171, alinéa 4 des deux articles) : si les capitaux propres ne sont toujours pas reconstitués à cette échéance et que le capital dépasse un seuil, la société ramène son capital à ce seuil au plus tard à la clôture du deuxième exercice suivant. Le seuil est 1 % du total du bilan de la dernière clôture (R223-37), ou pour une SA son capital minimal de 37 000 € s'il est plus élevé (R225-166-1). Kledg donne le seuil calculé sur le bilan de l'exercice et la date ; la version de l'article est celle du jour de l'approbation (pas d'obligation de réduction pour une approbation antérieure au 11 mars 2023) ;
- les articles ne s'appliquent pas à une société en sauvegarde ou en redressement judiciaire, ou qui bénéficie d'un plan : la case « Société en sauvegarde ou en redressement judiciaire » de la page retire l'alerte, la résolution et les échéances.

Le test, les quatre mois, la version et le seuil sont la règle Catala `equityBelowHalfCapital` de `@kledg/law`.

Le calendrier des échéances ajoute ces dates (décision, reconstitution, réduction du capital) dès que la date d'approbation est enregistrée ([échéances](echeances.md)) : le chargement des échéances refait le même calcul (`equityFromBalances`, `equityBelowHalfCapital`) pour les exercices approuvés récents. La décision sur la dissolution anticipée est extraordinaire : quand l'alerte apparaît, Kledg ajoute la résolution « Décision sur la dissolution anticipée de la société » (`continuation`), l'assemblée devient mixte, et la publication de la décision (greffe et journal d'annonces légales) s'ajoute à la liste du dépôt. Son résultat suit les règles de modification des statuts (`extraordinaryOutcome`, `lib/approval/votes.ts`) : SARL, quorum du quart des parts sur première convocation et du cinquième sur deuxième, majorité des deux tiers des parts des associés présents ou représentés (L223-30 al. 3) ; une SARL constituée avant la publication de la loi n° 2005-882 du 2 août 2005 qui n'a pas opté à l'unanimité pour cette règle (al. 4) décide aux trois quarts de toutes les parts sociales, sans quorum (al. 2) : case « SARL constituée avant le 3 août 2005 » (`sarlBefore2005`, figée avec le procès-verbal) ; SA, même quorum et deux tiers des voix exprimées (L225-96) ; SAS, règles des statuts que Kledg ne modélise pas, donc adoptée seulement à l'unanimité, sinon le résultat reste à saisir ; associé unique, seul. Une société civile n'est pas concernée.

## Données et droits

- Lecture (`reports:read`) : tous les membres. Enregistrement (`closing:execute`) : administrateur de la société et comptable. Téléchargement des documents (`reports:export`), limité comme les autres exports.
- Une ligne par exercice dans `accounts_approvals` (migration `20261028090000_accounts_approvals`) : les données saisies en JSON, validées par `ApprovalDetailsSchema` (`lib/approval/schemas.ts`) à chaque écriture, et les dates d'approbation et de dépôt en colonnes pour le calendrier. La clé étrangère composée garde l'exercice dans la société de la ligne ; la base refuse une date de dépôt antérieure à l'approbation. Sécurité au niveau des lignes : table de société, politiques `kledg_rls_*` sur `companyId` ([rls.md](rls.md)).
- Les associés et leurs titres viennent de la composition du capital, les dirigeants se choisissent parmi les personnes et les associés de la société ou se saisissent. Seuls les noms sont utilisés : dates de naissance et adresses des personnes restent sur leur fiche. L'enregistrement est journalisé (`SAVE_ACCOUNTS_APPROVAL`).
- Le résultat est celui des écritures validées de l'exercice, sans l'écriture de clôture ; les réserves, le capital et le report à nouveau sont ceux d'avant l'affectation de l'exercice. La page signale un exercice non clôturé, des brouillons, et un résultat de l'exercice précédent pas encore affecté.

## Ce que Kledg ne fait pas

- Le tableau des délais de paiement du rapport de gestion d'une société dont les comptes sont certifiés (L441-14, D441-6), le rapport sur le gouvernement d'entreprise d'une SA, les comptes consolidés.
- Les SA à directoire, les SNC, SCS et SCA, les assemblées extraordinaires.
- La signature électronique et le dépôt lui-même sur le guichet unique.
- La mention de l'éligibilité des dividendes antérieurs à l'abattement de 40 % (CGI art. 243 bis) : à compléter dans le texte Markdown si nécessaire.
