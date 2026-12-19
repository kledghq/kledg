/**
 * A declaration of CFE (1447-C-SD or 1447-M-SD) as a PDF worksheet
 * (lib/local-taxes/cfe-declaration.service.tsx): why it is due and by when,
 * the company, each establishment with its premises, the turnover of
 * reference and the band of the minimum base, the fields of the form, what
 * to complete. A worksheet: the company files the form with its service des
 * impôts des entreprises; Kledg never files.
 */

import React from 'react'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import type { CfeDeclarationWorksheet } from '@/lib/local-taxes/cfe-declaration.service'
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
  label: { flex: 1, paddingRight: 4 },
  section: { fontSize: 9.5, fontWeight: 'bold', marginTop: 10, marginBottom: 3 },
  name: { fontSize: 9, fontWeight: 'bold', marginTop: 6 },
  item: { fontSize: 8, marginBottom: 2 },
})

const frDay = (iso: string) => iso.split('-').reverse().join('/')
const euros = (cents: number | null) => (cents === null ? 'inconnu' : `${formatAmount(cents / 100)} €`)
/** A headcount of the 1447, decimals with a comma (the 1447-C counts the employees of the year prorated). */
const headcount = (n: number) => String(n).replace('.', ',')

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text>{value}</Text>
    </View>
  )
}

export function CfeDeclarationPDF({ worksheet: w, generatedOn }: { worksheet: CfeDeclarationWorksheet; generatedOn: string }) {
  const t = w.turnover
  return (
    <Document title={`CFE ${w.formName} ${w.year} ${w.company.name}`}>
      <Page size="A4" style={styles.page} wrap>
        <View style={styles.header}>
          <Text style={styles.company}>{w.company.name}</Text>
          <Text style={styles.meta}>{w.company.siren ? `SIREN ${w.company.siren}` : 'SIREN à renseigner'}</Text>
          <Text style={styles.title}>
            Cotisation foncière des entreprises&nbsp;: {w.formName} ({w.year})
          </Text>
          <Text style={styles.meta}>Document de travail établi par Kledg le {frDay(generatedOn)}&nbsp;: la déclaration se dépose auprès du service des impôts des entreprises&nbsp;; Kledg ne l’envoie pas.</Text>
        </View>
        <Text style={styles.warning}>
          {w.events.length > 0 ? w.events.map((e) => e.reason).join(' ') : w.form === 'M' ? `Aucun changement de locaux enregistré en ${w.year} : précisez le changement déclaré (activité, exonération, surface).` : `Aucune création d’établissement enregistrée en ${w.year}.`}
          {w.dueOn ? ` À déposer au plus tard le ${frDay(w.dueOn)}.` : ''} Elle sert à établir la CFE de {w.taxYear}.
        </Text>

        <Text style={styles.section}>Société</Text>
        <Field label="Dénomination" value={w.company.name} />
        <Field label="SIREN" value={w.company.siren ?? 'à renseigner'} />
        <Field label="Siège" value={w.company.address ?? 'à renseigner'} />
        <Field label="Activité (code APE)" value={w.company.activityCode ?? 'à renseigner'} />
        {w.company.foundationDate ? <Field label="Date de création" value={frDay(w.company.foundationDate)} /> : null}

        <Text style={styles.section}>Établissements au 31 décembre {w.year}</Text>
        {w.establishments.length === 0 ? <Text style={styles.item}>Aucun local enregistré sur la page Locaux.</Text> : null}
        {w.establishments.map((e) => (
          <View key={e.label} wrap={false}>
            <Text style={styles.name}>{e.label}</Text>
            <Field label="Base de la CFE" value={e.base} />
            {e.premises.map((p) => (
              <View key={p.id}>
                <Field label={`${p.label} : adresse`} value={p.address} />
                <Field label="Mode d’occupation" value={p.occupancy} />
                <Field label="Occupé" value={p.endOn ? `du ${frDay(p.startOn)} au ${frDay(p.endOn)}` : `depuis le ${frDay(p.startOn)}`} />
                <Field label="Surface" value={p.surface} />
                <Field label="Surfaces par usage (lignes 8 à 15)" value={p.areaByUse} />
                <Field label="Identifiant du local" value={p.localId} />
              </View>
            ))}
          </View>
        ))}

        <Text style={styles.section}>Chiffre d’affaires de référence</Text>
        <Field label={`Chiffre d’affaires hors taxes ${t.referenceYear}`} value={euros(t.turnoverCents)} />
        <Field label="Ramené à douze mois" value={t.twelveMonthsEuros === null ? 'inconnu' : `${formatAmount(t.twelveMonthsEuros)} €`} />
        <Field label="Cotisation minimum" value={t.exemptFromMinimum === null ? 'inconnue' : t.exemptFromMinimum ? 'exonérée (chiffre d’affaires de 5 000 € ou moins)' : `due, tranche ${t.band ?? ''} : base fixée par la commune entre ${euros(t.baseFloorCents)} et ${euros(t.baseCeilingCents)}`} />
        {t.millesime ? <Field label="Formulaire de référence" value={formHeading(w.form === 'C' ? '1447-C-SD' : '1447-M-SD', t.millesime)} /> : null}

        {w.cadres ? (
          <>
            <Text style={styles.section}>Cadres A3 et B1</Text>
            {w.cadres.origin ? <Field label="Origine de l’activité (A3)" value={w.cadres.origin === 'creation' ? 'création d’entreprise' : 'début d’activité d’un nouvel établissement'} /> : null}
            {w.cadres.created !== null ? <Field label="Colonne du cadre B1" value={w.cadres.created ? 'entreprise créée' : 'entreprise existante'} /> : null}
            {w.form === 'M' ? <Field label="Motifs du dépôt" value={w.cadres.reasons.length > 0 ? w.cadres.reasons.map((r) => r.label).join(', ') : 'à cocher sur le formulaire'} /> : null}
            <Field label={w.form === 'C' ? 'Salariés de l’année, au prorata du temps de travail (hors mandataire social)' : 'Salariés au 31 décembre (hors mandataire social)'} value={headcount(w.cadres.employees)} />
            <Field label="Dont apprentis" value={headcount(w.cadres.apprentices)} />
            <Field label="Dont travailleurs handicapés (moyenne annuelle)" value={String(w.cadres.disabled)} />
            {w.cadres.b2 ? (
              <Field
                label="Établissement principal (B2)"
                value={
                  w.cadres.b2.from === 'registered-office'
                    ? `${w.cadres.b2.principal ? 'oui' : 'non'}, d’après la commune du siège : à vérifier, salariés de l’établissement à indiquer`
                    : w.cadres.b2.employees === null
                      ? 'oui'
                      : `oui, ${headcount(w.cadres.b2.employees)} salarié${w.cadres.b2.employees >= 2 ? 's' : ''}`
                }
              />
            ) : null}
            {w.cadres.checks && !w.cadres.checks.propertiesConsistent ? <Field label="Surfaces par usage" value="à revoir : leur somme ne fait pas la surface totale" /> : null}
          </>
        ) : null}

        <Text style={styles.section}>Rubriques à remplir</Text>
        {w.fields.map((f) => (
          <Text key={f} style={styles.item}>
            {f}
          </Text>
        ))}
        {w.missing.length > 0 ? <Text style={styles.section}>À compléter</Text> : null}
        {w.missing.map((m) => (
          <Text key={m} style={styles.item}>
            {m}
          </Text>
        ))}
        <Text style={styles.section}>Sources</Text>
        {w.sources.map((s) => (
          <Text key={s.label} style={styles.item}>
            {s.label}
          </Text>
        ))}
      </Page>
    </Document>
  )
}
