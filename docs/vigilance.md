# Vigilance fournisseurs

Cette page décrit le fonctionnement technique : code, API, règles de calcul,
droits et limites d'implémentation. Le guide d'utilisation est sur le site.

Pour tout contrat de travaux ou de services d'au moins 5 000 € hors taxes,
la société se fait remettre par son cocontractant, à la conclusion puis tous
les six mois jusqu'à la fin du contrat, l'attestation de vigilance de
l'URSSAF et, s'il doit être immatriculé, une preuve d'immatriculation (C.
trav., art. L8222-1, R8222-1, D8222-5 ; CSS, art. L243-15). À défaut, elle est
solidairement tenue de ce que doit celui qui travaille dissimulé (L8222-2).
Kledg repère les fournisseurs qui atteignent le seuil dans les écritures,
conserve leurs documents comme justificatifs et rappelle chaque
renouvellement. **Kledg ne demande rien au fournisseur et ne vérifie pas
l'attestation auprès de l'URSSAF.**

Page : Tiers, Vigilance fournisseurs (`/<société>/vigilance`). Code :
`lib/vigilance`. Échéance `vigilance` du calendrier ([échéances](echeances.md)).

## Données

| Table | Contenu |
| --- | --- |
| `supplier_vigilances` | Par fournisseur (tiers) : non concerné, immatriculation non obligatoire, note |
| `vigilance_documents` | Document remis : nature (URSSAF, immatriculation), date, fichier (`receipt_files`), nom du fichier |

RLS par société. Le fichier est stocké comme un justificatif (même contrôle
de type et de taille, même stockage) ; il est supprimé avec le dernier
document qui l'utilise.

## Règles

| Règle | Kledg | Source |
| --- | --- | --- |
| Seuil | 5 000 € HT au moins (`vigilanceThreshold` de `@kledg/law`) | C. trav., art. L8222-1, R8222-1 |
| Montant | Facturé hors TVA (lignes de classe 6 et 2 des écritures sur le compte 401 du fournisseur) sur les douze derniers mois | |
| Documents | Attestation URSSAF ; preuve d'immatriculation sauf si le fournisseur n'a pas à être immatriculé (`vigilanceDocuments`) | C. trav., art. D8222-5 |
| Renouvellement | Remise suivante six mois après la précédente (`vigilanceNextHandover`) ; Kledg ne connaît que la date du document et la prend pour date de remise, jamais plus tard que la vraie ; « à renouveler » trente jours avant | C. trav., art. D8222-5 |
| Attestation URSSAF | De moins de six mois (`vigilanceCertificateCurrent`) : expirée dès qu'elle a six mois, même si la remise suivante n'est pas encore due | C. trav., art. D8222-5, 1° |
| Fin du contrat | Aucune facture depuis six mois : plus rien n'est demandé | |
| Échéance | Document manquant : dès la première facture des douze mois ; sinon fin de validité du premier document | |

## LAW-MISSING

Le seuil, les documents et les six mois viennent de `@kledg/law` (0.22.0,
appelés dans `lib/vigilance/rules.ts`). Reste dans
`lib/vigilance/law-missing.ts`, sans texte :

- contrat approché par douze mois de factures, fin par six mois sans
  facture (`VIGILANCE_WINDOW`, lecture de Kledg).

## API

| Route | Droit | Effet |
| --- | --- | --- |
| `GET /api/companies/[id]/vigilance` | `reports:read` | Fournisseurs, documents, états, échéances |
| `PUT /api/companies/[id]/vigilance/suppliers/[tiersId]` | `entries:create` | Non concerné, immatriculation non obligatoire, note |
| `POST /api/companies/[id]/vigilance/documents` | `entries:create` | Joindre un document (multipart : `file`, `tiersId`, `kind`, `issuedOn`) |
| `DELETE /api/companies/[id]/vigilance/documents/[documentId]` | `entries:create` | Supprimer un document et son fichier |
| `GET /api/companies/[id]/vigilance/documents/[documentId]/file` | `reports:read` | Le fichier du document |

Outils MCP : `get_vigilance`, `save_supplier_vigilance`,
`save_vigilance_document`, `delete_vigilance_document`, `get_file` (source
`vigilance_document`), voir [MCP](mcp.md).

## Limites

- Le seuil vise un contrat, Kledg additionne des factures : un fournisseur de
  marchandises seules se marque non concerné.
- L'authenticité de l'attestation n'est pas vérifiée (service de l'URSSAF).
- Sous-traitants étrangers (D8222-7), obligations du donneur d'ordre public,
  marchés de travaux : non traités.

## Tests

- `lib/vigilance/__tests__/rules.test.ts` : seuil, validité, états,
  échéance.
- `lib/vigilance/__tests__/vigilance.db.test.ts` (PostgreSQL) : routes par
  rôle, dépôt du fichier, relecture, suppression, échéance.
