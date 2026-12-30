/**
 * The declaration of loan contracts (2062) of a year as a PDF worksheet
 * (lib/loans/export-loans-return.service.tsx): one block per contract to
 * declare with the fields of the form (lender, borrower, intermediary, date
 * and term, principal and its share repaid each calendar year, rate and
 * interest of each calendar year, conditions), then the contracts of the
 * year not declared and why. A worksheet, never the official form: the
 * company files the 2062 with its return of results.
 */

import React from 'react'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import type { LoanRow, LoansView } from '@/lib/loans/load-loans.service'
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
  amount: { width: 90, textAlign: 'right' },
  section: { fontSize: 9.5, fontWeight: 'bold', marginTop: 10, marginBottom: 3 },
  name: { fontSize: 9, fontWeight: 'bold', marginTop: 8 },
  item: { fontSize: 8, marginBottom: 2 },
})

const money = (cents: number) => formatAmount(cents / 100)
const frDay = (iso: string) => iso.split('-').reverse().join('/')
const rate = (bp: number | null) => (bp === null ? 'non renseigné' : `${(bp / 100).toFixed(2).replace('.', ',')} %`)

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text>{value}</Text>
    </View>
  )
}

function Contract({ loan, view }: { loan: LoanRow; view: LoansView }) {
  return (
    <View wrap={false}>
      <Text style={styles.name}>
        {loan.kindLabel} : {loan.lenderName}
      </Text>
      <Field label="Prêteur" value={`${loan.lenderName}, ${loan.lenderAddress ?? 'adresse non renseignée'}`} />
      <Field label="Emprunteur" value={`${view.company.name}${view.company.siren ? `, SIREN ${view.company.siren}` : ''}, ${view.company.address ?? 'adresse non renseignée'}`} />
      <Field label="Intermédiaire" value={loan.intermediaryName ?? 'aucun'} />
      <Field label={loan.kind === 'associate-current-account' ? 'Date d’ouverture du compte' : 'Date du contrat'} value={frDay(loan.concludedOn)} />
      <Field label="Durée" value={loan.durationMonths ? `${loan.durationMonths} mois` : 'sans durée fixée'} />
      <Field label="Montant du principal" value={`${money(loan.principalCents)} €`} />
      <Field label="Taux des intérêts" value={rate(loan.rateBp)} />
      <Field label="Remboursement" value={loan.repaymentLabel} />
      {loan.conditions ? <Field label="Conditions particulières" value={loan.conditions} /> : null}
      {loan.schedule.length > 0 ? (
        <>
          <View style={styles.row}>
            <Text style={styles.label}>Année civile</Text>
            <Text style={styles.amount}>Principal remboursé</Text>
            <Text style={styles.amount}>Intérêts</Text>
          </View>
          {loan.schedule.map((y) => (
            <View key={y.year} style={styles.row}>
              <Text style={styles.label}>{y.year}</Text>
              <Text style={styles.amount}>{money(y.principalCents)}</Text>
              <Text style={styles.amount}>{money(y.interestCents)}</Text>
            </View>
          ))}
        </>
      ) : (
        <Text style={styles.item}>Pas d’échéancier&nbsp;: compte remboursable à la demande, la déclaration en donne les conditions de fonctionnement.</Text>
      )}
      {loan.missing.length > 0 ? <Text style={styles.item}>À compléter&nbsp;: {loan.missing.join(' ; ')}</Text> : null}
    </View>
  )
}

const REASONS = { 'under-threshold': 'sous le seuil', exempt: 'dispensé (prêt d’un établissement de crédit)', intermediary: 'déclaré par l’intermédiaire', 'to-declare': 'à déclarer' } as const

export function LoansReturnPDF({ view, generatedOn }: { view: LoansView; generatedOn: string }) {
  const declared = view.loans.filter((l) => l.declaration === 'to-declare')
  const others = view.loans.filter((l) => l.declaration !== null && l.declaration !== 'to-declare')
  return (
    <Document title={`2062 ${view.year} ${view.company.name}`}>
      <Page size="A4" style={styles.page} wrap>
        <View style={styles.header}>
          <Text style={styles.company}>{view.company.name}</Text>
          <Text style={styles.meta}>
            {view.company.siren ? `SIREN ${view.company.siren}` : ''}
            {view.company.address ? `  ${view.company.address}` : ''}
          </Text>
          <Text style={styles.title}>Déclaration des contrats de prêts conclus en {view.year} (2062)</Text>
          <Text style={styles.meta}>Document de travail établi par Kledg le {frDay(generatedOn)}&nbsp;: la société dépose la 2062 avec sa déclaration de résultat, Kledg ne l’envoie pas.</Text>
        </View>
        <Text style={styles.warning}>
          {declared.length === 0 ? `Aucun contrat à déclarer pour ${view.year} d’après le registre des prêts.` : `${declared.length} contrat${declared.length > 1 ? 's' : ''} à déclarer, une déclaration par contrat.`}
          {view.thresholdCents !== null ? ` Seuil : plus de ${money(view.thresholdCents)} € de principal, ou plusieurs contrats de l’année qui le dépassent ensemble.` : ''}
          {view.due ? ` À déposer avec la déclaration de résultat de l’exercice clos le ${frDay(view.due.exerciceEnd)}, au plus tard le ${frDay(view.due.date)}.` : ''}
        </Text>

        <Text style={styles.section}>Contrats à déclarer</Text>
        {declared.map((l) => (
          <Contract key={l.id} loan={l} view={view} />
        ))}

        {others.length > 0 ? <Text style={styles.section}>Contrats de {view.year} non déclarés par la société</Text> : null}
        {others.map((l) => (
          <View key={l.id} style={styles.row} wrap={false}>
            <Text style={styles.label}>
              {frDay(l.concludedOn)} {l.kindLabel} : {l.lenderName} ({REASONS[l.declaration ?? 'to-declare']})
            </Text>
            <Text style={styles.amount}>{money(l.principalCents)}</Text>
          </View>
        ))}

        {view.warnings.length > 0 ? <Text style={styles.section}>À vérifier</Text> : null}
        {view.warnings.map((w) => (
          <Text key={w} style={styles.item}>
            {w}
          </Text>
        ))}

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
