/**
 * Draft of the answer to a request of CGI art. 117
 * (lib/tax-audit/export-article-117-answer.service.tsx): a letter from the
 * company to the tax office naming the beneficiaries of the excess of
 * distribution, with their address and the sums, for the président to
 * check, complete, sign and send. Kledg sends nothing.
 */

import React from 'react'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import type { InquiryView } from '@/lib/tax-audit/manage-distribution-inquiries.service'
import { formatAmount } from '../utils'

const styles = StyleSheet.create({
  page: { padding: 40, fontSize: 10, fontFamily: 'Helvetica', backgroundColor: '#ffffff', color: '#000', lineHeight: 1.4 },
  sender: { marginBottom: 16 },
  bold: { fontWeight: 'bold' },
  recipient: { marginLeft: 260, marginBottom: 16 },
  object: { fontWeight: 'bold', marginTop: 8, marginBottom: 8 },
  paragraph: { marginBottom: 8 },
  table: { marginTop: 4, marginBottom: 10, borderTop: '1 solid #000' },
  row: { flexDirection: 'row', borderBottom: '1 solid #d0d0d0', paddingVertical: 3 },
  name: { flex: 2, paddingRight: 6 },
  address: { flex: 3, paddingRight: 6 },
  amount: { width: 90, textAlign: 'right' },
  head: { fontWeight: 'bold' },
  signature: { marginTop: 24, marginLeft: 260 },
  draft: { fontSize: 8, marginTop: 24, padding: 6, border: '1 solid #000' },
})

const frDay = (iso: string) => iso.split('-').reverse().join('/')

export interface Article117AnswerProps {
  inquiry: InquiryView
  company: { name: string; siren: string | null; address: string | null }
  president: string | null
  generatedOn: string
}

export function Article117AnswerPDF({ inquiry, company, president, generatedOn }: Article117AnswerProps) {
  const named = inquiry.beneficiaries.filter((b) => b.holderId !== null)
  const pending = inquiry.beneficiaries.filter((b) => b.holderId === null)
  return (
    <Document title={`Réponse article 117 ${company.name}`}>
      <Page size="A4" style={styles.page} wrap>
        <View style={styles.sender}>
          <Text style={styles.bold}>{company.name}</Text>
          {company.siren ? <Text>SIREN {company.siren}</Text> : null}
          {company.address ? <Text>{company.address}</Text> : null}
        </View>
        <View style={styles.recipient}>
          <Text>Direction générale des finances publiques</Text>
          <Text>Service ayant adressé la demande</Text>
          <Text>(adresse à compléter)</Text>
          <Text style={{ marginTop: 8 }}>Le {frDay(generatedOn)}</Text>
        </View>
        <Text style={styles.object}>Objet&nbsp;: Réponse à la demande de désignation des bénéficiaires de l’excédent de distribution (CGI, art. 117)</Text>
        {inquiry.reference ? <Text style={styles.paragraph}>Référence&nbsp;: {inquiry.reference}</Text> : null}
        <Text style={styles.paragraph}>Madame, Monsieur,</Text>
        <Text style={styles.paragraph}>
          Par votre demande reçue le {frDay(inquiry.receivedOn)}
          {inquiry.period ? `, portant sur ${inquiry.period}` : ''}
          {inquiry.amountCents !== null ? `, vous constatez un excédent de distribution de ${formatAmount(inquiry.amountCents / 100)} €` : ''}. En application de l’article 117 du code général des impôts, la société vous indique
          ci-dessous les bénéficiaires des sommes en cause, leur adresse et le montant reçu par chacun.
        </Text>
        <View style={styles.table}>
          <View style={styles.row}>
            <Text style={[styles.name, styles.head]}>Bénéficiaire</Text>
            <Text style={[styles.address, styles.head]}>Adresse</Text>
            <Text style={[styles.amount, styles.head]}>Montant (€)</Text>
          </View>
          {named.map((b) => (
            <View key={b.holderId ?? b.name} style={styles.row} wrap={false}>
              <Text style={styles.name}>{b.name}</Text>
              <Text style={styles.address}>{b.address ?? 'Adresse à compléter'}</Text>
              <Text style={styles.amount}>{formatAmount(b.amountCents / 100)}</Text>
            </View>
          ))}
          {named.length === 0 ? (
            <View style={styles.row}>
              <Text style={styles.name}>Bénéficiaire à compléter</Text>
              <Text style={styles.address}> </Text>
              <Text style={styles.amount}> </Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.paragraph}>
          Ces sommes correspondent aux montants mis à la disposition de l’associé par son compte courant, inscrits au débit dans les comptes de la société. La société reste à votre disposition pour tout renseignement complémentaire.
        </Text>
        <Text style={styles.paragraph}>Veuillez agréer, Madame, Monsieur, l’expression de nos salutations distinguées.</Text>
        <View style={styles.signature}>
          <Text>Pour la société, son président</Text>
          <Text style={styles.bold}>{president ?? 'Nom du président'}</Text>
          <Text>Signature</Text>
        </View>
        <View style={styles.draft}>
          <Text>
            Projet établi par Kledg le {frDay(generatedOn)} à partir des comptes courants d’associés (455) et du registre des mouvements de titres. À vérifier, compléter et signer par la société, puis à envoyer au plus tard le {frDay(inquiry.dueOn)} (trente jours
            après la réception de la demande)&nbsp;: Kledg n’envoie rien. Sans réponse dans ce délai, une amende égale à {inquiry.fineRateBp / 100}&nbsp;% des sommes en cause est due (CGI, art. 1759), soit {formatAmount(inquiry.fineAtStakeCents / 100)} €.
          </Text>
          {pending.map((b) => (
            <Text key={b.name}>
              {b.name}&nbsp;: {formatAmount(b.amountCents / 100)} € à attribuer avant l’envoi.
            </Text>
          ))}
        </View>
      </Page>
    </Document>
  )
}
