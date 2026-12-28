/**
 * The documents filed with an inscription modificative, from
 * Ccom_a123_45.documentsDeLInscriptionModificative of @kledg/law (C. com.
 * A123-45, R123-105, annexe 1-1, annexes III, IV and V): the act of the
 * change, the statuts updated when the change modifies them, and the pieces
 * of the request (annexe V for a seat moved to the area of another greffe);
 * Kledg writes their French labels. Pure and client-safe.
 */

import * as Ccom_a123_45 from '@kledg/law/Ccom_a123_45'
import * as Ccom_annexe_iii from '@kledg/law/Ccom_annexe_iii'
import * as Ccom_annexe_iv from '@kledg/law/Ccom_annexe_iv'
import * as Ccom_annexe_v from '@kledg/law/Ccom_annexe_v'
import * as Ccom_r123_105 from '@kledg/law/Ccom_r123_105'
import { UNIT, date } from '@kledg/law/valeurs'
import { LEGIFRANCE } from '@/lib/law/unheld-texts'
import { textSources, type TextSource } from '@/lib/law/text-source'
import type { ChangeBody } from './schemas'
import type { PresidentSituation, SeatPremises } from './kinds'

const SITUATIONS: Record<PresidentSituation, Ccom_annexe_iii.SituationDuDirigeant> = {
  'rcs-registered': Ccom_annexe_iii.SituationDuDirigeant.ImmatriculeAuRcs(UNIT),
  'rcs-director': Ccom_annexe_iii.SituationDuDirigeant.MentionneAuRcsCommeDirigeant(UNIT),
  'french-eu': Ccom_annexe_iii.SituationDuDirigeant.FrancaisOuRessortissantDeLUnion(UNIT),
  'eea-agreement': Ccom_annexe_iii.SituationDuDirigeant.RessortissantDeLEspaceEconomiqueEuropeenOuDUnEtatLieParUnAccord(UNIT),
  'foreign-non-resident': Ccom_annexe_iii.SituationDuDirigeant.EtrangerNeResidantPasEnFrance(UNIT),
  'foreign-resident': Ccom_annexe_iii.SituationDuDirigeant.EtrangerResidantEnFrance(UNIT),
}

function premisesOf(premises: SeatPremises, extractNotDue: boolean): Ccom_annexe_iv.LocauxDuSiege {
  switch (premises) {
    case 'company':
      return Ccom_annexe_iv.LocauxDuSiege.LocauxDeLaSociete(UNIT)
    case 'representative-home':
      return Ccom_annexe_iv.LocauxDuSiege.DomicileDuRepresentantLegal(UNIT)
    case 'domiciliation':
      return Ccom_annexe_iv.LocauxDuSiege.LocauxOccupesEnCommun(extractNotDue)
  }
}

/** The change as A123-45 reads it. */
function changementOf(d: ChangeBody): Ccom_a123_45.ChangementDeLaSociete {
  switch (d.kind) {
    case 'president':
      return Ccom_a123_45.ChangementDeLaSociete.ChangementDeDirigeant(d.legalPerson ? Ccom_annexe_iii.SituationDuDirigeant.PersonneMorale(UNIT) : SITUATIONS[d.situation ?? 'french-eu'])
    case 'seat':
      return Ccom_a123_45.ChangementDeLaSociete.TransfertDuSiege(premisesOf(d.premises ?? 'company', d.domiciliationExtractNotDue ?? false))
    case 'capital-increase':
      return Ccom_a123_45.ChangementDeLaSociete.AugmentationDuCapital(UNIT)
    case 'capital-reduction':
      return Ccom_a123_45.ChangementDeLaSociete.ReductionDuCapital(UNIT)
    case 'name':
      return Ccom_a123_45.ChangementDeLaSociete.ChangementDeDenomination(UNIT)
    case 'purpose':
      return Ccom_a123_45.ChangementDeLaSociete.ChangementDObjet(UNIT)
    case 'statutes':
      return Ccom_a123_45.ChangementDeLaSociete.AutreModificationDesStatuts(UNIT)
  }
}

// LABELS: the pieces of annexe 1-1, annexe III, 1.2.1 and 1.2.2 of the Code de commerce (Ccom_annexe_iii.Piece), as the annex words them
const DIRECTOR_PIECES: Record<Ccom_annexe_iii.Piece['tag'], string> = {
  ExtraitDImmatriculationDeMoinsDeTroisMoisOuCarteNationaleDIdentite: 'Extrait d’immatriculation du nouveau président datant de moins de trois mois, ou carte nationale d’identité',
  CopieDeLaCarteNationaleDIdentiteOuDuPasseport: 'Copie de la carte nationale d’identité ou du passeport en cours de validité du nouveau président',
  AttestationSurLHonneurDeNonCondamnationFaisantApparaitreLaFiliation: 'Attestation sur l’honneur du nouveau président, sur papier libre, de l’absence de condamnation ou de sanction interdisant l’exercice d’une activité commerciale, faisant apparaître sa filiation',
  RecepisseDeLaDeclarationPrealableEnPrefecture: 'Récépissé du dépôt de la déclaration préalable délivré par la préfecture du lieu d’exercice de l’activité (sociétés commerciales ou artisanales)',
  PiecesDeLaRubrique1_1_3_2DeLAnnexeI: 'Pièces de la rubrique 1.1.3.2 de l’annexe I (titre de séjour du nouveau président)',
  ExtraitDImmatriculationDeLaPersonneMoraleOuTitreJustifiantSonExistence: 'Extrait d’immatriculation au RCS de la personne morale présidente datant de moins de trois mois, ou titre justifiant son existence (traduit en français le cas échéant)',
}

// LABELS: the pieces of annexe 1-1, annexe IV of the Code de commerce (Ccom_annexe_iv.Piece), as the annex words them
const PIECES: Record<Exclude<Ccom_annexe_iv.Piece['tag'], 'PieceDUnDirigeant'>, string> = {
  AttestationDeParutionDansUnJournalDAnnoncesLegales: 'Attestation de parution de l’avis dans un journal d’annonces légales, ou copie de celui-ci',
  CopieDuRecepisseDuDepotDesActes: 'Copie du récépissé du dépôt des actes au greffe',
  JustificatifDeLaJouissanceDesLocauxDuSiege: 'Justificatif de la jouissance des locaux du nouveau siège, établi au nom de la société (bail, titre de propriété, attestation)',
  JustificatifDuDomicileDuRepresentantLegal: 'Justificatif du domicile du représentant légal où le siège est installé',
  CopieDuContratDeDomiciliation: 'Copie du contrat de domiciliation indiquant les références de l’agrément préfectoral du domiciliataire',
  ExtraitDuDomiciliataire: 'Extrait d’immatriculation au RCS ou au répertoire des métiers du domiciliataire',
}

// LABELS: the pieces of annexe 1-1, annexe V, 1.1 of the Code de commerce (Ccom_annexe_v.Piece), as the annex words them
const TRANSFER_PIECES: Record<Ccom_annexe_v.Piece['tag'], string> = {
  ExtraitDImmatriculationDuPrecedentSiege: 'Extrait d’immatriculation au RCS du précédent siège datant de moins de trois mois',
  JustificatifDeLaJouissanceDesLocauxDuSiege: PIECES.JustificatifDeLaJouissanceDesLocauxDuSiege,
  JustificatifDuDomicileDuRepresentantLegal: PIECES.JustificatifDuDomicileDuRepresentantLegal,
  CopieDuContratDeDomiciliation: PIECES.CopieDuContratDeDomiciliation,
  ExtraitDuDomiciliataire: PIECES.ExtraitDuDomiciliataire,
  CopieDuRecepisseDuDepotDesActes: PIECES.CopieDuRecepisseDuDepotDesActes,
  AttestationDeParutionDansUnJournalDAnnoncesLegales: PIECES.AttestationDeParutionDansUnJournalDAnnoncesLegales,
}

function labelOf(doc: Ccom_a123_45.Document): string {
  switch (doc.tag) {
    // LABELS: the act of C. com. R123-105, al. 1 and the statuts of al. 2 (certified by the legal representative)
    case 'ActeModificatif':
      return 'Acte, délibération ou décision qui décide la modification'
    case 'StatutsMisAJour':
      return 'Statuts mis à jour, certifiés conformes par le représentant légal'
    case 'PieceJustificative': {
      const p = doc.value
      return p.tag === 'PieceDUnDirigeant' ? DIRECTOR_PIECES[p.value.tag] : PIECES[p.tag]
    }
    case 'PieceDuTransfertDansUnAutreGreffe':
      return TRANSFER_PIECES[doc.value.tag]
  }
}

/**
 * The documents to file with a change on `filingDay` (the day of the dossier,
 * where the pieces are judged), the act dated `decidedOn`; null before
 * A123-45 (2009-01-21). `noticePublished`: an avis is published in a journal
 * d'annonces légales (R210-9); `actsFiledBefore`: the acts were filed at the
 * greffe before the declaration. A seat moved to another greffe
 * (`otherGreffe`) files the extract of the previous seat unless it passes
 * between the greffes (`extractTransmitted`, C. com. A123-46, al. 2).
 */
export function changeFilingDocuments(input: { filingDay: string; decidedOn: string; details: ChangeBody; noticePublished: boolean; actsFiledBefore: boolean }): { documents: string[]; sources: TextSource[] } | null {
  const d = input.details
  const law = Ccom_a123_45.documentsDeLInscriptionModificative({
    dateAppreciationIn: date(input.filingDay),
    dateDeLActeIn: date(input.decidedOn),
    changementIn: changementOf(d),
    avisPublieIn: input.noticePublished,
    actesDeposesAvantIn: input.actsFiledBefore,
    nouveauSiegeDansUnAutreGreffeIn: d.kind === 'seat' && (d.otherGreffe ?? false),
    extraitTransmisEntreGreffesIn: d.kind === 'seat' && (d.extractTransmitted ?? true),
  })
  if (!law.applicable) return null
  const documents = law.documents.map(labelOf)
  const sources = [
    ...textSources(input.filingDay, [['C. com., art. A123-45', Ccom_a123_45]]),
    ...textSources(input.decidedOn, [['C. com., art. R123-105', Ccom_r123_105]]),
    ...textSources(input.filingDay, [
      d.kind === 'seat' && d.otherGreffe ? ['C. com., annexe 1-1, annexe V', Ccom_annexe_v] : ['C. com., annexe 1-1, annexe IV', Ccom_annexe_iv],
      ...(d.kind === 'president' ? ([['C. com., annexe 1-1, annexe III', Ccom_annexe_iii]] as const) : []),
    ]),
  ]
  if (d.kind === 'capital-increase') {
    // LAW-IN-KLEDG: the certificate of the depositary of the funds (C. com. L225-146, al. 1, by L227-1) is one of the pieces filed at the constitution of a société par actions (R123-103, 2°, b); R123-105, al. 1 files the acts that modify them: Kledg's reading, no module holds it
    documents.push('Certificat du dépositaire des fonds constatant les souscriptions et les versements, avec la liste des souscripteurs (nombre d’actions souscrites et sommes versées)')
    sources.push({ label: 'C. com., art. L225-146', url: LEGIFRANCE.ccomL225_146 }, { label: 'C. com., art. R123-103', url: LEGIFRANCE.ccomR123_103 })
  }
  return { documents, sources }
}
