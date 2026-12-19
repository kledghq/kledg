/**
 * A payslip as a PDF (lib/payroll/export-payslip.service.tsx), with the
 * mentions of the code du travail (art. R3243-1): the employer, its
 * establishment, APE code and collective agreement, the employee, the
 * period, the hours paid and the payment date, the items of the gross pay,
 * the contributions grouped by risk as the simplified model of art.
 * R3243-2 orders and labels them (lib/payroll/payslip-layout.ts), the net
 * before tax, the prélèvement à la source with its base, rate and amount,
 * the net paid, the montant net social, the total cost, the paid leave
 * taken, the year-to-date amounts and the mention of article R3243-5 to
 * keep it without limit of time.
 */

import React from 'react'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import type { EmployerIdentity } from '@/lib/payroll/employer-identity'
import type { PayslipView } from '@/lib/payroll/pay-period.service'
import { payslipLayout } from '@/lib/payroll/payslip-layout'
import { formatAmount } from '../utils'

export interface PayslipEmployee {
  name: string
  jobTitle: string | null
  employeeNumber: string | null
  nir: string | null
  addressLine: string | null
  postalCode: string | null
  city: string | null
  contractKind: 'permanent' | 'fixed_term' | 'corporate_officer'
  executive: boolean
  startDate: string
  idcc: string | null
  /** The agreement named (C. trav. art. R3243-1, 4°): its name and IDCC; null: none. */
  agreement?: string | null
  /** The employee's classification in the agreement's grid. */
  classification?: string | null
}

const styles = StyleSheet.create({
  page: { padding: 24, fontSize: 8, fontFamily: 'Helvetica', color: '#000' },
  top: { flexDirection: 'row', justifyContent: 'space-between', borderBottom: '1 solid #000', paddingBottom: 6, marginBottom: 6 },
  box: { width: '48%' },
  strong: { fontWeight: 'bold' },
  title: { fontSize: 12, fontWeight: 'bold', marginBottom: 4 },
  section: { fontSize: 9, fontWeight: 'bold', marginTop: 8, marginBottom: 2 },
  head: { flexDirection: 'row', borderBottom: '1 solid #000', paddingVertical: 2, fontWeight: 'bold' },
  row: { flexDirection: 'row', borderBottom: '0.5 solid #d0d0d0', paddingVertical: 1.5 },
  total: { flexDirection: 'row', borderTop: '1 solid #000', paddingVertical: 2, fontWeight: 'bold' },
  label: { flex: 1, paddingRight: 4 },
  cell: { width: 62, textAlign: 'right' },
  rate: { width: 44, textAlign: 'right' },
  net: { flexDirection: 'row', justifyContent: 'space-between', border: '1 solid #000', padding: 4, marginTop: 6, fontSize: 10, fontWeight: 'bold' },
  small: { fontSize: 7, marginTop: 2 },
})

const money = (cents: number | null) => (cents === null || cents === 0 ? '' : formatAmount(cents / 100))
const rate = (bp: number | null) => (bp === null ? '' : `${(bp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 3 })} %`)
const frDay = (iso: string) => iso.split('-').reverse().join('/')

export function PayslipPDF({ payslip, employer, employee, periodLabel, period }: { payslip: PayslipView; employer: EmployerIdentity; employee: PayslipEmployee; periodLabel: string; period: { first: string; last: string } }) {
  const address = employer.establishment?.address ?? employer.headOffice
  const rows = payslipLayout(payslip.lines)
  const reductions = -(rows.find((r) => r.key === 'allegements')?.employerCents ?? 0)
  const ytd = payslip.yearToDate
  return (
    <Document title={`Bulletin de paie ${periodLabel} ${employee.name}`}>
      <Page size="A4" style={styles.page} wrap>
        <Text style={styles.title}>Bulletin de paie, {periodLabel}</Text>
        <View style={styles.top}>
          <View style={styles.box}>
            <Text style={styles.strong}>{employer.name}</Text>
            {address ? <Text>{address.street}</Text> : null}
            {address ? <Text>{`${address.postalCode} ${address.city}`}</Text> : null}
            <Text>SIRET {employer.establishment?.siret ?? employer.siren}</Text>
            <Text>Code APE {employer.establishment?.activityCode ?? employer.activityCode ?? 'non renseigné'}</Text>
            <Text>Convention collective&nbsp;: {employee.agreement ?? (employee.idcc && employee.idcc !== '9999' ? `IDCC ${employee.idcc}` : 'aucune')}</Text>
            <Text>Cotisations versées à l’URSSAF{employer.urssafId ? ` (SIRET ${employer.urssafId})` : ''}</Text>
          </View>
          <View style={styles.box}>
            <Text style={styles.strong}>{employee.name}</Text>
            {employee.addressLine ? <Text>{employee.addressLine}</Text> : null}
            {employee.postalCode || employee.city ? <Text>{[employee.postalCode, employee.city].filter(Boolean).join(' ')}</Text> : null}
            <Text>Emploi&nbsp;: {employee.jobTitle ?? 'non renseigné'}{employee.executive ? ', cadre' : ''}</Text>
            {employee.classification ? <Text>Classification&nbsp;: {employee.classification}</Text> : null}
            <Text>{employee.contractKind === 'corporate_officer' ? 'Mandat social' : employee.contractKind === 'fixed_term' ? 'CDD' : 'CDI'} depuis le {frDay(employee.startDate)}</Text>
            {employee.employeeNumber ? <Text>Matricule {employee.employeeNumber}</Text> : null}
            {employee.nir ? <Text>N° de sécurité sociale {employee.nir}</Text> : null}
            <Text>Période du {frDay(period.first)} au {frDay(period.last)}</Text>
            <Text>Date de paiement&nbsp;: {frDay(payslip.paymentDate)}</Text>
          </View>
        </View>

        <Text style={styles.section}>Rémunération</Text>
        <View style={styles.head}>
          <Text style={styles.label}>Élément</Text>
          <Text style={styles.rate}>Nombre</Text>
          <Text style={styles.cell}>Taux</Text>
          <Text style={styles.cell}>Montant</Text>
        </View>
        {payslip.items.map((i) => (
          <View key={i.key} style={styles.row} wrap={false}>
            <Text style={styles.label}>{i.label}</Text>
            <Text style={styles.rate}>{i.quantity === null ? '' : i.quantity.toLocaleString('fr-FR')}</Text>
            <Text style={styles.cell}>{money(i.rateCents)}</Text>
            <Text style={styles.cell}>{formatAmount(i.amountCents / 100)}</Text>
          </View>
        ))}
        <View style={styles.total}>
          <Text style={styles.label}>Salaire brut</Text>
          <Text style={styles.cell}>{formatAmount(payslip.grossCents / 100)}</Text>
        </View>

        <Text style={styles.section}>Cotisations et contributions</Text>
        <View style={styles.head} fixed>
          <Text style={styles.label}>Libellé</Text>
          <Text style={styles.cell}>Base</Text>
          <Text style={styles.rate}>Taux sal.</Text>
          <Text style={styles.cell}>Part salarié</Text>
          <Text style={styles.rate}>Taux pat.</Text>
          <Text style={styles.cell}>Part employeur</Text>
        </View>
        {rows.map((r) => (
          <View key={r.key} style={styles.row} wrap={false}>
            <Text style={r.level === 'heading' ? { ...styles.label, ...styles.strong } : { ...styles.label, paddingLeft: 8 }}>{r.label}</Text>
            <Text style={styles.cell}>{money(r.baseCents)}</Text>
            <Text style={styles.rate}>{rate(r.employeeRateBp)}</Text>
            <Text style={styles.cell}>{money(r.employeeCents)}</Text>
            <Text style={styles.rate}>{rate(r.employerRateBp)}</Text>
            <Text style={styles.cell}>{money(r.employerCents)}</Text>
          </View>
        ))}
        <View style={styles.total}>
          <Text style={styles.label}>Total des cotisations et contributions</Text>
          <Text style={styles.cell}>{formatAmount(payslip.employeeContributionsCents / 100)}</Text>
          <Text style={styles.rate}> </Text>
          <Text style={styles.cell}>{formatAmount(payslip.employerContributionsCents / 100)}</Text>
        </View>

        <Text style={styles.section}>Net</Text>
        <View style={styles.row}>
          <Text style={styles.label}>Net à payer avant impôt sur le revenu</Text>
          <Text style={styles.cell}>{formatAmount(payslip.netBeforeTaxCents / 100)}</Text>
        </View>
        <View style={styles.head}>
          <Text style={styles.label}>Impôt sur le revenu prélevé à la source</Text>
          <Text style={styles.cell}>Base</Text>
          <Text style={styles.rate}>Taux</Text>
          <Text style={styles.cell}>Montant</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>{payslip.withholdingKind === 'non-resident' ? 'Retenue à la source des non-résidents (CGI, art. 182 A), taux effectif' : payslip.notes.some((n) => n.includes('taux neutre')) ? 'Taux non personnalisé (grille)' : 'Taux personnalisé transmis par l’administration'}</Text>
          <Text style={styles.cell}>{formatAmount(payslip.taxableCents / 100)}</Text>
          <Text style={styles.rate}>{rate(payslip.withholdingRateBp)}</Text>
          <Text style={styles.cell}>{formatAmount(-payslip.withholdingCents / 100)}</Text>
        </View>
        {(
          [
            ['Avantages en nature (non versés)', -payslip.benefitsInKindCents],
            ['Acompte déjà versé', -payslip.advanceCents],
            ...(payslip.exemptItems ?? []).map((i) => [i.label, i.amountCents] as const),
          ] as const
        )
          .filter(([, cents]) => cents !== 0)
          .map(([label, cents]) => (
            <View key={label} style={styles.row}>
              <Text style={styles.label}>{label}</Text>
              <Text style={styles.cell}>{formatAmount(cents / 100)}</Text>
            </View>
          ))}
        <View style={styles.net}>
          <Text>Net payé</Text>
          <Text>{formatAmount(payslip.netPayCents / 100)} €</Text>
        </View>
        {payslip.socialNetCents !== null ? <Text style={styles.small}>Montant net social&nbsp;: {formatAmount(payslip.socialNetCents / 100)} €</Text> : null}
        <Text style={styles.small}>Total versé par l’employeur (salaire brut et cotisations patronales)&nbsp;: {formatAmount(payslip.employerCostCents / 100)} €</Text>
        {reductions > 0 ? <Text style={styles.small}>Allègement de cotisations&nbsp;: {formatAmount(reductions / 100)} €</Text> : null}
        {payslip.leaveDaysTaken > 0 ? <Text style={styles.small}>Congés payés pris dans le mois&nbsp;: {payslip.leaveDaysTaken.toLocaleString('fr-FR')} jours, salaire maintenu.</Text> : null}

        <Text style={styles.section}>Cumuls de l’année</Text>
        <View style={styles.row}>
          <Text style={styles.label}>Brut {formatAmount(ytd.grossCents / 100)} ; net imposable {formatAmount(ytd.taxableCents / 100)} ; impôt prélevé {formatAmount(ytd.withholdingCents / 100)} ; net payé {formatAmount(ytd.netPayCents / 100)}</Text>
        </View>

        {payslip.notes.map((n) => (
          <Text key={n} style={styles.small}>
            {n}
          </Text>
        ))}
        <Text style={{ ...styles.small, marginTop: 8 }}>Dans votre intérêt et pour vous aider à faire valoir vos droits, conservez ce bulletin de paie sans limitation de durée (code du travail, art. R3243-5). Rubrique dédiée au bulletin de paie sur le portail www.service-public.fr.</Text>
      </Page>
    </Document>
  )
}
