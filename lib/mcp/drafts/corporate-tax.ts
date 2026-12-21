/**
 * Draft-level tool of the impôt sur les sociétés (docs/impot-societes.md):
 * prepare_corporate_tax_entry prepares, through the service of
 * POST /api/companies/[id]/corporate-tax/entries and with its right
 * (entries:create), the IS charge of a fiscal year (695 / 444) or the
 * payment of an acompte of the next year (444 / 512) as a DRAFT.
 * Idempotent: a matching draft is kept, a stale draft is replaced, a
 * validated entry is never touched. It never validates the entry, never
 * files a return and never pays.
 *
 * save_company_vehicle adds, replaces or removes a vehicle of the register
 * of passenger vehicles, through the services of the routes
 * /api/companies/[id]/corporate-tax/vehicles and with their right.
 */

import { z } from 'zod'
import { ValidationError } from '@/lib/accounting/errors'
import { fromCents } from '@/lib/utils/money'
import { kledgPageUrl } from '@/lib/mcp/tool-meta'
import { companyGuard } from '@/lib/mcp/company-access'
import { mcpGroupAccess } from '@/lib/mcp/corporate-tax-tools'
import { IS_ACCOUNTS, prepareCorporateTaxEntry } from '@/lib/corporate-tax/prepare-corporate-tax-entries.service'
import { CORPORATE_TAX_WRITE } from '@/lib/corporate-tax/permissions'
import { createVehicle, deleteVehicle, updateVehicle, VehicleBodySchema } from '@/lib/corporate-tax/vehicle-register.service'
import { assistantInput, forAssistant, routeBody } from '@/lib/mcp/euros'
import { draftTool, type RegisterDraftTool } from './define'

const { charge: IS_CHARGE, state: IS_STATE, bank: IS_BANK } = IS_ACCOUNTS

const prepareCorporateTaxEntryTool = draftTool({
  name: 'prepare_corporate_tax_entry',
  title: 'Préparer une écriture d’impôt sur les sociétés',
  summary:
    `Prepares as a DRAFT entry, from the worksheet of get_corporate_tax: kind charge, the IS and contribution sociale of the fiscal year (debit ${IS_CHARGE.code}, credit ${IS_STATE.code}, journal OD, last day of the year, reference IS-<year>); kind acompte with its number, the payment of that acompte of the next fiscal year (debit ${IS_STATE.code}, credit ${IS_BANK.code}, journal BQ, on its due date, reference IS-AC-<year>-<n>, in the next fiscal year, which must exist). Idempotent: status unchanged when the draft already matches, replaced when a stale draft was deleted and prepared again, validated when the entry is already validated (nothing changed), nothing when the amount is zero.`,
  never: 'validates or posts an entry, files or submits a return, pays a tax, or changes a validated entry.',
  amounts: 'euros',
  input: {
    fiscalYearId: z.string().min(1).max(100).describe('Fiscal year of the worksheet (get_corporate_tax). For an acompte, the year whose IS is the reference; the entry goes in the next year.'),
    kind: z.enum(['charge', 'acompte']).describe('charge: the IS of the year; acompte: one acompte of the next year.'),
    number: z.number().int().min(1).max(8).optional().describe('Acompte number (1 to 4), required for kind acompte.'),
  },
  permission: CORPORATE_TAX_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args, ctx) {
    if (args.kind === 'acompte' && !args.number) throw new ValidationError('Le numéro de l’acompte est requis')
    const body = args.kind === 'acompte' ? { kind: 'acompte' as const, fiscalYearId: args.fiscalYearId, number: args.number as number } : { kind: 'charge' as const, fiscalYearId: args.fiscalYearId }
    const result = await prepareCorporateTaxEntry(args.companyId, body, { source: 'mcp', access: mcpGroupAccess(ctx.access, companyGuard(ctx.access)) })
    return {
      status: result.status,
      entryId: result.entryId,
      lines: result.lines.map((l) => ({ account: l.code, label: l.label, debit: fromCents(l.debitCents), credit: fromCents(l.creditCents) })),
      changes: { status: result.status, entryId: result.entryId, entryNumber: result.entryNumber, reference: result.reference },
      reviewUrl: kledgPageUrl(args.companyId, result.entryId ? `entries/${result.entryId}` : `impot-societes?exercice=${args.fiscalYearId}`),
      message: result.message,
    }
  },
  audit: (args, result) => (result.status === 'created' || result.status === 'replaced' ? { fiscalYearId: args.fiscalYearId, kind: args.kind, entryId: result.entryId } : null),
})

const saveCompanyVehicleTool = draftTool({
  name: 'save_company_vehicle',
  title: 'Tenir le registre des véhicules de tourisme',
  summary:
    'Register of the passenger vehicles the company uses for its business (list_company_vehicles): action save adds a vehicle, or replaces the vehicle vehicleId with the whole vehicle given; action delete removes vehicleId. Vehicle fields: registration, label, firstRegistrationDate, co2Scale (wltp, nedc or power), co2GramsPerKm (required for wltp and nedc), fiscalHorsepower (required for power), e85, pollutantCategory (E, 1 or most-polluting), exemption (wheelchair, vat-exempt-activity, rental, short-rental, public-transport, agricultural, driving-school-or-competition, or null), usedFrom, usedTo (null while in use), purchasePrice (euros, taxes included), holding (owned, leased, or reimbursed: a car of the président or of an employee whose costs the company bears by mileage allowances, CIBS art. L. 421-95, 2°), fixedAssetId (an owned vehicle, from list_fixed_assets), claimantId (reimbursed: the person of the expense reports whose validated car mileage allowances give the kilometres of each year) and reimbursedKm (reimbursed: kilometres reimbursed in France by year, e.g. {"2026": 18000}, when the allowances are not in Kledg; they win), allocation (the affectation of the vehicle, for the statement of CGI art. 54 bis attached to the return of results: what it is used for and by whom) and rents (leased: the rents borne in each exercice, euros taxes included, e.g. [{"year": 2026, "amount": 4200}], year being the year of the fiscal year from list_fiscal_years). A reimbursed car is taxed by the share of the kilometres of its user (companyBorneVehicleShare, CIBS art. L. 421-110) and the cumulated taxes of the reimbursed cars are lowered by the minoration of art. L. 421-111 (companyBorneVehicleMinoration). The register computes the annual taxes on CO2 and pollutant emissions and the depreciation cap of the corporate tax worksheet.',
  never: 'files a declaration, pays a tax or books an entry.',
  amounts: 'euros',
  units: 'Dates as yyyy-mm-dd.',
  input: {
    action: z.enum(['save', 'delete']),
    vehicleId: z.string().min(1).max(64).optional().describe('The vehicle to replace or delete, from list_company_vehicles; absent to add one.'),
    vehicle: assistantInput(VehicleBodySchema).optional().describe('action save: the whole vehicle.'),
  },
  permission: CORPORATE_TAX_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args, ctx) {
    const reviewUrl = kledgPageUrl(args.companyId, 'impot-societes/vehicules')
    if (args.action === 'delete') {
      if (!args.vehicleId) throw new ValidationError('Le véhicule à supprimer est requis')
      const deleted = await deleteVehicle(args.companyId, args.vehicleId)
      return { changes: { deleted: deleted.id }, reviewUrl, message: 'Véhicule supprimé du registre.' }
    }
    if (!args.vehicle) throw new ValidationError('Les données du véhicule sont requises')
    const body = routeBody(VehicleBodySchema, args.vehicle)
    const saved = args.vehicleId ? await updateVehicle(args.companyId, args.vehicleId, body) : await createVehicle(args.companyId, body, { userId: ctx.access.user.id })
    return { changes: forAssistant(saved), reviewUrl, message: args.vehicleId ? 'Véhicule modifié.' : 'Véhicule ajouté au registre.' }
  },
  audit: (args) => ({ action: args.action, vehicleId: args.vehicleId ?? null }),
})

export function registerCorporateTaxDraftTools(register: RegisterDraftTool): void {
  register(prepareCorporateTaxEntryTool)
  register(saveCompanyVehicleTool)
}
