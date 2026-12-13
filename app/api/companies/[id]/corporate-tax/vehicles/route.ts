import { NextResponse } from 'next/server'
import { companyRoute, fromParam } from '@/lib/api/route'
import { NO_CACHE_HEADERS } from '@/lib/api/cache-headers'
import { CORPORATE_TAX_READ, CORPORATE_TAX_WRITE } from '@/lib/corporate-tax/permissions'
import { createVehicle, loadVehicleRegister, VehicleBodySchema } from '@/lib/corporate-tax/vehicle-register.service'

/**
 * GET /api/companies/[id]/corporate-tax/vehicles: the register of passenger vehicles and the annual taxes
 * on CO2 and pollutant emissions of the last calendar years (CIBS art. L. 421-94 and following).
 */
export const GET = companyRoute({ company: fromParam(), permission: CORPORATE_TAX_READ }, async ({ companyId }) =>
  NextResponse.json(await loadVehicleRegister(companyId), { headers: NO_CACHE_HEADERS }),
)

/** POST /api/companies/[id]/corporate-tax/vehicles: adds a vehicle to the register. */
export const POST = companyRoute({ company: fromParam(), permission: CORPORATE_TAX_WRITE, body: VehicleBodySchema }, async ({ companyId, body, user }) =>
  NextResponse.json(await createVehicle(companyId, body, { userId: user.id }), { status: 201 }),
)
