/**
 * The declaration of rents DECLOYER of a year of filing as a PDF worksheet
 * (lib/premises/export-decloyer.service.tsx): each premises rented on
 * 1 January with the fields of the declaration (identifier, address,
 * occupancy, lessor, annual rent excluding charges and taxes), then what to
 * check. A worksheet: the DECLOYER is filed online only, by the company.
 */

import React from 'react'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import type { DecloyerPremises, PremisesView } from '@/lib/premises/load-premises.service'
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
  section: { fontSize: 9.5, fontWeight: 'bold', marginTop: 10, marginBottom: 3 },
  name: { fontSize: 9, fontWeight: 'bold', marginTop: 8 },
  item: { fontSize: 8, marginBottom: 2 },
})

const frDay = (iso: string) => iso.split('-').reverse().join('/')

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text>{value}</Text>
    </View>
  )
}

const ORIGIN = { entered: 'saisi', books: 'comptabilisé l’an dernier, à confirmer', missing: 'à renseigner' } as const

function Local({ p }: { p: DecloyerPremises }) {
  return (
    <View wrap={false}>
      <Text style={styles.name}>{p.label}</Text>
      <Field label="Identifiant du local" value={p.localId ?? 'à renseigner (avis de CFE ou de taxe foncière)'} />
      <Field label="Adresse" value={`${p.street}, ${p.postalCode} ${p.city}`} />
      <Field label="Mode d’occupation" value={p.occupancyLabel} />
      <Field label="Bailleur" value={p.lessorName ?? 'à renseigner'} />
      <Field label="Surface" value={p.surfaceM2 ? `${p.surfaceM2} m²` : 'non renseignée'} />
      <Field label="Occupé depuis" value={frDay(p.startOn)} />
      <Field label="Loyer annuel hors charges et hors taxes" value={p.rent.cents === null ? 'à renseigner' : `${formatAmount(p.rent.cents / 100)} € (${ORIGIN[p.rent.origin]})`} />
      {p.missing.length > 0 ? <Text style={styles.item}>À compléter&nbsp;: {p.missing.join(' ; ')}</Text> : null}
    </View>
  )
}

export function DecloyerPDF({ view, generatedOn }: { view: PremisesView; generatedOn: string }) {
  return (
    <Document title={`DECLOYER ${view.year} ${view.company.name}`}>
      <Page size="A4" style={styles.page} wrap>
        <View style={styles.header}>
          <Text style={styles.company}>{view.company.name}</Text>
          <Text style={styles.meta}>{view.company.siren ? `SIREN ${view.company.siren}` : ''}</Text>
          <Text style={styles.title}>Déclaration des loyers des locaux professionnels (DECLOYER), locaux loués au 1er janvier {view.year}</Text>
          <Text style={styles.meta}>Document de travail établi par Kledg le {frDay(generatedOn)}&nbsp;: la déclaration se dépose en ligne, avec la déclaration de résultat&nbsp;; Kledg ne l’envoie pas.</Text>
        </View>
        <Text style={styles.warning}>
          {view.declared.length === 0 ? `Aucun local loué au 1er janvier ${view.year} d’après les locaux enregistrés.` : `${view.declared.length} local${view.declared.length > 1 ? 'aux' : ''} à déclarer.`}
          {view.due ? ` À déposer avec la déclaration de résultat de l’exercice clos le ${frDay(view.due.exerciceEnd)}, au plus tard le ${frDay(view.due.date)} (${frDay(view.due.extendedDate)} en ligne).` : ''}
        </Text>
        <Text style={styles.section}>Locaux à déclarer</Text>
        {view.declared.map((p) => (
          <Local key={p.id} p={p} />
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
