import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { CORPORATE_TAX_WRITE } from '@/lib/corporate-tax/permissions'
import { deleteVehicle, updateVehicle, VehicleBodySchema } from '@/lib/corporate-tax/vehicle-register.service'

/** PUT /api/companies/[id]/corporate-tax/vehicles/[vehicleId]: replaces a vehicle of the company's register (404 for another company's). */
export const PUT = companyRoute({ company: fromParam(), permission: CORPORATE_TAX_WRITE, body: VehicleBodySchema }, async ({ companyId, params, body }) =>
  NextResponse.json(await updateVehicle(companyId, params.vehicleId as string, body)),
)

/** DELETE /api/companies/[id]/corporate-tax/vehicles/[vehicleId]: removes a vehicle from the register. */
export const DELETE = companyRoute({ company: fromParam(), permission: CORPORATE_TAX_WRITE }, async ({ companyId, params }) =>
  NextResponse.json(await deleteVehicle(companyId, params.vehicleId as string)),
)
