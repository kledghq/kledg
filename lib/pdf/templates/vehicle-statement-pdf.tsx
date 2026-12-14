/**
 * The yearly statement of the vehicles (état récapitulatif, CIBS art.
 * L. 421-164) as a PDF (lib/corporate-tax/export-vehicle-statement.service.tsx):
 * one block per vehicle with the figures of its tariff, its use and the two
 * taxes, the minoration of the reimbursed vehicles, the totals to declare.
 * Kept by the company and shown on request, never sent by Kledg.
 */

import React from 'react'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { EXEMPTION_STATEMENT_LABELS, HOLDING_LABELS, POLLUTANT_STATEMENT_LABELS, SCALE_STATEMENT_LABELS, tariffFigure, type VehicleStatement, type VehicleStatementRow } from '@/lib/corporate-tax/vehicle-statement'
import { formatAmount } from '../utils'

const styles = StyleSheet.create({
  page: { padding: 24, fontSize: 8.5, fontFamily: 'Helvetica', backgroundColor: '#ffffff', color: '#000' },
  header: { borderBottom: '1 solid #000', paddingBottom: 4, marginBottom: 8 },
  company: { fontSize: 12, fontWeight: 'bold' },
  meta: { fontSize: 8, marginTop: 2 },
  title: { fontSize: 11, fontWeight: 'bold', marginTop: 6 },
  row: { flexDirection: 'row', borderBottom: '1 solid #d0d0d0', paddingVertical: 2 },
  label: { flex: 1, paddingRight: 4 },
  amount: { width: 80, textAlign: 'right' },
  section: { fontSize: 9.5, fontWeight: 'bold', marginTop: 10, marginBottom: 3 },
  name: { fontSize: 9, fontWeight: 'bold', marginTop: 6 },
  item: { fontSize: 8, marginBottom: 2 },
})

const money = (cents: number) => formatAmount(cents / 100)
const frDay = (iso: string) => iso.split('-').reverse().join('/')

export interface VehicleStatementPdfCompany {
  name: string
  siren: string | null
}

function Line({ label, cents }: { label: string; cents: number }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.amount}>{money(cents)}</Text>
    </View>
  )
}

function Vehicle({ r }: { r: VehicleStatementRow }) {
  return (
    <View wrap={false}>
      <Text style={styles.name}>
        {r.registration}
        {r.label ? ` ${r.label}` : ''}
      </Text>
      <Text style={styles.item}>
        Première immatriculation le {frDay(r.firstRegistrationDate)} ; {HOLDING_LABELS[r.holding]}
        {r.claimantName ? ` (${r.claimantName})` : ''} ; utilisé du {frDay(r.usedFrom)}
        {r.usedTo ? ` au ${frDay(r.usedTo)}` : ''}, {r.daysUsed} jours sur {r.daysInYear}
      </Text>
      <Text style={styles.item}>
        Barème {SCALE_STATEMENT_LABELS[r.co2Scale]}&nbsp;: {tariffFigure(r)}
        {r.e85Applied ? ', abattement E85' : ''} ; catégorie polluants {POLLUTANT_STATEMENT_LABELS[r.pollutantCategory]}
        {r.co2Exemption ? ` ; taxe CO2 exonérée (${EXEMPTION_STATEMENT_LABELS[r.co2Exemption]})` : ''}
        {r.pollutantsExemption ? ` ; taxe polluants exonérée (${EXEMPTION_STATEMENT_LABELS[r.pollutantsExemption]})` : ''}
      </Text>
      {r.reimbursed ? (
        <Text style={styles.item}>
          {r.reimbursed.km} km remboursés dans l’année ({r.reimbursed.source === 'entered' ? 'saisis' : 'notes de frais'})&nbsp;: {r.reimbursed.percent} % des taxes (CIBS, art. L. 421-110)
        </Text>
      ) : null}
      <Line label="Taxe annuelle sur les émissions de CO2" cents={r.co2Cents} />
      <Line label="Taxe annuelle sur les émissions de polluants atmosphériques" cents={r.pollutantsCents} />
    </View>
  )
}

export function VehicleStatementPDF({ statement, company, generatedOn }: { statement: VehicleStatement; company: VehicleStatementPdfCompany; generatedOn: string }) {
  return (
    <Document title={`Véhicules ${statement.year} ${company.name}`}>
      <Page size="A4" style={styles.page} wrap>
        <View style={styles.header}>
          <Text style={styles.company}>{company.name}</Text>
          <Text style={styles.meta}>{company.siren ? `SIREN ${company.siren}` : ''}</Text>
          <Text style={styles.title}>État récapitulatif des véhicules de tourisme affectés en {statement.year}</Text>
          <Text style={styles.meta}>
            Taxes annuelles sur les émissions de CO2 et de polluants atmosphériques. Établi par Kledg le {frDay(generatedOn)}&nbsp;: à tenir à jour à la date de la déclaration et à présenter à l’administration sur demande, Kledg ne l’envoie pas. {statement.declaration.label}
          </Text>
        </View>

        <Text style={styles.section}>Véhicules</Text>
        {statement.rows.length === 0 ? <Text style={styles.item}>Aucun véhicule taxable utilisé dans l’année.</Text> : null}
        {statement.rows.map((r) => (
          <Vehicle key={r.vehicleId} r={r} />
        ))}

        {statement.reimbursed ? (
          <>
            <Text style={styles.section}>Véhicules dont la société rembourse les frais (CIBS, art. L. 421-111)</Text>
            <Line label="Taxes des véhicules remboursés avant minoration" cents={statement.reimbursed.cumulatedCents} />
            <Line label={`Minoration (${money(statement.reimbursed.minorationCents)} au plus)`} cents={statement.reimbursed.cumulatedCents - statement.reimbursed.co2Cents - statement.reimbursed.pollutantsCents} />
            <Line label="Taxe CO2 des véhicules remboursés après minoration" cents={statement.reimbursed.co2Cents} />
            <Line label="Taxe polluants des véhicules remboursés après minoration" cents={statement.reimbursed.pollutantsCents} />
          </>
        ) : null}

        <Text style={styles.section}>Totaux</Text>
        <Line label="Taxe annuelle sur les émissions de CO2" cents={statement.co2Cents} />
        <Line label="Taxe annuelle sur les émissions de polluants atmosphériques" cents={statement.pollutantsCents} />
        <Text style={styles.item}>
          À déclarer en euros entiers&nbsp;: {statement.co2Euros} € (CO2) et {statement.pollutantsEuros} € (polluants).
        </Text>

        {statement.notComputed.length > 0 ? <Text style={styles.section}>Taxes non calculées</Text> : null}
        {statement.notComputed.map((n) => (
          <Text key={n} style={styles.item}>
            {n}
          </Text>
        ))}

        <Text style={styles.section}>Sources</Text>
        {statement.sources.map((s) => (
          <Text key={s.label} style={styles.item}>
            {s.label}
          </Text>
        ))}
      </Page>
    </Document>
  )
}
