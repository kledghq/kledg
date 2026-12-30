/**
 * Signalements d'évènement and annule et remplace of the DSN (cahier
 * technique DSN 2026.1.2: §1.4.3.3 and 1.4.3.4, models p. 120 to 122, usage
 * table of the rubrics). Pure: the writers only.
 */

import { describe, expect, it } from 'vitest'
import { computePayslip, type PayslipInput } from '../compute-payslip'
import type { PayslipView } from '../pay-period.service'
import { END_OF_CONTRACT } from '../dsn/codes'
import { dsnBlocks, parseDsnRubrics } from '../dsn/format'
import { monthlyReplaceableUntil } from '../dsn/deadline'
import { writeDsn, type DsnEmployer, type DsnInput } from '../dsn/write-dsn'
import { writeEndOfContractSignal, writeWorkStoppageSignal, type WorkStoppageFacts, type WorkStoppageSignalInput } from '../dsn/write-signal'

const address = { street: '12 rue de l’Église', postalCode: '69001', city: 'Lyon' }
const employer: DsnEmployer = {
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
}
const employee = { firstName: 'Élodie', lastName: 'Martin', usageName: null, jobTitle: 'Développeuse', employeeNumber: 'M001', nir: '2850375123456', birthDate: '1985-03-12', birthPlace: 'Lyon', birthDepartment: '69', birthCountry: 'FR', addressLine: '3 place Bellecour', postalCode: '69002', city: 'Lyon' }
const PAY_EMPLOYER: PayslipInput['employer'] = { headcount: 5, previousHeadcounts: [5, 5, 4, 3, 2], accidentRateBp: 75, mobilityRateBp: 0, mobilityPopulation: null }

function payslipOf(month: string, endDate: string | null): PayslipView {
  const p = computePayslip({ month, contract: { kind: 'permanent', executive: false, startDate: '2025-09-01', endDate, monthlyGrossCents: 250_000, workingTimeShare: 1, withholdingRateBp: 520 }, employer: PAY_EMPLOYER })
  return { ...p, source: 'kledg', id: 'payslip-1', employeeId: 'employee-1', contractId: 'contract-1', employeeName: 'Élodie Martin', paymentDate: `${month}-28` }
}

const monthly = (endDate: string | null = null): Omit<DsnInput, 'test' | 'orderNumber' | 'createdOn' | 'replaces' | 'employer'> => ({
  month: '2026-03',
  payslips: [
    {
      employee,
      contract: { id: 'contract-1', kind: 'permanent', executive: false, startDate: '2025-09-01', endDate, workingTimeShare: 1, contractNumber: '00001', conventionalStatus: null, pcsEse: '478a', idcc: '1486', endReason: endDate ? '059' : null, fixedTermReason: null, withholdingRateId: '300000123456' },
      payslip: payslipOf('2026-03', endDate),
    },
  ],
})

const rubrics = (content: string) => parseDsnRubrics(content)
const block = (content: string, id: string) => dsnBlocks(rubrics(content)).filter((b) => b.id === id).map((b) => b.values)

const stoppage: WorkStoppageFacts = {
  reason: '01',
  lastWorkedDay: '2026-03-09',
  expectedEndDate: '2026-03-20',
  accidentDate: null,
  subrogation: false,
  subrogationStartDate: null,
  subrogationEndDate: null,
  returnDate: null,
  returnReason: null,
}
const signalInput = (over: Partial<WorkStoppageSignalInput> = {}): WorkStoppageSignalInput => ({
  nature: 'work_stoppage',
  test: true,
  orderNumber: 7,
  createdOn: '2026-03-10',
  employer,
  employee,
  contract: { id: 'contract-1', contractNumber: '00001', startDate: '2025-09-01', covered: false },
  stoppage,
  ...over,
})

describe('DSN mensuelle annule et remplace intégral (CT §1.4.3.3)', () => {
  const base = { ...monthly(), test: true, orderNumber: 9, createdOn: '2026-04-03', employer }

  it('writes a normal DSN as type 01 without S20.G00.05.006', () => {
    const [s20] = block(writeDsn(base).content, 'S20.G00.05')
    expect(s20['002']).toBe('01')
    expect(s20['006']).toBeUndefined()
  })

  it('writes type 03 and names the replaced file: day it was made, JJMMAAAA, then its order number', () => {
    const [s20] = block(writeDsn({ ...base, replaces: { createdOn: '2026-04-02', orderNumber: 8 } }).content, 'S20.G00.05')
    expect(s20['001']).toBe('01')
    expect(s20['002']).toBe('03')
    expect(s20['004']).toBe('9')
    expect(s20['006']).toBe('020420268')
    expect(s20['006']).toMatch(/^(0[1-9]|[1-2][0-9]|3[0-1])(0[1-9]|1[0-2])(19|20)[0-9]{2}(0|[1-9][0-9]*)$/)
  })

  it('allows the replacement until the day before the due date of the DSN (Securite_sociale_r133_14.echeanceDsn of @kledg/law)', () => {
    // Fewer than 50 employees, pay in the month: due on the 15th of the next month.
    expect(monthlyReplaceableUntil('2026-03', 5, '2026-03-28')).toBe('2026-04-14')
    expect(monthlyReplaceableUntil('2026-03', null, null)).toBeNull()
  })
})

describe('Signalement d’arrêt de travail, nature 04 (CT model p. 120)', () => {
  it('carries the employee, the contract and the stoppage, no pay', () => {
    const out = writeWorkStoppageSignal(signalInput())
    const [s20] = block(out.content, 'S20.G00.05')
    expect(s20).toEqual({ '001': '04', '002': '01', '003': '11', '004': '7', '007': '10032026' })
    expect(block(out.content, 'S21.G00.60')).toEqual([{ '001': '01', '002': '09032026', '003': '20032026', '004': '02' }])
    expect(block(out.content, 'S21.G00.40')).toEqual([{ '001': '01092025', '009': '00001', '019': '12345678900012' }])
    for (const absent of ['S21.G00.50', 'S21.G00.51', 'S21.G00.78', 'S21.G00.81', 'S21.G00.20', 'S21.G00.22']) expect(block(out.content, absent)).toEqual([])
    const all = rubrics(out.content)
    expect(all.at(-2)).toEqual({ id: 'S90.G00.90.001', value: String(all.length) })
  })

  it('declares the subrogation and its dates', () => {
    const out = writeWorkStoppageSignal(signalInput({ stoppage: { ...stoppage, subrogation: true, subrogationStartDate: '2026-03-12', subrogationEndDate: '2026-03-20' } }))
    expect(block(out.content, 'S21.G00.60')[0]).toMatchObject({ '004': '01', '005': '12032026', '006': '20032026' })
  })

  it('asks for the day of the accident of a work accident (CCH-11 of S21.G00.60.012)', () => {
    expect(() => writeWorkStoppageSignal(signalInput({ stoppage: { ...stoppage, reason: '06' } }))).toThrow('date de l’accident')
    const out = writeWorkStoppageSignal(signalInput({ stoppage: { ...stoppage, reason: '06', accidentDate: '2026-03-09' } }))
    expect(block(out.content, 'S21.G00.60')[0]['012']).toBe('09032026')
  })

  it('replaces the one sent (type 03), but never cancels it (CCH-13 of S20.G00.05.002)', () => {
    const out = writeWorkStoppageSignal(signalInput({ replaces: { createdOn: '2026-03-10', orderNumber: 7 }, orderNumber: 8 }))
    expect(block(out.content, 'S20.G00.05')[0]).toMatchObject({ '002': '03', '006': '100320267' })
    expect(() => writeWorkStoppageSignal(signalInput({ replaces: { createdOn: '2026-03-10', orderNumber: 7 }, cancel: true }))).toThrow('ne s’annule pas')
  })
})

describe('Signalement de reprise anticipée, nature 05 (CT model p. 121)', () => {
  const back = { ...stoppage, returnDate: '2026-03-16', returnReason: '01' }

  it('declares the return day and reason, without the subrogation', () => {
    const out = writeWorkStoppageSignal(signalInput({ nature: 'work_return', stoppage: { ...back, subrogation: true, subrogationStartDate: '2026-03-12' } }))
    expect(block(out.content, 'S20.G00.05')[0]['001']).toBe('05')
    expect(block(out.content, 'S21.G00.60')).toEqual([{ '001': '01', '002': '09032026', '003': '20032026', '010': '16032026', '011': '01' }])
  })

  it('is refused without a return, or for a return after the expected end', () => {
    expect(() => writeWorkStoppageSignal(signalInput({ nature: 'work_return' }))).toThrow('date et le motif de la reprise')
    expect(() => writeWorkStoppageSignal(signalInput({ nature: 'work_return', stoppage: { ...back, returnDate: '2026-03-23' } }))).toThrow('pas anticipée')
  })
})

describe('Signalement de fin du contrat de travail unique, nature 07 (CT model p. 122)', () => {
  const end = { noticeType: '01', noticeStartDate: '2026-02-16', noticeEndDate: '2026-03-15', notifiedOn: '2026-02-14', lastPaidDay: '2026-03-15' }
  const signal = (over: Partial<Parameters<typeof writeEndOfContractSignal>[0]> = {}) =>
    writeEndOfContractSignal({ test: true, orderNumber: 11, createdOn: '2026-03-16', employer, monthly: monthly('2026-03-15'), end, ...over })

  it('carries the pay of the month of the end, with the rubrics the model allows only', () => {
    const out = signal()
    const ids = rubrics(out.content).map((r) => r.id)
    for (const id of ids) expect(END_OF_CONTRACT.forbidden.has(id)).toBe(false)
    for (const absent of ['S20.G00.08', 'S21.G00.20', 'S21.G00.22', 'S21.G00.23', 'S21.G00.58']) expect(ids.some((id) => id.startsWith(absent))).toBe(false)
    expect(block(out.content, 'S20.G00.05')[0]).toMatchObject({ '001': '07', '002': '01', '004': '11', '010': '01' })
    expect(block(out.content, 'S20.G00.05')[0]['005']).toBeUndefined()
    expect(block(out.content, 'S21.G00.50')[0]['020']).toBe('01')
    expect(block(out.content, 'S21.G00.51').length).toBeGreaterThan(0)
  })

  it('declares the end, the notice and the month of the DSN mensuelle that carries the pay (S21.G00.62, 63)', () => {
    const out = signal()
    expect(block(out.content, 'S21.G00.62')[0]).toMatchObject({ '001': '15032026', '002': '059', '003': '14022026', '006': '15032026', '008': '02', '020': '01032026' })
    expect(block(out.content, 'S21.G00.63')).toEqual([{ '001': '01', '002': '16022026', '003': '15032026' }])
    const ids = rubrics(out.content).map((r) => r.id.slice(0, 10))
    expect(ids.indexOf('S21.G00.63')).toBe(ids.lastIndexOf('S21.G00.62') + 1)
  })

  it('asks for the notice', () => {
    expect(() => signal({ end: { ...end, noticeType: null } })).toThrow('préavis')
  })

  it('is made with the pay of the month the contract ends', () => {
    expect(() => signal({ monthly: monthly('2026-04-30') })).toThrow('ne finit pas en 2026-03')
  })

  it('can be replaced or cancelled (type 04, CCH-13 of S20.G00.05.002)', () => {
    expect(block(signal({ replaces: { createdOn: '2026-03-16', orderNumber: 11 }, orderNumber: 12 }).content, 'S20.G00.05')[0]).toMatchObject({ '002': '03', '006': '1603202611' })
    expect(block(signal({ replaces: { createdOn: '2026-03-16', orderNumber: 11 }, cancel: true }).content, 'S20.G00.05')[0]).toMatchObject({ '002': '04', '006': '1603202611' })
    expect(() => signal({ cancel: true })).toThrow('pas de signalement')
  })
})
