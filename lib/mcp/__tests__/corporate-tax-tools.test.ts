/**
 * MCP tools of the impôt sur les sociétés (lib/mcp/corporate-tax-tools.ts,
 * lib/mcp/drafts/corporate-tax.ts): get_corporate_tax reads the worksheet
 * with reports:read at every level, amounts in euros, subsidiaries read
 * through the connection's guard; prepare_corporate_tax_entry exists only
 * with kledg:write, checks entries:create and prepares a draft. Services
 * are mocked (lib/corporate-tax/__tests__/corporate-tax.db.test.ts runs
 * them on PostgreSQL). list_company_vehicles reads the register of
 * vehicles with reports:read; save_company_vehicle adds, replaces or
 * removes a vehicle with entries:create, the price in euros. Kledg never
 * files a return.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const guard = vi.hoisted(() => ({
  require: vi.fn(async () => {}),
  requireFullControl: vi.fn(async () => {}),
  companyWhere: vi.fn(async () => ({})),
  companyIds: vi.fn(async () => null),
}))

vi.mock('@/lib/prisma', async () => (await import('@/lib/__tests__/helpers/prisma-mock')).prismaModuleMock())
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn() }))
vi.mock('@/lib/audit', () => ({ writeAuditLog: vi.fn() }))
vi.mock('@/lib/mcp/company-access', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/mcp/company-access')>()),
  companyGuard: () => guard,
}))
vi.mock('@/lib/corporate-tax/load-corporate-tax.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/corporate-tax/load-corporate-tax.service')>()),
  loadCorporateTax: vi.fn(),
}))
vi.mock('@/lib/corporate-tax/prepare-corporate-tax-entries.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/corporate-tax/prepare-corporate-tax-entries.service')>()),
  prepareCorporateTaxEntry: vi.fn(),
}))

vi.mock('@/lib/corporate-tax/vehicle-register.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/corporate-tax/vehicle-register.service')>()),
  loadVehicleRegister: vi.fn(),
  createVehicle: vi.fn(),
  updateVehicle: vi.fn(),
  deleteVehicle: vi.fn(),
}))

vi.mock('@/lib/corporate-tax/export-vehicle-allocation-statement.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/corporate-tax/export-vehicle-allocation-statement.service')>()),
  loadVehicleAllocationStatementView: vi.fn(),
}))

import { registerKledgTools } from '@/lib/mcp/tools'
import { loadVehicleAllocationStatementView } from '@/lib/corporate-tax/export-vehicle-allocation-statement.service'
import { createVehicle, deleteVehicle, loadVehicleRegister, updateVehicle, type VehicleRegisterView, type VehicleRow } from '@/lib/corporate-tax/vehicle-register.service'
import { loadCorporateTax, type CorporateTaxView } from '@/lib/corporate-tax/load-corporate-tax.service'
import { prepareCorporateTaxEntry } from '@/lib/corporate-tax/prepare-corporate-tax-entries.service'
import { writeAuditLog } from '@/lib/audit'
import type { ToolResult } from '@/lib/mcp/tool-result'

type Handler = (args: Record<string, unknown>) => Promise<ToolResult>

function tools(canWrite: boolean) {
  const handlers = new Map<string, Handler>()
  registerKledgTools(
    { registerTool: (name: string, _config: unknown, handler: Handler) => handlers.set(name, handler) } as never,
    { user: { id: 'u1', email: 'a@b.c', name: 'Camille', role: 'user' }, canWrite, canAdmin: false, caller: { kind: 'apiKey', apiKeyId: 'k1' }, executionMode: 'validation' },
  )
  return handlers
}

const parse = (result: ToolResult) => {
  expect(result.isError, result.content[0].text).toBeFalsy()
  return JSON.parse(result.content[0].text)
}

const VIEW = {
  today: '2027-02-10',
  status: 'ready',
  fiscalYears: [{ id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false, filed: false }],
  fiscalYear: { id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31', isClosed: false, filed: false },
  regime: 'simplified',
  formTitle: 'Déclaration 2065-SD et tableau 2033-B-SD (régime simplifié)',
  duration: { months: 12, days: 365 },
  computation: {
    regime: 'simplified',
    lines: [{ id: 'result', kind: 'result', origin: 'books', label: 'Bénéfice comptable de l’exercice', formLine: '312', amountCents: 6_000_040, euros: 60_000, hint: 'Résultat', source: null }],
    accountingResultCents: 6_000_040,
    resultBeforeDeficitsCents: 6_000_000,
    deficits: { known: true, openingCents: 0, capCents: 6_000_000, imputedCents: 0, createdCents: 0, closingCents: 0 },
    taxableProfitCents: 6_000_000,
    eligibility: { eligible: true, turnoverAnnualCents: 50_000_000, turnoverOk: true, capitalPaidUp: true, naturalPersons75: true },
    reducedRate: { applied: true, ceilingCents: 4_250_000, baseCents: 4_250_000, taxCents: 637_500 },
    normalRate: { baseCents: 1_750_000, taxCents: 437_500 },
    corporateTaxCents: 1_075_000,
    ifEligibleCents: null,
    socialContribution: { exempt: true, allowanceCents: 76_300_000, baseCents: 0, cents: 0 },
    creditsCents: 0,
    creditsLostCents: 0,
    carryBack: null,
    totalCents: 1_075_000,
  },
  answers: { capitalPaidUp: { value: true, from: 'answer' }, naturalPersons75: { value: true, from: 'shareholders' }, shareholders: { naturalBp: 10_000, totalBp: 10_000, complete: true } },
  deficits: { openingTypedCents: 0, history: [{ fiscalYearId: 'fy26', year: 2026, openingCents: 0, imputedCents: 0, createdCents: 0, closingCents: 0, basis: 'worksheet', openingTyped: true }] },
  manualLines: [],
  facts: {},
  foreignExpenses: { rows: [], adjustments: [], statement: null },
  form2069Rci: null,
  form2069A: null,
  familyCredit: null,
  overseasCredits: [],
  nonProfessionalAssets: { facts: {}, tax: null },
  parentSubsidiary: [],
  carryBackForm: null,
  article39Waivers: null,
  vehicles: { count: 1, depreciation: { rows: [{ registration: 'AB-123-CD', label: null, priceCents: 4_000_000, capCents: 1_830_000, depreciationCents: 800_000, nonDeductibleCents: 434_000 }], nonDeductibleCents: 434_000, adjustments: [], leased: [], notComputed: [] } },
  partnerInterest: { interestPaidCents: 600_000, averageLoansCents: 10_000_000, averageFrom: 'typed', rateBp: 477, result: { interestAtLimitRateCents: 477_000, deductibleCents: 477_000, nonDeductibleCents: 123_000, capitalAssumedPaidUp: false }, adjustments: [] },
  checks: [{ id: 'drafts', severity: 'ok', title: 'Aucune écriture en brouillon sur l’exercice', detail: 'Toutes validées.' }],
  reliable: true,
  sumptuaryCents: 0,
  refundClaims: [],
  balance: { deadline: { date: '2027-05-18', legalDate: '2027-05-15', id: 'is-solde:2026-12-31' }, acomptesPaid: [], paidCents: 0, balanceCents: 1_075_000, acomptesBookedCents: 0, paidFrom: 'recorded', form: null, contributionsPaid: { socialCents: 0, rentalCents: 0, from: 'none' } },
  rentalIncome: null,
  acomptes: {
    referenceTaxCents: 1_075_000,
    form: { normalBaseCents: 1_750_000, reducedBaseCents: 4_250_000, a01Cents: 109_400, a02Cents: 159_400, a04Cents: 268_800 },
    socialContribution: { baseCents: 0, annualCents: 0, instalmentCents: 0, exempt: true },
    lastAcompteFloorPercent: null,
    exempt: false,
    totalCents: 1_075_200,
    items: [{ number: 1, date: '2027-03-15', legalDate: '2027-03-15', deadlineId: 'is-acompte:2027-12-31:1', amountCents: 268_800, credits: [{ line: 'A10', cents: 68_800 }], creditsCents: 68_800, payableCents: 200_000, reference: 'current', exempt: false, note: 'Un quart de l’impôt de référence.' }],
    rentalContribution: { rentsCents: 2_400_000, grossCents: 60_000, payableCents: 60_000, number: 4 },
    creditsLeftCents: 0,
    exercice: { year: 2027, startDate: '2027-01-01', endDate: '2027-12-31', exists: false, id: null },
    drafts: [{ reference: 'IS-AC-2027-1', status: 'none', entryId: null, entryNumber: null }],
  },
  liasse: { date: '2027-05-04', legalDate: '2027-05-04' },
  charge: { reference: 'IS-2026', status: 'none', entryId: null, entryNumber: null },
  filing: null,
  notFromTheBooks: ['Les opérations qui ne sont pas comptabilisées dans Kledg.'],
  sources: [{ label: 'CGI, art. 219, I', url: 'https://www.legifrance.gouv.fr' }],
} as unknown as CorporateTaxView

beforeEach(() => vi.clearAllMocks())

describe('get_corporate_tax', () => {
  it('checks reports:read and answers the worksheet, the tax and the acomptes in euros', async () => {
    vi.mocked(loadCorporateTax).mockResolvedValue(VIEW)
    const data = parse(await tools(false).get('get_corporate_tax')!({ companyId: 'c1', fiscalYearId: 'fy26' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(loadCorporateTax).toHaveBeenCalledWith('c1', { fiscalYearId: 'fy26', deadline: undefined }, { access: expect.objectContaining({ userId: 'u1' }) })
    expect(data.worksheet[0]).toEqual({ formLine: '312', label: 'Bénéfice comptable de l’exercice', kind: 'result', origin: 'books', amount: 60_000.4, formEuros: 60_000, hint: 'Résultat', memo: null })
    expect(data.tax).toMatchObject({ corporateTax: 10_750, total: 10_750, reducedRate: { applied: true, tax: 6_375 } })
    expect(data.acomptes.items[0]).toMatchObject({ number: 1, amount: 2_688, deadlineId: 'is-acompte:2027-12-31:1' })
    expect(data.balance).toEqual({ deadline: '2027-05-18', acomptesPaid: 0, acomptesPaidFrom: 'recorded', balance: 10_750, acomptesBooked: 0, form2572: null, contributionsPaid: { socialContribution: 0, rentalContribution: 0, from: 'none' } })
    expect(data.rentalIncome).toBeNull()
    expect(data.acomptes).toMatchObject({ form2571: { a01: 1_094, a02: 1_594, a04: 2_688 }, socialContributionInstalment: null, lastAcompteFloorPercent: null })
    expect(data.reviewUrl).toMatch(/\/c1\/impot-societes\?exercice=fy26$/)
    // Credits A07 to A16 set off on the relevé, the rental contribution, the vehicles and the partners' interest
    expect(data.acomptes.items[0]).toMatchObject({ credits: [{ line: 'A10', amount: 688 }], payable: 2_000 })
    expect(data.acomptes.rentalContribution).toEqual({ rents: 24_000, gross: 600, payable: 600, withAcompte: 4 })
    expect(data.vehicles.depreciation.rows[0]).toMatchObject({ registration: 'AB-123-CD', nonDeductible: 4_340 })
    expect(data.partnerInterest).toMatchObject({ interestPaid: 6_000, averageLoans: 100_000, rate: 4.77, result: { nonDeductible: 1_230 } })
  })

  it('refuses an unknown deadline in French', async () => {
    const result = await tools(false).get('get_corporate_tax')!({ companyId: 'c1', deadline: 'tva-ca3:2026-09' })
    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('Échéance inconnue')
    expect(loadCorporateTax).not.toHaveBeenCalled()
  })
})

describe('prepare_corporate_tax_entry', () => {
  it('is absent from a read-only connection', () => {
    expect(tools(false).has('prepare_corporate_tax_entry')).toBe(false)
  })

  it('checks entries:create, prepares the IS charge as a draft and links to it', async () => {
    vi.mocked(prepareCorporateTaxEntry).mockResolvedValue({
      status: 'created',
      reference: 'IS-2026',
      entryId: 'e1',
      entryNumber: 'BR-12',
      lines: [
        { code: '695', label: 'Impôts sur les bénéfices', debitCents: 1_075_000, creditCents: 0 },
        { code: '444', label: 'État - Impôts sur les bénéfices', debitCents: 0, creditCents: 1_075_000 },
      ],
      message: 'Écriture préparée en brouillon.',
    })
    const data = parse(await tools(true).get('prepare_corporate_tax_entry')!({ companyId: 'c1', fiscalYearId: 'fy26', kind: 'charge' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(prepareCorporateTaxEntry).toHaveBeenCalledWith('c1', { kind: 'charge', fiscalYearId: 'fy26' }, { source: 'mcp', access: expect.objectContaining({ userId: 'u1' }) })
    expect(data.lines[0]).toEqual({ account: '695', label: 'Impôts sur les bénéfices', debit: 10_750, credit: 0 })
    expect(data.changes).toEqual({ status: 'created', entryId: 'e1', entryNumber: 'BR-12', reference: 'IS-2026' })
    expect(data.reviewUrl).toMatch(/\/c1\/entries\/e1$/)
    expect(writeAuditLog).toHaveBeenCalledWith('info', expect.stringContaining('prepare_corporate_tax_entry'), expect.objectContaining({ action: 'MCP_WRITE' }))
  })

  it('requires the number of an acompte, and writes no audit entry when nothing changed', async () => {
    const missing = await tools(true).get('prepare_corporate_tax_entry')!({ companyId: 'c1', fiscalYearId: 'fy26', kind: 'acompte' })
    expect(missing.isError).toBe(true)
    expect(missing.content[0].text).toContain('numéro de l’acompte')
    vi.mocked(prepareCorporateTaxEntry).mockResolvedValue({ status: 'unchanged', reference: 'IS-AC-2027-1', entryId: 'e2', entryNumber: 'BR-13', lines: [], message: 'Déjà à jour.' })
    parse(await tools(true).get('prepare_corporate_tax_entry')!({ companyId: 'c1', fiscalYearId: 'fy26', kind: 'acompte', number: 1 }))
    expect(prepareCorporateTaxEntry).toHaveBeenCalledWith('c1', { kind: 'acompte', fiscalYearId: 'fy26', number: 1 }, expect.anything())
    expect(writeAuditLog).not.toHaveBeenCalled()
  })
})

const CAR: VehicleRow = {
  id: 'v1',
  registration: 'AB-123-CD',
  label: 'Berline',
  firstRegistrationDate: '2024-03-01',
  co2Scale: 'wltp',
  co2GramsPerKm: 120,
  fiscalHorsepower: null,
  e85: false,
  pollutantCategory: '1',
  exemption: null,
  usedFrom: '2024-03-01',
  usedTo: null,
  purchasePriceCents: 4_000_000,
  holding: 'owned',
  fixedAssetId: null,
  fixedAssetLabel: null,
  claimantId: null,
  claimantName: null,
  reimbursedKm: {},
  allocation: null,
  rents: [],
}

describe('list_company_vehicles', () => {
  it('checks reports:read and answers the register and the taxes of each year in euros', async () => {
    const register: VehicleRegisterView = {
      today: '2026-12-13',
      vehicles: [CAR],
      years: [
        {
          year: 2026,
          daysInYear: 365,
          lines: [{ vehicleId: 'v1', registration: 'AB-123-CD', label: 'Berline', daysUsed: 365, co2Cents: 18_300, pollutantsCents: 12_515, totalCents: 30_815, co2Exemption: null, pollutantsExemption: null, e85Applied: false, reimbursed: null }],
          notComputed: [],
          co2Cents: 18_300,
          pollutantsCents: 12_515,
          totalCents: 30_815,
          co2Euros: 183,
          pollutantsEuros: 125,
          counts: { wltp: 1, nedc: 0, power: 0, exemptEnergy: 0, exemptOther: 0 },
          reimbursed: null,
          declaration: { month: '2027-01', label: 'En janvier 2027, sur l’annexe 3310-A.' },
        },
      ],
      assets: [],
      claimants: [],
      soleProprietor: false,
      notCovered: ['La taxe incitative des flottes.'],
    }
    vi.mocked(loadVehicleRegister).mockResolvedValue(register)
    const data = parse(await tools(false).get('list_company_vehicles')!({ companyId: 'c1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(data.vehicles[0]).toMatchObject({ registration: 'AB-123-CD', purchasePrice: 40_000 })
    expect(data.years[0]).toMatchObject({ year: 2026, co2: 183, pollutants: 125.15, co2Euros: 183, pollutantsEuros: 125 })
    expect(data.notCovered).toEqual(['La taxe incitative des flottes.'])
    expect(data.reviewUrl).toMatch(/\/c1\/impot-societes\/vehicules$/)
  })
})

describe('get_vehicle_allocation_statement', () => {
  it('checks reports:read and answers the statement of CGI art. 54 bis in euros, with its omissions and fine', async () => {
    vi.mocked(loadVehicleAllocationStatementView).mockResolvedValue({
      fiscalYears: [{ id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' }],
      statement: {
        fiscalYear: { id: 'fy26', year: 2026, startDate: '2026-01-01', endDate: '2026-12-31' },
        required: true,
        rows: [{ vehicleId: 'v1', registration: 'AB-123-CD', label: 'Berline', holding: 'owned', claimantName: null, allocation: null, usedFrom: '2026-01-01', usedTo: '2026-12-31', costCents: 4_000_000, depreciationCents: 800_000, nonDeductibleCents: 434_000, capCents: 1_830_000, rentCents: null }],
        omissions: [{ vehicleId: 'v1', vehicle: 'Berline (AB-123-CD)', missing: 'allocation' }],
        totals: { costCents: 4_000_000, depreciationCents: 800_000, nonDeductibleCents: 434_000, rentCents: 0 },
        fine: { missingCents: 15_000, perOmissionCents: 1_500, omissionsCents: 6_000 },
        sources: [],
      },
    })
    const data = parse(await tools(false).get('get_vehicle_allocation_statement')!({ companyId: 'c1', fiscalYearId: 'fy26' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(loadVehicleAllocationStatementView).toHaveBeenCalledWith('c1', { fiscalYearId: 'fy26' })
    expect(data.statement.rows[0]).toMatchObject({ registration: 'AB-123-CD', nonDeductible: 4_340, cost: 40_000 })
    expect(data.statement.fine).toMatchObject({ missing: 150, perOmission: 15 })
    expect(data.statement.omissions[0].missing).toBe('allocation')
    expect(data.reviewUrl).toMatch(/\/c1\/impot-societes\/vehicules$/)
  })
})

describe('save_company_vehicle', () => {
  it('is absent from a read-only connection', () => {
    expect(tools(false).has('save_company_vehicle')).toBe(false)
  })

  it('checks entries:create, adds a vehicle with its price in euros, replaces and removes one', async () => {
    vi.mocked(createVehicle).mockResolvedValue(CAR)
    const vehicle = { registration: 'AB-123-CD', firstRegistrationDate: '2024-03-01', co2Scale: 'wltp', co2GramsPerKm: 120, pollutantCategory: '1', usedFrom: '2024-03-01', holding: 'owned', purchasePrice: 40_000 }
    const added = parse(await tools(true).get('save_company_vehicle')!({ companyId: 'c1', action: 'save', vehicle }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(createVehicle).toHaveBeenCalledWith('c1', expect.objectContaining({ registration: 'AB-123-CD', purchasePriceCents: 4_000_000 }), { userId: 'u1' })
    expect(added.changes).toMatchObject({ id: 'v1', purchasePrice: 40_000 })
    expect(added.reviewUrl).toMatch(/\/c1\/impot-societes\/vehicules$/)

    vi.mocked(updateVehicle).mockResolvedValue({ ...CAR, co2GramsPerKm: 98 })
    parse(await tools(true).get('save_company_vehicle')!({ companyId: 'c1', action: 'save', vehicleId: 'v1', vehicle: { ...vehicle, co2GramsPerKm: 98 } }))
    expect(updateVehicle).toHaveBeenCalledWith('c1', 'v1', expect.objectContaining({ co2GramsPerKm: 98 }))

    vi.mocked(createVehicle).mockClear()
    const lease = { ...vehicle, holding: 'leased', purchasePrice: undefined, allocation: 'Visites des clients', rents: [{ year: 2026, amount: 4_200 }] }
    parse(await tools(true).get('save_company_vehicle')!({ companyId: 'c1', action: 'save', vehicle: lease }))
    expect(createVehicle).toHaveBeenCalledWith('c1', expect.objectContaining({ allocation: 'Visites des clients', rents: [{ year: 2026, amountCents: 420_000 }] }), { userId: 'u1' })

    vi.mocked(deleteVehicle).mockResolvedValue({ id: 'v1' })
    expect(parse(await tools(true).get('save_company_vehicle')!({ companyId: 'c1', action: 'delete', vehicleId: 'v1' })).changes).toEqual({ deleted: 'v1' })
    expect(deleteVehicle).toHaveBeenCalledWith('c1', 'v1')
  })

  it('refuses in French a delete without its vehicle and a save without its data, or with a field in cents', async () => {
    const noId = await tools(true).get('save_company_vehicle')!({ companyId: 'c1', action: 'delete' })
    expect(noId.isError).toBe(true)
    expect(noId.content[0].text).toContain('Le véhicule à supprimer est requis')
    const noData = await tools(true).get('save_company_vehicle')!({ companyId: 'c1', action: 'save' })
    expect(noData.isError).toBe(true)
    expect(noData.content[0].text).toContain('Les données du véhicule sont requises')
    const cents = await tools(true).get('save_company_vehicle')!({ companyId: 'c1', action: 'save', vehicle: { registration: 'X', purchasePriceCents: 1 } })
    expect(cents.isError).toBe(true)
    expect(createVehicle).not.toHaveBeenCalled()
  })
})
