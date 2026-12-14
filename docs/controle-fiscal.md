# Contrôle fiscal et conservation

Cette page décrit le fonctionnement technique : code, API, règles,
droits et limites d'implémentation. Le guide d'utilisation est sur le site.

Page : États, Contrôle fiscal (`/<société>/controle-fiscal`). Code :
`lib/tax-audit`, `lib/company-checks`. Kledg ne transmet rien à
l'administration : la société remet elle-même les documents demandés.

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
| `LISEZMOI.txt` | Contenu, limites atteintes, empreinte SHA-256 de chaque fichier, rappel de l'amende pour refus de communication (CGI art. 1734 : 10 000 €) |

Plafonds : 5 000 factures, 300 documents joints, 200 Mio ; au-delà, le
LISEZMOI dit ce qui manque.

## Lieu de stockage des factures (LPF art. L102 C)

Les factures se conservent en France, ou sous forme électronique dans un
autre État de l'Union avec un accès en ligne ; ailleurs, seulement dans un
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

## Points de vigilance

`companyChecks` (`lib/company-checks/rules.ts`, pur) rend les alertes
permanentes de la société, affichées sur le tableau de bord
([tableau de bord](tableau-de-bord.md)) :

| Alerte | Règle | Donnée |
| --- | --- | --- |
| Aucun compte bancaire | Une société commerciale tient un compte bancaire (C. com. L123-24) | Aucune connexion bancaire et aucun compte 512 mouvementé |
| Compte courant d'associé débiteur | Avance à un associé présumée distribuée (CGI 111, a), réponse sous 30 jours (CGI 117), à défaut pénalité de 100 % (CGI 1759) ; prêt au président personne physique interdit (C. com. L227-12, L225-43) | Solde débiteur des comptes 455 sur l'exercice en cours (`currentAccountAccounts` de `@kledg/law`), brouillons compris |

## API et MCP

| Route | Droit | Effet |
| --- | --- | --- |
| `GET /api/tax-audit?companyId=` | `reports:read` | Lieu de stockage, intégrité, conservation, exercices |
| `GET /api/tax-audit/pack?companyId=&fiscalYearId=` | `reports:export` (limite `export`) | L'archive ZIP de l'exercice |
| `POST /api/tax-audit/seal-invoices { companyId }` | `entries:create` | Scelle les factures comptabilisées sans empreinte |
| `GET /api/company-checks?companyId=` | `reports:read` | Les points de vigilance |

Outils MCP : `get_tax_audit`, `get_company_checks` ([mcp.md](mcp.md)).

## Règles à reprendre dans `@kledg/law`

`lib/tax-audit/law-missing.ts` garde ce que `@kledg/law` ne fournit pas
encore : lieu de stockage (LPF L102 C), intégrité à partir de 2027 (L102 B
bis), documentation des traitements (L13, IV), amende de CGI 1734,
présomption de distribution (CGI 111 a, 117, 1759), compte bancaire
(C. com. L123-24).

## Tests

- `lib/tax-audit/__tests__/tax-audit.db.test.ts` (PostgreSQL) : références
  dans le CII et l'UBL, scellement, altération, décomptabilisation,
  scellement des anciennes factures, archive décompressée et vérifiée,
  page, points de vigilance, routes par rôle.
- `storage-place.test.ts`, `zip.test.ts`, `lib/company-checks/__tests__/rules.test.ts`,
  `lib/invoices/__tests__/integrity.test.ts`,
  `lib/mcp/__tests__/tax-audit-tools.test.ts`,
  `components/features/tax-audit/__tests__`,
  `components/features/company-checks/__tests__`.
