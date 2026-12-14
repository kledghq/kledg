/**
 * The statement of the passenger cars of an exercice (CGI art. 54 bis) as a
 * PDF (lib/corporate-tax/export-vehicle-allocation-statement.service.tsx):
 * one block per vehicle with its affectation, its period of use, its cost,
 * the depreciation of the exercice and its non-deductible part (CGI art.
 * 39, 4), the rents of a leased car; the totals; what is still missing.
 * Attached to the return of results by the company, never sent by Kledg.
 */

import React from 'react'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { ALLOCATION_HOLDING_LABELS, vehicleName, type AllocationStatement, type AllocationStatementRow } from '@/lib/corporate-tax/vehicle-allocation-statement'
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

function Line({ label, cents }: { label: string; cents: number | null }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.amount}>{cents === null ? 'non calculé' : money(cents)}</Text>
    </View>
  )
}

function Vehicle({ r }: { r: AllocationStatementRow }) {
  return (
    <View wrap={false}>
      <Text style={styles.name}>{vehicleName(r)}</Text>
      <Text style={styles.item}>
        {ALLOCATION_HOLDING_LABELS[r.holding]}
        {r.claimantName ? ` (${r.claimantName})` : ''} ; utilisé du {frDay(r.usedFrom)} au {frDay(r.usedTo)}
      </Text>
      <Text style={styles.item}>Affectation&nbsp;: {r.allocation ?? 'à compléter'}</Text>
      {r.costCents !== null ? <Line label="Coût d’acquisition, taxes comprises" cents={r.costCents} /> : null}
      {r.holding === 'owned' ? <Line label="Amortissement de l’exercice" cents={r.depreciationCents} /> : null}
      {r.holding === 'owned' ? <Line label={`Dont non déductible (CGI, art. 39, 4${r.capCents !== null ? `, plafond ${money(r.capCents)}` : ''})`} cents={r.nonDeductibleCents} /> : null}
      {r.holding === 'leased' ? <Line label="Loyers de l’exercice" cents={r.rentCents} /> : null}
    </View>
  )
}

export function VehicleAllocationStatementPDF({ statement, company, generatedOn }: { statement: AllocationStatement; company: { name: string; siren: string | null }; generatedOn: string }) {
  const fy = statement.fiscalYear
  return (
    <Document title={`État des véhicules ${fy.year} ${company.name}`}>
      <Page size="A4" style={styles.page} wrap>
        <View style={styles.header}>
          <Text style={styles.company}>{company.name}</Text>
          <Text style={styles.meta}>{company.siren ? `SIREN ${company.siren}` : ''}</Text>
          <Text style={styles.title}>État des véhicules de tourisme de l’exercice du {frDay(fy.startDate)} au {frDay(fy.endDate)}</Text>
          <Text style={styles.meta}>
            Affectation de chacun des véhicules de tourisme ayant figuré à l’actif ou dont la société a supporté les frais au cours de l’exercice (CGI, art. 54 bis et 223, 3). À joindre à la déclaration de résultat. Établi par Kledg le {frDay(generatedOn)}&nbsp;; Kledg ne l’envoie pas.
          </Text>
        </View>

        <Text style={styles.section}>Véhicules</Text>
        {statement.rows.length === 0 ? <Text style={styles.item}>Aucun véhicule de tourisme au registre pour cet exercice.</Text> : null}
        {statement.rows.map((r) => (
          <Vehicle key={r.vehicleId} r={r} />
        ))}

        {statement.rows.length > 0 ? (
          <>
            <Text style={styles.section}>Totaux</Text>
            <Line label="Coûts d’acquisition" cents={statement.totals.costCents} />
            <Line label="Amortissements de l’exercice" cents={statement.totals.depreciationCents} />
            <Line label="Dont non déductibles (CGI, art. 39, 4)" cents={statement.totals.nonDeductibleCents} />
            <Line label="Loyers de l’exercice" cents={statement.totals.rentCents} />
          </>
        ) : null}

        {statement.omissions.length > 0 ? (
          <>
            <Text style={styles.section}>À compléter avant le dépôt</Text>
            {statement.omissions.map((o) => (
              <Text key={`${o.vehicleId}:${o.missing}`} style={styles.item}>
                {o.vehicle}&nbsp;: {o.missing === 'allocation' ? 'affectation' : 'loyers de l’exercice'}
              </Text>
            ))}
          </>
        ) : null}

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
