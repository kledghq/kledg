/**
 * MCP tools of the requests of CGI art. 117 (Contrôle fiscal page):
 * get_distribution_inquiries (lib/mcp/tax-audit-tools.ts) checks
 * reports:read and returns euros; record_distribution_inquiry
 * (lib/mcp/drafts/tax-audit.ts) exists only with kledg:write, checks
 * entries:create and sends cents to the services; export_report
 * article_117_answer checks reports:export. Services are mocked (the
 * PostgreSQL test lib/tax-audit/__tests__/distribution-inquiries.db.test.ts
 * runs them).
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
vi.mock('@/lib/tax-audit/manage-distribution-inquiries.service', () => ({
  loadDistributionInquiries: vi.fn(),
  recordDistributionInquiry: vi.fn(),
  updateDistributionInquiry: vi.fn(),
  deleteDistributionInquiry: vi.fn(),
}))
vi.mock('@/lib/tax-audit/export-article-117-answer.service', () => ({ exportArticle117Answer: vi.fn() }))

import { registerKledgTools } from '@/lib/mcp/tools'
import { deleteDistributionInquiry, loadDistributionInquiries, recordDistributionInquiry, updateDistributionInquiry, type InquiryView } from '@/lib/tax-audit/manage-distribution-inquiries.service'
import { exportArticle117Answer } from '@/lib/tax-audit/export-article-117-answer.service'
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

const VIEW: InquiryView = {
  id: 'inq-1',
  receivedOn: '2026-09-01',
  reference: 'DGFiP 2026-117',
  period: null,
  amountCents: 600_000,
  answeredOn: null,
  note: null,
  dueOn: '2026-10-01',
  status: 'open',
  beneficiaries: [{ holderId: 'h1', name: 'Claire Martin', address: '12 rue des Lilas, 69003 Lyon', amountCents: 400_000, details: [] }],
  attributedCents: 400_000,
  unattributedCents: 200_000,
  fineAtStakeCents: 600_000,
  fineRateBp: 10_000,
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(loadDistributionInquiries).mockResolvedValue({ today: '2026-09-15', answerDays: 30, inquiries: [VIEW] })
  vi.mocked(recordDistributionInquiry).mockResolvedValue(VIEW)
  vi.mocked(updateDistributionInquiry).mockResolvedValue({ ...VIEW, answeredOn: '2026-09-20', status: 'answered' })
  vi.mocked(deleteDistributionInquiry).mockResolvedValue({ id: 'inq-1' })
  vi.mocked(exportArticle117Answer).mockResolvedValue({ content: new Uint8Array([37, 80, 68, 70]), fileName: 'Reponse_article_117.pdf', contentType: 'application/pdf' })
})

describe('get_distribution_inquiries', () => {
  it('reads the requests with reports:read, the sums in euros', async () => {
    const body = parse(await tools(false).get('get_distribution_inquiries')!({ companyId: 'c1' }))
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['read'] })
    expect(body.inquiries[0]).toMatchObject({ dueOn: '2026-10-01', status: 'open', amount: 6_000, fineAtStake: 6_000, fineRate: 100 })
    expect(body.inquiries[0].beneficiaries[0]).toMatchObject({ name: 'Claire Martin', amount: 4_000 })
    expect(body.reviewUrl).toMatch(/\/c1\/controle-fiscal$/)
  })
})

describe('record_distribution_inquiry', () => {
  it('exists only with kledg:write', () => {
    expect(tools(false).has('record_distribution_inquiry')).toBe(false)
    expect(tools(true).has('record_distribution_inquiry')).toBe(true)
  })

  it('records a request with entries:create, the amount sent in cents', async () => {
    const body = parse(await tools(true).get('record_distribution_inquiry')!({ companyId: 'c1', receivedOn: '2026-09-01', reference: 'DGFiP 2026-117', amount: 6_000 }))
    expect(guard.require).toHaveBeenCalledWith('c1', { entries: ['create'] })
    expect(recordDistributionInquiry).toHaveBeenCalledWith('c1', expect.objectContaining({ companyId: 'c1', receivedOn: '2026-09-01', amountCents: 600_000 }), { userId: 'u1' })
    expect(body.message).toContain('2026-10-01')
  })

  it('records the answer, or deletes the request', async () => {
    const tool = tools(true).get('record_distribution_inquiry')!
    parse(await tool({ companyId: 'c1', inquiryId: 'inq-1', answeredOn: '2026-09-20' }))
    expect(updateDistributionInquiry).toHaveBeenCalledWith('c1', 'inq-1', expect.objectContaining({ answeredOn: '2026-09-20' }))
    parse(await tool({ companyId: 'c1', inquiryId: 'inq-1', remove: true }))
    expect(deleteDistributionInquiry).toHaveBeenCalledWith('c1', 'inq-1')
    expect((await tool({ companyId: 'c1', remove: true })).isError).toBe(true)
  })
})

describe('export_report article_117_answer', () => {
  it('generates the draft letter with reports:export', async () => {
    const result = await tools(false).get('export_report')!({ companyId: 'c1', report: 'article_117_answer', inquiryId: 'inq-1' })
    expect(result.isError, JSON.stringify(result.content)).toBeFalsy()
    expect(guard.require).toHaveBeenCalledWith('c1', { reports: ['export'] })
    expect(exportArticle117Answer).toHaveBeenCalledWith('c1', 'inq-1')
  })
})
