/**
 * Draft-level tools (kledg:write) of three small obligations:
 * - save_loan / delete_loan: POST, PUT and DELETE /api/companies/[id]/loans
 *   (the loans register of the 2062, docs/emprunts-2062.md);
 * - save_premises / delete_premises: POST, PUT and DELETE .../premises
 *   (the premises of the DECLOYER, docs/locaux-decloyer.md);
 * - save_supplier_vigilance: PUT .../vigilance/suppliers/[tiersId];
 *   save_vigilance_document: POST .../vigilance/documents (the file in
 *   base64); delete_vigilance_document: DELETE .../vigilance/documents/[id]
 *   (docs/vigilance.md);
 * - save_other_tax_facts: PUT .../other-taxes (the facts the books do not
 *   hold for the other taxes, docs/taxes-diverses.md);
 * - save_tgap_facts: PUT .../other-taxes/tgap (the activity, quantities and
 *   indexed rates of the TGAP and the taxes on waste of a year).
 * None books, files or sends anything.
 */

import { z } from 'zod'
import { ValidationError } from '@/lib/accounting/errors'
import { assertFileSize } from '@/lib/api/files'
import { assistantShape, forAssistant, routeBody } from '@/lib/mcp/euros'
import { kledgPageUrl } from '@/lib/mcp/tool-meta'
import { RECEIPT_MAX_BYTES } from '@/lib/receipts/file-type'
import { createLoan, deleteLoan, updateLoan } from '@/lib/loans/manage-loans.service'
import { LOANS_WRITE } from '@/lib/loans/permissions'
import { LoanBodySchema } from '@/lib/loans/schemas'
import { createPremises, deletePremises, updatePremises } from '@/lib/premises/manage-premises.service'
import { PREMISES_WRITE } from '@/lib/premises/permissions'
import { PremisesBodySchema } from '@/lib/premises/schemas'
import { saveOtherTaxFacts } from '@/lib/other-taxes/load-other-taxes.service'
import { OTHER_TAXES_WRITE } from '@/lib/other-taxes/permissions'
import { OtherTaxFactsBodySchema } from '@/lib/other-taxes/schemas'
import { TgapBodySchema } from '@/lib/other-taxes/tgap'
import { saveTgapFacts } from '@/lib/other-taxes/tgap.service'
import { addVigilanceDocument, deleteVigilanceDocument, saveSupplierVigilance } from '@/lib/vigilance/manage-vigilance.service'
import { VIGILANCE_WRITE } from '@/lib/vigilance/permissions'
import { SupplierVigilanceBodySchema, VigilanceDocumentFieldsSchema } from '@/lib/vigilance/schemas'
import { draftTool, type RegisterDraftTool } from './define'

const id = (what: string) => z.string().min(1).max(64).describe(what)

const saveLoanTool = draftTool({
  name: 'save_loan',
  title: 'Enregistrer un prêt reçu',
  summary:
    'Records a loan the company received in its loans register (the 2062 is prepared from it), or replaces one (loanId from get_loans): kind (bank, associate-current-account, associate-loan, other-loan), lender name and address, intermediary if any, account of the books (164..., 168..., 455...), date of the contract, principal, rate in basis points, duration in months, repayment (constant-instalments, linear, in-fine, on-demand), first repayment, other conditions, lenderLink (related: an enterprise related to the company, CGI art. 39, 12; associate: an enterprise that is an associée without being related; other: a natural person, a bank, a third party; for CGI art. 212, I, which get_corporate_tax then applies) and marketRate (the market rate the company justifies, in percent). Read the result with get_loans.',
  never: 'books an entry, files the 2062 or moves money.',
  amounts: 'euros',
  input: { loanId: id('The loan to replace, from get_loans; omit to add one.').optional(), ...assistantShape(LoanBodySchema) },
  permission: LOANS_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args, ctx) {
    const { companyId, loanId, ...body } = args
    const parsed = routeBody(LoanBodySchema, body)
    const saved = loanId ? await updateLoan(companyId, loanId, parsed) : await createLoan(companyId, parsed, { userId: ctx.access.user.id })
    return { changes: { loanId: saved.id, created: !loanId }, reviewUrl: kledgPageUrl(companyId, 'emprunts'), message: loanId ? 'Prêt modifié.' : 'Prêt enregistré.' }
  },
  audit: (args, result) => ({ loanId: (result.changes as { loanId: string }).loanId }),
})

const deleteLoanTool = draftTool({
  name: 'delete_loan',
  title: 'Supprimer un prêt du registre',
  summary: 'Removes a loan from the loans register (loanId from get_loans). The entries of the books do not change.',
  never: 'deletes an entry or files anything.',
  amounts: 'none',
  input: { loanId: id('The loan, from get_loans.') },
  permission: LOANS_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args) {
    await deleteLoan(args.companyId, args.loanId)
    return { changes: { loanId: args.loanId, deleted: true }, reviewUrl: kledgPageUrl(args.companyId, 'emprunts'), message: 'Prêt supprimé.' }
  },
  audit: (args) => ({ loanId: args.loanId }),
})

const savePremisesTool = draftTool({
  name: 'save_premises',
  title: 'Enregistrer un local',
  summary:
    'Records a premises the company occupies (the DECLOYER is prepared from it), or replaces one (premisesId from get_premises): name, street, postal code, city, occupancy (lease, sublease, domiciliation, owned, free), lessor, local identifier (10 characters, on the CFE notice), surface in m², entry and exit days, annual rent excluding charges and taxes (null: Kledg proposes the rent booked), rent account, and realEstate: the right on owned premises, market value on 1 January and own business use (taxe de 3 %), dwelling with its last change of occupation and last declaration, vacancy, Île-de-France district and surfaces, avis by roll received (year, tax, amount, date of mise en recouvrement, day paid) works (completion and filing days, and permit for the taxe d’aménagement: permit date, area, kind, communal rate voted or null without a deliberation, instituteByRight, raisedSector, departmental and regional rates, Île-de-France, subsoil, day declared), retail (TASCOM: sales area on 31 December, opened from 1960, network over 4 000 m², retail turnover of the year before, null for the 707 booked, car dealer, fuel positions, large-surface trade, priority district, commune coefficient) and wasteland (owned commercial premises without activity: since when, tax instituted by the commune, vacancy beyond control, first taxed year, coefficient). Read the result with get_premises.',
  never: 'books an entry or files the DECLOYER.',
  amounts: 'euros',
  input: { premisesId: id('The premises to replace, from get_premises; omit to add one.').optional(), ...assistantShape(PremisesBodySchema) },
  permission: PREMISES_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args) {
    const { companyId, premisesId, ...body } = args
    const parsed = routeBody(PremisesBodySchema, body)
    const saved = premisesId ? await updatePremises(companyId, premisesId, parsed) : await createPremises(companyId, parsed)
    return { changes: { premisesId: saved.id, created: !premisesId }, reviewUrl: kledgPageUrl(companyId, 'locaux'), message: premisesId ? 'Local modifié.' : 'Local enregistré.' }
  },
  audit: (args, result) => ({ premisesId: (result.changes as { premisesId: string }).premisesId }),
})

const deletePremisesTool = draftTool({
  name: 'delete_premises',
  title: 'Supprimer un local',
  summary: 'Removes a premises (premisesId from get_premises). The entries of the books do not change.',
  never: 'deletes an entry or files anything.',
  amounts: 'none',
  input: { premisesId: id('The premises, from get_premises.') },
  permission: PREMISES_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args) {
    await deletePremises(args.companyId, args.premisesId)
    return { changes: { premisesId: args.premisesId, deleted: true }, reviewUrl: kledgPageUrl(args.companyId, 'locaux'), message: 'Local supprimé.' }
  },
  audit: (args) => ({ premisesId: args.premisesId }),
})

const supplierTool = draftTool({
  name: 'save_supplier_vigilance',
  title: 'Préciser la vigilance d’un fournisseur',
  summary:
    'For a supplier of the obligation of vigilance (tiersId from get_vigilance), saves whether it is not concerned (notConcerned: goods only, a private person; say why in the note) and whether it is not required to be registered (registrationNotRequired: no Kbis to ask). Fields left out keep their value.',
  never: 'asks the supplier for anything or changes the books.',
  amounts: 'none',
  input: { tiersId: id('The supplier, from get_vigilance (suppliers[].tiersId).'), ...SupplierVigilanceBodySchema.shape },
  permission: VIGILANCE_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, tiersId, ...body } = args
    const saved = await saveSupplierVigilance(companyId, tiersId, SupplierVigilanceBodySchema.parse(body))
    return { changes: saved, reviewUrl: kledgPageUrl(companyId, 'vigilance'), message: 'Fournisseur enregistré.' }
  },
  audit: (args) => ({ tiersId: args.tiersId }),
})

function decodeFile(contentBase64: string): Uint8Array {
  const text = contentBase64.replace(/\s+/g, '')
  if (!/^[A-Za-z0-9+/_-]*={0,2}$/.test(text)) throw new ValidationError('Contenu du fichier invalide : encodez-le en base64.')
  const bytes = new Uint8Array(Buffer.from(text, 'base64'))
  assertFileSize({ size: bytes.length }, RECEIPT_MAX_BYTES)
  return bytes
}

const documentTool = draftTool({
  name: 'save_vigilance_document',
  title: 'Joindre une attestation de vigilance',
  summary:
    'Adds a document a supplier handed over (tiersId from get_vigilance): kind urssaf (attestation de vigilance) or registration (Kbis, proof of registration), the day it was issued, and its file (PDF, JPEG or PNG, base64, 5 MB at most), kept as a justificatif. It covers six months from the day of issue.',
  never: 'checks the attestation with the URSSAF, asks the supplier or changes the books.',
  amounts: 'none',
  input: {
    ...VigilanceDocumentFieldsSchema.shape,
    fileName: z.string().min(1).max(200).describe('Original file name, e.g. "attestation-urssaf.pdf".'),
    contentBase64: z.string().min(1).max(Math.ceil((RECEIPT_MAX_BYTES * 4) / 3) + 4).describe('The file content, base64 encoded (5 MB at most).'),
  },
  permission: VIGILANCE_WRITE,
  destructive: false,
  idempotent: false,
  async execute(args, ctx) {
    const { companyId, fileName, contentBase64, ...fields } = args
    const saved = await addVigilanceDocument(companyId, VigilanceDocumentFieldsSchema.parse(fields), { bytes: decodeFile(contentBase64), name: fileName }, { userId: ctx.access.user.id })
    return { changes: saved, reviewUrl: kledgPageUrl(companyId, 'vigilance'), message: 'Document ajouté.' }
  },
  audit: (args, result) => ({ tiersId: args.tiersId, kind: args.kind, documentId: (result.changes as { id: string }).id }),
})

const deleteDocumentTool = draftTool({
  name: 'delete_vigilance_document',
  title: 'Supprimer une attestation de vigilance',
  summary: 'Removes a document of a supplier (documentId from get_vigilance, suppliers[].history[].id), and its file when nothing else uses it.',
  never: 'changes the books.',
  amounts: 'none',
  input: { documentId: id('The document, from get_vigilance.') },
  permission: VIGILANCE_WRITE,
  destructive: true,
  idempotent: false,
  async execute(args) {
    await deleteVigilanceDocument(args.companyId, args.documentId)
    return { changes: { documentId: args.documentId, deleted: true }, reviewUrl: kledgPageUrl(args.companyId, 'vigilance'), message: 'Document supprimé.' }
  },
  audit: (args) => ({ documentId: args.documentId }),
})

const otherTaxFactsTool = draftTool({
  name: 'save_other_tax_facts',
  title: 'Préciser les taxes diverses',
  summary:
    'Records what the books do not hold for the other taxes (get_other_taxes): crypto, one row per exercice (exerciceEnd, the last day of the exercice from cryptoQuestions; foreignAccounts, the number of crypto-asset accounts or wallets opened, held, used or closed with providers established abroad, 0 for none; omissions; highestValue, the highest value reached in the year, in euros; declared, true once the 3916-bis was filed with the return), insurers, one row per supplier of foreignInsurers (tiersId; category of the contract of CGI art. 1001, which sets the rate; insurerPays, the insurer or its tax representative in France pays the tax; intermediaryPays; riskLocation france, abroad or uncertain; establishedAbroad, for a supplier listed with country null, true when it is established outside France), fleetVehicles, one row per passenger car of the vehicle register used in fleet.year (vehicleId; lowCarbon, low carbon footprint of CIBS art. L421-132-5; shortLease, leased or made available for less than a year; pollutantsWithin80Percent, each pollutant at most 80 % of the strictest limit on the certificate of conformity, C. env. art. L224-6-2, omit when unknown), and fleetVans, the vans of the fleet the register does not hold (registration, usedFrom, usedTo or null, qualification low-emission, low-carbon or other, shortLease). A list sent replaces the stored one, a list left out is kept: send the stored rows (facts) with the new ones.',
  never: 'files a return, pays a tax or changes the books.',
  amounts: 'euros',
  input: { year: z.number().int().min(2000).max(2100).optional().describe('Calendar year of the view returned; the current one by default.'), ...assistantShape(OtherTaxFactsBodySchema) },
  permission: OTHER_TAXES_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, year, ...body } = args
    const view = await saveOtherTaxFacts(companyId, routeBody(OtherTaxFactsBodySchema, body), { year })
    return { changes: { crypto: view.facts.crypto.length, insurers: view.facts.insurers.length, fleetVehicles: view.facts.fleetVehicles.length, fleetVans: view.facts.fleetVans.length, items: view.items.length }, reviewUrl: kledgPageUrl(companyId, 'taxes-diverses'), message: 'Taxes diverses enregistrées.' }
  },
  audit: (args) => ({ year: args.year ?? null }),
})

const tgapFactsTool = draftTool({
  name: 'save_tgap_facts',
  title: 'Saisir l’activité soumise à la TGAP',
  summary:
    'Records for a calendar year the activity of the company subject to the TGAP or to the taxes on waste (get_tgap): components, the components carried on (component; aboveThresholds for emissions above the thresholds of the decree; ownWasteOnly for a waste installation used only for its own waste); lines, the quantities of the TGAP by operation (id, operation of tgap, quantity in tonnes or kilograms, on: the day of the taxable event in the year, the last day of the year when left out; indexedRate: the indexed rate per unit read in the publication of the year, in euros, when get_tgap says rateGiven false); waste, the operations of the taxes on waste from 1 March 2026 (id, kind storage or thermal, tonnes, on, transfer, hazardous, irregular, exempt, performancePercent, sortingResidue, indexedRate); instalmentIndexationPercent, the indexation rate of the year in percent (rate of the 1 bis of CGI art. 299 quater, the inflation, not in the text) the instalment of the year raises the amounts of the year before by, null when not known; instalmentReductions, the components whose value in the instalment the company reduces (component, reducedTo in euros: décret n° 2020-442, art. 6, III; admitted when the amount finally due is not above the reduced value by more than 20 %, else late interest and surcharge on the gap, as get_tgap shows); cessationOn, the day the activity ceased in the year (art. 5: before the day of the instalment, no instalment and the tax of the year declared at once). A year with only an indexation rate, a reduction or a cessation is kept. The facts sent replace those of the year; empty lists, with no indexation rate, reduction or cessation, remove the year.',
  never: 'files a return, pays a tax or changes the books.',
  amounts: 'euros',
  input: assistantShape(TgapBodySchema),
  permission: OTHER_TAXES_WRITE,
  destructive: true,
  idempotent: true,
  async execute(args) {
    const { companyId, ...body } = args
    const view = await saveTgapFacts(companyId, routeBody(TgapBodySchema, body))
    return { changes: forAssistant({ year: view.year, active: view.active, totalCents: view.totalCents, complete: view.complete }), reviewUrl: kledgPageUrl(companyId, 'taxes-diverses'), message: 'Activité soumise à la TGAP enregistrée.' }
  },
  audit: (args) => ({ year: args.year }),
})

export function registerSmallReturnsDraftTools(register: RegisterDraftTool) {
  register(otherTaxFactsTool)
  register(tgapFactsTool)
  register(saveLoanTool)
  register(deleteLoanTool)
  register(savePremisesTool)
  register(deletePremisesTool)
  register(supplierTool)
  register(documentTool)
  register(deleteDocumentTool)
}
