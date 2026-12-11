import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createExhibition, updateExhibition } from '@/lib/actions/exhibitions'
import { createAdminClient } from '@/lib/supabase/admin'
import { escapeHtml } from '@/lib/utils/escape-html'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/utils/auth-guard', () => ({ ensureAdmin: vi.fn().mockResolvedValue({ id: 'u' }) }))
vi.mock('@/lib/server/storage', () => ({ removeUnreferencedFiles: vi.fn().mockResolvedValue(0) }))

const ASSET = '6f1c2d6e-8a4b-4c3d-9e2f-1a2b3c4d5e6f'

describe('exposições: validação', () => {
  let insert: any
  let update: any

  beforeEach(() => {
    vi.clearAllMocks()
    insert = vi.fn().mockReturnThis()
    update = vi.fn().mockReturnThis()
    ;(createAdminClient as any).mockReturnValue({
      from: vi.fn().mockReturnThis(),
      insert,
      update,
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: { slug: 'sala', cover_image: null }, error: null }),
      then: (ok: any) => Promise.resolve({ error: null }).then(ok),
    })
  })

  const valid = {
    title: 'Entre Rios',
    slug: 'entre-rios',
    description: 'Texto',
    cover_image: '',
    status: 'Rascunho' as const,
    asset_ids: [ASSET],
  }

  it('descarta campos desconhecidos e normaliza capa vazia', async () => {
    const res = await createExhibition({ ...valid, id: 'forjado', likes: 999 } as any)
    expect(res.success).toBe(true)
    const row = insert.mock.calls[0][0][0]
    expect(row).not.toHaveProperty('id')
    expect(row).not.toHaveProperty('likes')
    expect(row.cover_image).toBeNull()
  })

  it('recusa slug inválido e IDs de obras malformados', async () => {
    expect((await createExhibition({ ...valid, slug: 'Com Espaço!' })).success).toBe(false)
    expect((await createExhibition({ ...valid, asset_ids: ['1; drop'] })).success).toBe(false)
  })

  it('atualização parcial de status não apaga as obras', async () => {
    const res = await updateExhibition('e1', { status: 'Publicado' })
    expect(res.success).toBe(true)
    const payload = update.mock.calls[0][0]
    expect(payload.status).toBe('Publicado')
    expect(payload).not.toHaveProperty('asset_ids')
    expect(payload).not.toHaveProperty('cover_image')
  })
})

describe('escapeHtml', () => {
  it('neutraliza marcação enviada pelo formulário de contato', () => {
    expect(escapeHtml('<script>alert("x")</script> & \'a\''))
      .toBe('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;a&#39;')
  })
})
