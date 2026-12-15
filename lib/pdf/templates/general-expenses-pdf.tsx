/**
 * Relevé détaillé des frais généraux (2067-SD) as a PDF worksheet
 * (lib/general-expenses/export-general-expenses.service.tsx): whether it is
 * due, then its five frames with the figures of the exercice and of the
 * previous one (CGI ann. II art. 36), the best-paid persons by name, the
 * thresholds of ann. IV art. 4 J and where each amount comes from. A
 * worksheet, never the official form: the relevé is filed online with the
 * return of results.
 */

import React from 'react'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import type { ExerciceStatement, GeneralExpensesView } from '@/lib/general-expenses/load-general-expenses.service'
import type { CategoryLine } from '@/lib/general-expenses/rules'
import { ORIGIN_TEXT, STATUS_TEXT } from '@/lib/general-expenses/labels'
import { formatAmount } from '../utils'
import { formHeading } from '@/lib/forms/millesime'

const styles = StyleSheet.create({
  page: { padding: 24, fontSize: 8.5, fontFamily: 'Helvetica', backgroundColor: '#ffffff', color: '#000' },
  header: { borderBottom: '1 solid #000', paddingBottom: 4, marginBottom: 8 },
  company: { fontSize: 12, fontWeight: 'bold' },
  meta: { fontSize: 8, marginTop: 2 },
  title: { fontSize: 11, fontWeight: 'bold', marginTop: 6 },
  warning: { fontSize: 8, marginTop: 4, padding: 4, border: '1 solid #000' },
  row: { flexDirection: 'row', borderBottom: '1 solid #d0d0d0', paddingVertical: 2 },
  headRow: { flexDirection: 'row', borderBottom: '1 solid #000', paddingVertical: 2, fontWeight: 'bold' },
  rank: { width: 24 },
  label: { flex: 1, paddingRight: 4 },
  amount: { width: 72, textAlign: 'right' },
  section: { fontSize: 9.5, fontWeight: 'bold', marginTop: 10, marginBottom: 3 },
  item: { fontSize: 8, marginBottom: 2 },
})

const money = (cents: number) => formatAmount(cents / 100)
const frDay = (iso: string) => iso.split('-').reverse().join('/')

export interface GeneralExpensesPdfCompany {
  name: string
  siren: string | null
}

const lineOf = (s: ExerciceStatement | null, c: CategoryLine) => s?.categories.find((x) => x.category === c.category) ?? null

export function GeneralExpensesPDF({ view, company, generatedOn }: { view: GeneralExpensesView; company: GeneralExpensesPdfCompany; generatedOn: string }) {
  const { current, previous } = view
  const t = current.thresholds
  const prevYear = previous ? String(previous.fiscalYear.year) : 'N-1'
  return (
    <Document title={`2067 ${current.fiscalYear.year} ${company.name}`}>
      <Page size="A4" style={styles.page} wrap>
        <View style={styles.header}>
          <Text style={styles.company}>{company.name}</Text>
          <Text style={styles.meta}>{company.siren ? `SIREN ${company.siren}` : ''}</Text>
          <Text style={styles.title}>
            Relevé détaillé des frais généraux (2067-SD), exercice du {frDay(current.fiscalYear.startDate)} au {frDay(current.fiscalYear.endDate)}
          </Text>
          <Text style={styles.meta}>Document de travail établi par Kledg le {frDay(generatedOn)}&nbsp;: le relevé se dépose en ligne avec la déclaration de résultat (2065).</Text>
        </View>
        <Text style={styles.warning}>
          {STATUS_TEXT[current.status]}
          {view.due ? ` À déposer avec la déclaration de résultat, au plus tard le ${frDay(view.due.date)} (${frDay(view.due.extendedDate)} en ligne).` : ''}
        </Text>
        {current.reasons.map((r) => (
          <Text key={r} style={styles.item}>
            {r}
          </Text>
        ))}

        <Text style={styles.section}>Catégories de frais (CGI, annexe IV, art. 4 J)</Text>
        <View style={styles.headRow}>
          <Text style={styles.rank}>Cadre</Text>
          <Text style={styles.label}>Catégorie (origine du montant)</Text>
          <Text style={styles.amount}>Seuil</Text>
          <Text style={styles.amount}>{current.fiscalYear.year}</Text>
          <Text style={styles.amount}>{prevYear}</Text>
        </View>
        {current.categories.map((c) => {
          const p = lineOf(previous, c)
          return (
            <View key={c.category} style={styles.row} wrap={false}>
              <Text style={styles.rank}>{c.frame}</Text>
              <Text style={styles.label}>
                {c.title} ({ORIGIN_TEXT[c.origin]}
                {c.upperBound ? ', majorant' : ''}){c.exceeded ? ' : seuil dépassé' : ''}
              </Text>
              <Text style={styles.amount}>{money(c.thresholdCents)}</Text>
              <Text style={styles.amount}>{money(c.amountCents)}</Text>
              <Text style={styles.amount}>{p ? money(p.amountCents) : ''}</Text>
            </View>
          )
        })}

        <Text style={styles.section}>Cadre I&nbsp;: personnes les mieux rémunérées{t ? ` (${t.persons})` : ''}</Text>
        <View style={styles.headRow}>
          <Text style={styles.rank}>Rang</Text>
          <Text style={styles.label}>Nom, fonction</Text>
          <Text style={styles.amount}>Directes</Text>
          <Text style={styles.amount}>Avantages en nature</Text>
          <Text style={styles.amount}>Total</Text>
        </View>
        {current.bestPaid.length === 0 ? <Text style={styles.item}>Aucun bulletin de paie dans Kledg pour cet exercice.</Text> : null}
        {current.bestPaid.map((p) => (
          <View key={p.id} style={styles.row} wrap={false}>
            <Text style={styles.rank}>{p.rank}</Text>
            <Text style={styles.label}>
              {p.name}
              {p.jobTitle ? `, ${p.jobTitle}` : ''}
            </Text>
            <Text style={styles.amount}>{money(p.directPayCents)}</Text>
            <Text style={styles.amount}>{money(p.benefitsInKindCents)}</Text>
            <Text style={styles.amount}>{money(p.totalCents)}</Text>
          </View>
        ))}
        {current.unattributedPayCents > 0 ? (
          <Text style={styles.item}>Rémunérations du compte 641 sans bulletin de paie dans Kledg, non réparties&nbsp;: {money(current.unattributedPayCents)} €.</Text>
        ) : null}
        {previous && previous.bestPaid.length > 0 ? (
          <>
            <Text style={styles.section}>Cadre I, exercice précédent ({prevYear})</Text>
            {previous.bestPaid.map((p) => (
              <View key={p.id} style={styles.row} wrap={false}>
                <Text style={styles.rank}>{p.rank}</Text>
                <Text style={styles.label}>
                  {p.name}
                  {p.jobTitle ? `, ${p.jobTitle}` : ''}
                </Text>
                <Text style={styles.amount}>{money(p.directPayCents)}</Text>
                <Text style={styles.amount}>{money(p.benefitsInKindCents)}</Text>
                <Text style={styles.amount}>{money(p.totalCents)}</Text>
              </View>
            ))}
          </>
        ) : null}
        <Text style={styles.item}>
          Les remboursements de frais et les allocations versés à ces personnes (CGI, annexe IV, art. 4 K, a) ne sont pas dans la paie de Kledg&nbsp;: ajoutez-les sur le formulaire.
          {t ? ` Seuils : ${money(t.totalPayCents)} € pour l’ensemble, ${money(t.individualPayCents)} € pour l’une d’elles.` : ''}
        </Text>
        {current.inputs.note ? <Text style={styles.item}>Note&nbsp;: {current.inputs.note}</Text> : null}

        {current.form ? (
          <>
            <Text style={styles.section}>{formHeading('2067-SD', current.form)}, en euros</Text>
            <View style={styles.headRow}>
              <Text style={styles.label}>Personne</Text>
              <Text style={styles.amount}>Directes (1)</Text>
              <Text style={styles.amount}>Avantages (3)</Text>
              <Text style={styles.amount}>Total (5)</Text>
              <Text style={styles.amount}>Total (9)</Text>
            </View>
            {current.form.lines.map((l) => (
              <View key={l.id} style={styles.row} wrap={false}>
                <Text style={styles.label}>{l.name}</Text>
                <Text style={styles.amount}>{formatAmount(l.columns[0])}</Text>
                <Text style={styles.amount}>{formatAmount(l.columns[2])}</Text>
                <Text style={styles.amount}>{formatAmount(l.columns[4])}</Text>
                <Text style={styles.amount}>{formatAmount(l.columns[8])}</Text>
              </View>
            ))}
            <View style={styles.row} wrap={false}>
              <Text style={styles.label}>Totaux</Text>
              <Text style={styles.amount}>{formatAmount(current.form.totals[0])}</Text>
              <Text style={styles.amount}>{formatAmount(current.form.totals[2])}</Text>
              <Text style={styles.amount}>{formatAmount(current.form.totals[4])}</Text>
              <Text style={styles.amount}>{formatAmount(current.form.totals[8])}</Text>
            </View>
            <Text style={styles.item}>Cadeaux et réceptions (colonne 10)&nbsp;: {formatAmount(current.form.column10)} €.</Text>
            <Text style={styles.item}>
              Cadre C&nbsp;: frais généraux {formatAmount(current.form.expenses)} €, bénéfice imposable {current.form.taxableProfit === null ? 'inconnu' : `${formatAmount(current.form.taxableProfit)} €`}&nbsp;; exercice précédent, frais généraux{' '}
              {current.form.previousExpenses === null ? 'inconnus' : `${formatAmount(current.form.previousExpenses)} €`}, bénéfice imposable {current.form.previousTaxableProfit === null ? 'inconnu' : `${formatAmount(current.form.previousTaxableProfit)} €`}.
            </Text>
          </>
        ) : null}

        {view.warnings.length > 0 ? <Text style={styles.section}>À vérifier</Text> : null}
        {view.warnings.map((w) => (
          <Text key={w} style={styles.item}>
            {w}
          </Text>
        ))}

        <Text style={styles.section}>Comptes lus</Text>
        {view.accounts
          .filter((a) => a.roots.length > 0)
          .map((a) => (
            <Text key={a.category} style={styles.item}>
              {current.categories.find((c) => c.category === a.category)?.frame ?? ''} : {a.roots.map((r) => `${r.number} ${r.label}`).join(', ')}
            </Text>
          ))}

        <Text style={styles.section}>Sources</Text>
        {view.sources.map((s) => (
          <Text key={s.url} style={styles.item}>
            {s.label}
          </Text>
        ))}
      </Page>
    </Document>
  )
}
