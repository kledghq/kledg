/**
 * Dividend returns as PDFs (lib/dividends/export-dividends.service.tsx):
 * the 2777-SD of a month (each line with its base and amount, the payments
 * it covers, the due day) and the IFU (2561) of a year (a summary, then the
 * copy of each beneficiary). Worksheets, never the official forms: the 2777
 * is filed and paid on impots.gouv.fr, the IFU filed online, by the company.
 */

import React from 'react'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import type { Form2777, Ifu, IfuBeneficiary } from '@/lib/dividends/rules'
import { formatAmount } from '../utils'

const styles = StyleSheet.create({
  page: { padding: 24, fontSize: 8.5, fontFamily: 'Helvetica', backgroundColor: '#ffffff', color: '#000' },
  header: { borderBottom: '1 solid #000', paddingBottom: 4, marginBottom: 8 },
  company: { fontSize: 12, fontWeight: 'bold' },
  meta: { fontSize: 8, marginTop: 2 },
  title: { fontSize: 11, fontWeight: 'bold', marginTop: 6 },
  warning: { fontSize: 8, marginTop: 4, padding: 4, border: '1 solid #000' },
  row: { flexDirection: 'row', borderBottom: '1 solid #d0d0d0', paddingVertical: 2 },
  headRow: { flexDirection: 'row', borderBottom: '1 solid #000', paddingVertical: 2, fontWeight: 'bold' },
  box: { width: 36 },
  label: { flex: 1, paddingRight: 4 },
  amount: { width: 80, textAlign: 'right' },
  section: { fontSize: 9.5, fontWeight: 'bold', marginTop: 10, marginBottom: 3 },
  item: { fontSize: 8, marginBottom: 2 },
})

const money = (cents: number) => formatAmount(cents / 100)
const frDay = (iso: string) => iso.split('-').reverse().join('/')
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
export const monthLabel = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`

export interface DividendsPdfCompany {
  name: string
  siren: string | null
  address: string | null
}

export interface Form2777Payment {
  paidOn: string
  beneficiaryName: string
  grossCents: number
  withheldCents: number
}

function Header({ company, title, generatedOn, note }: { company: DividendsPdfCompany; title: string; generatedOn: string; note: string }) {
  return (
    <View style={styles.header}>
      <Text style={styles.company}>{company.name}</Text>
      <Text style={styles.meta}>
        {company.siren ? `SIREN ${company.siren}` : ''}
        {company.address ? `  ${company.address}` : ''}
      </Text>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.meta}>
        Document de travail établi par Kledg le {frDay(generatedOn)}&nbsp;: {note}
      </Text>
    </View>
  )
}

export function Form2777PDF({ form, payments, company, generatedOn }: { form: Form2777; payments: Form2777Payment[]; company: DividendsPdfCompany; generatedOn: string }) {
  return (
    <Document title={`2777 ${form.month} ${company.name}`}>
      <Page size="A4" style={styles.page} wrap>
        <Header company={company} title={`Déclaration 2777-SD des revenus distribués en ${monthLabel(form.month)}`} generatedOn={generatedOn} note="la déclaration et le paiement se font sur impots.gouv.fr, espace professionnel." />
        <Text style={styles.warning}>À déposer et payer au plus tard le {frDay(form.dueDate)}. Montant total à verser&nbsp;: {money(form.totalCents)} €.</Text>

        <Text style={styles.section}>Lignes de la déclaration</Text>
        <View style={styles.headRow}>
          <Text style={styles.box}>Ligne</Text>
          <Text style={styles.label}>Prélèvement</Text>
          <Text style={styles.amount}>Base</Text>
          <Text style={styles.amount}>Montant</Text>
        </View>
        {form.lines.map((l, i) => (
          <View key={`${l.code}-${i}`} style={styles.row} wrap={false}>
            <Text style={styles.box}>{l.code === 'conventional' ? '' : l.code}</Text>
            <Text style={styles.label}>{l.label}</Text>
            <Text style={styles.amount}>{money(l.baseCents)}</Text>
            <Text style={styles.amount}>{money(l.amountCents)}</Text>
          </View>
        ))}
        <View style={styles.row} wrap={false}>
          <Text style={styles.box}>QR</Text>
          <Text style={styles.label}>Total à verser</Text>
          <Text style={styles.amount} />
          <Text style={styles.amount}>{money(form.totalCents)}</Text>
        </View>
        <Text style={styles.item}>Bases et montants arrondis à l’euro, comme sur le formulaire (millésime {form.millesime}).</Text>
        {form.notice ? <Text style={styles.item}>{form.notice}</Text> : null}

        <Text style={styles.section}>Paiements du mois (brut, retenu au centime)</Text>
        {payments.map((p, i) => (
          <View key={`${p.paidOn}-${i}`} style={styles.row} wrap={false}>
            <Text style={styles.label}>
              {frDay(p.paidOn)} {p.beneficiaryName}
            </Text>
            <Text style={styles.amount}>{money(p.grossCents)}</Text>
            <Text style={styles.amount}>{money(p.withheldCents)}</Text>
          </View>
        ))}

        <Text style={styles.section}>Sources</Text>
        {form.sources.map((s) => (
          <Text key={s.url} style={styles.item}>
            {s.label}
          </Text>
        ))}
      </Page>
    </Document>
  )
}

export interface IfuIdentity {
  /** Address, birth (natural person) or SIRET (legal person), as the company record holds them. */
  lines: string[]
}

function BeneficiaryRecord({ b, identity }: { b: IfuBeneficiary; identity: IfuIdentity | undefined }) {
  return (
    <View wrap={false}>
      <Text style={styles.section}>{b.name}</Text>
      <Text style={styles.item}>
        {b.kind === 'natural' ? 'Personne physique' : 'Personne morale'}, {b.resident ? 'domiciliée en France' : 'domiciliée hors de France'}
      </Text>
      {(identity?.lines ?? []).map((line) => (
        <Text key={line} style={styles.item}>
          {line}
        </Text>
      ))}
      <View style={styles.row}>
        <Text style={styles.label}>Revenus distribués bruts</Text>
        <Text style={styles.amount}>{money(b.grossCents)}</Text>
      </View>
      {b.incomeTaxCents > 0 ? (
        <View style={styles.row}>
          <Text style={styles.label}>Prélèvement forfaitaire non libératoire retenu</Text>
          <Text style={styles.amount}>{money(b.incomeTaxCents)}</Text>
        </View>
      ) : null}
      {b.socialCents > 0 ? (
        <View style={styles.row}>
          <Text style={styles.label}>Prélèvements sociaux retenus</Text>
          <Text style={styles.amount}>{money(b.socialCents)}</Text>
        </View>
      ) : null}
      {b.nonResidentCents > 0 ? (
        <View style={styles.row}>
          <Text style={styles.label}>Retenue à la source (non-résident)</Text>
          <Text style={styles.amount}>{money(b.nonResidentCents)}</Text>
        </View>
      ) : null}
      {b.boxes.map((box) => (
        <View key={box.zone} style={styles.row}>
          <Text style={styles.box}>{box.zone}</Text>
          <Text style={styles.label}>
            {box.label}
            {box.box ? ` (case ${box.box} de la 2042)` : ''}
          </Text>
          <Text style={styles.amount}>{money(box.amountCents)}</Text>
        </View>
      ))}
    </View>
  )
}

/**
 * The IFU of a year: a summary page of every beneficiary for the company
 * (what it files), then one page per beneficiary, the copy given to it.
 * With `only`, the copy of that beneficiary alone.
 */
export function IfuPDF({ ifu, company, generatedOn, identities, only }: { ifu: Ifu; company: DividendsPdfCompany; generatedOn: string; identities: Map<string, IfuIdentity>; only?: IfuBeneficiary }) {
  const copies = only ? [only] : ifu.beneficiaries
  const boxesNote = `Zones de l’IFU${ifu.millesime ? ` (millésime ${ifu.millesime})` : ''}, montants arrondis à l’euro, avec la case de la déclaration de revenus 2042 que chacune préremplit.${ifu.notice ? ` ${ifu.notice}` : ''}`
  return (
    <Document title={`IFU ${ifu.year} ${company.name}`}>
      {only ? null : (
        <Page size="A4" style={styles.page} wrap>
          <Header company={company} title={`IFU (2561) des revenus distribués en ${ifu.year}`} generatedOn={generatedOn} note="la déclaration se dépose en ligne (impots.gouv.fr) ; chaque bénéficiaire en reçoit une copie." />
          <Text style={styles.warning}>À déposer, et la copie à remettre à chaque bénéficiaire, au plus tard le {frDay(ifu.dueDate)}.</Text>
          {ifu.beneficiaries.map((b) => (
            <BeneficiaryRecord key={b.beneficiaryId + b.name} b={b} identity={identities.get(b.shareholderId ?? '')} />
          ))}
          <Text style={styles.item}>{boxesNote}</Text>
          <Text style={styles.section}>Sources</Text>
          {ifu.sources.map((s) => (
            <Text key={s.url} style={styles.item}>
              {s.label}
            </Text>
          ))}
        </Page>
      )}
      {copies.map((b) => (
        <Page key={b.beneficiaryId + b.name} size="A4" style={styles.page} wrap>
          <Header company={company} title={`Imprimé fiscal unique ${ifu.year}, copie du bénéficiaire`} generatedOn={generatedOn} note="montants à reporter sur votre déclaration de revenus s’ils n’y figurent pas déjà." />
          <BeneficiaryRecord b={b} identity={identities.get(b.shareholderId ?? '')} />
          <Text style={styles.item}>{boxesNote}</Text>
        </Page>
      ))}
    </Document>
  )
}
