/**
 * VAT return worksheet as a PDF (lib/vat-returns/export-vat-return.service.tsx):
 * the lines of the CA3 or the CA12 with their box codes, the amounts of the
 * books and the whole euros to type on impots.gouv.fr, the checks and what
 * stays to fill by hand. A worksheet, never the official form.
 */

import React from 'react'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { ca12BoxCodes } from '@kledg/law'
import type { VatReturnView } from '@/lib/vat-returns/load-vat-return.service'
import { VAT_FORMS_MILLESIME } from '@/lib/vat-returns/forms'
import { formatAmount } from '../utils'

/** The line of the 3517-S-SD of the millésime Kledg prepares that the acomptes of the next year are computed on (ca12BoxCodes of @kledg/law, instalmentBaseLine: 57). */
function nextBaseLine(): string {
  const law = ca12BoxCodes(VAT_FORMS_MILLESIME)
  if (!law.available || law.instalmentBaseLine === null) throw new Error(`Kledg ne connaît pas la ligne de la base des acomptes du formulaire 3517-S-SD (millésime ${law.millesime}).`)
  return law.instalmentBaseLine
}
const NEXT_BASE_LINE = nextBaseLine()

const styles = StyleSheet.create({
  page: { padding: 24, fontSize: 8.5, fontFamily: 'Helvetica', backgroundColor: '#ffffff', color: '#000' },
  header: { borderBottom: '1 solid #000', paddingBottom: 4, marginBottom: 8 },
  company: { fontSize: 12, fontWeight: 'bold' },
  meta: { fontSize: 8, marginTop: 2 },
  title: { fontSize: 11, fontWeight: 'bold', marginTop: 6 },
  warning: { fontSize: 8, marginTop: 4, padding: 4, border: '1 solid #000' },
  row: { flexDirection: 'row', borderBottom: '1 solid #d0d0d0', paddingVertical: 2 },
  headRow: { flexDirection: 'row', borderBottom: '1 solid #000', paddingVertical: 2, fontWeight: 'bold' },
  code: { width: 28 },
  box: { width: 32, color: '#444' },
  label: { flex: 1, paddingRight: 4 },
  amount: { width: 62, textAlign: 'right' },
  status: { width: 52, textAlign: 'right', color: '#444' },
  section: { fontSize: 9.5, fontWeight: 'bold', marginTop: 10, marginBottom: 3 },
  item: { fontSize: 8, marginBottom: 2 },
})

const euros = (value: number | null) => (value === null ? '' : String(value))
const books = (cents: number | null) => (cents === null ? '' : formatAmount(cents / 100))
const STATUS = { computed: 'Calculé', entered: 'Saisi', manual: 'À remplir', total: 'Total' } as const

export function VatReturnPDF({ view, companyName, generatedOn }: { view: VatReturnView; companyName: string; generatedOn: string }) {
  const period = view.period
  const computation = view.computation
  return (
    <Document title={`TVA ${period?.label ?? ''} ${companyName}`}>
      <Page size="A4" style={styles.page} wrap>
        <View style={styles.header}>
          <Text style={styles.company}>{companyName}</Text>
          <Text style={styles.title}>Préparation de la déclaration de TVA, {period?.label}</Text>
          <Text style={styles.meta}>{view.formTitle}</Text>
          <Text style={styles.meta}>
            Période du {period?.start.split('-').reverse().join('/')} au {period?.end.split('-').reverse().join('/')}
            {view.deadline ? `, à déposer et payer au plus tard le ${view.deadline.date.split('-').reverse().join('/')}${view.deadline.estimated ? ' (jour indicatif)' : ''}` : ''}
          </Text>
          <Text style={styles.meta}>Document de travail établi par Kledg le {generatedOn.split('-').reverse().join('/')}&nbsp;: la déclaration se dépose sur impots.gouv.fr.</Text>
          {!view.reliable ? <Text style={styles.warning}>Des contrôles signalent que les chiffres sont incomplets&nbsp;: voir la liste des contrôles avant de déclarer.</Text> : null}
        </View>

        <View style={styles.headRow} fixed>
          <Text style={styles.code}>Ligne</Text>
          <Text style={styles.box}>Case</Text>
          <Text style={styles.label}>Libellé</Text>
          <Text style={styles.amount}>Base comptable</Text>
          <Text style={styles.amount}>Taxe comptable</Text>
          <Text style={styles.amount}>Base à déclarer</Text>
          <Text style={styles.amount}>Montant à déclarer</Text>
          <Text style={styles.status}>Origine</Text>
        </View>
        {computation?.lines.map((line) => (
          <View key={`${line.code}-${line.box}`} style={styles.row} wrap={false}>
            <Text style={styles.code}>{line.code}</Text>
            <Text style={styles.box}>{line.box ?? ''}</Text>
            <Text style={styles.label}>{line.label}</Text>
            <Text style={styles.amount}>{books(line.baseCents)}</Text>
            <Text style={styles.amount}>{books(line.amountCents)}</Text>
            <Text style={styles.amount}>{euros(line.base)}</Text>
            <Text style={styles.amount}>{euros(line.amount)}</Text>
            <Text style={styles.status}>{STATUS[line.status]}</Text>
          </View>
        ))}

        {computation?.acomptes ? (
          <View>
            <Text style={styles.section}>Acomptes de l’année suivante</Text>
            <Text style={styles.item}>
              {computation.acomptes.nextDue
                ? `Base (ligne ${NEXT_BASE_LINE}) : ${computation.acomptes.nextBaseEuros} €. ${computation.acomptes.nextInstalments.map((i) => `Acompte de ${i.monthName} (${i.percent}\u00a0%)\u00a0: ${i.euros} €`).join(', ')}.`
                : computation.acomptes.exemptionThresholdEuros !== null
                  ? `Base (ligne ${NEXT_BASE_LINE})\u00a0: ${computation.acomptes.nextBaseEuros} €, sous ${computation.acomptes.exemptionThresholdEuros.toLocaleString('fr-FR')}\u00a0€\u00a0: pas d’acompte l’année suivante.`
                  : computation.acomptes.ruleUnknown
                    ? `Base (ligne ${NEXT_BASE_LINE})\u00a0: ${computation.acomptes.nextBaseEuros} €, acomptes de l’année suivante à calculer\u00a0: Kledg ne connaît pas la règle de cette année.`
                    : `Base (ligne ${NEXT_BASE_LINE})\u00a0: ${computation.acomptes.nextBaseEuros} €, pas d’acompte l’année suivante.`}
            </Text>
          </View>
        ) : null}

        {computation?.acomptes && computation.acomptes.notices3514.length > 0 ? (
          <View wrap={false}>
            <Text style={styles.section}>Avis d’acompte 3514</Text>
            {computation.acomptes.notices3514.map((notice) => (
              <Text key={notice.month} style={styles.item}>
                Acompte de {notice.monthName} ({notice.percent}&nbsp;% de {notice.previousYearVatEuros}&nbsp;€)&nbsp;: ligne 01 {notice.line01}&nbsp;€, ligne 02 {notice.line02}&nbsp;€, ligne 03 à payer {notice.line03}&nbsp;€ (majoration de 5&nbsp;% en cas de retard&nbsp;: {notice.latePenalty}&nbsp;€).
              </Text>
            ))}
          </View>
        ) : null}

        {computation?.annex ? (
          <View wrap={false}>
            <Text style={styles.section}>
              {computation.annex.form === '3310-A' ? 'Annexe 3310-A' : 'Taxes assimilées de la CA12'}&nbsp;: taxes {computation.annex.year} sur les véhicules de tourisme
            </Text>
            {computation.annex.lines.map((line) => (
              <View key={line.line} style={styles.row}>
                <Text style={styles.code}>{line.line}</Text>
                <Text style={styles.box}>{line.box ?? ''}</Text>
                <Text style={styles.label}>{line.label}</Text>
                <Text style={styles.amount}>{books(line.amountCents)}</Text>
                <Text style={styles.amount}>{line.amount}</Text>
              </View>
            ))}
            {computation.annex.notComputed.length > 0 ? <Text style={styles.item}>Véhicules sans tarif connu, non comptés&nbsp;: {computation.annex.notComputed.join(', ')}.</Text> : null}
          </View>
        ) : null}

        {computation?.refund3519 ? (
          <View wrap={false}>
            <Text style={styles.section}>Demande de remboursement de crédit de TVA (3519){computation.refund3519.simulated ? ', simulation sur tout le crédit' : ''}</Text>
            <Text style={styles.item}>
              Crédit (ligne {computation.refund3519.lines.credit})&nbsp;: {computation.refund3519.creditEuros}&nbsp;€. Case R, à reporter ligne {computation.refund3519.lines.request}&nbsp;: {computation.refund3519.boxR}&nbsp;€. Minimum&nbsp;: {computation.refund3519.thresholdEuros}&nbsp;€, demande{' '}
              {computation.refund3519.admissible ? 'recevable' : 'sous le minimum'}. Crédit reporté ligne {computation.refund3519.lines.carried}&nbsp;: {computation.refund3519.carriedForwardEuros}&nbsp;€.
              {computation.refund3519.notarisedMandateRequired ? ' Au-delà de 5 300 €, le mandat d’un représentant doit être un acte authentique.' : ''}
            </Text>
            <Text style={styles.item}>{computation.refund3519.timing}</Text>
          </View>
        ) : null}

        <Text style={styles.section}>Contrôles</Text>
        {view.checks.map((check) => (
          <View key={check.id} wrap={false}>
            <Text style={styles.item}>
              {check.severity === 'blocking' ? '[À corriger] ' : check.severity === 'warning' ? '[À vérifier] ' : check.severity === 'info' ? '[Information] ' : '[OK] '}
              {check.title}. {check.detail}
            </Text>
            {(check.items ?? []).map((item) => (
              <Text key={item} style={styles.item}>
                {'    '}
                {item}
              </Text>
            ))}
          </View>
        ))}

        <Text style={styles.section}>Ce que Kledg ne peut pas savoir</Text>
        {view.notFromTheBooks.map((text) => (
          <Text key={text} style={styles.item}>
            - {text}
          </Text>
        ))}

        <Text style={styles.section}>Sources</Text>
        {view.sources.map((source) => (
          <Text key={source.url} style={styles.item}>
            {source.label}&nbsp;: {source.url}
          </Text>
        ))}
      </Page>
    </Document>
  )
}
