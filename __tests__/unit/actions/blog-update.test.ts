import { describe, it, expect, vi, beforeEach } from 'vitest'
import { updateBlogPost } from '@/lib/actions/blog-admin'
import { createAdminClient } from '@/lib/supabase/admin'
import { after } from 'next/server'
import { removeUnreferencedFiles } from '@/lib/server/storage'

vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('@/lib/utils/auth-guard', () => ({ ensureAdmin: vi.fn().mockResolvedValue({ id: 'u' }) }))
vi.mock('@/lib/server/send-broadcast', () => ({ broadcastPostOnce: vi.fn() }))
vi.mock('@/lib/server/storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/server/storage')>()),
  removeUnreferencedFiles: vi.fn().mockResolvedValue(0),
}))

function form(status: 'Publicado' | 'Rascunho', content = 'Conteúdo do post com mais de vinte caracteres.') {
  const fd = new FormData()
  fd.append('title', 'Título Novo do Post')
  fd.append('category', 'Manifesto')
  fd.append('author', 'Autoria')
  fd.append('readTime', '3 min')
  fd.append('status', status)
  fd.append('excerpt', 'Resumo com tamanho suficiente.')
  fd.append('content', content)
  return fd
}

describe('updateBlogPost: slug, data de publicação e newsletter', () => {
  let update: any

  function mockCurrent(current: Record<string, any>) {
    update = vi.fn().mockReturnThis()
    const single = vi.fn()
      .mockResolvedValueOnce({ data: current, error: null }) // leitura do estado atual
      .mockResolvedValueOnce({ data: { cover_image: null }, error: null }) // retorno do update
    ;(createAdminClient as any).mockReturnValue({
      from: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      update,
      single,
    })
  }

  beforeEach(() => vi.clearAllMocks())

  it('mantém o slug e a data de um post já publicado', async () => {
    mockCurrent({ status: 'Publicado', slug: 'titulo-antigo', cover_image: null, content: '' })
    const res = await updateBlogPost('p1', form('Publicado'))
    expect(res.error).toBeUndefined()
    expect(res.success).toBe(true)
    const payload = update.mock.calls[0][0]
    expect(payload.slug).toBe('titulo-antigo')
    expect(payload).not.toHaveProperty('published_at')
    // Editar post já publicado não reenvia a newsletter
    expect(after).not.toHaveBeenCalled()
  })

  it('atualiza slug e define a data quando um rascunho é publicado', async () => {
    mockCurrent({ status: 'Rascunho', slug: 'rascunho', cover_image: null, content: '' })
    await updateBlogPost('p1', form('Publicado'))
    const payload = update.mock.calls[0][0]
    expect(payload.slug).toBe('titulo-novo-do-post')
    expect(payload.published_at).toEqual(expect.any(String))
    expect(after).toHaveBeenCalledTimes(1)
  })

  it('rascunho continua sem data nova e sem newsletter', async () => {
    mockCurrent({ status: 'Rascunho', slug: 'rascunho', cover_image: null, content: '' })
    await updateBlogPost('p1', form('Rascunho'))
    expect(update.mock.calls[0][0]).not.toHaveProperty('published_at')
    expect(after).not.toHaveBeenCalled()
  })

  it('remove do storage as imagens retiradas do texto', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://proj.supabase.co')
    const img = 'https://proj.supabase.co/storage/v1/object/public/blog-media/velha.jpg'
    mockCurrent({ status: 'Publicado', slug: 's', cover_image: null, content: `<img src="${img}">` })
    await updateBlogPost('p1', form('Publicado', '<p>Texto novo sem a imagem antiga, longo o bastante.</p>'))
    expect(removeUnreferencedFiles).toHaveBeenCalledWith(expect.anything(), [null, img])
    vi.unstubAllEnvs()
  })
})
