/**
 * Local taxes of a year as a PDF (lib/local-taxes/export-local-taxes.service.tsx):
 * the CFE from the avis, its acompte and balance, the CVAE from the value
 * added of the books, the plafonnement estimate and the deadlines with their
 * status. A worksheet, never an official form.
 */

import React from 'react'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { cfePaymentLabels } from '@/lib/local-taxes/cfe'
import type { LocalTaxesView } from '@/lib/local-taxes/load-local-taxes.service'
import { formatAmount } from '../utils'

const styles = StyleSheet.create({
  page: { padding: 24, fontSize: 8.5, fontFamily: 'Helvetica', backgroundColor: '#ffffff', color: '#000' },
  header: { borderBottom: '1 solid #000', paddingBottom: 4, marginBottom: 8 },
  company: { fontSize: 12, fontWeight: 'bold' },
  meta: { fontSize: 8, marginTop: 2 },
  title: { fontSize: 11, fontWeight: 'bold', marginTop: 6 },
  row: { flexDirection: 'row', borderBottom: '1 solid #d0d0d0', paddingVertical: 2 },
  label: { flex: 1, paddingRight: 4 },
  amount: { width: 90, textAlign: 'right' },
  status: { width: 70, textAlign: 'right' },
  section: { fontSize: 9.5, fontWeight: 'bold', marginTop: 10, marginBottom: 3 },
  item: { fontSize: 8, marginBottom: 2 },
})

const money = (cents: number | null | undefined) => (cents === null || cents === undefined ? 'non connu' : formatAmount(cents / 100))
const frDay = (iso: string) => iso.split('-').reverse().join('/')

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row} wrap={false}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.amount}>{value}</Text>
    </View>
  )
}

export function LocalTaxesPDF({ view, companyName, generatedOn, statusText }: { view: LocalTaxesView; companyName: string; generatedOn: string; statusText: string }) {
  const { cfe, cvae } = view
  const c = cvae.computation
  const payments = cfePaymentLabels(view.year, view.deadlines)
  return (
    <Document title={`Impôts locaux ${view.year} ${companyName}`}>
      <Page size="A4" style={styles.page} wrap>
        <View style={styles.header}>
          <Text style={styles.company}>{companyName}</Text>
          <Text style={styles.title}>Impôts locaux {view.year}&nbsp;: CFE et CVAE</Text>
          <Text style={styles.meta}>Document de travail établi par Kledg le {frDay(generatedOn)}&nbsp;: les déclarations et les paiements se font sur impots.gouv.fr.</Text>
        </View>

        <Text style={styles.section}>Cotisation foncière des entreprises</Text>
        <Row label="Avis d’imposition" value={money(cfe.avis?.totalCents)} />
        <Row label={payments.acompte} value={money(cfe.schedule.acompteCents)} />
        <Row label={payments.balance} value={money(cfe.schedule.balanceCents)} />
        <Row label={`Charge prévue au compte ${cfe.expected.account.code}`} value={money(cfe.expected.cents)} />
        {cfe.minimum.cotisationCents !== null ? <Row label="Cotisation minimum de la commune" value={money(cfe.minimum.cotisationCents)} /> : null}
        {cfe.avis?.baseCents ? <Row label="Base de l’avis" value={money(cfe.avis.baseCents)} /> : null}
        {cfe.check.baseRange ? <Row label={`Base minimum de la tranche ${cfe.minimum.band ?? ''}, fourchette de la commune`.trim()} value={`${money(cfe.check.baseRange.floorCents)} à ${money(cfe.check.baseRange.ceilingCents)}`} /> : null}
        {cfe.check.checks.map((check) => (
          <Text key={check.message} style={styles.item}>
            {check.message}
          </Text>
        ))}
        {cfe.declarations.map((d) => (
          <Text key={`${d.form}:${d.key}:${d.premisesId ?? ''}`} style={styles.item}>
            {d.form === 'C' ? '1447-C-SD' : '1447-M-SD'} au plus tard le {frDay(d.dueOn)}&nbsp;: {d.reason}
          </Text>
        ))}

        <Text style={styles.section}>Cotisation sur la valeur ajoutée des entreprises</Text>
        <Text style={styles.item}>{statusText}</Text>
        <Text style={styles.item}>{cvae.obligation.text}</Text>
        {c && cvae.books ? (
          <>
            <Row label="Chiffre d’affaires" value={money(cvae.books.turnoverCents)} />
            <Row label="Valeur ajoutée retenue" value={money(c.valueAdded.cents)} />
            {cvae.adjustments.map((a) => (
              <Row key={a.id} label={`Ajustement : ${a.label}`} value={money(a.amountCents)} />
            ))}
            <Row label="Taux effectif" value={c.rateLabel} />
            <Row label="CVAE brute" value={money(c.grossCents)} />
            <Row label="Dégrèvement" value={money(c.degrevementCents)} />
            {c.exemptionsCents > 0 ? <Row label="Exonérations (case G)" value={money(c.exemptionsCents)} /> : null}
            {c.reductionCents > 0 ? <Row label="Réduction supplémentaire (case H)" value={money(c.reductionCents)} /> : null}
            <Row label={c.minimumApplied ? 'CVAE, portée à la cotisation minimum (CGI, art. 1586 septies)' : 'CVAE'} value={money(c.cvaeCents)} />
            {c.complementaryCents > 0 ? <Row label="Contribution complémentaire (2025)" value={money(c.complementaryCents)} /> : null}
            <Row label="Total" value={money(c.totalCents)} />
            {c.additionalTaxCents !== null && c.taxable ? (
              <>
                <Row label={`Taxe additionnelle, ${c.additionalTaxRateLabel} de la CVAE (CGI, art. 1600, III), ${c.additionalTaxExempt ? 'exonérée (case J0)' : 'sauf exonération'}`} value={money(c.additionalTaxCents)} />
                <Row label="Total avec la taxe additionnelle" value={money(c.totalWithAdditionalTaxCents)} />
              </>
            ) : null}
            {c.cvaeCents > 0 || c.settlement.instalmentsPaidCents > 0 ? (
              <>
                <Row label="Acomptes versés (1329-DEF, case M)" value={money(c.settlement.instalmentsPaidCents)} />
                <Row label="À payer avec la 1329-DEF (ligne 27)" value={money(c.settlement.toPayCents)} />
                {c.settlement.refundCents > 0 ? <Row label="Excédent restitué (1329-DEF, ligne 28)" value={money(c.settlement.refundCents)} /> : null}
              </>
            ) : null}
          </>
        ) : null}
        {cvae.acomptes.due && cvae.acomptes.eachCents !== null ? (
          <>
            <Row label="Premier acompte 1329-AC (case L)" value={money(cvae.acomptes.eachCents)} />
            {cvae.acomptes.additionalTaxCents !== null ? <Row label="Taxe additionnelle du premier acompte (case M)" value={money(cvae.acomptes.additionalTaxCents)} /> : null}
            <Row label={`Total du relevé de juin (case P)${cvae.acomptes.dispensed ? ' (dispense de paiement : 750 € ou moins)' : cvae.acomptes.dispenseNotChecked ? ' (dispense de 750 € des relevés 2025 et 2026 : à vérifier sur le relevé de l’année)' : ''}`} value={money(cvae.acomptes.totalCents)} />
            {cvae.acomptes.second?.adjusted ? (
              <>
                <Row label="Second acompte dû sur la dernière valeur ajoutée déclarée (case I)" value={money(cvae.acomptes.second.dueCents)} />
                {cvae.acomptes.second.increaseCents > 0 ? <Row label="Ajustement du premier acompte, augmentation (case J)" value={money(cvae.acomptes.second.increaseCents)} /> : null}
                {cvae.acomptes.second.decreaseCents > 0 ? <Row label="Ajustement du premier acompte, diminution (case K)" value={money(cvae.acomptes.second.decreaseCents)} /> : null}
              </>
            ) : null}
            {cvae.acomptes.second ? <Row label={`Total du relevé de septembre (case P)${cvae.acomptes.second.dispensed ? ' (dispense de paiement : 750 € ou moins)' : ''}`} value={money(cvae.acomptes.second.totalCents)} /> : null}
            {cvae.acomptes.complementaryCents !== null ? <Row label="Acompte unique de contribution complémentaire, 15 septembre 2025" value={money(cvae.acomptes.complementaryCents)} /> : null}
          </>
        ) : null}
        {view.plafonnement ? (
          <Row
            label={`Plafonnement en fonction de la valeur ajoutée (estimation${view.plafonnement.minimumCfeCents === null ? ', sans le plancher de la cotisation minimum' : ''})`}
            value={money(view.plafonnement.excessCents)}
          />
        ) : null}

        <Text style={styles.section}>Échéances</Text>
        {view.deadlines.map((d) => (
          <View key={d.id} style={styles.row} wrap={false}>
            <Text style={styles.label}>
              {frDay(d.date)} {d.label}
            </Text>
            <Text style={styles.status}>{d.status.label}</Text>
          </View>
        ))}

        <Text style={styles.section}>Sources</Text>
        {view.sources.map((s) => (
          <Text key={s.url + s.label} style={styles.item}>
            {s.label}
          </Text>
        ))}
      </Page>
    </Document>
  )
}
