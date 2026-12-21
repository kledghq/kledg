# Contrôle fiscal et conservation

Cette page décrit le fonctionnement technique : code, API, règles,
droits et limites d'implémentation. Le guide d'utilisation est sur le site.

Page : États, Contrôle fiscal (`/<société>/controle-fiscal`). Code :
`lib/tax-audit`, `lib/company-checks`. Kledg ne transmet rien à
l'administration : la société remet elle-même les documents demandés.

## Dossier pour l'administration

Le droit de communication (LPF art. L81, L85) et le contrôle d'une
comptabilité informatisée (LPF art. L47 A) demandent les livres, les
factures et le FEC. `exportAuditPack` (`export-audit-pack.service.ts`)
assemble pour un exercice une archive ZIP (`zip.ts`, sans compression,
noms en UTF-8, empreinte CRC-32 de `node:zlib`) :

| Fichier | Contenu |
| --- | --- |
| `<SIREN>FEC<date>.txt` | Le FEC de l'exercice (`lib/fec/export`) |
| `balance.csv`, `grand-livre.csv` | Balance et grand livre des écritures validées, montants au format du FEC |
| `factures.csv` | Factures comptabilisées de l'exercice, références de commande et de livraison, empreinte et état de son scellement |
| `factures-emises/*.pdf` | Factur-X des factures de vente (celles qui ne se produisent pas sont listées dans LISEZMOI) |
| `factures-recues/*` | Fichiers reçus des factures d'achat, tels quels |
| `procedures-comptables.pdf` | Description des procédures et documentation des traitements (LPF art. L13, IV) |
| `LISEZMOI.txt` | Contenu, limites atteintes, empreinte SHA-256 de chaque fichier, rappel de l'amende pour refus de communication (CGI art. 1734 : 10 000 €) |

Plafonds : 5 000 factures, 300 documents joints, 200 Mio ; au-delà, le
LISEZMOI dit ce qui manque.

## Lieu de stockage des factures (LPF art. L102 C)

Les factures se conservent en France, ou sous forme électronique dans un
autre État de l'Union avec un accès en ligne ; ailleurs, seulement dans un
État lié à la France par une convention d'assistance mutuelle. Un stockage
hors de France se déclare avec la déclaration de résultats.
`invoiceStoragePlace` (`storage-place.ts`) lit `KLEDG_DATA_COUNTRY` (code
pays déclaré par l'hébergeur, [configuration](configuration.md)), à défaut
la région de `KLEDG_S3_REGION` quand son pays est certain ; sinon « inconnu ».
Le résultat s'affiche sur la page et dans la description des procédures.

## Intégrité des factures (LPF art. L102 B bis)

À compter du 1er janvier 2027, l'authenticité de l'origine, l'intégrité du
contenu et la lisibilité des factures sont assurées dès leur émission ou
réception. Kledg :

- scelle chaque facture à sa comptabilisation (`lib/invoices/integrity.ts`) :
  empreinte SHA-256 de son contenu légal sous forme canonique
  (`Invoice.contentSha256`, `sealedAt`) ; la décomptabilisation la retire,
  une nouvelle comptabilisation la recalcule ;
- vérifie sur la page les empreintes des factures comptabilisées et celles
  des fichiers reçus (`verifyInvoicesIntegrity`, 2 000 fichiers au plus,
  le reste compté à part) et liste toute facture altérée ;
- scelle sur demande les factures comptabilisées avant ce mécanisme
  (`sealPostedInvoices`, journal d'audit `SEAL_INVOICES`).

Les écritures elles-mêmes restent protégées par la validation, le
verrouillage des périodes et le journal d'audit ([conformité](conformite.md)).

## Calendrier de conservation

Le tableau de la page reprend `retentionSchedule` (livres et pièces : dix
ans, C. com. L123-22 ; documents fiscaux : six ans, LPF L102 B), exercice
par exercice.

## Demande de l'article 117

Quand l'administration constate un excédent de distribution, elle invite la
société à désigner les bénéficiaires dans les trente jours (CGI 117 ; à
défaut, amende de 100 % des sommes, 75 % si elles figurent dans la
déclaration de résultats, CGI 1759). La table `distribution_inquiries`
garde chaque demande reçue (date de réception, référence, période, montant
constaté, date de réponse, note) ; l'échéance `reponse-117` des déclarations
la lit.

`inquiryFigures` (`lib/tax-audit/distribution-inquiry.ts`, pur) calcule
pour une demande :

- l'échéance : `delayExpiry` de `@kledg/law` à partir de la réception, avec
  `excessDistributionBeneficiaries().answerDays` (30 jours calendaires) ;
- le statut : répondu si une date de réponse est saisie, en retard après
  l'échéance, sinon à répondre ;
- les bénéficiaires : solde débiteur de chaque compte 455
  (`currentAccountAccounts`) à la clôture des exercices commencés au plus
  tard le jour de réception (quatre au plus, LPF L169), arrêté au jour de
  réception pour l'exercice en cours, brouillons compris. Chaque compte va
  à l'associé du registre dont son libellé porte le nom, sinon à l'associé
  unique, sinon « à attribuer ». Le montant d'un compte est son plus fort
  solde débiteur (un solde reporté d'une clôture à l'autre ne s'additionne
  pas) ;
- l'excédent constaté non expliqué par les comptes, « à attribuer » ;
- l'amende en jeu : `undisclosedBeneficiaryFine` sur le plus grand du
  montant constaté et du total des sommes.

Le projet de réponse (`export-article-117-answer.service.tsx`, gabarit
`lib/pdf/templates/article-117-answer-pdf.tsx`) est une lettre de la
société au service des impôts : objet, référence, bénéficiaires avec
adresse et montant, signature du président (registre des décisions), et la
mention que Kledg n'envoie rien.

## Points de vigilance

`companyChecks` (`lib/company-checks/rules.ts`, pur) rend les alertes
permanentes de la société, affichées sur le tableau de bord
([tableau de bord](tableau-de-bord.md)) :

| Alerte | Règle | Donnée |
| --- | --- | --- |
| Aucun compte bancaire | Une société commerciale tient un compte bancaire (C. com. L123-24) | Aucune connexion bancaire et aucun compte 512 mouvementé |
| Compte courant d'associé débiteur | Avance à un associé présumée distribuée (CGI 111, a), réponse sous 30 jours (CGI 117), à défaut pénalité de 100 % (CGI 1759) ; prêt au président personne physique interdit (C. com. L227-12, L225-43) | Solde débiteur des comptes 455 sur l'exercice en cours (`currentAccountAccounts` de `@kledg/law`), brouillons compris |

## API et MCP

| Route | Droit | Effet |
| --- | --- | --- |
| `GET /api/tax-audit?companyId=` | `reports:read` | Lieu de stockage, intégrité, conservation, exercices |
| `GET /api/tax-audit/pack?companyId=&fiscalYearId=` | `reports:export` (limite `export`) | L'archive ZIP de l'exercice |
| `POST /api/tax-audit/seal-invoices { companyId }` | `entries:create` | Scelle les factures comptabilisées sans empreinte |
| `GET /api/company-checks?companyId=` | `reports:read` | Les points de vigilance |
| `GET /api/tax-audit/distribution-inquiries?companyId=` | `reports:read` | Demandes de l'article 117, bénéficiaires, échéance, amende |
| `POST /api/tax-audit/distribution-inquiries { companyId, receivedOn, ... }` | `entries:create` | Enregistre une demande reçue |
| `PATCH /api/tax-audit/distribution-inquiries/[id]?companyId=` | `entries:create` | Modifie une demande, note la date de réponse |
| `DELETE /api/tax-audit/distribution-inquiries/[id]?companyId=` | `entries:create` | Supprime une demande |
| `GET /api/tax-audit/distribution-inquiries/[id]/answer?companyId=` | `reports:export` (limite `export`) | Le projet de réponse (PDF) |

Outils MCP : `get_tax_audit`, `get_company_checks`,
`get_distribution_inquiries`, `record_distribution_inquiry` (kledg:write)
et `export_report` (`article_117_answer`) ([mcp.md](mcp.md)).

## Règles à reprendre dans `@kledg/law`

`lib/tax-audit/law-missing.ts` garde ce que `@kledg/law` ne fournit pas
encore : la présomption de distribution d'un compte courant d'associé
débiteur (CGI 111 a). Viennent de `@kledg/law` : lieu de stockage (LPF
L102 C, `storage-place.ts`), intégrité à partir de 2027 (L102 B bis), FEC
lors d'une vérification ou d'un examen de comptabilité (L47 A, L47 AA),
amende FEC (CGI 1729 D), documentation des traitements (L13, IV), amende de
CGI 1734 (`audit-rules.ts`), délai de l'article 117 et amende de CGI 1759
(`distribution-inquiry.ts`), compte bancaire (C. com. L123-24) et prêt au
président (C. com. L227-12, `lib/company-checks/rules.ts`). Le premier jour
de L102 B bis reste local (`INVOICE_INTEGRITY_FROM`).

## Tests

- `lib/tax-audit/__tests__/tax-audit.db.test.ts` (PostgreSQL) : références
  dans le CII et l'UBL, scellement, altération, décomptabilisation,
  scellement des anciennes factures, archive décompressée et vérifiée,
  page, points de vigilance, routes par rôle.
- `lib/tax-audit/__tests__/distribution-inquiries.db.test.ts` (PostgreSQL) :
  demande de l'article 117, compte courant sur deux exercices, associé du
  registre, routes par rôle, projet de réponse en PDF.
- `storage-place.test.ts`, `zip.test.ts`, `lib/company-checks/__tests__/rules.test.ts`,
  `lib/invoices/__tests__/integrity.test.ts`,
  `lib/mcp/__tests__/tax-audit-tools.test.ts`,
  `lib/mcp/__tests__/distribution-inquiry-tools.test.ts`,
  `lib/tax-audit/__tests__/distribution-inquiry.test.ts` (bénéficiaires,
  échéance, amende),
  `components/features/tax-audit/__tests__`,
  `components/features/company-checks/__tests__`.
