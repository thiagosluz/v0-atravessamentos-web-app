import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createAdminClient } from '@/lib/supabase/admin'

const { contactsList, batchSend } = vi.hoisted(() => ({ contactsList: vi.fn(), batchSend: vi.fn() }))

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('react-email', () => ({ render: vi.fn().mockResolvedValue('<html></html>') }))
vi.mock('@/components/emails/news-template', () => ({ NewsEmail: vi.fn(() => null) }))
vi.mock('resend', () => ({
  Resend: vi.fn(function (this: any) {
    this.contacts = { list: contactsList }
    this.batch = { send: batchSend }
  }),
}))

describe('newsletter', () => {
  let claimResult: any
  let updates: any[]

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.stubEnv('RESEND_AUDIENCE_ID', 'aud')
    vi.stubEnv('APP_SIGNING_SECRET', 'segredo')
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://coletivo.example.org')
    updates = []
    claimResult = { data: [{ id: 'p1' }], error: null }
    const builder: any = {
      update: vi.fn((v) => { updates.push(v); return builder }),
      eq: vi.fn(() => builder),
      is: vi.fn(() => builder),
      select: vi.fn(() => Promise.resolve(claimResult)),
      insert: vi.fn(() => Promise.resolve({ error: null })),
      then: (ok: any) => Promise.resolve({ error: null }).then(ok),
    }
    ;(createAdminClient as any).mockReturnValue({ from: vi.fn(() => builder) })
  })

  const props = { title: 'T', excerpt: 'E', category: 'C', slug: 's' }

  it('não envia se outro processo já reservou o envio', async () => {
    claimResult = { data: [], error: null }
    const { broadcastPostOnce } = await import('@/lib/server/send-broadcast')
    await broadcastPostOnce('p1', props)
    expect(contactsList).not.toHaveBeenCalled()
  })

  it('envia em lotes de até 100 e-mails', async () => {
    contactsList.mockResolvedValue({
      data: { data: Array.from({ length: 230 }, (_, i) => ({ email: `p${i}@exemplo.com` })) },
      error: null,
    })
    batchSend.mockResolvedValue({ data: { data: [{ id: 'b' }] }, error: null })
    const { broadcastPostOnce } = await import('@/lib/server/send-broadcast')
    await broadcastPostOnce('p1', props)
    expect(batchSend).toHaveBeenCalledTimes(3)
    expect(batchSend.mock.calls.map((c) => c[0].length)).toEqual([100, 100, 30])
  })

  it('libera a reserva quando o envio falha por completo', async () => {
    contactsList.mockResolvedValue({ data: null, error: { message: 'down' } })
    const { broadcastPostOnce } = await import('@/lib/server/send-broadcast')
    await broadcastPostOnce('p1', props)
    expect(updates.at(-1)).toEqual({ newsletter_sent_at: null })
  })
})
