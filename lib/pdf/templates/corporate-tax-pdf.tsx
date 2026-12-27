/**
 * Impôt sur les sociétés worksheet as a PDF
 * (lib/corporate-tax/export-corporate-tax.service.tsx): the tax result with
 * the lines of the 2033-B-SD or 2058-A-SD, the IS at its reduced and normal rates, the
 * contribution sociale, the balance and the acomptes of the next year, the
 * checks and what stays to fill by hand. A worksheet, never the official
 * form.
 */

import React from 'react'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import * as Cgi_235_ter_zc from '@kledg/law/Cgi_235_ter_zc'
import { date, percentOf } from '@kledg/law/valeurs'
import type { CorporateTaxView } from '@/lib/corporate-tax/load-corporate-tax.service'
import { releveRows } from '@/lib/corporate-tax/releve-rows'
import { corporateTaxRates } from '@/lib/corporate-tax/rules'
import { heldScope } from '@/lib/law/held'
import { formatAmount } from '../utils'
import { formHeading } from '@/lib/forms/millesime'
import { formatLawDay } from '@/lib/utils/law-format'

const styles = StyleSheet.create({
  page: { padding: 24, fontSize: 8.5, fontFamily: 'Helvetica', backgroundColor: '#ffffff', color: '#000' },
  header: { borderBottom: '1 solid #000', paddingBottom: 4, marginBottom: 8 },
  company: { fontSize: 12, fontWeight: 'bold' },
  meta: { fontSize: 8, marginTop: 2 },
  title: { fontSize: 11, fontWeight: 'bold', marginTop: 6 },
  warning: { fontSize: 8, marginTop: 4, padding: 4, border: '1 solid #000' },
  row: { flexDirection: 'row', borderBottom: '1 solid #d0d0d0', paddingVertical: 2 },
  headRow: { flexDirection: 'row', borderBottom: '1 solid #000', paddingVertical: 2, fontWeight: 'bold' },
  code: { width: 36 },
  label: { flex: 1, paddingRight: 4 },
  amount: { width: 72, textAlign: 'right' },
  origin: { width: 52, textAlign: 'right', color: '#444' },
  section: { fontSize: 9.5, fontWeight: 'bold', marginTop: 10, marginBottom: 3 },
  item: { fontSize: 8, marginBottom: 2 },
})

const ORIGIN = { books: 'Comptes', group: 'Filiales', manual: 'Saisi', total: 'Total' } as const
const money = (cents: number | null) => (cents === null ? 'à calculer' : formatAmount(cents / 100))
const frDay = (iso: string) => iso.split('-').reverse().join('/')
/** A rate in basis points in French: "3,3 %". */
const percent = (bp: number) => `${(bp / 100).toLocaleString('fr-FR', { maximumFractionDigits: 2 })}\u00a0%`

/** Rate of the contribution sociale on the IS on `asOf` (CGI art. 235 ter ZC, Cgi_235_ter_zc.parametresContributionSociale), basis points. */
function socialContributionBp(asOf: string): number {
  heldScope(Cgi_235_ter_zc, 'la contribution sociale sur l’impôt sur les sociétés (CGI, art. 235 ter ZC)', asOf)
  return Math.round(percentOf(Cgi_235_ter_zc.parametresContributionSociale({ dateAppreciationIn: date(asOf) }).taux) * 100)
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row} wrap={false}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.amount}>{value}</Text>
    </View>
  )
}

export function CorporateTaxPDF({ view, companyName, generatedOn }: { view: CorporateTaxView; companyName: string; generatedOn: string }) {
  const c = view.computation
  const fy = view.fiscalYear
  // The rates of the closing day of the exercice (CGI art. 219, I and 235 ter ZC), as the computation applied them.
  const rates = c && fy ? { ...corporateTaxRates(fy.endDate), socialBp: socialContributionBp(fy.endDate) } : null
  return (
    <Document title={`IS ${fy?.year ?? ''} ${companyName}`}>
      <Page size="A4" style={styles.page} wrap>
        <View style={styles.header}>
          <Text style={styles.company}>{companyName}</Text>
          <Text style={styles.title}>Préparation de l’impôt sur les sociétés, exercice {fy?.year}</Text>
          <Text style={styles.meta}>{view.formTitle}</Text>
          {fy ? <Text style={styles.meta}>Exercice du {frDay(fy.startDate)} au {frDay(fy.endDate)}</Text> : null}
          <Text style={styles.meta}>Document de travail établi par Kledg le {frDay(generatedOn)}&nbsp;: la déclaration et les relevés se déposent sur impots.gouv.fr.</Text>
          {!view.reliable ? <Text style={styles.warning}>Des contrôles signalent que les chiffres sont incomplets&nbsp;: voir la liste des contrôles avant de déclarer.</Text> : null}
        </View>

        <Text style={styles.section}>Résultat fiscal</Text>
        <View style={styles.headRow} fixed>
          <Text style={styles.code}>Ligne</Text>
          <Text style={styles.label}>Libellé</Text>
          <Text style={styles.amount}>Comptes</Text>
          <Text style={styles.amount}>À déclarer (€)</Text>
          <Text style={styles.origin}>Origine</Text>
        </View>
        {c?.lines.map((line) => (
          <View key={line.id} style={styles.row} wrap={false}>
            <Text style={styles.code}>{line.formLine ?? ''}</Text>
            <Text style={styles.label}>{line.memo ? `${line.label} (case ${line.memo.formLine}, ${line.memo.label} : ${line.memo.euros})` : line.label}</Text>
            <Text style={styles.amount}>{money(line.amountCents)}</Text>
            <Text style={styles.amount}>{String(line.euros)}</Text>
            <Text style={styles.origin}>{ORIGIN[line.origin]}</Text>
          </View>
        ))}

        {c ? (
          <View>
            <Text style={styles.section}>Impôt sur les sociétés</Text>
            <Row label={`Taux réduit${rates ? ` de ${percent(rates.reducedBp)}` : ''} sur ${money(c.reducedRate.baseCents)} €`} value={money(c.reducedRate.taxCents)} />
            <Row label={`Taux normal${rates ? ` de ${percent(rates.normalBp)}` : ''} sur ${money(c.normalRate.baseCents)} €`} value={money(c.normalRate.taxCents)} />
            <Row label="Impôt sur les sociétés" value={money(c.corporateTaxCents)} />
            <Row label={c.socialContribution.exempt ? 'Contribution sociale (exonérée)' : `Contribution sociale${rates ? ` de ${percent(rates.socialBp)}` : ''}`} value={money(c.socialContribution.cents)} />
            {c.exceptionalContribution?.liable ? <Row label={`Contribution exceptionnelle des grandes entreprises de ${String(c.exceptionalContribution.ratePercent).replace('.', ',')}\u00a0%`} value={money(c.exceptionalContribution.contributionCents)} /> : null}
            <Row label="Crédits d’impôt" value={money(c.creditsCents)} />
            <Row label="Total de l’exercice" value={money(c.totalCents)} />
          </View>
        ) : null}

        {view.form2069Rci ? (
          <View>
            <Text style={styles.section}>{formHeading('2069-RCI-SD', view.form2069Rci, 'Réductions et crédits d’impôt')}</Text>
            {view.form2069Rci.rows.map((row) => (
              <Row key={row.line} label={`${row.label}, cadre ${row.frame}`} value={String(row.amount)} />
            ))}
            <Row label="Total" value={String(view.form2069Rci.total)} />
            {view.form2069Rci.annexRequired ? <Text style={styles.item}>Annexe III des dons à joindre (bénéficiaires, montants, dates, contreparties).</Text> : null}
          </View>
        ) : null}

        {view.familyCredit ? (
          <View>
            <Text style={styles.section}>Crédit d’impôt famille (CGI, art. 244 quater F)</Text>
            <Row label={`${view.familyCredit.childcareRatePercent}\u00a0% des dépenses de garde, ${view.familyCredit.personalServicesRatePercent}\u00a0% des aides aux services à la personne, ${view.familyCredit.trainingAndLeaveRatePercent}\u00a0% des dépenses de formation et de congés, subventions déduites`} value={money(view.familyCredit.creditCents)} />
          </View>
        ) : null}

        {view.form2069A ? (
          <View>
            <Text style={styles.section}>{formHeading('2069-A-SD', view.form2069A, 'Crédit d’impôt recherche et innovation')}</Text>
            {view.form2069A.rows.map((row) => (
              <Row key={row.line} label={`${row.line} ${row.label}${row.computed ? '' : ' (saisi)'}`} value={String(row.amount)} />
            ))}
          </View>
        ) : null}

        {view.foreignExpenses.rows.length > 0 ? (
          <View>
            <Text style={styles.section}>Dépenses payées à l’étranger (CGI, art. 238 A)</Text>
            {view.foreignExpenses.rows.map((row, i) => (
              <Row key={`${row.label}-${i}`} label={`${row.label}${row.deductible ? (row.onStatement ? ', déductible, sur le relevé de l’art. 54 quater' : ', déductible') : ', non déductible, réintégrée'}`} value={money(row.amountCents)} />
            ))}
          </View>
        ) : null}

        {view.nonProfessionalAssets.tax?.due ? (
          <View>
            <Text style={styles.section}>Taxe sur les actifs non professionnels (CGI, art. 235 ter C)</Text>
            {view.nonProfessionalAssets.tax.taxCents === null ? (
              <Text style={styles.warning}>Les trois conditions sont remplies&nbsp;: la base de la taxe n’est pas saisie.</Text>
            ) : (
              <Row label={`Taxe de ${String(view.nonProfessionalAssets.tax.ratePercent).replace('.', ',')}\u00a0% sur ${money(view.nonProfessionalAssets.tax.baseCents ?? 0)} €, ${view.nonProfessionalAssets.tax.filing ? `à payer au plus tard le ${formatLawDay(view.nonProfessionalAssets.tax.filing.paymentDeadline)}${view.nonProfessionalAssets.tax.filing.annexToResultReturn ? ', déclarée sur une annexe à la déclaration de résultat' : ''}` : 'payée avec le solde de l’impôt sur les sociétés'}`} value={money(view.nonProfessionalAssets.tax.taxCents)} />
            )}
          </View>
        ) : null}

        {view.balance ? (
          <View>
            <Text style={styles.section}>Relevé de solde (2572-SD)</Text>
            <Row label={view.balance.paidFrom === 'books' ? 'Acomptes versés pour l’exercice, d’après le compte 444' : 'Acomptes versés pour l’exercice'} value={money(view.balance.paidCents)} />
            <Row
              label={`${view.balance.balanceCents >= 0 ? 'Solde à payer' : 'Excédent à demander en remboursement'}${view.balance.deadline ? `, au plus tard le ${frDay(view.balance.deadline.date)}` : ''}`}
              value={money(Math.abs(view.balance.balanceCents))}
            />
          </View>
        ) : null}

        {view.balance?.form ? (
          <View>
            <Text style={styles.item}>{formHeading('2572-SD', view.balance.form, 'Lignes du relevé')}</Text>
            {view.balance.form.lines
              .filter((line) => line.euros !== 0)
              .map((line) => (
                <Row key={line.code} label={`${line.code} ${line.label}`} value={String(line.euros)} />
              ))}
          </View>
        ) : null}

        {view.carryBackForm ? (
          <View>
            <Text style={styles.section}>{view.carryBackForm.millesime ? formHeading('2039-SD', view.carryBackForm.millesime, 'Report en arrière du déficit') : 'Report en arrière du déficit (2039-SD)'}</Text>
            {view.carryBackForm.notice ? <Text style={styles.warning}>{view.carryBackForm.notice}</Text> : null}
            {view.carryBackForm.rates ? (
              <View>
                <View style={styles.headRow}>
                  <Text style={styles.code}>Ligne</Text>
                  <Text style={styles.label}>Libellé</Text>
                  <Text style={styles.amount}>Taux de {percent(view.carryBackForm.rates.normalBp)}</Text>
                  <Text style={styles.amount}>Taux de {percent(view.carryBackForm.rates.reducedBp)}</Text>
                </View>
                {view.carryBackForm.columns.map((line) => (
                  <View key={line.line} style={styles.row} wrap={false}>
                    <Text style={styles.code}>{line.line}</Text>
                    <Text style={styles.label}>{line.label}</Text>
                    <Text style={styles.amount}>{String(line.normal)}</Text>
                    <Text style={styles.amount}>{String(line.reduced)}</Text>
                  </View>
                ))}
                {view.carryBackForm.boxes.map((box) => (
                  <View key={box.line} style={styles.row} wrap={false}>
                    <Text style={styles.code}>{box.line}</Text>
                    <Text style={styles.label}>{box.label}</Text>
                    <Text style={styles.amount}>{String(box.euros)}</Text>
                  </View>
                ))}
                {view.carryBackForm.split === 'prorata' ? <Text style={styles.item}>Lignes 3 et 5 réparties entre les colonnes au prorata de leur bénéfice.</Text> : null}
              </View>
            ) : null}
            <Text style={styles.item}>
              La créance sert à payer l’impôt des exercices clos du {frDay(view.carryBackForm.useFrom)} au {frDay(view.carryBackForm.refundAfter)}&nbsp;; la part non utilisée est remboursée ensuite.
            </Text>
          </View>
        ) : null}

        {view.acomptes ? (
          <View>
            <Text style={styles.section}>Acomptes de l’exercice {view.acomptes.exercice.year} (2571-SD)</Text>
            {view.acomptes.items.map((item) => (
              <View key={item.number}>
                <Row label={`Acompte n° ${item.number}, le ${frDay(item.date)} : ${item.note}`} value={money(item.amountCents)} />
                {item.releve
                  ? releveRows(item.releve).map((r) => <Row key={`${item.number}-${r.code}`} label={r.code === 'Total' ? `    ${r.label}` : `    ${r.code} ${r.label}`} value={money(r.cents)} />)
                  : null}
              </View>
            ))}
            {!view.acomptes.exempt ? <Row label={`Lignes A01 (${money(view.acomptes.form.a01Cents)} €) et A02 (${money(view.acomptes.form.a02Cents)} €) du relevé, ligne A04`} value={money(view.acomptes.form.a04Cents)} /> : null}
            {!view.acomptes.socialContribution.exempt ? <Row label="Contribution sociale, ligne B03, à chaque échéance" value={money(view.acomptes.socialContribution.instalmentCents)} /> : null}
          </View>
        ) : null}

        {view.refundClaims.length > 0 ? (
          <View>
            <Text style={styles.section}>Créances à demander en remboursement (2572-SD, case 14, et 2573-SD)</Text>
            {view.refundClaims.map((claim) => (
              <View key={claim.id} wrap={false}>
                <Row label={`${claim.label}, exercice clos le ${frDay(claim.closing)}`} value={money(claim.claimCents)} />
                <Text style={styles.item}>{claim.note}</Text>
                {claim.form ? <Text style={styles.item}>{formHeading('2573-SD', claim.form)}&nbsp;: remboursement demandé {String(claim.form.refund)} €.</Text> : null}
              </View>
            ))}
          </View>
        ) : null}

        {view.sumptuaryCents > 0 ? (
          <View>
            <Text style={styles.section}>Dépenses de l’article 39, 4 du CGI</Text>
            <Row label="Montant global soumis à l’approbation des associés (CGI, art. 223 quater)" value={money(view.sumptuaryCents)} />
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
