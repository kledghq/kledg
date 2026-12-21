/**
 * The declaration of fees (DAS2) of a year as a PDF worksheet
 * (lib/fees-return/export-fees-return.service.tsx): the due day and the
 * threshold, each beneficiary declared with its identity and its amounts
 * by category, the totals, the beneficiaries under the threshold or left
 * out, the payments without beneficiary. A worksheet, never the official
 * declaration: it is filed online by the company.
 */

import React from 'react'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import type { FeesReturnBeneficiary, FeesReturnView } from '@/lib/fees-return/load-fees-return.service'
import { formatAmount } from '../utils'

const styles = StyleSheet.create({
  page: { padding: 24, fontSize: 8.5, fontFamily: 'Helvetica', backgroundColor: '#ffffff', color: '#000' },
  header: { borderBottom: '1 solid #000', paddingBottom: 4, marginBottom: 8 },
  company: { fontSize: 12, fontWeight: 'bold' },
  meta: { fontSize: 8, marginTop: 2 },
  title: { fontSize: 11, fontWeight: 'bold', marginTop: 6 },
  warning: { fontSize: 8, marginTop: 4, padding: 4, border: '1 solid #000' },
  row: { flexDirection: 'row', borderBottom: '1 solid #d0d0d0', paddingVertical: 2 },
  label: { flex: 1, paddingRight: 4 },
  amount: { width: 80, textAlign: 'right' },
  section: { fontSize: 9.5, fontWeight: 'bold', marginTop: 10, marginBottom: 3 },
  name: { fontSize: 9, fontWeight: 'bold', marginTop: 6 },
  item: { fontSize: 8, marginBottom: 2 },
})

const money = (cents: number) => formatAmount(cents / 100)
const frDay = (iso: string) => iso.split('-').reverse().join('/')

export interface FeesReturnPdfCompany {
  name: string
  siren: string | null
  address: string | null
}

function Beneficiary({ b, view }: { b: FeesReturnBeneficiary; view: FeesReturnView }) {
  return (
    <View wrap={false}>
      <Text style={styles.name}>{b.name}</Text>
      <Text style={styles.item}>
        {b.tiers?.siret ? `SIRET ${b.tiers.siret}` : b.tiers?.siren ? `SIREN ${b.tiers.siren}` : 'SIRET non renseigné'} ; {b.tiers?.address ?? 'adresse non renseignée'} ; profession&nbsp;: {b.tiers?.profession ?? 'non renseignée'} ; compte {b.auxiliary}
      </Text>
      {view.natures
        .filter((n) => b.amounts[n.nature] !== 0)
        .map((n) => (
          <View key={n.nature} style={styles.row}>
            <Text style={styles.label}>{n.label}</Text>
            <Text style={styles.amount}>{money(b.amounts[n.nature])}</Text>
          </View>
        ))}
      <View style={styles.row}>
        <Text style={styles.label}>Total versé dans l’année</Text>
        <Text style={styles.amount}>{money(b.totalCents)}</Text>
      </View>
      {b.missing.length > 0 ? <Text style={styles.item}>À compléter&nbsp;: {b.missing.join(' ; ')}</Text> : null}
    </View>
  )
}

export function FeesReturnPDF({ view, company, generatedOn }: { view: FeesReturnView; company: FeesReturnPdfCompany; generatedOn: string }) {
  const declared = view.beneficiaries.filter((b) => b.declared)
  const others = view.beneficiaries.filter((b) => !b.declared)
  return (
    <Document title={`DAS2 ${view.year} ${company.name}`}>
      <Page size="A4" style={styles.page} wrap>
        <View style={styles.header}>
          <Text style={styles.company}>{company.name}</Text>
          <Text style={styles.meta}>
            {company.siren ? `SIREN ${company.siren}` : ''}
            {company.address ? `  ${company.address}` : ''}
          </Text>
          <Text style={styles.title}>Déclaration des honoraires, commissions et droits d’auteur versés en {view.year} (DAS2)</Text>
          <Text style={styles.meta}>Document de travail établi par Kledg le {frDay(generatedOn)}&nbsp;: la déclaration se dépose en ligne sur impots.gouv.fr, Kledg ne l’envoie pas.</Text>
        </View>
        <Text style={styles.warning}>
          {declared.length === 0 ? 'Aucun bénéficiaire au-dessus du seuil : rien à déclarer d’après les écritures.' : `${declared.length} bénéficiaire${declared.length > 1 ? 's' : ''} à déclarer, ${money(view.totals.all)} € au total.`}
          {view.threshold ? ` Seuil : plus de ${money(view.threshold.amountCents)} € versés dans l’année à un même bénéficiaire.` : ''}
          {view.due ? ` À déposer au plus tard le ${frDay(view.due.date)}${view.due.withResultsReturn ? ', avec la déclaration de résultat' : ''} (${frDay(view.due.extendedDate)} en ligne).` : ''}
        </Text>

        <Text style={styles.section}>Bénéficiaires à déclarer</Text>
        {declared.map((b) => (
          <Beneficiary key={b.auxiliary} b={b} view={view} />
        ))}

        {declared.length > 0 ? (
          <>
            <Text style={styles.section}>Totaux par catégorie</Text>
            {view.natures
              .filter((n) => view.totals[n.nature] !== 0)
              .map((n) => (
                <View key={n.nature} style={styles.row}>
                  <Text style={styles.label}>{n.label}</Text>
                  <Text style={styles.amount}>{money(view.totals[n.nature])}</Text>
                </View>
              ))}
          </>
        ) : null}

        {others.length > 0 ? <Text style={styles.section}>Non déclarés (sous le seuil ou exclus)</Text> : null}
        {others.map((b) => (
          <View key={b.auxiliary} style={styles.row} wrap={false}>
            <Text style={styles.label}>
              {b.name}
              {b.tiers?.excluded ? ` : exclu${b.tiers.note ? ` (${b.tiers.note})` : ''}` : ' : sous le seuil'}
            </Text>
            <Text style={styles.amount}>{money(b.totalCents)}</Text>
          </View>
        ))}

        {view.unidentified.length > 0 ? <Text style={styles.section}>Honoraires payés sans compte fournisseur</Text> : null}
        {view.unidentified.map((u) => (
          <View key={u.entryId} style={styles.row} wrap={false}>
            <Text style={styles.label}>
              {frDay(u.date)} {u.description ?? ''}
            </Text>
            <Text style={styles.amount}>{money(u.totalCents)}</Text>
          </View>
        ))}

        {view.warnings.length > 0 ? <Text style={styles.section}>À vérifier</Text> : null}
        {view.warnings.map((w) => (
          <Text key={w} style={styles.item}>
            {w}
          </Text>
        ))}
        <Text style={styles.item}>
          Montants payés dans l’année civile, TVA comprise. Comptes lus&nbsp;: {view.accounts.map((a) => `${a.number} ${a.label}`).join(', ')} ; frais remboursés&nbsp;: {view.allowanceAccounts.map((a) => a.number).join(', ')} sur une facture d’honoraires.
        </Text>

        <Text style={styles.section}>Sources</Text>
        {view.sources.map((s) => (
          <Text key={s.label} style={styles.item}>
            {s.label}
          </Text>
        ))}
      </Page>
    </Document>
  )
}
