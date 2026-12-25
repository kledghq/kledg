/**
 * The 2494-SD of a quarter as a PDF worksheet
 * (lib/invoices/export-form-2494.service.tsx): page 1 (recapitulation, due
 * date), page 3 (salaries of CGI art. 182 A) and page 4 (CGI art. 182 A bis
 * and 182 B), columns as numbered on the form (Ras2494_2026_declaration.declaration of @kledg/law), the
 * lines by beneficiary and what to check. A worksheet, never the official
 * return: the company files and pays it.
 */

import React from 'react'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import type { Form2494View } from '@/lib/invoices/form-2494.service'
import { formatAmount } from '../utils'

const styles = StyleSheet.create({
  page: { padding: 24, fontSize: 8.5, fontFamily: 'Helvetica', backgroundColor: '#ffffff', color: '#000' },
  header: { borderBottom: '1 solid #000', paddingBottom: 4, marginBottom: 8 },
  company: { fontSize: 12, fontWeight: 'bold' },
  meta: { fontSize: 8, marginTop: 2 },
  title: { fontSize: 11, fontWeight: 'bold', marginTop: 6 },
  warning: { fontSize: 8, marginTop: 4, padding: 4, border: '1 solid #000' },
  row: { flexDirection: 'row', borderBottom: '1 solid #d0d0d0', paddingVertical: 2 },
  head: { flexDirection: 'row', borderBottom: '1 solid #000', paddingVertical: 2, fontWeight: 'bold' },
  label: { flex: 1, paddingRight: 4 },
  cell: { width: 62, textAlign: 'right' },
  section: { fontSize: 9.5, fontWeight: 'bold', marginTop: 10, marginBottom: 3 },
  item: { fontSize: 8, marginBottom: 2 },
})

const money = (cents: number) => formatAmount(cents / 100)
const frDay = (iso: string) => iso.split('-').reverse().join('/')

export interface Form2494PdfCompany {
  name: string
  siren: string | null
}

function Line({ label, cells }: { label: string; cells: string[] }) {
  return (
    <View style={styles.row} wrap={false}>
      <Text style={styles.label}>{label}</Text>
      {cells.map((c, i) => (
        <Text key={i} style={styles.cell}>
          {c}
        </Text>
      ))}
    </View>
  )
}

export function Form2494PDF({ view, company, generatedOn }: { view: Form2494View; company: Form2494PdfCompany; generatedOn: string }) {
  const f = view.form
  const page3 = view.rows.filter((r) => r.page === 3)
  const page4 = view.rows.filter((r) => r.page === 4)
  return (
    <Document title={`2494-SD ${view.key} ${company.name}`}>
      <Page size="A4" style={styles.page} wrap>
        <View style={styles.header}>
          <Text style={styles.company}>{company.name}</Text>
          <Text style={styles.meta}>{company.siren ? `SIREN ${company.siren}` : ''}</Text>
          <Text style={styles.title}>
            Déclaration 2494-SD des retenues à la source sur les sommes versées à des non-résidents, trimestre {view.quarter} de {view.year} (du {frDay(view.start)} au {frDay(view.end)})
          </Text>
          <Text style={styles.meta}>Document de travail établi par Kledg le {frDay(generatedOn)}&nbsp;: la société dépose la déclaration et verse les retenues, Kledg n’envoie rien.</Text>
        </View>
        <Text style={styles.warning}>
          {f
            ? `Total à verser : ${money(f.totalCents)} €, au plus tard le ${frDay(f.dueDate)}${f.chequeSurchargeCents > 0 ? ` (majoration d’un paiement par chèque : ${money(f.chequeSurchargeCents)} €)` : ''}.`
            : view.notHeld
              ? `Formulaire ${view.notHeld.millesime} non connu de Kledg : reportez les lignes à la main.`
              : 'Aucune retenue opérée dans le trimestre : rien à déclarer d’après les écritures.'}
        </Text>

        {f ? (
          <>
            <Text style={styles.section}>Page 1&nbsp;: récapitulation</Text>
            <Line label="Salaires, pensions et rentes viagères (CGI art. 182 A, total colonne 11 de la page 3)" cells={[money(f.salariesCents)]} />
            <Line label="Prestations artistiques ou sportives (CGI art. 182 A bis et 182 B, I, d ; colonne 6 de la page 4)" cells={[money(f.artisticOrSportsCents)]} />
            <Line label="Autres revenus (CGI art. 182 B ; colonne 7 de la page 4)" cells={[money(f.otherIncomeCents)]} />
            <Line label="Total à payer" cells={[money(f.totalCents)]} />
          </>
        ) : null}

        {page3.length > 0 && f ? (
          <>
            <Text style={styles.section}>Page 3&nbsp;: salaires, pensions et rentes viagères</Text>
            <View style={styles.head}>
              <Text style={styles.label}>Bénéficiaire</Text>
              {['Col. 3', 'Col. 4', 'Col. 6', 'Col. 7', 'Col. 8', 'Col. 11'].map((c) => (
                <Text key={c} style={styles.cell}>
                  {c}
                </Text>
              ))}
            </View>
            {f.page3.map((l, i) => (
              <Line key={i} label={`${page3[i]?.beneficiary ?? ''} (${page3[i]?.reference ?? ''})`} cells={[l.column3Cents, l.column4Cents, l.column6Cents, l.column7Cents, l.column8Cents, l.column11Cents].map(money)} />
            ))}
            <Line label="Totaux" cells={[f.page3Totals.column3Cents, f.page3Totals.column4Cents, f.page3Totals.column6Cents, f.page3Totals.column7Cents, f.page3Totals.column8Cents, f.page3Totals.column11Cents].map(money)} />
          </>
        ) : null}

        {page4.length > 0 && f ? (
          <>
            <Text style={styles.section}>Page 4&nbsp;: prestations artistiques ou sportives et autres revenus</Text>
            <View style={styles.head}>
              <Text style={styles.label}>Bénéficiaire</Text>
              {['Col. 3', 'Col. 4', 'Col. 5', 'Col. 6', 'Col. 7'].map((c) => (
                <Text key={c} style={styles.cell}>
                  {c}
                </Text>
              ))}
            </View>
            {f.page4.map((l, i) => (
              <Line key={i} label={`${page4[i]?.beneficiary ?? ''} (${page4[i]?.reference ?? ''}, ${page4[i] ? frDay(page4[i].day) : ''})`} cells={[money(l.column3Cents), money(l.column4Cents), `${l.column5Percent} %`, money(l.column6Cents), money(l.column7Cents)]} />
            ))}
            <Line label="Totaux" cells={[money(f.page4Totals.column3Cents), money(f.page4Totals.column4Cents), '', money(f.page4Totals.column6Cents), money(f.page4Totals.column7Cents)]} />
          </>
        ) : null}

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
