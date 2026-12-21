/**
 * The DSN mensuelle of Kledg against the cahier technique DSN 2026.1.2
 * (norm P26V01, GIP-MDS) and the URSSAF table of codes types de personnel:
 * line format and encoding of values (CT §3), the count of S90.G00.90.001,
 * the CTP of the bordereau with their qualifiant (921 plafonnée, 920 autre)
 * and the individual codes; then a file read back gives the declared
 * amounts and the year to date Kledg carries into the next months. The
 * versement mobilité (CTP 900, base 57, code 081), the solde of the taxe
 * d'apprentissage (CTP 995, cotisation établissement 076) and the death cover
 * (blocks 15 and 70, base 31, code 059) follow the URSSAF "équivalence DIDA"
 * and the CT checks cited in each test.
 */

import { describe, expect, it } from 'vitest'
import { computePayslip, EMPTY_YEAR_TO_DATE, yearToDateAfterDeclaredMonth, type PayslipInput } from '../compute-payslip'
import type { PayslipView } from '../pay-period.service'
import { centsFromDsnAmount, dsnAmount, dsnBlocks, dsnDate, isoFromDsnDate, parseDsnRubrics } from '../dsn/format'
import { dsnDeadlineOf } from '../dsn/deadline'
import { readDsn } from '../dsn/read-dsn'
import { plainText, writeDsn, type DsnInput } from '../dsn/write-dsn'

const EMPLOYER: PayslipInput['employer'] = { headcount: 5, previousHeadcounts: [5, 5, 4, 3, 2], accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null }
const CONTRACT: PayslipInput['contract'] = { kind: 'permanent', executive: false, startDate: '2025-09-01', endDate: null, monthlyGrossCents: 250_000, workingTimeShare: 1, withholdingRateBp: 520 }

function view(month: string, input: Partial<PayslipInput> = {}): PayslipView {
  const p = computePayslip({ month, contract: CONTRACT, employer: EMPLOYER, ...input })
  return { ...p, source: 'kledg', id: 'payslip-1', employeeId: 'employee-1', contractId: 'contract-1', employeeName: 'Élodie Martin', paymentDate: `${month}-28` }
}

const address = { street: '12 rue de l’Église', postalCode: '69001', city: 'Lyon' }
const input = (payslip: PayslipView, month = '2026-03'): DsnInput => ({
  month,
  test: true,
  orderNumber: 3,
  createdOn: '2026-04-02',
  employer: {
    siren: '123456789',
    name: 'Atelier Martin SAS',
    activityCode: '62.01Z',
    headOffice: address,
    establishment: { siret: '12345678900012', activityCode: '6201Z', address },
    contact: { name: 'Jeanne Dupont', email: 'paie@example.com', phone: '04 72 00 00 00' },
    urssafId: '78861779300013',
    pensionId: '77568850400040',
    paymentIban: 'FR7630006000011234567890189',
    accidentRiskCode: '722ZE',
    accidentRateBp: 75,
  },
  payslips: [
    {
      employee: { firstName: 'Élodie', lastName: 'Martin', usageName: null, jobTitle: 'Développeuse', employeeNumber: 'M001', nir: '2850375123456', birthDate: '1985-03-12', birthPlace: 'Lyon', birthDepartment: '69', birthCountry: 'FR', addressLine: '3 place Bellecour', postalCode: '69002', city: 'Lyon' },
      contract: { id: 'contract-1', kind: 'permanent', executive: false, startDate: '2025-09-01', endDate: null, workingTimeShare: 1, contractNumber: '00001', conventionalStatus: null, pcsEse: '478a', idcc: '1486', endReason: null, fixedTermReason: null, withholdingRateId: '300000123456' },
      payslip,
    },
  ],
})

const valuesOf = (content: string, block: string) => dsnBlocks(parseDsnRubrics(content)).filter((b) => b.id === block).map((b) => b.values)

describe('DSN format (cahier technique §3)', () => {
  it('writes dates as JJMMAAAA and amounts with a dot and two decimals', () => {
    expect(dsnDate('2026-03-31')).toBe('31032026')
    expect(isoFromDsnDate('31032026')).toBe('2026-03-31')
    expect(isoFromDsnDate('31022026')).toBeNull()
    expect(dsnAmount(123_456)).toBe('1234.56')
    expect(dsnAmount(-5)).toBe('-0.05')
    expect(centsFromDsnAmount('-1234.5')).toBe(-123_450)
  })

  it('names the line it cannot read', () => {
    expect(() => parseDsnRubrics("S10.G00.00.001,'Kledg'\nnot a rubric")).toThrow(/Ligne 2/)
  })

  it('upper-cases names without diacritics', () => {
    expect(plainText('Élodie-Anaïs d’Arc', 80)).toBe('ELODIE-ANAIS D ARC')
  })
})

describe('writeDsn, March 2026', () => {
  const payslip = view('2026-03')
  const out = writeDsn(input(payslip))
  const rubrics = parseDsnRubrics(out.content)

  it('counts every line in S90.G00.90.001, S90 lines included', () => {
    expect(out.content.split('\r\n').filter(Boolean)).toHaveLength(rubrics.length)
    expect(valuesOf(out.content, 'S90.G00.90')[0]).toEqual({ '001': String(rubrics.length), '002': '1' })
    expect(out.content.split('\r\n').every((l) => l.length <= 256)).toBe(true)
  })

  it('declares the norm, a test file and the month', () => {
    expect(valuesOf(out.content, 'S10.G00.00')[0]).toMatchObject({ '005': '01', '006': 'P26V01' })
    expect(valuesOf(out.content, 'S20.G00.05')[0]).toMatchObject({ '001': '01', '004': '3', '005': '01032026', '007': '02042026' })
  })

  it('declares CTP 100 on the capped base (921) and the whole pay with the AT rate (920)', () => {
    const ctp = valuesOf(out.content, 'S21.G00.23')
    expect(ctp.find((c) => c['001'] === '100' && c['002'] === '921')).toEqual({ '001': '100', '002': '921', '004': '2500.00' })
    expect(ctp.find((c) => c['001'] === '100' && c['002'] === '920')).toEqual({ '001': '100', '002': '920', '003': '0.75', '004': '2500.00' })
    expect(ctp.find((c) => c['001'] === '260')?.['004']).toBe('2456.25')
    expect(ctp.find((c) => c['001'] === '332')?.['002']).toBe('921') // FNAL under 50 employees
    expect(ctp.find((c) => c['001'] === '959')?.['004']).toBe('2500.00') // formation under eleven
  })

  it('declares the réduction générale under CTP 668 without sign, equal to individual code 018', () => {
    const reduction = payslip.lines.find((l) => l.key === 'reduction-generale-urssaf')
    expect(reduction).toBeDefined()
    const ctp = valuesOf(out.content, 'S21.G00.23').find((c) => c['001'] === '668')
    expect(ctp?.['005']).toBe(dsnAmount(-(reduction?.employerCents ?? 0)))
    const individual = valuesOf(out.content, 'S21.G00.81').find((c) => c['001'] === '018')
    expect(individual?.['004']).toBe(dsnAmount(reduction?.employerCents ?? 0))
  })

  it('sums the URSSAF lines in the bordereau and the payment rounded to the euro', () => {
    const urssaf = payslip.lines.filter((l) => l.collector === 'urssaf').reduce((s, l) => s + l.employeeCents + l.employerCents, 0)
    expect(valuesOf(out.content, 'S21.G00.22')[0]['005']).toBe(dsnAmount(urssaf))
    expect(valuesOf(out.content, 'S21.G00.20')[0]['005']).toBe(dsnAmount(Math.round(urssaf / 100) * 100))
  })

  it('declares the payment, the mandatory remunerations and the PAS at the rate sent', () => {
    expect(valuesOf(out.content, 'S21.G00.50')[0]).toMatchObject({ '002': dsnAmount(payslip.taxableCents), '004': dsnAmount(payslip.netPayCents), '006': '5.20', '007': '01', '008': '300000123456', '009': dsnAmount(payslip.withholdingCents) })
    expect(valuesOf(out.content, 'S21.G00.51').map((r) => r['011'])).toEqual(['001', '002', '003', '010'])
    expect(valuesOf(out.content, 'S21.G00.58')).toEqual([{ '001': '01032026', '002': '31032026', '003': '03', '004': dsnAmount(payslip.socialNetCents ?? 0) }])
    expect(out.warnings.some((w) => w.includes('montant net social'))).toBe(false)
  })

  it('gives no warning on the split of maladie and allocations familiales: Kledg pays from 2026, after the reduced rates are repealed (GAPS 191)', () => {
    expect(payslip.lines.some((l) => l.key === 'maladie')).toBe(true)
    expect(out.warnings.join(' ')).not.toMatch(/907 et 102|codes 075 et 074/)
  })

  it('dates the payment on the last day of the month, or on the payment date of the month (S21.G00.50.001)', () => {
    expect(valuesOf(out.content, 'S21.G00.50')[0]['001']).toBe('31032026')
    const paid = writeDsn({ ...input(payslip), paymentDate: '2026-04-02' })
    expect(valuesOf(paid.content, 'S21.G00.50')[0]['001']).toBe('02042026')
  })

  it('declares the part principale of the taxe d’apprentissage under individual code 130, 0,59 % of the pay', () => {
    const line = payslip.lines.find((l) => l.key === 'taxe-apprentissage')
    expect(line?.employerCents).toBe(Math.round(payslip.grossCents * 0.0059))
    const ta = valuesOf(out.content, 'S21.G00.81').find((r) => r['001'] === '130')
    expect(ta?.['004']).toBe(dsnAmount(line?.employerCents ?? 0))
  })

  it('declares the contribution au dialogue social under CTP 027 and individual code 100, at 0.016 %', () => {
    expect(valuesOf(out.content, 'S21.G00.23').find((c) => c['001'] === '027')).toEqual({ '001': '027', '002': '920', '004': '2500.00' })
    expect(valuesOf(out.content, 'S21.G00.81').find((c) => c['001'] === '100')).toMatchObject({ '004': '0.40', '007': '0.016' })
  })

  it('declares the base salary without hours and the hours paid in an activity block (SIG-13 of S21.G00.51.012; CCH-15 of S21.G00.40.011)', () => {
    expect(valuesOf(out.content, 'S21.G00.51').every((r) => r['012'] === undefined)).toBe(true)
    expect(valuesOf(out.content, 'S21.G00.40')[0]).toMatchObject({ '007': '01', '011': '10', '014': '10' })
    expect(valuesOf(out.content, 'S21.G00.53')).toEqual([{ '001': '01', '002': dsnAmount(Math.round((payslip.workedHours ?? 0) * 100)) }])
    const lines = out.content.split('\r\n')
    const unemployment = lines.findIndex((l) => l === "S21.G00.51.011,'002'")
    expect(lines.slice(unemployment + 2, unemployment + 3)).toEqual(["S21.G00.53.001,'01'"])
  })

  it('refuses a file with what is missing listed', () => {
    const missing = input(payslip)
    missing.employer.urssafId = null
    missing.payslips[0].employee.nir = null
    expect(() => writeDsn(missing)).toThrow(/SIRET de l’URSSAF.*Élodie Martin\s:\sNIR/)
  })

  it('refuses a month outside the norm it writes', () => {
    expect(() => writeDsn({ ...input(payslip), month: '2027-01' })).toThrow(/P26V01/)
  })

  it('asks for the identifier of a rate sent by the DGFiP (CCH-11 of S21.G00.50.008), and writes none for the neutral rate', () => {
    const file = input(payslip)
    file.payslips[0].contract.withholdingRateId = null
    expect(() => writeDsn(file)).toThrow(/Élodie Martin\s:\sidentifiant du taux de prélèvement/)
    const neutral = view('2026-03', { contract: { ...CONTRACT, withholdingRateBp: null } })
    const out = writeDsn({ ...file, payslips: [{ ...file.payslips[0], payslip: neutral }] })
    expect(valuesOf(out.content, 'S21.G00.50')[0]).toMatchObject({ '007': '13' })
    expect(valuesOf(out.content, 'S21.G00.50')[0]['008']).toBeUndefined()
  })

  it('reads the identifier of the rate back', () => {
    expect(readDsn(out.content).individuals[0].payments[0]).toMatchObject({ transmittedRateBp: 520, transmittedRateId: '300000123456' })
  })
})

describe('writeDsn, versement mobilité (CGCT art. L2333-64 and L2333-67)', () => {
  const employer = { ...EMPLOYER, headcount: 20, previousHeadcounts: [20, 20, 20, 20, 20], mobilityRateBp: 295, mobilityPopulation: 2_100_000 }
  const payslip = view('2026-03', { employer })
  const line = payslip.lines.find((l) => l.key === 'versement-mobilite')
  const file = input(payslip)
  file.employer.inseeCode = '75056'
  const out = writeDsn(file)

  it('is computed on the payslip', () => {
    expect(line).toMatchObject({ baseCents: 250_000, employerRateBp: 295, employerCents: 7_375 })
  })

  it('declares CTP 900 with its rate and the INSEE code of the commune (CCH-11 of S21.G00.23.006)', () => {
    expect(valuesOf(out.content, 'S21.G00.23').find((c) => c['001'] === '900')).toEqual({ '001': '900', '002': '920', '003': '2.95', '004': '2500.00', '006': '75056' })
  })

  it('declares base 57 and individual code 081 with the commune and the rate (S21.G00.81.005, .007)', () => {
    expect(valuesOf(out.content, 'S21.G00.78').find((b) => b['001'] === '57')).toMatchObject({ '004': '2500.00' })
    expect(valuesOf(out.content, 'S21.G00.81').find((c) => c['001'] === '081')).toEqual({ '001': '081', '002': '78861779300013', '003': '2500.00', '004': '73.75', '005': '75056', '007': '2.95' })
  })

  it('pays it with the URSSAF', () => {
    const urssaf = payslip.lines.filter((l) => l.collector === 'urssaf').reduce((s, l) => s + l.employeeCents + l.employerCents, 0)
    expect(valuesOf(out.content, 'S21.G00.22')[0]['005']).toBe(dsnAmount(urssaf))
  })

  it('asks for the INSEE code of the commune when it is missing', () => {
    expect(() => writeDsn(input(payslip))).toThrow(/code INSEE de la commune/)
  })
})

describe('writeDsn, solde of the taxe d’apprentissage in the DSN of April (C. trav. art. L6241-2, II)', () => {
  const payslip = view('2026-04')
  const balance = { year: 2025, baseCents: 3_000_000, amountCents: 2_700 }
  const out = writeDsn({ ...input(payslip, '2026-04'), apprenticeshipBalance: balance })

  it('declares the base under CTP 995 and the amount as cotisation établissement 076, attached to 2025', () => {
    expect(valuesOf(out.content, 'S21.G00.23').find((c) => c['001'] === '995')).toEqual({ '001': '995', '002': '920', '004': '30000.00' })
    expect(valuesOf(out.content, 'S21.G00.82')).toEqual([{ '001': '27.00', '002': '076', '003': '01012025', '004': '31122025', '005': '78861779300013' }])
  })

  it('adds it to the URSSAF total and payment', () => {
    const urssaf = payslip.lines.filter((l) => l.collector === 'urssaf').reduce((s, l) => s + l.employeeCents + l.employerCents, 0)
    expect(valuesOf(out.content, 'S21.G00.22')[0]['005']).toBe(dsnAmount(urssaf + 2_700))
  })

  it('writes the establishment blocks in the order of the norm: 11, 82, 20, 22 (CT p. 118)', () => {
    const blocks = dsnBlocks(parseDsnRubrics(out.content)).map((b) => b.id)
    expect(blocks.indexOf('S21.G00.11')).toBeLessThan(blocks.indexOf('S21.G00.82'))
    expect(blocks.indexOf('S21.G00.82')).toBeLessThan(blocks.indexOf('S21.G00.20'))
  })

  it('warns when no pay of the previous year is in Kledg, and ignores a balance outside April', () => {
    expect(writeDsn(input(payslip, '2026-04')).warnings.some((w) => w.includes('aucun bulletin de 2025'))).toBe(true)
    const march = writeDsn({ ...input(view('2026-03')), apprenticeshipBalance: balance })
    expect(valuesOf(march.content, 'S21.G00.82')).toEqual([])
  })
})

describe('writeDsn, prévoyance décès des cadres (ANI of 17 November 2017)', () => {
  const payslip = view('2026-03', { contract: { ...CONTRACT, executive: true } })
  const cover = payslip.lines.find((l) => l.collector === 'prevoyance')
  const file = input(payslip)
  file.payslips[0].contract.executive = true
  file.employer.deathCover = { contractRef: 'PREV-CADRES-01', insurerCode: 'P0942', delegateCode: null }
  const out = writeDsn(file)

  it('declares the adhésion with personnel couvert, after the establishment and before the payments', () => {
    expect(valuesOf(out.content, 'S21.G00.15')).toEqual([{ '001': 'PREV-CADRES-01', '002': 'P0942', '004': '01', '005': '1' }])
    const blocks = dsnBlocks(parseDsnRubrics(out.content)).map((b) => b.id)
    expect(blocks.indexOf('S21.G00.15')).toBe(blocks.indexOf('S21.G00.11') + 1)
  })

  it('affiliates the contract to it (CCH-13 of S21.G00.15.001, CCH-11 of S21.G00.70.013), before its pension block', () => {
    expect(valuesOf(out.content, 'S21.G00.70')).toEqual([{ '012': '1', '013': '1' }])
    const blocks = dsnBlocks(parseDsnRubrics(out.content)).map((b) => b.id)
    expect(blocks.indexOf('S21.G00.70')).toBe(blocks.indexOf('S21.G00.71') - 1)
  })

  it('declares the contribution under base 31 at 0.00 and code 059 with its amount only (CCH-11 of S21.G00.78.004, CCH-12 of S21.G00.81.002 and .003)', () => {
    expect(valuesOf(out.content, 'S21.G00.78').find((b) => b['001'] === '31')).toEqual({ '001': '31', '002': '01032026', '003': '31032026', '004': '0.00', '005': '1', '006': '00001' })
    expect(valuesOf(out.content, 'S21.G00.81').filter((c) => c['001'] === '059')).toEqual([{ '001': '059', '004': dsnAmount(cover?.employerCents ?? 0) }])
  })

  it('asks for the contract and the insurer when they are missing', () => {
    expect(() => writeDsn({ ...file, employer: { ...file.employer, deathCover: null } })).toThrow(/contrat de prévoyance des cadres/)
  })

  it('writes no prévoyance block for an employee who is not a cadre', () => {
    const plain = writeDsn({ ...input(view('2026-03')), employer: { ...file.employer } })
    expect(valuesOf(plain.content, 'S21.G00.15')).toEqual([])
    expect(valuesOf(plain.content, 'S21.G00.70')).toEqual([])
  })
})

describe('writeDsn and readDsn, président of a SASU (mandat social)', () => {
  const officerContract: PayslipInput['contract'] = { kind: 'corporate_officer', office: 'sas_officer', executive: true, startDate: '2026-01-01', endDate: null, monthlyGrossCents: 300_000, workingTimeShare: 1, withholdingRateBp: null }
  const payslip = view('2026-03', { contract: officerContract, employer: { ...EMPLOYER, headcount: 0, previousHeadcounts: [] } })
  const file = input(payslip)
  file.payslips[0].contract = { ...file.payslips[0].contract, kind: 'corporate_officer', executive: true, startDate: '2026-01-01', pcsEse: '231a', idcc: null }
  const out = writeDsn(file)

  it('declares a mandat social without working time (CT p. 185 to 197: nature 80, unit and modalité 99, quotités 0.00)', () => {
    expect(valuesOf(out.content, 'S21.G00.40')[0]).toMatchObject({ '002': '03', '003': '01', '007': '80', '011': '99', '012': '0.00', '013': '0.00', '014': '99' })
    expect(valuesOf(out.content, 'S21.G00.53')).toEqual([])
  })

  it('declares the four remunerations, the unemployment gross at 0.00, and no unemployment contribution', () => {
    expect(valuesOf(out.content, 'S21.G00.51').map((r) => [r['011'], r['013']])).toEqual([['001', '3000.00'], ['002', '0.00'], ['003', '3000.00'], ['010', '3000.00']])
    expect(valuesOf(out.content, 'S21.G00.23').some((c) => ['772', '937'].includes(c['001'] ?? ''))).toBe(false)
    expect(valuesOf(out.content, 'S21.G00.78').some((b) => b['001'] === '07')).toBe(false)
  })

  it('reads the mandate back as a corporate officer, cadre', () => {
    const [individual] = readDsn(out.content).individuals
    expect(individual.contracts).toEqual([expect.objectContaining({ kind: 'corporate_officer', executive: true, startDate: '2026-01-01' })])
    expect(individual.payments[0]).toMatchObject({ grossCents: 300_000, reductionCents: 0 })
  })
})

describe('readDsn, a file read back', () => {
  const payslip = view('2026-03')
  const dsn = readDsn(writeDsn(input(payslip)).content)
  const [individual] = dsn.individuals

  it('reads the month, the SIREN, the employee and the contract', () => {
    expect(dsn).toMatchObject({ month: '2026-03', siren: '123456789', test: true })
    expect(individual.employee).toMatchObject({ nir: '2850375123456', firstName: 'Elodie', lastName: 'Martin', birthDate: '1985-03-12', birthCountry: 'FR', jobTitle: 'Développeuse' })
    expect(individual.contracts).toEqual([expect.objectContaining({ number: '00001', kind: 'permanent', startDate: '2025-09-01', workingTimeShare: 1, pcsEse: '478a', idcc: '1486' })])
  })

  it('reads the declared amounts', () => {
    expect(individual.payments).toHaveLength(1)
    const reduction = -(payslip.lines.find((l) => l.key === 'reduction-generale-urssaf')?.employerCents ?? 0) - (payslip.lines.find((l) => l.key === 'reduction-generale-retraite')?.employerCents ?? 0)
    expect(individual.payments[0]).toMatchObject({
      contractNumber: '00001',
      grossCents: payslip.grossCents,
      basePayCents: 250_000,
      cappedBaseCents: 250_000,
      reductionCents: reduction,
      taxableCents: payslip.taxableCents,
      netPayCents: payslip.netPayCents,
      withholdingCents: payslip.withholdingCents,
      transmittedRateBp: 520,
      socialNetCents: payslip.socialNetCents,
    })
  })
})

describe('dsnDeadlineOf (CSS art. R133-14, R243-6)', () => {
  it('gives the 15th of the next month under 50 employees, moved past a Sunday', () => {
    expect(dsnDeadlineOf('2026-03', 3)).toMatchObject({ dueDate: '2026-04-15', deadline: '2026-04-15', postponed: false })
    expect(dsnDeadlineOf('2026-02', 3)).toMatchObject({ dueDate: '2026-03-15', deadline: '2026-03-16', postponed: true })
  })

  it('gives the 5th from 50 employees, moved past Sunday 5 April and Easter Monday 2026', () => {
    expect(dsnDeadlineOf('2026-03', 60)).toMatchObject({ dueDate: '2026-04-05', deadline: '2026-04-07', postponed: true })
  })

  it('gives the 15th from 50 employees when the pay is paid in the next month', () => {
    expect(dsnDeadlineOf('2026-03', 60, '2026-04-02')).toMatchObject({ dueDate: '2026-04-15' })
    expect(dsnDeadlineOf('2026-03', 60, '2026-03-31')).toMatchObject({ dueDate: '2026-04-05' })
  })

  it('cites its sources, and gives nothing without a headcount', () => {
    expect(dsnDeadlineOf('2026-03', 3)?.sources.length).toBeGreaterThan(0)
    expect(dsnDeadlineOf('2026-03', null)).toBeNull()
  })
})

describe('yearToDateAfterDeclaredMonth', () => {
  it('carries the same ceiling and SMIC of reference as a month computed in Kledg', () => {
    const january = computePayslip({ month: '2026-01', contract: CONTRACT, employer: EMPLOYER })
    const declared = yearToDateAfterDeclaredMonth(EMPTY_YEAR_TO_DATE, {
      month: '2026-01',
      contract: CONTRACT,
      grossCents: january.grossCents,
      basePayCents: january.grossCents,
      restoredPayCents: january.grossCents,
      cappedBaseCents: january.grossCents,
      reductionCents: january.yearToDate.reductionCents,
      overtimeHours: 0,
      overtimeExemptCents: 0,
      taxableCents: january.taxableCents,
      withholdingCents: january.withholdingCents,
      netPayCents: january.netPayCents,
    })
    expect(declared).toEqual(january.yearToDate)
  })

  it('prorates the ceiling of a contract that starts within the month (CSS art. R242-2)', () => {
    const ytd = yearToDateAfterDeclaredMonth(EMPTY_YEAR_TO_DATE, {
      month: '2026-03',
      contract: { kind: 'permanent', startDate: '2026-03-22', endDate: null, workingTimeShare: 1 },
      grossCents: 80_645,
      basePayCents: 80_645,
      restoredPayCents: 80_645,
      cappedBaseCents: 80_645,
      reductionCents: 0,
      overtimeHours: 0,
      overtimeExemptCents: 0,
      taxableCents: 0,
      withholdingCents: 0,
      netPayCents: 0,
    })
    expect(ytd.ceilingsCents).toBe(129_194) // 4 005 € x 10 / 31
  })
})

describe('writeDsn, the codes @kledg/law gives (dsnContributionCodes): forfait social at 20 % and L137-12 contribution', () => {
  // 300 employees for years: the intéressement and the participation bear the forfait social at 20 % (CSS art. L137-15,
  // L137-16); a rupture conventionnelle the employer contribution of 40 % on its excluded part (L137-12).
  const employer = { ...EMPLOYER, headcount: 300, previousHeadcounts: [300, 300, 300, 300, 300] }
  const contract = { ...CONTRACT, endDate: '2026-03-31' }
  const payslip = view('2026-03', { employer, contract, elements: { absenceHours: 0, absenceDays: 0, weeklyOvertimeHours: [], bonusCents: 0, benefitInKindCents: 0, advanceCents: 0, leaveDaysTaken: 0, endIndemnityOwed: true, incentiveBonusCents: 100_000, profitSharingCents: 200_000, terminationIndemnityCents: 1_000_000, terminationConventionalCents: 800_000, terminationKind: 'agreed_termination' } })
  const file = input(payslip)
  file.payslips[0].contract = { ...file.payslips[0].contract, endDate: '2026-03-31', endReason: '059' }
  const out = writeDsn(file)

  it('computes the lines on the payslip', () => {
    expect(payslip.lines.find((l) => l.key === 'forfait-social-interessement')).toMatchObject({ baseCents: 100_000, employerCents: 20_000 })
    expect(payslip.lines.find((l) => l.key === 'forfait-social-participation')).toMatchObject({ baseCents: 200_000, employerCents: 40_000 })
    expect(payslip.lines.find((l) => l.key === 'contribution-patronale-rupture')).toMatchObject({ baseCents: 800_000, employerCents: 320_000 })
  })

  it('declares CTP 012 for the forfait social at 20 % and CTP 719 for the L137-12 contribution, both bases summed', () => {
    const ctp = valuesOf(out.content, 'S21.G00.23')
    expect(ctp.find((c) => c['001'] === '012')).toEqual({ '001': '012', '002': '920', '004': '3000.00' })
    expect(ctp.find((c) => c['001'] === '719')).toEqual({ '001': '719', '002': '920', '004': '8000.00' })
    // The forfait social at 8 % keeps CTP 479 (none here: no prévoyance).
    expect(ctp.some((c) => c['001'] === '479')).toBe(false)
  })

  it('declares base 14 and individual code 071 for each sum, code 093 on the uncapped base', () => {
    expect(valuesOf(out.content, 'S21.G00.78').find((b) => b['001'] === '14')).toMatchObject({ '004': '3000.00' })
    const individual = valuesOf(out.content, 'S21.G00.81')
    expect(individual.filter((c) => c['001'] === '071').map((c) => [c['003'], c['004']])).toEqual([
      ['1000.00', '200.00'],
      ['2000.00', '400.00'],
    ])
    expect(individual.find((c) => c['001'] === '093')).toMatchObject({ '003': '8000.00', '004': '3200.00', '007': '40.00' })
  })

  it('reads them back as URSSAF contributions', () => {
    const read = readDsn(out.content)
    const codes = read.individuals[0].payments[0].contributions.filter((c) => c.code === '071' || c.code === '093')
    expect(codes.map((c) => [c.code, c.collector])).toEqual([
      ['093', 'urssaf'],
      ['071', 'urssaf'],
      ['071', 'urssaf'],
    ])
    expect(read.warnings.join(' ')).not.toMatch(/093/)
  })
})
