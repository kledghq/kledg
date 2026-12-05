/**
 * Company resolvers of the bank routes whose company is not in the request
 * as such (lib/api/route.ts CompanyResolver): the Revolut and Stripe app OAuth
 * callbacks and the Qonto receipts.
 */

import { NotFoundError } from '@/lib/accounting/errors'
import { companyOfRevolutState, REVOLUT_STATE_COOKIE } from '@/lib/banking/revolut-connection.service'
import { STRIPE_APP_COOKIE } from '@/lib/banking/providers/stripe/app'
import { companyOfStripeAppState } from '@/lib/banking/stripe-app-connection.service'
import { companyOfQontoAttachment } from '@/lib/integrations/providers/qonto/read-qonto-attachments.service'
import { fromQuery, type CompanyResolver } from './route'

/** Company of the Revolut consent being completed: from the state cookie (or the echoed state). */
export const fromRevolutState: CompanyResolver = async ({ request }) => {
  const state = request.cookies.get(REVOLUT_STATE_COOKIE)?.value ?? request.nextUrl.searchParams.get('state')
  const row = await companyOfRevolutState(state)
  if (!row) throw new NotFoundError('Autorisation Revolut introuvable ou expirée. Recommencez depuis Kledg.')
  return row.companyId
}

/**
 * The company in the query string when given (readQontoReceipt then reads
 * the attachment of that company only: two companies connected to the same
 * Qonto organization each hold the same attachment id, #149); else the
 * company of the stored attachment named by the `attachmentId` segment.
 */
export const fromQontoAttachment: CompanyResolver = async (input) => {
  if (input.request.nextUrl.searchParams.get('companyId')) return fromQuery()(input)
  const ref = input.params.attachmentId
  const row = typeof ref === 'string' && ref ? await companyOfQontoAttachment(ref) : null
  return row?.companyId ?? fromQuery()(input)
}

/** Company of the Stripe app connection being completed (#188): from the signed state of the cookie (or the echoed one). */
export const fromStripeAppState: CompanyResolver = async ({ request }) => {
  const companyId = companyOfStripeAppState(request.cookies.get(STRIPE_APP_COOKIE)?.value ?? request.nextUrl.searchParams.get('state'))
  if (!companyId) throw new NotFoundError('Connexion Stripe introuvable ou expirée. Recommencez depuis la page Banque de Kledg.')
  return companyId
}
