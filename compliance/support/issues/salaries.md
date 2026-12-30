# Paie avec salariés : embauche, registre, fin de contrat et obligations de l'employeur

url: https://github.com/kledghq/kledg/issues/265
labels: enhancement, roadmap

Kledg vise d'abord la SASU simple : un associé président, payé ou non, sans salarié. Sa paie couvre le bulletin et la DSN du président assimilé salarié (module en bêta). Dès le premier salarié sous contrat de travail, d'autres obligations s'ajoutent :

- **Déclaration préalable à l'embauche** (C. trav. art. L1221-10) : une fiche salarié (identité, contrat, date d'entrée) et le dépôt sur net-entreprises.
- **Registre unique du personnel** (C. trav. art. L1221-13) : les entrées et sorties, emplois et contrats, dans l'ordre des embauches.
- **Documents de fin de contrat** (C. trav. art. L1234-19, L1234-20, R1234-9) : certificat de travail, reçu pour solde de tout compte, attestation France Travail. `@kledg/law` a déjà les indemnités (licenciement, fin de CDD, congés payés, rupture conventionnelle).
- **Effectif salarié annuel** (CSS art. L130-1) : Kledg le demande dans les réglages de paie ; il faudrait le calculer à partir des contrats et signaler les seuils franchis.
- **Mutuelle d'entreprise** (CSS art. L911-7), **service de santé au travail** (C. trav. art. L4622-1), **déclaration d'accident du travail** (CSS art. L441-2) : un rappel au premier salaire et le contrôle que la cotisation est comptabilisée chaque mois.
- **Contribution CPF-CDD** (C. trav. art. L6331-6) : déjà calculée sur le bulletin d'un CDD et écrite dans la DSN.
- **Forfait social** (CSS art. L137-15) sur l'intéressement, la participation et l'épargne salariale.
- **Taxe sur l'emploi d'un salarié étranger** (CESEDA art. L436-10), déclarée sur la 3310-A.
- **Compte professionnel de prévention** (C. trav. art. L4163-1) : les expositions déclarées dans la DSN de décembre.

Ce qu'a déjà Kledg : le calcul des bulletins et la DSN mensuelle (normes P26V01), les cotisations de droit commun et la réduction générale.

**Vous en avez besoin ?** Ajoutez un 👍 sur cette issue (réaction sur le premier message) : nous priorisons selon le nombre de votes. Un commentaire qui décrit votre situation nous aide aussi. Merci de ne pas écrire « +1 » en commentaire.
